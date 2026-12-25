import { NextResponse } from "next/server";
import crypto from "crypto";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { validateCsrfOrigin } from "@/lib/csrf";
import { deductInventory } from "@/lib/inventory";
import { validateProductVariantForCheckout, type DbProductForCheckout } from "@/lib/variantValidation";
import { createShiprocketShipment, createShiprocketReversePickup } from "@/lib/shiprocketService";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { sendEmail } from "@/lib/emailService";
import { escapeHtml } from "@/lib/emailTemplates";
import { calculateExchangeAdjustment } from "@/lib/exchangePricing";
import {
  GUEST_ORDER_COOKIE_NAME,
  readCookieFromRequest,
  verifyGuestOrderAccessToken,
} from "@/lib/guestOrderAccess";
import type { Order } from "@/types/order";

export const EXCHANGE_REASONS = [
  "Size too small (Need larger size)",
  "Size too large (Need smaller size)",
  "Prefer a different colour",
  "Received wrong size or colour",
  "Damaged or defective item received",
  "Fit or drape not as expected",
] as const;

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
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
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
        { success: false, message: "Unauthorized. Please sign in to request a 7-day exchange." },
        { status: 401 }
      );
    }

    const rateKey = user?.id || (isAdmin ? getAdminActorEmail(adminAuth) : hasGuestCookieForTarget ? `guest:${id}` : "admin");
    const rateCheck = await checkDbRateLimit(`order-exchange:${rateKey}`, 5, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many exchange requests. Please wait ${rateCheck.resetSeconds} seconds.` },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, message: "Invalid JSON request body." }, { status: 400 });
    }

    const {
      reason,
      details,
      requested_replacement,
      requested_product_id,
      requested_color,
      requested_size,
      item_id,
    } = body as {
      reason?: string;
      details?: string;
      requested_replacement?: string;
      requested_product_id?: string;
      requested_color?: string;
      requested_size?: string;
      item_id?: string;
    };

    if (!reason || !reason.trim()) {
      return NextResponse.json(
        { success: false, message: "Please select a reason for your exchange request." },
        { status: 400 }
      );
    }

    const supabase = getAdminSupabaseClient();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    let orderLookup = supabase.from("orders").select("*, order_items (*)");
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

    if (order.order_status !== "Delivered") {
      return NextResponse.json(
        {
          success: false,
          message: `Exchanges are only available after delivery (current status: ${order.order_status}). There is no return/refund option.`,
        },
        { status: 400 }
      );
    }

    const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
    const priorExchangeReq =
      snap.exchange_request && typeof snap.exchange_request === "object"
        ? (snap.exchange_request as Record<string, unknown>)
        : null;
    if (
      priorExchangeReq?.status === "Approved" ||
      Boolean((order as { exchange_replacement_order_id?: string | null }).exchange_replacement_order_id)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "An online 7-day exchange has already been completed for this order. Please contact concierge support for further help.",
        },
        { status: 400 }
      );
    }

    const deliveredAtRaw =
      (typeof snap.delivered_at === "string" && snap.delivered_at) ||
      (order as { delivered_at?: string | null }).delivered_at ||
      order.updated_at ||
      order.created_at;
    const deliveryTimestamp = new Date(deliveredAtRaw).getTime();
    const daysSinceDelivery = (Date.now() - deliveryTimestamp) / (1000 * 60 * 60 * 24);
    if (daysSinceDelivery > 7) {
      return NextResponse.json(
        { success: false, message: "The 7-day exchange window for this delivered order has expired." },
        { status: 400 }
      );
    }

    const orderItems = Array.isArray(order.order_items) ? order.order_items : [];
    const targetItem =
      (item_id ? orderItems.find((i: { id?: string }) => i.id === item_id) : null) || orderItems[0] || null;

    const cleanColor = typeof requested_color === "string" ? requested_color.trim() : "";
    const cleanSize = typeof requested_size === "string" ? requested_size.trim() : "";
    const replacementLabel =
      (typeof requested_replacement === "string" && requested_replacement.trim()) ||
      [cleanColor, cleanSize].filter(Boolean).join(" · ");

    if (!replacementLabel) {
      return NextResponse.json(
        { success: false, message: "Please choose the replacement colour or size you want." },
        { status: 400 }
      );
    }

    // Validate live stock & hygiene eligibility for requested replacement product/colour/size
    const targetReplacementProductId =
      typeof requested_product_id === "string" && requested_product_id.trim()
        ? requested_product_id.trim()
        : targetItem?.product_id || null;
    let resolvedReplacementName = targetItem?.product_name || "Ordered Item";
    let resolvedReplacementUnitPrice = Number(targetItem?.unit_price || 0);
    let computedAdjustment = calculateExchangeAdjustment({
      paidUnitPrice: Number(targetItem?.unit_price || 0),
      replacementUnitPrice: resolvedReplacementUnitPrice,
      quantity: Number(targetItem?.quantity || 1),
      orderSubtotal: Number((order as { subtotal?: number }).subtotal || 0),
      orderDiscountAmount: Number((order as { discount_amount?: number }).discount_amount || 0),
      giftCardAmount: Number(
        (order as { gift_card_amount?: number }).gift_card_amount ?? snap.gift_card_amount ?? 0
      ),
    });

    if (targetReplacementProductId) {
      const { data: prod } = await supabase
        .from("products")
        .select("id, name, category, price, stock_count, publish_status, available_sizes, color_variants, specifications")
        .eq("id", targetReplacementProductId)
        .maybeSingle();

      if (!prod) {
        if (requested_product_id && typeof requested_product_id === "string" && requested_product_id.trim()) {
          return NextResponse.json(
            { success: false, message: "Requested replacement product was not found in our catalog." },
            { status: 400 }
          );
        }
      } else {
        resolvedReplacementName = prod.name || resolvedReplacementName;
        const isDamageReason = /damaged|defective|wrong/i.test(reason);
        const specs = (prod.specifications || {}) as Record<string, unknown>;
        const isPerfume = prod.category === "Perfumes";
        const isPiercedJewelry =
          prod.category === "Jewelry" &&
          (Boolean(specs.pierced_hygiene) || /earring|jhumka|stud|chandbali/i.test(String(prod.name || "")));

        if (!isDamageReason && isPerfume) {
          return NextResponse.json(
            {
              success: false,
              message: "Opened or unsealed perfumes cannot be exchanged for scent or volume preference. For transit leakage or damage, please select 'Damaged or defective item received'.",
            },
            { status: 400 }
          );
        }

        if (!isDamageReason && isPiercedJewelry) {
          return NextResponse.json(
            {
              success: false,
              message: "Pierced earrings and ear ornaments are non-exchangeable for hygiene reasons unless received damaged or incorrect.",
            },
            { status: 400 }
          );
        }

        if (cleanColor || cleanSize || requested_product_id) {
          const variantCheck = validateProductVariantForCheckout(prod as DbProductForCheckout, {
            color: cleanColor || targetItem?.color || undefined,
            size: cleanSize || targetItem?.size || undefined,
            quantity: Number(targetItem?.quantity || 1),
          });
          if (!variantCheck.valid) {
            return NextResponse.json(
              {
                success: false,
                message: variantCheck.error || "Selected replacement colour or size is currently out of stock.",
              },
              { status: 400 }
            );
          }
          const paidUnitPrice = Number(targetItem?.unit_price || 0);
          const replacementUnitPrice = Number(variantCheck.unitPrice ?? prod.price ?? paidUnitPrice);
          resolvedReplacementUnitPrice = replacementUnitPrice;
          computedAdjustment = calculateExchangeAdjustment({
            paidUnitPrice,
            replacementUnitPrice,
            quantity: Number(targetItem?.quantity || 1),
            orderSubtotal: Number((order as { subtotal?: number }).subtotal || 0),
            orderDiscountAmount: Number((order as { discount_amount?: number }).discount_amount || 0),
            giftCardAmount: Number(
              (order as { gift_card_amount?: number }).gift_card_amount ?? snap.gift_card_amount ?? 0
            ),
          });
        }
      }
    }

    const nowIso = new Date().toISOString();
    const qtyForCredit = computedAdjustment.quantity;
    const totalStoreCreditDiff = computedAdjustment.storeCreditTotal;
    const totalTopUpAmount = computedAdjustment.topUpTotal;
    const totalTopUpPaise = computedAdjustment.topUpPaise;

    // Higher-priced exchange: create a Razorpay top-up order while keeping order_status = "Delivered"
    // until /verify-topup confirms HMAC signature + captured amount.
    if (computedAdjustment.direction === "higher" && totalTopUpPaise >= 100) {
      const keyId = process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
      const keySecret = process.env.RAZORPAY_KEY_SECRET || "";
      const isNonProduction = process.env.NODE_ENV !== "production";
      const isLiveGateway = keyId.startsWith("rzp_live_");
      const isMockDemoMode =
        isNonProduction && (!keyId || keyId.includes("demo") || keyId.includes("your_key_here"));

      let razorpayOrderId = `order_exc_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
      let rzpGatewaySucceeded = false;
      let rzpHttpStatus = 0;

      if (keyId && keySecret && !isMockDemoMode) {
        try {
          const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
          const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
            method: "POST",
            headers: {
              Authorization: authHeader,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              amount: totalTopUpPaise,
              currency: "INR",
              receipt: `EXC-${order.order_number}`.slice(0, 40),
              notes: {
                purpose: "exchange_top_up",
                order_id: order.id,
                order_number: order.order_number,
                replacement_product_id: targetReplacementProductId || "",
                replacement_name: resolvedReplacementName,
              },
            }),
            signal: AbortSignal.timeout(8000),
          });
          rzpHttpStatus = rzpRes.status;
          if (rzpRes.ok) {
            const rzpData = await rzpRes.json();
            if (rzpData?.id) {
              razorpayOrderId = String(rzpData.id);
              rzpGatewaySucceeded = true;
            }
          }
        } catch (rzpErr) {
          console.warn("Exchange top-up Razorpay order error:", rzpErr);
        }
      }

      if (!rzpGatewaySucceeded && !isMockDemoMode) {
        if (rzpHttpStatus === 401) {
          return NextResponse.json(
            { success: false, message: "Razorpay authentication failed. Please contact support." },
            { status: 401 }
          );
        }
        return NextResponse.json(
          {
            success: false,
            message:
              isLiveGateway || !isNonProduction
                ? "Unable to initialize Razorpay top-up payment right now. Please try again shortly."
                : "Razorpay test keys are not configured for top-up payment.",
          },
          { status: 502 }
        );
      }

      const pendingExchangeMeta = {
        status: "Pending Top-Up Payment",
        item_id: targetItem?.id || null,
        product_id: targetItem?.product_id || null,
        product_name: targetItem?.product_name || "Ordered Item",
        requested_product_id: targetReplacementProductId,
        requested_product_name: resolvedReplacementName,
        requested_unit_price: resolvedReplacementUnitPrice,
        effective_paid_unit_price: computedAdjustment.effectivePaidUnitPrice,
        store_credit_diff: 0,
        top_up_amount: totalTopUpAmount,
        top_up_paise: totalTopUpPaise,
        top_up_status: "pending",
        top_up_razorpay_order_id: razorpayOrderId,
        top_up_sandbox_mode: isMockDemoMode,
        quantity: qtyForCredit,
        current_color: targetItem?.color || "Default",
        current_size: targetItem?.size || "Standard",
        requested_color: cleanColor || targetItem?.color || "Default",
        requested_size: cleanSize || targetItem?.size || "Standard",
        requested_replacement: replacementLabel,
        reason: reason.trim().slice(0, 200),
        details: typeof details === "string" && details.trim() ? details.trim().slice(0, 500) : null,
        requested_at: nowIso,
      };

      const { data: savedPendingOrder, error: pendingErr } = await supabase
        .from("orders")
        .update({
          shipping_address_snapshot: {
            ...snap,
            delivered_at: deliveredAtRaw,
            exchange_request: pendingExchangeMeta,
          },
          updated_at: nowIso,
        })
        .eq("id", order.id)
        .eq("order_status", "Delivered")
        .select("*, order_items (*)")
        .maybeSingle();

      if (pendingErr || !savedPendingOrder) {
        return NextResponse.json(
          { success: false, message: "Could not initialize exchange top-up request." },
          { status: 500 }
        );
      }

      const sandboxPaymentId = isMockDemoMode
        ? `pay_test_exc_${crypto.randomBytes(4).toString("hex")}`
        : undefined;
      const sandboxSignature = isMockDemoMode
        ? crypto
            .createHmac("sha256", keySecret || "avsaraa_dev_sandbox_secret")
            .update(`${razorpayOrderId}|${sandboxPaymentId}`)
            .digest("hex")
        : undefined;

      return NextResponse.json({
        success: true,
        requiresTopUp: true,
        message: `Please pay the ₹${totalTopUpAmount.toLocaleString("en-IN")} price difference to submit your exchange request.`,
        topUp: {
          amount: totalTopUpAmount,
          paise: totalTopUpPaise,
          currency: "INR",
          razorpayOrderId,
          keyId: isMockDemoMode ? "" : keyId,
          sandboxMode: isMockDemoMode,
          ...(isMockDemoMode ? { sandboxPaymentId, sandboxSignature } : {}),
        },
        order: sanitizeOrderSnapshot(savedPendingOrder),
      });
    }

    const exchangeRequestMeta = {
      status: "Pending Admin Approval",
      item_id: targetItem?.id || null,
      product_id: targetItem?.product_id || null,
      product_name: targetItem?.product_name || "Ordered Item",
      requested_product_id: targetReplacementProductId,
      requested_product_name: resolvedReplacementName,
      requested_unit_price: resolvedReplacementUnitPrice,
      effective_paid_unit_price: computedAdjustment.effectivePaidUnitPrice,
      store_credit_diff: totalStoreCreditDiff,
      top_up_amount: 0,
      top_up_status: "none",
      quantity: qtyForCredit,
      current_color: targetItem?.color || "Default",
      current_size: targetItem?.size || "Standard",
      requested_color: cleanColor || targetItem?.color || "Default",
      requested_size: cleanSize || targetItem?.size || "Standard",
      requested_replacement: replacementLabel,
      reason: reason.trim().slice(0, 200),
      details: typeof details === "string" && details.trim() ? details.trim().slice(0, 500) : null,
      requested_at: nowIso,
    };

    const exchangeNote = `\n[7-Day Exchange Requested on ${new Date().toLocaleDateString("en-IN")}] Reason: ${reason.trim()} | Replacement: ${replacementLabel}${details ? ` | Notes: ${details.trim()}` : ""}`;
    const updatedNotes = order.notes ? `${order.notes}${exchangeNote}` : exchangeNote.trim();

    const { data: updatedOrder, error: updateErr } = await supabase
      .from("orders")
      .update({
        order_status: "Exchange Requested",
        shipping_address_snapshot: {
          ...snap,
          delivered_at: deliveredAtRaw,
          exchange_request: exchangeRequestMeta,
        },
        notes: updatedNotes,
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .eq("order_status", "Delivered")
      .select(`*, order_items (*)`)
      .maybeSingle();

    if (updateErr) {
      console.error("Exchange update error:", updateErr);
      return NextResponse.json(
        { success: false, message: "Could not process exchange request at this time." },
        { status: 500 }
      );
    }

    if (!updatedOrder) {
      return NextResponse.json(
        { success: false, message: "Exchange request was already submitted or order status changed." },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      message:
        "Your 7-Day Exchange request has been submitted for admin approval. Once approved, your replacement will be processed automatically.",
      order: sanitizeOrderSnapshot(updatedOrder),
    });
  } catch (err: unknown) {
    console.error("Order exchange error:", err);
    return NextResponse.json({ success: false, message: "Error submitting exchange request." }, { status: 500 });
  }
}

