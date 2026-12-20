import { fetchCapture } from "@/lib/razorpayCapture";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { dispatchOrderSuccessEmails } from "@/lib/emailService";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { verifyAdminSession } from "@/lib/jwtAdmin";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { headers } from "next/headers";
import { getClientIp } from "@/lib/requestIp";
import { attachGuestOrderAccessCookie } from "@/lib/guestOrderAccess";
import { awardOrderRewardPointsOnce } from "@/lib/rewardsAndGiftCards";
import { reclaimOrderReservationsOnCapture } from "@/lib/pendingOrderRelease";
import { reportCriticalError } from "@/lib/monitoring";
import { syncConfirmedOrderToShiprocket } from "@/lib/shiprocketService";
import { enqueueAndRunPostCommitJobs } from "@/lib/jobQueue";
import { invalidateProductsCache } from "@/app/api/products/route";
import type { Order, OrderItem } from "@/types/order";

function timingSafeMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf-8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf-8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function sanitizeOrderResponse<T extends { shipping_address_snapshot?: unknown } | null>(
  orderRecord: T
): T {
  if (
    orderRecord &&
    orderRecord.shipping_address_snapshot &&
    typeof orderRecord.shipping_address_snapshot === "object"
  ) {
    const cleanedSnap = {
      ...(orderRecord.shipping_address_snapshot as Record<string, unknown>),
    };
    delete cleanedSnap.verification_tokens;
    return { ...orderRecord, shipping_address_snapshot: cleanedSnap };
  }
  return orderRecord;
}

