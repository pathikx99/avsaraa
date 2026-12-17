import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { dispatchOrderSuccessEmails } from "@/lib/emailService";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { verifyAdminSession } from "@/lib/jwtAdmin";
import { deductInventory, restoreInventory } from "@/lib/inventory";
import { incrementCouponUsage } from "@/lib/couponManager";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { headers } from "next/headers";
import { consumeContactProofTokens } from "@/lib/contactVerification";
import { getClientIp } from "@/lib/requestIp";
import { attachGuestOrderAccessCookie } from "@/lib/guestOrderAccess";
import { awardOrderRewardPointsOnce } from "@/lib/rewardsAndGiftCards";
import { syncConfirmedOrderToShiprocket } from "@/lib/shiprocketService";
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

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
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

    if (!isBoundToOrder) {
      return NextResponse.json(
        {
          success: false,
          error: "Razorpay order ID does not match this order record.",
        },
        { status: 400 }
      );
    }

    // Idempotency: never double-record the same Razorpay payment ID or reuse across orders
    const { data: existingPayment } = await adminClient
      .from("payments")
      .select("id, order_id")
      .eq("transaction_id", razorpay_payment_id)
      .maybeSingle();

    if (existingPayment) {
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
      return NextResponse.json({
        success: true,
        message: "Payment already verified for this transaction.",
        payment_id: razorpay_payment_id,
        order: sanitizeOrderResponse(existingOrder),
      });
    }

    // Prevent resurrecting a cancelled order via late payment verification
    if (order.order_status === "Cancelled") {
      return NextResponse.json(
        {
          success: false,
          error: "This order has already been cancelled and cannot be confirmed.",
        },
        { status: 409 }
      );
    }

    // Concurrency lock: Only update if payment_status is NOT already 'Paid' and order is not Cancelled
    const { data: updatedOrder, error: updateErr } = await adminClient
      .from("orders")
      .update({
        payment_status: "Paid",
        order_status: "Confirmed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      .neq("payment_status", "Paid")
      .neq("order_status", "Cancelled")
      .select(`
        *,
        order_items (*)
      `)
      .maybeSingle();

    if (!updateErr && updatedOrder) {
      // This invocation won the race: Update bound payment record (preserving razorpay_order_id) and send emails
      fullOrder = updatedOrder as Order;

      if (boundPayment?.id) {
        await adminClient
          .from("payments")
          .update({
            gateway: "Razorpay",
            transaction_id: razorpay_payment_id,
            amount: Number(fullOrder.total_amount) || 0,
            currency: "INR",
            status: "Paid",
            raw_payload: {
              razorpay_order_id,
              razorpay_payment_id,
              verified_at: new Date().toISOString(),
            },
          })
          .eq("id", boundPayment.id);
      } else {
        await adminClient.from("payments").insert({
          order_id: order.id,
          gateway: "Razorpay",
          transaction_id: razorpay_payment_id,
          amount: Number(fullOrder.total_amount) || 0,
          currency: "INR",
          status: "Paid",
          raw_payload: {
            razorpay_order_id,
            razorpay_payment_id,
            verified_at: new Date().toISOString(),
          },
        });
      }

      const snapshot = fullOrder.shipping_address_snapshot as {
        stock_reserved?: boolean;
        verification_tokens?: { phone_token?: string; email_token?: string };
        phone_number?: string;
        recipient_name?: string;
      } | null;

      // Deduct inventory stock only if not already reserved in create-order (AVS-004 / HIGH-03)
      if (!snapshot?.stock_reserved) {
        try {
          const itemsToDeduct = (updatedOrder.order_items || []) as OrderItem[];
          const invResult = await deductInventory(adminClient, itemsToDeduct);
          if (!invResult.success) {
            console.error(
              `[RazorpayVerify:StockConflict] Order ${order.id} paid but stock deduction failed:`,
              invResult.failedProducts
            );
            const failedIds = new Set(invResult.failedProducts.map((f) => f.productId));
            const itemsToRestore = itemsToDeduct.filter((item) => item.product_id && !failedIds.has(item.product_id));
            if (itemsToRestore.length > 0) {
              await restoreInventory(adminClient, itemsToRestore);
            }
            const conflictNote = `[STOCK CONFLICT] Out-of-stock at payment capture for: ${invResult.failedProducts.map((f) => f.productId).join(", ")}`;
            await adminClient
              .from("orders")
              .update({
                notes: fullOrder.notes ? `${fullOrder.notes}\n${conflictNote}` : conflictNote,
              })
              .eq("id", order.id);
          }
        } catch (invErr) {
          console.warn("Notice: Payment verify inventory deduction notice:", invErr);
        }

        // Concurrency-guarded coupon usage increment (AVS-006)
        if (fullOrder.coupon_code) {
          await incrementCouponUsage(adminClient, fullOrder.coupon_code);
        }

        // Single-use proof token deduplication
        if (snapshot && typeof snapshot === "object" && snapshot.verification_tokens) {
          await consumeContactProofTokens(snapshot.verification_tokens);
        }
      }

      // Earn loyalty reward points (1% = 1 point per ₹100 spent) idempotently across verify & webhook
      await awardOrderRewardPointsOnce(adminClient, {
        id: fullOrder.id,
        user_id: fullOrder.user_id,
        total_amount: fullOrder.total_amount,
        payment_status: "Paid",
        shipping_address_snapshot: snapshot as Record<string, unknown> | null,
      });
      invalidateProductsCache();

      // Fire-and-forget email, WhatsApp & Shiprocket sync
      syncConfirmedOrderToShiprocket(adminClient, fullOrder.id).catch(() => {});
      dispatchOrderSuccessEmails(fullOrder).catch((e) =>
        console.warn("Notice: background email dispatch error:", e)
      );
      if (snapshot?.phone_number) {
        sendWhatsAppOrderUpdate({
          to: snapshot.phone_number,
          orderNumber: fullOrder.order_number,
          statusLabel: "Confirmed",
          messageText: `Namaste ${snapshot.recipient_name || "Patron"}! Payment received for Avsaraa order #${fullOrder.order_number} (₹${Number(fullOrder.total_amount || 0).toLocaleString("en-IN")}). Your pieces are being prepared for dispatch.`,
        }).catch(() => {});
      }
    } else {
      // Already updated by webhook or parallel request: retrieve existing order
      const { data: existingOrder } = await adminClient
        .from("orders")
        .select(`
          *,
          order_items (*)
        `)
        .eq("id", order.id)
        .maybeSingle();

      if (existingOrder) {
        fullOrder = existingOrder as Order;
      }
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
