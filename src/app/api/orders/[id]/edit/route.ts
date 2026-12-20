import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { validateCsrfOrigin } from "@/lib/csrf";
import { isValidIndianPincode } from "@/lib/financials";
import { normalizePhoneNumber } from "@/lib/phoneUtils";
import { verifyContactProofToken, isContactProofTokenConsumed, consumeContactProofTokens } from "@/lib/contactVerification";
import { cancelShiprocketForOrder, syncConfirmedOrderToShiprocket } from "@/lib/shiprocketService";
import {
  GUEST_ORDER_COOKIE_NAME,
  readCookieFromRequest,
  verifyGuestOrderAccessToken,
} from "@/lib/guestOrderAccess";

export async function PATCH(
  request: Request,
  props: { params: Promise<{ id: string }> }
) {
  try {
    // CSRF protection for state-changing order editing
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const { id } = await props.params;
    if (!id) {
      return NextResponse.json({ success: false, message: "Order ID required." }, { status: 400 });
    }

    const adminAuth = await authenticateAdminRequest();
    const isAdmin = Boolean(adminAuth.authorized);

    const serverClient = await createSupabaseServerClient();
    const { data: { user } } = await serverClient.auth.getUser();
    const guestCookieIds = verifyGuestOrderAccessToken(
      readCookieFromRequest(request, GUEST_ORDER_COOKIE_NAME)
    );
    const hasGuestCookieForTarget = guestCookieIds.includes(id);

    if (!user && !isAdmin && !hasGuestCookieForTarget) {
      return NextResponse.json({ success: false, message: "Sign in to edit an order." }, { status: 401 });
    }

    const rateKey = user?.id || (isAdmin ? getAdminActorEmail(adminAuth) : hasGuestCookieForTarget ? `guest:${id}` : "admin");
    const rateCheck = await checkDbRateLimit(`order-edit:${rateKey}`, 10, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many requests. Retry in ${rateCheck.resetSeconds}s.` },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, message: "Invalid JSON request body." }, { status: 400 });
    }
    const { reason, shipping_address_snapshot, notes } = body;

    const adminClient = getAdminSupabaseClient();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    let orderLookup = adminClient.from("orders").select("*");
    if (isUuid) orderLookup = orderLookup.eq("id", id);
    else orderLookup = orderLookup.eq("order_number", id);

    const { data: order, error: fetchErr } = await orderLookup.maybeSingle();
    const isGuestSessionOwner = Boolean(
      order &&
        (guestCookieIds.includes(order.id) || guestCookieIds.includes(order.order_number))
    );
    if (fetchErr || !order || (!isAdmin && order.user_id !== user?.id && !isGuestSessionOwner)) {
      return NextResponse.json({ success: false, message: "Order not found." }, { status: 404 });
    }

    const nonEditable = ["Dispatched", "Out for Delivery", "Delivered", "Cancelled", "Exchange Requested", "Exchanged"];
    if (nonEditable.includes(order.order_status)) {
      return NextResponse.json(
        { success: false, message: `Cannot edit an order with status ${order.order_status}.` },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const updateFields: Record<string, unknown> = { updated_at: nowIso };
    let staleShiprocketToReplace: { shiprocketOrderId: string | number } | null = null;
    if (shipping_address_snapshot) {
      const existingSnapRaw =
        order.shipping_address_snapshot && typeof order.shipping_address_snapshot === "object"
          ? (order.shipping_address_snapshot as Record<string, unknown>)
          : {};
      if (!isAdmin && existingSnapRaw.shiprocket_awb) {
        return NextResponse.json(
          {
            success: false,
            message: "Shipment AWB has already been assigned to the courier. Please contact concierge support to redirect delivery.",
          },
          { status: 400 }
        );
      }
      if (existingSnapRaw.shiprocket_order_id && !existingSnapRaw.shiprocket_awb) {
        staleShiprocketToReplace = {
          shiprocketOrderId: existingSnapRaw.shiprocket_order_id as string | number,
        };
      }
      const postalCode = shipping_address_snapshot.postal_code;
      if (!postalCode || !isValidIndianPincode(postalCode)) {
        return NextResponse.json(
          {
            success: false,
            message: `Invalid postal code: Pin code "${postalCode || "empty"}" must be a valid 6-digit Indian PIN code.`,
          },
          { status: 400 }
        );
      }
      if (
        !shipping_address_snapshot.recipient_name ||
        !shipping_address_snapshot.phone_number ||
        !shipping_address_snapshot.address_line1 ||
        !shipping_address_snapshot.city
      ) {
        return NextResponse.json(
          { success: false, message: "A complete delivery address is required." },
          { status: 400 }
        );
      }
      const existingSnap =
        order.shipping_address_snapshot && typeof order.shipping_address_snapshot === "object"
          ? (order.shipping_address_snapshot as Record<string, unknown>)
          : {};

      const nextPhoneRaw = String(shipping_address_snapshot.phone_number).trim();
      const normalizedNextPhone = normalizePhoneNumber(nextPhoneRaw);
      if (!normalizedNextPhone.isValid) {
        return NextResponse.json(
          { success: false, message: normalizedNextPhone.error || "Invalid phone number." },
          { status: 400 }
        );
      }

      const prevPhoneDigits = String(existingSnap.phone_number || "").replace(/\D/g, "").slice(-10);
      const nextPhoneDigits = normalizedNextPhone.normalized.replace(/\D/g, "").slice(-10);
      if (!isAdmin && prevPhoneDigits && nextPhoneDigits !== prevPhoneDigits) {
        const phoneToken =
          typeof body.phone_token === "string"
            ? body.phone_token
            : typeof body.verification_tokens?.phone_token === "string"
            ? body.verification_tokens.phone_token
            : "";
        const phoneCheck = phoneToken
          ? verifyContactProofToken(phoneToken, normalizedNextPhone.normalized, "order_phone")
          : { valid: false };
        if (!phoneCheck.valid) {
          return NextResponse.json(
            {
              success: false,
              code: "PHONE_VERIFICATION_REQUIRED",
              message: "Changing the delivery phone number requires WhatsApp OTP verification for the new number.",
            },
            { status: 400 }
          );
        }
        const alreadyConsumed = await isContactProofTokenConsumed(phoneToken);
        if (alreadyConsumed) {
          return NextResponse.json(
            {
              success: false,
              code: "TOKEN_ALREADY_USED",
              message: "This WhatsApp verification code has already been used. Please verify again.",
            },
            { status: 400 }
          );
        }
        const consumeRes = await consumeContactProofTokens({ phone_token: phoneToken });
        if (!consumeRes.success && consumeRes.duplicate) {
          return NextResponse.json(
            {
              success: false,
              code: "TOKEN_ALREADY_USED",
              message: "This WhatsApp verification code has already been used. Please verify again.",
            },
            { status: 400 }
          );
        }
      }
      updateFields.shipping_address_snapshot = {
        ...existingSnap,
        recipient_name: String(shipping_address_snapshot.recipient_name).trim().slice(0, 120),
        phone_number: String(shipping_address_snapshot.phone_number).trim().slice(0, 30),
        address_line1: String(shipping_address_snapshot.address_line1).trim().slice(0, 250),
        address_line2: shipping_address_snapshot.address_line2
          ? String(shipping_address_snapshot.address_line2).trim().slice(0, 250)
          : null,
        landmark: shipping_address_snapshot.landmark
          ? String(shipping_address_snapshot.landmark).trim().slice(0, 150)
          : null,
        city: String(shipping_address_snapshot.city).trim().slice(0, 100),
        state: shipping_address_snapshot.state
          ? String(shipping_address_snapshot.state).trim().slice(0, 100)
          : existingSnap.state || null,
        postal_code: String(postalCode).trim().slice(0, 12),
        country: shipping_address_snapshot.country
          ? String(shipping_address_snapshot.country).trim().slice(0, 60)
          : existingSnap.country || "India",
        address_type: shipping_address_snapshot.address_type
          ? String(shipping_address_snapshot.address_type).trim().slice(0, 40)
          : existingSnap.address_type || "Home",
        ...(staleShiprocketToReplace
          ? { shiprocket_order_id: null, shiprocket_shipment_id: null }
          : {}),
      };
    }
    if (notes !== undefined) {
      updateFields.notes = typeof notes === "string" ? notes.trim().slice(0, 1000) : null;
    }

    const stripTokens = (snap: unknown) => {
      if (!snap || typeof snap !== "object") return snap;
      const cloned = { ...(snap as Record<string, unknown>) };
      delete cloned.verification_tokens;
      return cloned;
    };

    const derivedEditType = shipping_address_snapshot ? "address_change" : "note_change";
    const safeBeforeSnapshot: Record<string, unknown> = {};
    const safeAfterSnapshot: Record<string, unknown> = {};
    if (shipping_address_snapshot) {
      safeBeforeSnapshot.shipping_address_snapshot = stripTokens(order.shipping_address_snapshot);
      safeAfterSnapshot.shipping_address_snapshot = stripTokens(updateFields.shipping_address_snapshot);
    }
    if (notes !== undefined) {
      safeBeforeSnapshot.notes = order.notes ?? null;
      safeAfterSnapshot.notes = updateFields.notes;
    }

    const existingHistory = Array.isArray((order as { edit_history?: unknown[] }).edit_history)
      ? ((order as { edit_history?: unknown[] }).edit_history as unknown[])
      : [];
    updateFields.edit_history = [
      ...existingHistory,
      {
        edited_by: user?.id || getAdminActorEmail(adminAuth),
        edit_type: derivedEditType,
        before_snapshot: safeBeforeSnapshot,
        after_snapshot: safeAfterSnapshot,
        reason: typeof reason === "string" ? reason.trim().slice(0, 500) : null,
        created_at: nowIso,
      },
    ];

    const { data: updatedOrder, error: updateErr } = await adminClient
      .from("orders")
      .update(updateFields)
      .eq("id", order.id)
      .eq("order_status", order.order_status)
      .select()
      .maybeSingle();

    if (updateErr) throw updateErr;

    if (!updatedOrder) {
      return NextResponse.json(
        { success: false, message: "Order status changed while saving. Please refresh and try again." },
        { status: 409 }
      );
    }

    if (staleShiprocketToReplace) {
      await cancelShiprocketForOrder({
        shiprocketOrderId: staleShiprocketToReplace.shiprocketOrderId,
      }).catch(() => {});
      if (["Confirmed", "Processing"].includes(updatedOrder.order_status)) {
        syncConfirmedOrderToShiprocket(adminClient, updatedOrder.id).catch(() => {});
      }
    }

    const sanitizedOrder = (() => {
      if (
        updatedOrder.shipping_address_snapshot &&
        typeof updatedOrder.shipping_address_snapshot === "object"
      ) {
        const cleaned = { ...(updatedOrder.shipping_address_snapshot as Record<string, unknown>) };
        delete cleaned.verification_tokens;
        return { ...updatedOrder, shipping_address_snapshot: cleaned };
      }
      return updatedOrder;
    })();

    return NextResponse.json({
      success: true,
      message: "Order updated successfully.",
      order: sanitizedOrder,
    });
  } catch (err: unknown) {
    console.error("Order edit exception:", err);
    return NextResponse.json({ success: false, message: "Unable to update order right now." }, { status: 500 });
  }
}