export async function POST(request: Request) {
  try {
    // CSRF protection for state-changing payment verification
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const headerList = await headers();
    const ip = getClientIp(headerList);
    const rateCheck = await checkDbRateLimit(`razorpay-verify:${ip}`, 20, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many verification requests. Please retry in ${rateCheck.resetSeconds} seconds.` },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;
    const order_id = body.order_id || body.orderId;

    if (![razorpay_order_id, razorpay_payment_id, razorpay_signature].every(v => typeof v === "string" && v.length > 0 && v.length <= 128)) {
      return NextResponse.json(
        { success: false, error: "Missing required Razorpay verification parameters." },
        { status: 400 }
      );
    }

    const isLiveGateway = (
      process.env.RAZORPAY_KEY_ID ||
      process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
      ""
    ).startsWith("rzp_live_");

    if (isLiveGateway && process.env.NODE_ENV === "production" && String(razorpay_payment_id).startsWith("pay_test_")) {
      return NextResponse.json(
        { success: false, error: "Sandbox test payments are prohibited in live production environment." },
        { status: 403 }
      );
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      if (process.env.NODE_ENV === "production") {
        console.error("FATAL: RAZORPAY_KEY_SECRET environment variable is not configured in production.");
        return NextResponse.json(
          { success: false, error: "Payment verification service is temporarily unavailable." },
          { status: 500 }
        );
      }
      throw new Error("RAZORPAY_KEY_SECRET environment variable must be configured for Razorpay payment verification.");
    }

    // 1. Compute expected HMAC SHA256 signature using configured secret only
    const expectedSignature = crypto
      .createHmac("sha256", keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    // 2. Constant-time comparison to prevent timing attacks
    const isValid = timingSafeMatch(expectedSignature, String(razorpay_signature));

    if (!isValid) {
      return NextResponse.json(
        { success: false, error: "Razorpay signature verification failed." },
        { status: 400 }
      );
    }

    if (!order_id) {
      return NextResponse.json(
        { success: false, error: "Order identifier (order_id) is required for payment verification." },
        { status: 400 }
      );
    }

    // 3. Resolve internal order, enforce ownership, and enforce strict 1-to-1 Razorpay order binding
    const adminClient = getAdminSupabaseClient();
    let fullOrder: Order | null = null;

    const serverClient = await createSupabaseServerClient();
    const {
      data: { user },
    } = await serverClient.auth.getUser();

    const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
    const isAdmin = (await verifyAdminSession(request)).authorized;

    const cleanOrderId = String(order_id).trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanOrderId);
    let actualOrderId = cleanOrderId;

    if (!isUuid) {
      const { data: matchedOrder } = await adminClient
        .from("orders")
        .select("id")
        .eq("order_number", cleanOrderId)
        .maybeSingle();

      if (matchedOrder?.id) {
        actualOrderId = matchedOrder.id;
      } else {
        return NextResponse.json(
          { success: false, error: "Order not found." },
          { status: 404 }
        );
      }
    }

    const { data: order, error: fetchErr } = await adminClient
      .from("orders")
      .select("id, user_id, order_number, payment_status, order_status, total_amount, coupon_code, shipping_address_snapshot")
      .eq("id", actualOrderId)
      .maybeSingle();

    if (fetchErr || !order) {
      return NextResponse.json(
        { success: false, error: "Order not found." },
        { status: 404 }
      );
    }

    const isGuestOrder = !order.user_id || order.user_id === GUEST_SYSTEM_USER_ID;

    // Enforce ownership: Registered customer orders require owner session or admin authority
    if (!isGuestOrder && (!user || user.id !== order.user_id) && !isAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: user
            ? "Not authorized to verify payment for this order."
            : "Authentication required to verify payment for this order.",
        },
        { status: user ? 403 : 401 }
      );
    }

    // Enforce cryptographic order binding: razorpay_order_id must belong to this Avsaraa order
    const { data: orderPayments } = await adminClient
      .from("payments")
      .select("id, order_id, transaction_id, status, raw_payload")
      .eq("order_id", order.id);

    const boundPayment = (orderPayments || []).find((p) => {
      const payload = (p.raw_payload || {}) as Record<string, unknown>;
      return (
        p.transaction_id === razorpay_order_id ||
        payload.razorpay_order_id === razorpay_order_id
      );
    });

    const snapshotRzpOrderId = (
      order.shipping_address_snapshot as { razorpay_order_id?: string } | null
    )?.razorpay_order_id;
    const isBoundToOrder =
      Boolean(boundPayment) ||
      (Boolean(snapshotRzpOrderId) && snapshotRzpOrderId === razorpay_order_id);

    if (!isBoundToOrder || (snapshotRzpOrderId && snapshotRzpOrderId !== razorpay_order_id)) {
      return NextResponse.json(
        {
          success: false,
          error: "Razorpay order ID does not match this order record.",
        },
        { status: 400 }
      );
    }

    // Idempotency: never double-record the same Razorpay payment ID or reuse across orders
    const { data: existingPayment, error: paymentError } = await adminClient
      .from("payments")
      .select("id, order_id, status")
      .eq("transaction_id", razorpay_payment_id)
      .maybeSingle();

    if (paymentError) throw paymentError;
    if (existingPayment) {
      if (existingPayment.status !== "Paid" || order.payment_status !== "Paid" || order.order_status === "Cancelled") {
        return NextResponse.json({ success: false, error: "Payment requires reconciliation." }, { status: 409 });
      }
      if (existingPayment.order_id !== order.id) {
        return NextResponse.json(
          { success: false, error: "Payment transaction ID is already bound to a different order." },
          { status: 409 }
        );
      }

      const { data: existingOrder } = await adminClient
        .from("orders")
        .select(`
          *,
          order_items (*)
        `)
        .eq("id", order.id)
        .maybeSingle();
      if (existingOrder?.payment_status !== "Paid" || existingOrder.order_status === "Cancelled") {
        return NextResponse.json({ success: false, error: "Order no longer payable." }, { status: 409 });
      }
      return NextResponse.json({
        success: true,
        message: "Payment already verified for this transaction.",
        payment_id: razorpay_payment_id,
        order: sanitizeOrderResponse(existingOrder),
      });
    }

    // Prevent resurrecting a cancelled order via late payment verification, while alerting ops if captured
    if (order.order_status === "Cancelled") {
      const serverKey = process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
      const isDemoCancelled = process.env.NODE_ENV !== "production" && !serverKey.startsWith("rzp_live_") &&
        (serverKey.includes("demo") || serverKey.includes("your_key_here")) && razorpay_payment_id.startsWith("pay_test_");
      let capturedAfterCancel = isDemoCancelled;
      if (!isDemoCancelled && serverKey) {
        try {
          capturedAfterCancel = await fetchCapture(serverKey, keySecret, razorpay_order_id, razorpay_payment_id, Number(order.total_amount));
        } catch {
          capturedAfterCancel = false;
        }
      }
      if (capturedAfterCancel) {
        await reportCriticalError({
          scope: "razorpay.verify.late_capture",
          severity: "critical",
          message: `Razorpay payment ${razorpay_payment_id} captured after order #${order.order_number} was cancelled. Manual refund/reconciliation required.`,
          meta: { orderId: order.id, orderNumber: order.order_number, razorpayPaymentId: razorpay_payment_id },
        });
      }
      return NextResponse.json(
        {
          success: false,
          error: "This order has already been cancelled and cannot be confirmed.",
        },
        { status: 409 }
      );
    }

    const key = process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
    const demo = process.env.NODE_ENV !== "production" && !key.startsWith("rzp_live_") &&
      (key.includes("demo") || key.includes("your_key_here")) && razorpay_payment_id.startsWith("pay_test_");
    if (!demo) {
      try {
        if (!await fetchCapture(key, keySecret, razorpay_order_id, razorpay_payment_id, Number(order.total_amount))) {
          return NextResponse.json({ success: false, error: "Payment capture not confirmed." }, { status: 409 });
        }
      } catch {
        return NextResponse.json({ success: false, error: "Payment lookup unavailable. Retry verification." }, { status: 503 });
      }
    }

    const { data: updatedOrder, error: updateErr } = await adminClient.rpc("capture_razorpay_payment", {
      p_order: order.id,
      p_gateway_order: razorpay_order_id,
      p_payment: razorpay_payment_id,
      p_total: order.total_amount,
    });
    if (!updateErr && updatedOrder) {
      const capturedOrder = updatedOrder as Order;
      fullOrder = capturedOrder;
      const snapshot = capturedOrder.shipping_address_snapshot as {
        stock_reserved?: boolean;
        pre_order_only?: boolean;
        rewards_restored_on_failure?: boolean;
        verification_tokens?: { phone_token?: string; email_token?: string };
        phone_number?: string;
        recipient_name?: string;
      } | null;

      // Re-claim inventory, coupon, proof tokens, reward points & gift card if released after a failed attempt
      const latestSnapshot = await reclaimOrderReservationsOnCapture(
        adminClient,
        {
          id: capturedOrder.id,
          user_id: capturedOrder.user_id,
          order_number: capturedOrder.order_number,
          coupon_code: capturedOrder.coupon_code,
          reward_points_used: (capturedOrder as { reward_points_used?: number | null }).reward_points_used,
          gift_card_code: (capturedOrder as { gift_card_code?: string | null }).gift_card_code,
          gift_card_amount: (capturedOrder as { gift_card_amount?: number | null }).gift_card_amount,
          notes: capturedOrder.notes,
          reservation_state: (capturedOrder as { reservation_state?: string | null }).reservation_state,
          shipping_address_snapshot: snapshot as Record<string, unknown> | null,
          order_items: (updatedOrder.order_items || []) as OrderItem[],
        },
        "verify"
      );

      invalidateProductsCache();

      // Persist durable post-commit jobs (rewards, Shiprocket, email, WhatsApp) and execute immediately best-effort
      await enqueueAndRunPostCommitJobs(
        adminClient,
        {
          orderId: capturedOrder.id,
          orderNumber: capturedOrder.order_number,
          totalAmount: Number(capturedOrder.total_amount || 0),
          recipientName: snapshot?.recipient_name || null,
          phoneNumber: snapshot?.phone_number || null,
          includeRewards: true,
        },
        {
          awardRewards: async () => {
            await awardOrderRewardPointsOnce(adminClient, {
              id: capturedOrder.id,
              user_id: capturedOrder.user_id,
              total_amount: capturedOrder.total_amount,
              payment_status: "Paid",
              shipping_address_snapshot: latestSnapshot ?? (snapshot as Record<string, unknown> | null),
            });
          },
          syncShiprocket: async () => {
            const res = await syncConfirmedOrderToShiprocket(adminClient, capturedOrder.id);
            if (res && res.configured && !res.success) throw new Error(res.message);
          },
          sendOrderEmails: async () => {
            await dispatchOrderSuccessEmails(capturedOrder);
          },
          sendWhatsApp: async (waPayload) => {
            const wa = await sendWhatsAppOrderUpdate(waPayload);
            if (!wa.success && !wa.simulated) throw new Error(wa.error || "WhatsApp send failed");
          },
        }
      ).catch((e) => console.warn("Notice: post-commit job runner warning:", e));
    } else {
      // A racing webhook may still be writing the ledger. Retry via the idempotent path.
      return NextResponse.json(
        { success: false, error: "Order changed. Retry payment verification." },
        { status: updateErr ? 503 : 409 }
      );
    }

    const safeResponseOrder = sanitizeOrderResponse(fullOrder);

    const jsonResponse = NextResponse.json({
      success: true,
      message: "Payment successfully verified and order confirmed.",
      payment_id: razorpay_payment_id,
      order: safeResponseOrder,
    });
    const shouldAttachGuestCookie = Boolean(
      fullOrder &&
        (isGuestOrder ||
          fullOrder.user_id === GUEST_SYSTEM_USER_ID ||
          fullOrder.shipping_address_snapshot?.is_guest)
    );
    if (shouldAttachGuestCookie && fullOrder) {
      attachGuestOrderAccessCookie(jsonResponse, request, [fullOrder.id, fullOrder.order_number]);
    }
    return jsonResponse;
  } catch (err: unknown) {
    console.error("Razorpay verify exception:", err);
    return NextResponse.json({ success: false, error: "Payment verification failed unexpectedly." }, { status: 500 });
  }
}
