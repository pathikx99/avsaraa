import { NextResponse } from "next/server";
import crypto from "crypto";
import { headers } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { getClientIp } from "@/lib/requestIp";
import { fetchCapture } from "@/lib/razorpayCapture";
import {
  GUEST_ORDER_COOKIE_NAME,
  readCookieFromRequest,
  verifyGuestOrderAccessToken,
} from "@/lib/guestOrderAccess";

function timingSafeMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf-8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf-8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function sanitizeOrderSnapshot<T extends { shipping_address_snapshot?: unknown }>(orderRecord: T): T {
  if (orderRecord.shipping_address_snapshot && typeof orderRecord.shipping_address_snapshot === "object") {
    const cleaned = { ...(orderRecord.shipping_address_snapshot as Record<string, unknown>) };
    delete cleaned.verification_tokens;
    return { ...orderRecord, shipping_address_snapshot: cleaned };
  }
  return orderRecord;
}

export async function POST(
  request: Request,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const headerList = await headers();
    const ip = getClientIp(headerList);
    const rateCheck = await checkDbRateLimit(`exchange-verify-topup:${ip}`, 20, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many requests. Please wait ${rateCheck.resetSeconds} seconds.` },
        { status: 429 }
      );
    }

    const { id } = await props.params;
    if (!id) {
      return NextResponse.json({ success: false, message: "Order ID is required." }, { status: 400 });
    }

    const adminAuth = await authenticateAdminRequest();
    const isAdmin = Boolean(adminAuth.authorized);

    const serverClient = await createSupabaseServerClient();
    const {
      data: { user },
    } = await serverClient.auth.getUser();

    const guestCookieIds = verifyGuestOrderAccessToken(
      readCookieFromRequest(request, GUEST_ORDER_COOKIE_NAME)
    );
    const hasGuestCookieForTarget = guestCookieIds.includes(id);

    if (!user && !isAdmin && !hasGuestCookieForTarget) {
      return NextResponse.json(
        { success: false, message: "Unauthorized. Please sign in to verify exchange top-up payment." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, message: "Invalid JSON request body." }, { status: 400 });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body as {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
    };

    if (
      ![razorpay_order_id, razorpay_payment_id, razorpay_signature].every(
        (v) => typeof v === "string" && v.length > 0 && v.length <= 128
      )
    ) {
      return NextResponse.json(
        { success: false, message: "Missing required Razorpay verification parameters." },
        { status: 400 }
      );
    }

    const keyId = process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
    const keySecret = process.env.RAZORPAY_KEY_SECRET || "";
    const isLiveGateway = keyId.startsWith("rzp_live_");

    if (
      isLiveGateway &&
      process.env.NODE_ENV === "production" &&
      String(razorpay_payment_id).startsWith("pay_test_")
    ) {
      return NextResponse.json(
        { success: false, message: "Sandbox test payments are prohibited in live production." },
        { status: 403 }
      );
    }

    const isNonProduction = process.env.NODE_ENV !== "production";
    const isMockDemoMode =
      isNonProduction && (!keyId || keyId.includes("demo") || keyId.includes("your_key_here"));

    const effectiveSecret = keySecret || (isMockDemoMode ? "avsaraa_dev_sandbox_secret" : "");
    if (!effectiveSecret) {
      console.error("FATAL: RAZORPAY_KEY_SECRET missing for exchange top-up verification.");
      return NextResponse.json(
        { success: false, message: "Payment verification service is temporarily unavailable." },
        { status: 500 }
      );
    }

    const expectedSignature = crypto
      .createHmac("sha256", effectiveSecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (!timingSafeMatch(expectedSignature, String(razorpay_signature))) {
      return NextResponse.json(
        { success: false, message: "Razorpay signature verification failed." },
        { status: 400 }
      );
    }

    const supabase = getAdminSupabaseClient();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    let lookup = supabase.from("orders").select("*, order_items (*)");
    lookup = isUuid ? lookup.eq("id", id) : lookup.eq("order_number", id);

    const { data: order, error: fetchErr } = await lookup.maybeSingle();
    const isGuestSessionOwner = Boolean(
      order &&
        (guestCookieIds.includes(order.id) || guestCookieIds.includes(order.order_number))
    );
    if (fetchErr || !order || (!isAdmin && order.user_id !== user?.id && !isGuestSessionOwner)) {
      return NextResponse.json({ success: false, message: "Order not found." }, { status: 404 });
    }

    const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
    const exc =
      snap.exchange_request && typeof snap.exchange_request === "object"
        ? (snap.exchange_request as Record<string, unknown>)
        : null;

    if (!exc || Number(exc.top_up_amount || 0) <= 0) {
      return NextResponse.json(
        { success: false, message: "No pending exchange top-up request found for this order." },
        { status: 400 }
      );
    }

    // Idempotent replay handling
    if (exc.top_up_status === "paid" && exc.top_up_payment_id === razorpay_payment_id) {
      return NextResponse.json({
        success: true,
        alreadyVerified: true,
        message: "Exchange top-up payment was already verified.",
        order: sanitizeOrderSnapshot(order),
      });
    }

    if (exc.top_up_razorpay_order_id !== razorpay_order_id) {
      return NextResponse.json(
        { success: false, message: "Razorpay order ID does not match the pending exchange top-up." },
        { status: 400 }
      );
    }

    const expectedTopUpRupees = Number(exc.top_up_amount);
    const isSandboxPayment = Boolean(exc.top_up_sandbox_mode) && isMockDemoMode;

    if (!isSandboxPayment) {
      try {
        const captured = await fetchCapture(
          keyId,
          keySecret,
          String(razorpay_order_id),
          String(razorpay_payment_id),
          expectedTopUpRupees
        );
        if (!captured) {
          return NextResponse.json(
            {
              success: false,
              message: "Razorpay payment is not captured or amount does not match the exchange top-up.",
            },
            { status: 400 }
          );
        }
      } catch (capErr) {
        console.error("Exchange top-up Razorpay capture lookup failed:", capErr);
        return NextResponse.json(
          {
            success: false,
            message: "Unable to confirm payment capture with Razorpay right now. Do not pay again; retry shortly.",
          },
          { status: 502 }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const topUpNote = `\n[Exchange Top-Up Paid on ${new Date().toLocaleDateString("en-IN")}] ₹${expectedTopUpRupees.toLocaleString("en-IN")} (${razorpay_payment_id}) | Replacement: ${String(exc.requested_replacement || "")}`;
    const updatedNotes = order.notes ? `${order.notes}${topUpNote}` : topUpNote.trim();

    const { data: updatedOrder, error: updErr } = await supabase
      .from("orders")
      .update({
        order_status: "Exchange Requested",
        shipping_address_snapshot: {
          ...snap,
          exchange_request: {
            ...exc,
            status: "Pending Admin Approval",
            top_up_status: "paid",
            top_up_payment_id: String(razorpay_payment_id),
            top_up_paid_at: nowIso,
            requested_at: nowIso,
          },
        },
        notes: updatedNotes,
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .eq("order_status", "Delivered")
      .select("*, order_items (*)")
      .maybeSingle();

    if (updErr || !updatedOrder) {
      return NextResponse.json(
        {
          success: false,
          message: "Exchange status changed while verifying payment. Please refresh your orders.",
        },
        { status: 409 }
      );
    }

    // Record top-up payment entry (idempotent against duplicate transaction_id)
    const { error: payErr } = await supabase.from("payments").insert({
      order_id: order.id,
      gateway: isSandboxPayment ? "Razorpay Sandbox (Exchange Top-Up)" : "Razorpay (Exchange Top-Up)",
      transaction_id: String(razorpay_payment_id),
      amount: expectedTopUpRupees,
      currency: "INR",
      status: "Paid",
      raw_payload: {
        purpose: "exchange_top_up",
        razorpay_order_id,
        razorpay_payment_id,
        order_number: order.order_number,
        requested_replacement: exc.requested_replacement || null,
      },
    });
    if (payErr && payErr.code !== "23505") {
      console.warn("Notice: exchange top-up payments ledger insert warning:", payErr.message);
    }

    return NextResponse.json({
      success: true,
      message: `Top-up payment of ₹${expectedTopUpRupees.toLocaleString("en-IN")} verified! Your exchange request is now pending admin approval.`,
      order: sanitizeOrderSnapshot(updatedOrder),
    });
  } catch (err: unknown) {
    console.error("Exchange verify-topup error:", err);
    return NextResponse.json(
      { success: false, message: "Error verifying exchange top-up payment." },
      { status: 500 }
    );
  }
}
