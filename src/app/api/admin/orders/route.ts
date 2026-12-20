import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { OrderStatus } from "@/types/order";
import { validateCsrfOrigin } from "@/lib/csrf";
import { canFulfillOrder, filterRestorableOrderItems, shouldRestoreInventoryOnCancel } from "@/lib/orderLifecycle";
import { restoreInventory } from "@/lib/inventory";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import { cancelShiprocketForOrder } from "@/lib/shiprocketService";
import {
  awardOrderRewardPointsOnce,
  clawbackOrderRewardPointsOnce,
  creditRewardPoints,
  restoreGiftCardBalance,
} from "@/lib/rewardsAndGiftCards";
import { decrementCouponUsage } from "@/lib/couponManager";

const VALID_STATUSES: OrderStatus[] = [
  "Pending",
  "Confirmed",
  "Processing",
  "Dispatched",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
  "Exchange Requested",
  "Exchanged",
];

export async function GET() {
  try {
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();

    try {
      const { data: orders, error } = await supabaseAdmin
        .from("orders")
        .select(`
          *,
          order_items (*),
          payments (*)
        `)
        .order("created_at", { ascending: false });

      if (error) {
        console.warn("Admin orders query warning:", error.message);
        return NextResponse.json({
          success: true,
          orders: [],
          notice: error.message,
        });
      }

      const sanitizedOrders = (orders || []).map((ord) => {
        if (ord?.shipping_address_snapshot && typeof ord.shipping_address_snapshot === "object") {
          const cleaned = { ...(ord.shipping_address_snapshot as Record<string, unknown>) };
          delete cleaned.verification_tokens;
          return { ...ord, shipping_address_snapshot: cleaned };
        }
        return ord;
      });

      return NextResponse.json({
        success: true,
        orders: sanitizedOrders,
      });
    } catch (err: unknown) {
      console.warn("Admin orders fetch exception (graceful empty return):", err);
      return NextResponse.json({ success: true, orders: [] });
    }
  } catch (err: unknown) {
    console.error("Admin orders GET unhandled error:", err);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while fetching orders." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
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

    const supabaseAdmin = getAdminSupabaseClient();
    const body = await request.json();
    const { id, order_status, courier_partner, tracking_number, notes } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: "Order ID is required." }, { status: 400 });
    }

    const { data: currentOrder } = await supabaseAdmin
      .from("orders")
      .select(
        "id, user_id, order_status, payment_status, payment_method, delivered_at, coupon_code, reward_points_used, gift_card_code, gift_card_amount, shipping_address_snapshot"
      )
      .eq("id", id)
      .maybeSingle();

    if (!currentOrder) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    if (currentOrder.order_status === "Cancelled" && order_status && order_status !== "Cancelled") {
      return NextResponse.json(
        {
          success: false,
          error: "Cancelled orders cannot be reopened after inventory and credits have been restored.",
        },
        { status: 409 }
      );
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (order_status) {
      if (!VALID_STATUSES.includes(order_status)) {
        return NextResponse.json(
          { success: false, error: `Invalid order status "${order_status}".` },
          { status: 400 }
        );
      }
      if (order_status !== "Cancelled" && order_status !== "Pending" && !canFulfillOrder(currentOrder)) {
        return NextResponse.json({ success: false, error: "Payment required before fulfillment." }, { status: 409 });
      }
      updatePayload.order_status = order_status;

      // Preserve original delivered_at timestamp once set so the 7-day exchange window cannot be reset;
      // only auto-set payment_status = "Paid" on delivery for COD orders.
      if (order_status === "Delivered") {
        const existingSnap =
          currentOrder.shipping_address_snapshot &&
          typeof currentOrder.shipping_address_snapshot === "object"
            ? (currentOrder.shipping_address_snapshot as Record<string, unknown>)
            : {};
        const deliveredStamp =
          (typeof existingSnap.delivered_at === "string" && existingSnap.delivered_at) ||
          (currentOrder as { delivered_at?: string | null }).delivered_at ||
          new Date().toISOString();

        if (currentOrder.payment_method === "COD") {
          updatePayload.payment_status = "Paid";
        }
        updatePayload.delivered_at = deliveredStamp;
        updatePayload.shipping_address_snapshot = {
          ...existingSnap,
          delivered_at: deliveredStamp,
        };
      }
    }

    if (courier_partner !== undefined) {
      updatePayload.courier_partner = courier_partner;
    }

    if (tracking_number !== undefined) {
      updatePayload.tracking_number = tracking_number;
    }

    if (notes !== undefined) {
      updatePayload.notes = notes;
    }

    let shouldRestoreOnCancel = false;
    let preCancelRewardsAlreadyRestored = false;
    if (order_status === "Cancelled") {
      const preCancelOrder = currentOrder;
      const preCancelSnap = (preCancelOrder.shipping_address_snapshot || {}) as Record<string, unknown>;
      preCancelRewardsAlreadyRestored = Boolean(preCancelSnap.rewards_restored_on_failure);
      shouldRestoreOnCancel =
        shouldRestoreInventoryOnCancel(preCancelOrder) ||
        (Boolean(preCancelSnap.stock_reserved) && !Boolean(preCancelSnap.pre_order_only));
      updatePayload.shipping_address_snapshot = {
        ...preCancelSnap,
        stock_reserved: false,
        rewards_restored_on_failure: true,
      };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let updatedOrder: Record<string, any> | null = null;
    let handledCancelViaRpc = false;

    if (order_status === "Cancelled") {
      try {
        const { data: cancelRpc, error: cancelRpcErr } = await supabaseAdmin.rpc("cancel_order_and_restore_atomic", {
          p_order_id: id,
          p_allowed_statuses: ["Pending", "Confirmed", "Processing", "Dispatched", "Out for Delivery", "Delivered", "Exchange Requested", "Exchanged"],
          p_reason: "Admin cancelled order",
          p_note_line: typeof notes === "string" && notes.trim() ? notes.trim() : "[Admin Cancelled]",
          p_edit_entry: null,
        });
        if (!cancelRpcErr && cancelRpc && typeof cancelRpc === "object") {
          handledCancelViaRpc = true;
          const resObj = cancelRpc as { cancelled?: boolean };
          if (!resObj.cancelled) {
            return NextResponse.json(
              { success: false, error: "Order not found or already cancelled." },
              { status: 409 }
            );
          }
          const { data: reloadedOrder } = await supabaseAdmin
            .from("orders")
            .select(`*, order_items (*), payments (*)`)
            .eq("id", id)
            .maybeSingle();
          updatedOrder = (reloadedOrder as Record<string, unknown> | null) || null;
        } else if (cancelRpcErr) {
          const errCode = (cancelRpcErr as { code?: string }).code;
          const errMsg = String((cancelRpcErr as { message?: string }).message || "");
          const isMissingRpc =
            errCode === "PGRST202" ||
            errCode === "42883" ||
            /could not find the function|does not exist|missing/i.test(errMsg);
          if (!isMissingRpc) {
            console.error("Admin cancel_order_and_restore_atomic error:", cancelRpcErr);
            return NextResponse.json(
              { success: false, error: "Failed to cancel order atomically." },
              { status: 500 }
            );
          }
        }
      } catch {
        // Fallback when RPC is unavailable in mocks
      }
    }

    if (!handledCancelViaRpc) {
      let updateQuery = supabaseAdmin
        .from("orders")
        .update(updatePayload)
        .eq("id", id)
        .eq("order_status", currentOrder.order_status)
        .eq("payment_status", currentOrder.payment_status);

      // Atomic guard against concurrent double-cancellation stock restoration
      if (order_status === "Cancelled") {
        updateQuery = updateQuery.neq("order_status", "Cancelled");
      }

      const { data: directUpdated, error } = await updateQuery
        .select(`
          *,
          order_items (*),
          payments (*)
        `)
        .maybeSingle();

      if (error) {
        return NextResponse.json(
          { success: false, error: "Database update failed." },
          { status: 400 }
        );
      }

      if (!directUpdated) {
        return NextResponse.json(
          { success: false, error: order_status === "Cancelled" ? "Order not found or already cancelled." : "Order not found." },
          { status: 409 }
        );
      }
      updatedOrder = directUpdated as Record<string, unknown>;
    }

    if (!updatedOrder) {
      return NextResponse.json(
        { success: false, error: "Order not found." },
        { status: 404 }
      );
    }

    // Restore inventory stock, coupon usage, reward points, and gift card balance when transitioning to Cancelled (fallback path only)
    if (order_status === "Cancelled") {
      const snap = (updatedOrder.shipping_address_snapshot || {}) as Record<string, unknown>;
      if (!handledCancelViaRpc && shouldRestoreOnCancel) {
        try {
          const items = (updatedOrder.order_items || []) as Array<{
            product_id?: string | null;
            quantity: number;
            color?: string;
            size?: string;
          }>;
          const restorableItems = filterRestorableOrderItems(items, snap);
          if (restorableItems.length > 0) {
            await restoreInventory(
              supabaseAdmin,
              restorableItems.map((it) => ({
                product_id: it.product_id || undefined,
                quantity: it.quantity,
                color: it.color,
                size: it.size,
              }))
            );
          }
        } catch (invErr) {
          console.warn("Notice: Admin cancellation inventory increment warning:", invErr);
        }
      }

      if (!handledCancelViaRpc && !preCancelRewardsAlreadyRestored) {
        if (updatedOrder.coupon_code) {
          await decrementCouponUsage(supabaseAdmin, String(updatedOrder.coupon_code)).catch(() => {});
        }
        const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
        const ptsUsed = Math.floor(
          Number((updatedOrder as { reward_points_used?: number }).reward_points_used ?? snap.reward_points_used ?? 0)
        );
        if (ptsUsed > 0 && updatedOrder.user_id && updatedOrder.user_id !== GUEST_SYSTEM_USER_ID) {
          await creditRewardPoints(supabaseAdmin, String(updatedOrder.user_id), ptsUsed).catch(() => {});
        }
        const gcCode = String(
          (updatedOrder as { gift_card_code?: string }).gift_card_code ?? snap.gift_card_code ?? ""
        ).trim();
        const gcAmount = Number(
          (updatedOrder as { gift_card_amount?: number }).gift_card_amount ?? snap.gift_card_amount ?? 0
        );
        if (gcCode && gcAmount > 0) {
          await restoreGiftCardBalance(supabaseAdmin, gcCode, gcAmount).catch(() => {});
        }
      }

      if (currentOrder.payment_status === "Paid") {
        await clawbackOrderRewardPointsOnce(supabaseAdmin, {
          id: String(updatedOrder.id),
          user_id: (updatedOrder.user_id as string | null) ?? null,
          shipping_address_snapshot: snap,
        }).catch(() => {});
      }

      await cancelShiprocketForOrder({
        shiprocketOrderId: (snap.shiprocket_order_id as string | number | undefined) || null,
        awbCode: (snap.shiprocket_awb as string | undefined) || (updatedOrder.tracking_number as string | null) || null,
      }).catch(() => {});
    }

    // Sync COD payment ledger & credit loyalty reward points idempotently when admin marks order Delivered
    if (order_status === "Delivered" && updatedOrder.payment_method === "COD") {
      const { error: codPayErr } = await supabaseAdmin
        .from("payments")
        .update({ status: "Paid" })
        .eq("order_id", updatedOrder.id)
        .neq("status", "Paid");
      if (codPayErr) {
        console.warn("Notice: Admin COD payment ledger sync warning:", codPayErr.message);
      }
    }
    if (order_status === "Delivered" && (updatedOrder.payment_method === "COD" || updatedOrder.payment_status === "Paid")) {
      await awardOrderRewardPointsOnce(supabaseAdmin, {
        id: updatedOrder.id,
        user_id: updatedOrder.user_id,
        total_amount: updatedOrder.total_amount,
        payment_status: "Paid",
        shipping_address_snapshot: (updatedOrder.shipping_address_snapshot as Record<string, unknown> | null) || null,
      }).catch(() => {});
    }

    // Dispatch automated WhatsApp status alert for key fulfillment milestones
    if (order_status && ["Dispatched", "Out for Delivery", "Delivered"].includes(order_status)) {
      const snap = (updatedOrder.shipping_address_snapshot || {}) as {
        phone_number?: string;
        recipient_name?: string;
      };
      if (snap?.phone_number) {
        const trackingTxt = updatedOrder.tracking_number ? ` Tracking: ${updatedOrder.tracking_number}.` : "";
        sendWhatsAppOrderUpdate({
          to: snap.phone_number,
          orderNumber: updatedOrder.order_number,
          statusLabel: order_status,
          messageText: `Namaste ${snap.recipient_name || "Patron"}! Your Avsaraa order #${updatedOrder.order_number} is now "${order_status}".${trackingTxt}`,
        }).catch(() => {});
      }
    }

    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "order.update",
      entityType: "order",
      entityId: updatedOrder.id,
      summary: `Updated order #${updatedOrder.order_number}${order_status ? ` -> ${order_status}` : ""}${tracking_number ? ` (Tracking: ${tracking_number})` : ""}`,
      metadata: { order_status: order_status || null, courier_partner: courier_partner || null, tracking_number: tracking_number || null },
    });

    return NextResponse.json({
      success: true,
      message: "Order fulfilled and updated successfully.",
      order: updatedOrder,
    });
  } catch (err: unknown) {
    console.error("Admin orders PATCH error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to update order status." },
      { status: 500 }
    );
  }
}

