import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { validateCsrfOrigin } from "@/lib/csrf";
import { dispatchBackInStockAlerts } from "@/lib/backInStockNotifier";
import { shouldRestoreInventoryOnCancel } from "@/lib/orderLifecycle";
import { restoreInventory } from "@/lib/inventory";
import { creditRewardPoints, restoreGiftCardBalance } from "@/lib/rewardsAndGiftCards";
import { decrementCouponUsage } from "@/lib/couponManager";
import { cancelShiprocketForOrder } from "@/lib/shiprocketService";
import {
  GUEST_ORDER_COOKIE_NAME,
  readCookieFromRequest,
  verifyGuestOrderAccessToken,
} from "@/lib/guestOrderAccess";

export async function POST(
  request: Request,
  props: { params: Promise<{ id: string }> }
) {
  try {
    // CSRF protection for state-changing order cancellation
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
      return NextResponse.json({ success: false, message: "Sign in to cancel an order." }, { status: 401 });
    }

    const rateKey = user?.id || adminAuth.user?.email || (hasGuestCookieForTarget ? `guest:${id}` : "admin");
    const rateCheck = await checkDbRateLimit(`order-cancel:${rateKey}`, 5, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many requests. Retry in ${rateCheck.resetSeconds}s.` },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { reason } = body;

    const adminClient = getAdminSupabaseClient();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    let orderLookup = adminClient.from("orders").select("*, order_items (*)");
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

    const nonCancellable = isAdmin
      ? ["Delivered", "Cancelled", "Exchange Requested", "Exchanged"]
      : ["Dispatched", "Out for Delivery", "Delivered", "Cancelled", "Exchange Requested", "Exchanged"];
    if (nonCancellable.includes(order.order_status)) {
      return NextResponse.json(
        { success: false, message: `Cannot cancel an order with status ${order.order_status}.` },
        { status: 400 }
      );
    }

    if (!isAdmin && order.payment_status === "Paid") {
      return NextResponse.json(
        {
          success: false,
          message:
            "Prepaid orders cannot be cancelled for a refund (Exchanges only, no refunds). Please contact support for an exchange or store credit.",
        },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const policyTag = order.payment_status === "Paid" ? " [Store Credit / Exchange Only — No Refunds]" : "";
    const cancelNote = `\n[Cancelled on ${new Date().toLocaleDateString("en-IN")}]${policyTag} Reason: ${reason || "Customer requested cancellation"}`;
    const nextPaymentStatus = order.payment_status;
    const existingHistory = Array.isArray((order as { edit_history?: unknown[] }).edit_history)
      ? ((order as { edit_history?: unknown[] }).edit_history as unknown[])
      : [];
    const editEntry = {
      edited_by: user?.id || adminAuth.user?.email || "super-admin",
      edit_type: "cancel",
      before_snapshot: { order_status: order.order_status, payment_status: order.payment_status },
      after_snapshot: { order_status: "Cancelled", payment_status: nextPaymentStatus },
      reason: reason || "Customer requested cancellation",
      created_at: nowIso,
    };

    // Atomic conditional transition prevents concurrent double cancellation / duplicate stock restoration
    const { data: updatedOrder, error: updateErr } = await adminClient
      .from("orders")
      .update({
        order_status: "Cancelled",
        payment_status: nextPaymentStatus,
        notes: order.notes ? `${order.notes}${cancelNote}` : cancelNote.trim(),
        edit_history: [...existingHistory, editEntry],
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .eq("order_status", order.order_status)
      .neq("order_status", "Cancelled")
      .select()
      .maybeSingle();

    if (updateErr) throw updateErr;

    if (!updatedOrder) {
      return NextResponse.json(
        { success: false, message: "Order was already cancelled." },
        { status: 409 }
      );
    }

    const stockWasDeducted = shouldRestoreInventoryOnCancel(order);

    // Restore inventory stock, variant quantities, coupon usage, reward points & gift card balance
    if (stockWasDeducted) {
      try {
        const { data: items } = await adminClient
          .from("order_items")
          .select("product_id, quantity, color, size")
          .eq("order_id", order.id);
        if (items && items.length > 0) {
          await restoreInventory(adminClient, items);
          const restoredIds = new Set(items.map((i) => i.product_id).filter(Boolean) as string[]);
          for (const prodId of restoredIds) {
            const { data: restoredProduct } = await adminClient
              .from("products")
              .select("*")
              .eq("id", prodId)
              .maybeSingle();
            if (restoredProduct) {
              await dispatchBackInStockAlerts(adminClient, restoredProduct);
            }
          }
        }
      } catch {}
    }

    // Restore redeemed coupon, reward points, and gift card credit once
    try {
      const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
      if (order.coupon_code) {
        await decrementCouponUsage(adminClient, order.coupon_code);
      }
      const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
      const ptsUsed = Math.floor(Number((order as { reward_points_used?: number }).reward_points_used ?? snap.reward_points_used ?? 0));
      if (ptsUsed > 0 && order.user_id && order.user_id !== GUEST_SYSTEM_USER_ID) {
        await creditRewardPoints(adminClient, order.user_id, ptsUsed);
      }
      const gcCode = String((order as { gift_card_code?: string }).gift_card_code ?? snap.gift_card_code ?? "").trim();
      const gcAmount = Number((order as { gift_card_amount?: number }).gift_card_amount ?? snap.gift_card_amount ?? 0);
      if (gcCode && gcAmount > 0) {
        await restoreGiftCardBalance(adminClient, gcCode, gcAmount);
      }
      await cancelShiprocketForOrder({
        shiprocketOrderId: (snap.shiprocket_order_id as string | number | undefined) || null,
        awbCode: (snap.shiprocket_awb as string | undefined) || order.tracking_number || null,
      }).catch(() => {});
    } catch {}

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
      message: stockWasDeducted
        ? "Order cancelled successfully. Inventory has been restored."
        : "Order cancelled successfully.",
      order: sanitizedOrder,
    });
  } catch (err: unknown) {
    console.error("Order cancel error:", err);
    return NextResponse.json({ success: false, message: "Unable to cancel order right now." }, { status: 500 });
  }
}
