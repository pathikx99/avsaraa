import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { getClientIp } from "@/lib/requestIp";
import {
  GUEST_ORDER_COOKIE_NAME,
  readCookieFromRequest,
  verifyGuestOrderAccessToken,
} from "@/lib/guestOrderAccess";
import { releasePendingOrder } from "@/lib/pendingOrderRelease";

const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";

/**
 * Releases an unpaid Pending Razorpay order when the customer dismisses or fails checkout
 * so reserved stock, coupons, reward points, gift cards, and OTP tokens are restored immediately.
 */
export async function POST(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const ip = getClientIp(request.headers);
    const rateCheck = await checkDbRateLimit(`razorpay-abandon:${ip}`, 20, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: "Too many requests." }, { status: 429 });
    }

    const body = await request.json().catch(() => null);
    const orderId = typeof body?.order_id === "string" ? body.order_id.trim() : "";
    const razorpayOrderId = typeof body?.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
    const reason =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 200)
        : "Customer cancelled or dismissed payment window";

    if (!orderId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
      return NextResponse.json({ success: false, error: "A valid Order ID is required." }, { status: 400 });
    }

    const serverClient = await createSupabaseServerClient();
    const {
      data: { user },
    } = await serverClient.auth.getUser();

    const guestCookieIds = verifyGuestOrderAccessToken(
      readCookieFromRequest(request, GUEST_ORDER_COOKIE_NAME)
    );

    const adminClient = getAdminSupabaseClient();
    const { data: order } = await adminClient
      .from("orders")
      .select("id, user_id, order_number, order_status, payment_status, shipping_address_snapshot")
      .eq("id", orderId)
      .maybeSingle();

    if (!order) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
    const isGuestOrder = !order.user_id || order.user_id === GUEST_SYSTEM_USER_ID;
    const isOwner = Boolean(user && user.id === order.user_id);
    const hasGuestCookie =
      isGuestOrder && (guestCookieIds.includes(order.id) || guestCookieIds.includes(order.order_number));
    const matchesBoundRzpOrder = Boolean(
      razorpayOrderId && snap.razorpay_order_id && String(snap.razorpay_order_id) === razorpayOrderId
    );

    if (!isOwner && !hasGuestCookie && !(isGuestOrder && matchesBoundRzpOrder)) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });
    }

    const result = await releasePendingOrder(adminClient, order.id, reason);
    return NextResponse.json({
      success: true,
      released: result.released,
    });
  } catch (err) {
    console.error("Razorpay abandon error:", err);
    return NextResponse.json({ success: false, error: "Unable to release pending order." }, { status: 500 });
  }
}