/**
 * Admin-only Automated Exchange Approval / Rejection handler.
 * Approving deducts replacement variant stock, updates order_items, triggers Shiprocket
 * exchange shipment (when configured), and notifies the customer via Email & WhatsApp.
 */
export async function PATCH(
  request: Request,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { id } = await props.params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body." }, { status: 400 });
    }

    const {
      action,
      admin_notes,
      requested_color,
      requested_size,
      create_shiprocket = true,
    } = body as {
      action?: "approve" | "reject";
      admin_notes?: string;
      requested_color?: string;
      requested_size?: string;
      create_shiprocket?: boolean;
    };

    if (action !== "approve" && action !== "reject") {
      return NextResponse.json({ success: false, error: "Action must be 'approve' or 'reject'." }, { status: 400 });
    }

    const supabase = getAdminSupabaseClient();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    let lookup = supabase.from("orders").select("*, order_items (*), payments (*)");
    lookup = isUuid ? lookup.eq("id", id) : lookup.eq("order_number", id);

    const { data: order, error: fetchErr } = await lookup.maybeSingle();
    if (fetchErr || !order) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    if (order.order_status !== "Exchange Requested") {
      return NextResponse.json(
        { success: false, error: `Order is not awaiting exchange approval (status: ${order.order_status}).` },
        { status: 409 }
      );
    }

    const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
    const existingReq = (snap.exchange_request || {}) as Record<string, unknown>;
    const orderItems = Array.isArray(order.order_items) ? order.order_items : [];
    const targetItem =
      (existingReq.item_id
        ? orderItems.find((i: { id?: string }) => i.id === existingReq.item_id)
        : null) || orderItems[0];

    const nowIso = new Date().toISOString();

    if (action === "reject") {
      const rejectNote = `\n[Exchange Declined on ${new Date().toLocaleDateString("en-IN")}]${admin_notes ? ` ${admin_notes.trim()}` : ""}`;
      const { data: updatedOrder, error: rejectErr } = await supabase
        .from("orders")
        .update({
          order_status: "Delivered",
          shipping_address_snapshot: {
            ...snap,
            exchange_request: {
              ...existingReq,
              status: "Rejected",
              reviewed_at: nowIso,
              admin_notes: admin_notes?.trim() || null,
            },
          },
          notes: order.notes ? `${order.notes}${rejectNote}` : rejectNote.trim(),
          updated_at: nowIso,
        })
        .eq("id", order.id)
        .eq("order_status", "Exchange Requested")
        .select("*, order_items (*), payments (*)")
        .maybeSingle();

      if (rejectErr || !updatedOrder) {
        return NextResponse.json({ success: false, error: "Could not reject exchange request." }, { status: 409 });
      }

      await recordAdminAuditLog(supabase, {
        actorEmail: getAdminActorEmail(auth),
        action: "exchange.reject",
        entityType: "exchange",
        entityId: order.id,
        summary: `Rejected 7-day exchange for order #${order.order_number}`,
      });

      return NextResponse.json({
        success: true,
        message: "Exchange request declined and order restored to Delivered.",
        order: sanitizeOrderSnapshot(updatedOrder),
      });
    }

    // APPROVE EXCHANGE (Automated Execution)
    // Defense-in-depth: never approve a higher-priced exchange before top-up payment is confirmed.
    if (Number(existingReq.top_up_amount || 0) > 0 && existingReq.top_up_status !== "paid") {
      return NextResponse.json(
        {
          success: false,
          error: `Top-up payment of ₹${Number(existingReq.top_up_amount).toLocaleString("en-IN")} has not been paid yet. Cannot approve exchange.`,
        },
        { status: 409 }
      );
    }

    const nextColor =
      (typeof requested_color === "string" && requested_color.trim()) ||
      (typeof existingReq.requested_color === "string" && existingReq.requested_color) ||
      targetItem?.color ||
      "Default";
    const nextSize =
      (typeof requested_size === "string" && requested_size.trim()) ||
      (typeof existingReq.requested_size === "string" && existingReq.requested_size) ||
      targetItem?.size ||
      "Standard";
    const qty = Number(existingReq.quantity || targetItem?.quantity || 1);

    // 1. Atomically claim Exchange Requested -> Exchanged BEFORE mutating stock, order_items, or calling Shiprocket
    const { data: claimedOrder, error: claimErr } = await supabase
      .from("orders")
      .update({
        order_status: "Exchanged",
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .eq("order_status", "Exchange Requested")
      .select("id")
      .maybeSingle();

    if (claimErr || !claimedOrder) {
      return NextResponse.json(
        { success: false, error: "Exchange approval is already in progress or status changed concurrently." },
        { status: 409 }
      );
    }

    const replacementProductId =
      (typeof existingReq.requested_product_id === "string" && existingReq.requested_product_id.trim()) ||
      targetItem?.product_id ||
      null;
    const replacementProductName =
      (typeof existingReq.requested_product_name === "string" && existingReq.requested_product_name.trim()) ||
      targetItem?.product_name ||
      "Avsaraa Piece";

    // 2. Deduct replacement stock atomically (rolling back Exchanged claim if out of stock)
    if (replacementProductId) {
      const invRes = await deductInventory(supabase, [
        {
          product_id: replacementProductId,
          quantity: qty,
          color: nextColor,
          size: nextSize,
        },
      ]);
      if (!invRes.success) {
        await supabase
          .from("orders")
          .update({ order_status: "Exchange Requested", updated_at: new Date().toISOString() })
          .eq("id", order.id)
          .eq("order_status", "Exchanged");
        return NextResponse.json(
          {
            success: false,
            error: `Cannot approve exchange automatically: replacement variant (${nextColor} · ${nextSize}) is out of stock.`,
          },
          { status: 409 }
        );
      }
    }

    // 3. Update order_items row with new exchanged product / colour / size
    const replacementUnitPrice = Number(existingReq.requested_unit_price || targetItem?.unit_price || 0);
    if (targetItem?.id) {
      const { error: itemUpdErr } = await supabase
        .from("order_items")
        .update({
          ...(replacementProductId ? { product_id: replacementProductId } : {}),
          ...(replacementProductName ? { product_name: replacementProductName } : {}),
          ...(replacementUnitPrice > 0
            ? { unit_price: replacementUnitPrice, total_price: replacementUnitPrice * qty }
            : {}),
          color: nextColor,
          size: nextSize,
        })
        .eq("id", targetItem.id);
      if (itemUpdErr) {
        console.error("Exchange order_items update error:", itemUpdErr.message);
      }
    }

    // 3b. Issue automatic AVSARAA Store Credit gift card if replacement costs less than original paid price (idempotent)
    const storeCreditDiff = Number(existingReq.store_credit_diff || 0);
    let issuedCreditCode: string | null =
      typeof existingReq.store_credit_code === "string" && existingReq.store_credit_code
        ? existingReq.store_credit_code
        : null;
    if (storeCreditDiff > 0 && !issuedCreditCode) {
      const code = `AVS-EXC-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const { error: gcErr } = await supabase.from("gift_cards").insert({
        code,
        initial_balance: storeCreditDiff,
        balance: storeCreditDiff,
        recipient_email: typeof snap.email === "string" ? snap.email : null,
        recipient_name: typeof snap.recipient_name === "string" ? snap.recipient_name : null,
        issued_for_order_id: order.id,
        is_active: true,
        notes: `Exchange price difference store credit for order #${order.order_number}`,
      });
      if (!gcErr) {
        issuedCreditCode = code;
      }
    }

    // 4. Trigger both forward replacement shipment AND reverse pickup return via Shiprocket when configured
    let shiprocketResult: Awaited<ReturnType<typeof createShiprocketShipment>> | null = null;
    let reversePickupResult: Awaited<ReturnType<typeof createShiprocketReversePickup>> | null = null;
    if (create_shiprocket) {
      const [forwardRes, reverseRes] = await Promise.all([
        createShiprocketShipment(order as Order, {
          isExchange: true,
          overrideItems: targetItem
            ? [
                {
                  name: `${replacementProductName} (${nextColor} · ${nextSize}) [Exchange]`,
                  sku: `${replacementProductId || "AVS"}-EXC`,
                  units: qty,
                  price: replacementUnitPrice || Number(targetItem.unit_price || 0),
                },
              ]
            : undefined,
        }),
        createShiprocketReversePickup(order as Order, {
          itemName: `${targetItem?.product_name || "Avsaraa Piece"} (${targetItem?.color || "Default"} · ${targetItem?.size || "Standard"}) [Reverse Pickup]`,
          sku: `${targetItem?.product_id || "AVS"}-RET`,
          units: qty,
          price: Number(targetItem?.unit_price || order.total_amount || 1000),
        }),
      ]);
      shiprocketResult = forwardRes;
      reversePickupResult = reverseRes;
    }

    const topUpPaidText =
      existingReq.top_up_status === "paid" && Number(existingReq.top_up_amount || 0) > 0
        ? ` | Top-Up Paid: ₹${Number(existingReq.top_up_amount)} (${String(existingReq.top_up_payment_id || "")})`
        : "";
    const approveNote = `\n[Exchange Approved on ${new Date().toLocaleDateString("en-IN")}] Replacement: ${replacementProductName} (${nextColor} · ${nextSize})${topUpPaidText}${issuedCreditCode ? ` | Store Credit Issued: ${issuedCreditCode} (₹${storeCreditDiff})` : ""}${shiprocketResult?.awbCode ? ` | AWB: ${shiprocketResult.awbCode}` : ""}${reversePickupResult?.awbCode ? ` | Reverse Pickup AWB: ${reversePickupResult.awbCode}` : ""}${admin_notes ? ` | ${admin_notes.trim()}` : ""}`;

    const { data: updatedOrder, error: approveErr } = await supabase
      .from("orders")
      .update({
        courier_partner: shiprocketResult?.courierName || order.courier_partner,
        tracking_number: shiprocketResult?.awbCode || order.tracking_number,
        shipping_address_snapshot: {
          ...snap,
          exchange_request: {
            ...existingReq,
            status: "Approved",
            approved_product_id: replacementProductId,
            approved_product_name: replacementProductName,
            approved_color: nextColor,
            approved_size: nextSize,
            approved_at: nowIso,
            store_credit_code: issuedCreditCode,
            store_credit_amount: issuedCreditCode ? storeCreditDiff : 0,
            admin_notes: admin_notes?.trim() || null,
            shiprocket_order_id: shiprocketResult?.shiprocketOrderId || null,
            shiprocket_shipment_id: shiprocketResult?.shipmentId || null,
            shiprocket_awb: shiprocketResult?.awbCode || null,
            shiprocket_label_url: shiprocketResult?.labelUrl || null,
            reverse_pickup_order_id: reversePickupResult?.returnOrderId || null,
            reverse_pickup_shipment_id: reversePickupResult?.shipmentId || null,
            reverse_pickup_awb: reversePickupResult?.awbCode || null,
          },
        },
        notes: order.notes ? `${order.notes}${approveNote}` : approveNote.trim(),
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .select("*, order_items (*), payments (*)")
      .maybeSingle();

    if (approveErr || !updatedOrder) {
      return NextResponse.json({ success: false, error: "Could not finalize exchange metadata." }, { status: 500 });
    }

    // 4. Notify customer via Email & WhatsApp
    const customerEmail = typeof snap.email === "string" ? snap.email.trim() : "";
    const customerPhone = typeof snap.phone_number === "string" ? snap.phone_number.trim() : "";
    const customerName = typeof snap.recipient_name === "string" ? snap.recipient_name.trim() : "Patron";

    if (customerEmail && customerEmail.includes("@")) {
      const safeOrder = escapeHtml(order.order_number);
      const safeRepl = escapeHtml(`${nextColor} · ${nextSize}`);
      const safeName = escapeHtml(customerName);
      sendEmail({
        to: customerEmail,
        subject: `Exchange Approved: #${order.order_number} · AVSARAA`,
        html: `<div style="font-family:Georgia,serif;color:#261B13;max-width:600px;margin:0 auto;padding:24px;background:#FAF7F2;border:1px solid #E8DED3;border-radius:12px;">
          <h2 style="margin:0 0 12px;">7-Day Exchange Approved</h2>
          <p>Namaste ${safeName},</p>
          <p>Your exchange request for order <strong>#${safeOrder}</strong> has been approved and processed automatically.</p>
          <p><strong>Replacement Selected:</strong> ${safeRepl}</p>
          ${issuedCreditCode ? `<p><strong>Store Credit Issued:</strong> Code <code>${escapeHtml(issuedCreditCode)}</code> worth ₹${storeCreditDiff.toLocaleString("en-IN")} (usable at checkout)</p>` : ""}
          ${shiprocketResult?.awbCode ? `<p><strong>Tracking Number:</strong> ${escapeHtml(shiprocketResult.awbCode)} (${escapeHtml(shiprocketResult.courierName || "Express Courier")})</p>` : "<p>Our courier partner will arrange doorstep pickup and dispatch your replacement shortly.</p>"}
          <p style="margin-top:20px;font-size:12px;color:#866951;">AVSARAA · Exchanges Only Policy</p>
        </div>`,
      }).catch(() => {});
    }

    if (customerPhone) {
      sendWhatsAppOrderUpdate({
        to: customerPhone,
        orderNumber: order.order_number,
        statusLabel: "Exchange Approved",
        messageText: `Namaste ${customerName}! Your 7-day exchange for Avsaraa order #${order.order_number} (${nextColor} · ${nextSize}) is approved${shiprocketResult?.awbCode ? ` with tracking ${shiprocketResult.awbCode}` : ""}. Pickup & replacement dispatch are underway.`,
      }).catch(() => {});
    }

    await recordAdminAuditLog(supabase, {
      actorEmail: getAdminActorEmail(auth),
      action: "exchange.approve",
      entityType: "exchange",
      entityId: order.id,
      summary: `Approved 7-day exchange for #${order.order_number} -> ${nextColor} · ${nextSize}`,
      metadata: {
        forwardAwb: shiprocketResult?.awbCode || null,
        reversePickupAwb: reversePickupResult?.awbCode || null,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Exchange approved (${nextColor} · ${nextSize})${shiprocketResult?.awbCode ? ` & Shiprocket AWB ${shiprocketResult.awbCode} generated` : ""}${reversePickupResult?.awbCode ? ` · Reverse pickup AWB ${reversePickupResult.awbCode}` : ""}.`,
      shiprocket: shiprocketResult,
      reversePickup: reversePickupResult,
      order: sanitizeOrderSnapshot(updatedOrder),
    });
  } catch (err: unknown) {
    console.error("Admin exchange PATCH error:", err);
    return NextResponse.json({ success: false, error: "Failed to process exchange approval." }, { status: 500 });
  }
}
