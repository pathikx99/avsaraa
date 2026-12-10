import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import { OrderStatus } from "@/types/order";
import { validateCsrfOrigin } from "@/lib/csrf";
import { shouldRestoreInventoryOnCancel } from "@/lib/orderLifecycle";
import { restoreInventory } from "@/lib/inventory";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { recordAdminAuditLog } from "@/lib/auditLogger";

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

      return NextResponse.json({
        success: true,
        orders: orders || [],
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
      updatePayload.order_status = order_status;

      // If status changed to Delivered, mark COD payment as Paid and stamp delivered_at (both column & snapshot) for 7-day exchange window
      if (order_status === "Delivered") {
        const deliveredStamp = new Date().toISOString();
        updatePayload.payment_status = "Paid";
        updatePayload.delivered_at = deliveredStamp;
        const { data: existingOrderSnap } = await supabaseAdmin
          .from("orders")
          .select("shipping_address_snapshot")
          .eq("id", id)
          .maybeSingle();
        if (existingOrderSnap?.shipping_address_snapshot && typeof existingOrderSnap.shipping_address_snapshot === "object") {
          updatePayload.shipping_address_snapshot = {
            ...(existingOrderSnap.shipping_address_snapshot as Record<string, unknown>),
            delivered_at: deliveredStamp,
          };
        }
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
    if (order_status === "Cancelled") {
      const { data: preCancelOrder } = await supabaseAdmin
        .from("orders")
        .select("order_status, payment_status, payment_method")
        .eq("id", id)
        .maybeSingle();
      shouldRestoreOnCancel = shouldRestoreInventoryOnCancel(preCancelOrder);
    }

    let updateQuery = supabaseAdmin
      .from("orders")
      .update(updatePayload)
      .eq("id", id);

    // Atomic guard against concurrent double-cancellation stock restoration
    if (order_status === "Cancelled") {
      updateQuery = updateQuery.neq("order_status", "Cancelled");
    }

    const { data: updatedOrder, error } = await updateQuery
      .select(`
        *,
        order_items (*),
        payments (*)
      `)
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { success: false, error: `Database update failed: ${error.message}` },
        { status: 400 }
      );
    }

    if (!updatedOrder) {
      return NextResponse.json(
        { success: false, error: order_status === "Cancelled" ? "Order not found or already cancelled." : "Order not found." },
        { status: 409 }
      );
    }

    // Restore inventory stock (aggregate + variants) only if this PATCH atomically transitioned a stock-deducted order to Cancelled
    if (order_status === "Cancelled" && shouldRestoreOnCancel) {
      try {
        const items = (updatedOrder.order_items || []) as Array<{
          product_id?: string | null;
          quantity: number;
          color?: string;
          size?: string;
        }>;
        if (items.length > 0) {
          await restoreInventory(
            supabaseAdmin,
            items.map((it) => ({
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
      actorEmail: auth.user?.email,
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

