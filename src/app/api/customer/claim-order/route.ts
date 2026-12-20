import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import {
  GUEST_ORDER_COOKIE_NAME,
  readCookieFromRequest,
  verifyGuestOrderAccessToken,
} from "@/lib/guestOrderAccess";
import { awardOrderRewardPointsOnce, escapeIlikePattern } from "@/lib/rewardsAndGiftCards";

const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";

export async function POST(request: Request) {
  try {
    // CSRF protection for state-changing order claim
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Authentication required to claim an order" },
        { status: 401 }
      );
    }

    const rateCheck = await checkDbRateLimit(`claim-order:${user.id}`, 10, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many attempts. Please retry in ${rateCheck.resetSeconds} seconds.` },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { orderId, orderNumber, autoClaim } = (body && typeof body === "object" ? body : {}) as {
      orderId?: string;
      orderNumber?: string;
      autoClaim?: boolean;
    };

    const adminClient = getAdminSupabaseClient();

    // Resolve verified email and verified phone of authenticated customer
    const rawUserEmail = (user.email || "").toLowerCase().trim();
    const isGoogleOAuth = user.app_metadata?.provider === "google";
    const isVerifiedEmail =
      Boolean(rawUserEmail) &&
      Boolean(user.email_confirmed_at || isGoogleOAuth) &&
      !rawUserEmail.endsWith("@phone.avsaraa.in");
    const userEmail = isVerifiedEmail ? rawUserEmail : "";

    let userPhoneDigits = "";
    if (user.phone && user.phone_confirmed_at) {
      userPhoneDigits = user.phone.replace(/\D/g, "").slice(-10);
    } else {
      const { data: prof } = await adminClient
        .from("profiles")
        .select("phone_number, phone_verified, email")
        .eq("id", user.id)
        .maybeSingle();
      if (prof?.phone_verified && prof.phone_number) {
        userPhoneDigits = String(prof.phone_number).replace(/\D/g, "").slice(-10);
      }
    }

    // Mode 1: Safe Auto-Claim all guest orders matching verified email or verified phone
    if (autoClaim && !orderId && !orderNumber) {
      if (!userEmail && userPhoneDigits.length !== 10) {
        return NextResponse.json({
          success: true,
          claimedCount: 0,
          claimedOrderIds: [],
        });
      }

      const candidateMap = new Map<string, Record<string, unknown>>();
      const guestScopeFilter = `user_id.is.null,user_id.eq.${GUEST_SYSTEM_USER_ID}`;

      if (userEmail) {
        const { data: emailGuestOrders } = await adminClient
          .from("orders")
          .select("id, user_id, order_number, total_amount, payment_status, shipping_address_snapshot")
          .or(guestScopeFilter)
          .ilike("shipping_address_snapshot->>email", escapeIlikePattern(userEmail))
          .limit(50);

        for (const row of emailGuestOrders || []) {
          candidateMap.set(String(row.id), row as Record<string, unknown>);
        }
      }

      if (userPhoneDigits.length === 10) {
        const tail4 = userPhoneDigits.slice(-4);
        const { data: phoneGuestOrders } = await adminClient
          .from("orders")
          .select("id, user_id, order_number, total_amount, payment_status, shipping_address_snapshot")
          .or(guestScopeFilter)
          .ilike("shipping_address_snapshot->>phone_number", `%${tail4}%`)
          .limit(50);

        for (const row of phoneGuestOrders || []) {
          candidateMap.set(String(row.id), row as Record<string, unknown>);
        }
      }

      const claimedOrderIds: string[] = [];
      const nowIso = new Date().toISOString();

      for (const candidate of candidateMap.values()) {
        const snap = (candidate.shipping_address_snapshot || {}) as Record<string, unknown>;
        const snapEmail = snap.email ? String(snap.email).toLowerCase().trim() : "";
        const snapPhone = snap.phone_number ? String(snap.phone_number).replace(/\D/g, "").slice(-10) : "";

        const emailMatches = Boolean(userEmail && snapEmail && snapEmail === userEmail);
        const phoneMatches = Boolean(userPhoneDigits.length === 10 && snapPhone.length === 10 && snapPhone === userPhoneDigits);
        if (!emailMatches && !phoneMatches) continue;

        const { data: claimed } = await adminClient
          .from("orders")
          .update({
            user_id: user.id,
            updated_at: nowIso,
          })
          .eq("id", String(candidate.id))
          .or(guestScopeFilter)
          .select("id, user_id, total_amount, payment_status, shipping_address_snapshot")
          .maybeSingle();

        if (claimed) {
          claimedOrderIds.push(String(claimed.id));
          if (claimed.payment_status === "Paid") {
            await awardOrderRewardPointsOnce(adminClient, claimed).catch(() => {});
          }
        }
      }

      return NextResponse.json({
        success: true,
        claimedCount: claimedOrderIds.length,
        claimedOrderIds,
      });
    }

    if (!orderId && !orderNumber) {
      return NextResponse.json(
        { success: false, error: "Order ID or Order Number required" },
        { status: 400 }
      );
    }

    const target = String(orderId || orderNumber || "").trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target);

    // Query order
    let query = adminClient.from("orders").select("*");
    if (isUuid) {
      query = query.eq("id", target);
    } else {
      query = query.ilike("order_number", escapeIlikePattern(target));
    }

    const { data: order, error } = await query.maybeSingle();

    if (error || !order) {
      return NextResponse.json(
        { success: false, error: "Order not found" },
        { status: 404 }
      );
    }

    // Security Check: Strict exact ownership match against verified user credentials
    // or signed HttpOnly browser guest-checkout cookie from the same device
    const addressEmail = order.shipping_address_snapshot?.email
      ? String(order.shipping_address_snapshot.email).toLowerCase().trim()
      : null;

    const addressPhone = order.shipping_address_snapshot?.phone_number
      ? String(order.shipping_address_snapshot.phone_number).replace(/\D/g, "").slice(-10)
      : "";

    const emailMatches = Boolean(addressEmail && userEmail && addressEmail === userEmail);
    const phoneMatches = Boolean(userPhoneDigits.length === 10 && addressPhone.length === 10 && userPhoneDigits === addressPhone);

    const guestCookieIds = verifyGuestOrderAccessToken(
      readCookieFromRequest(request, GUEST_ORDER_COOKIE_NAME)
    );
    const hasSignedGuestSession =
      guestCookieIds.includes(order.id) || guestCookieIds.includes(order.order_number);

    const sanitizeOrderSnapshot = (rawOrder: typeof order) => {
      if (!rawOrder?.shipping_address_snapshot || typeof rawOrder.shipping_address_snapshot !== "object") {
        return rawOrder;
      }
      const cleanedSnap = { ...(rawOrder.shipping_address_snapshot as Record<string, unknown>) };
      delete cleanedSnap.verification_tokens;
      return { ...rawOrder, shipping_address_snapshot: cleanedSnap };
    };

    // If order is already owned by this user
    if (order.user_id === user.id) {
      return NextResponse.json({
        success: true,
        message: "Order is already linked to your account.",
        order: sanitizeOrderSnapshot(order),
      });
    }

    const isGuestOrder = !order.user_id || order.user_id === GUEST_SYSTEM_USER_ID;

    // Prevent taking over an order that is already assigned to another user (uniform 404 prevents order ID oracle)
    if (order.user_id && !isGuestOrder && order.user_id !== user.id) {
      return NextResponse.json(
        {
          success: false,
          error: "Order not found or does not match your account.",
        },
        { status: 404 }
      );
    }

    if (!emailMatches && !phoneMatches && !hasSignedGuestSession) {
      return NextResponse.json(
        {
          success: false,
          error: "Claim verification failed: Your verified account email or phone number does not match this order.",
        },
        { status: 403 }
      );
    }

    // Transfer ownership atomically to prevent concurrent claim races
    const guestScopeFilter = `user_id.is.null,user_id.eq.${GUEST_SYSTEM_USER_ID}`;
    const { data: updatedOrder, error: updateError } = await adminClient
      .from("orders")
      .update({
        user_id: user.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      .or(guestScopeFilter)
      .select()
      .maybeSingle();

    if (updateError) {
      console.error("Customer claim-order update error:", updateError);
      return NextResponse.json(
        { success: false, error: "Failed to link order to account." },
        { status: 500 }
      );
    }

    if (!updatedOrder) {
      return NextResponse.json(
        { success: false, error: "Order has already been claimed or is unavailable." },
        { status: 409 }
      );
    }

    if (updatedOrder.payment_status === "Paid") {
      await awardOrderRewardPointsOnce(adminClient, updatedOrder).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      message: "Order successfully claimed and linked to your account.",
      order: sanitizeOrderSnapshot(updatedOrder),
    });
  } catch (err: unknown) {
    console.error("Customer claim-order error:", err);
    return NextResponse.json({ success: false, error: "Failed to claim order." }, { status: 500 });
  }
}
