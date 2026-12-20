import { canFulfillOrder } from "@/lib/orderLifecycle";
import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { createShiprocketShipment } from "@/lib/shiprocketService";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import type { Order } from "@/types/order";

export async function POST(request: Request) {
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

    const body = await request.json().catch(() => null);
    const orderId = body?.orderId ? String(body.orderId).trim() : "";
    if (!orderId) {
      return NextResponse.json({ success: false, error: "Order ID is required." }, { status: 400 });
    }

    const supabase = getAdminSupabaseClient();
    const { data: order, error } = await supabase
      .from("orders")
      .select("*, order_items (*), payments (*)")
      .eq("id", orderId)
      .maybeSingle();

    if (error || !order) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    if (order.order_status === "Cancelled") {
      return NextResponse.json(
        { success: false, error: "Cannot create a shipment for a cancelled order." },
        { status: 400 }
      );
    }

    if (!canFulfillOrder(order)) {
      return NextResponse.json({ success: false, error: "Payment required before shipment." }, { status: 409 });
    }

    const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
    if (snap.shiprocket_shipment_id && snap.shiprocket_awb) {
      return NextResponse.json({
        success: true,
        message: `Shiprocket shipment already exists (AWB: ${String(snap.shiprocket_awb)}).`,
        shipment: {
          success: true,
          configured: true,
          shiprocketOrderId: snap.shiprocket_order_id || undefined,
          shipmentId: snap.shiprocket_shipment_id,
          awbCode: String(snap.shiprocket_awb),
          courierName: order.courier_partner || "Shiprocket Express",
          labelUrl: typeof snap.shiprocket_label_url === "string" ? snap.shiprocket_label_url : undefined,
          message: `Shiprocket shipment already exists (AWB: ${String(snap.shiprocket_awb)}).`,
        },
        order,
      });
    }

    const result = await createShiprocketShipment(order as Order);
    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          configured: result.configured,
          error: result.message,
        },
        { status: result.configured ? 502 : 400 }
      );
    }

    const nextStatus =
      result.awbCode &&
      (order.order_status === "Pending" ||
        order.order_status === "Confirmed" ||
        order.order_status === "Processing")
        ? "Dispatched"
        : order.order_status;

    const { data: updatedOrder, error: updErr } = await supabase
      .from("orders")
      .update({
        order_status: nextStatus,
        courier_partner: result.courierName || order.courier_partner,
        tracking_number: result.awbCode || order.tracking_number,
        shipping_address_snapshot: {
          ...snap,
          shiprocket_order_id: result.shiprocketOrderId || snap.shiprocket_order_id || null,
          shiprocket_shipment_id: result.shipmentId || null,
          shiprocket_awb: result.awbCode || null,
          shiprocket_label_url: result.labelUrl || null,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      .eq("order_status", order.order_status)
      .eq("payment_status", order.payment_status)
      .select("*, order_items (*), payments (*)")
      .maybeSingle();

    if (updErr || !updatedOrder) {
      return NextResponse.json(
        { success: false, error: "Shipment created in Shiprocket, but failed to update order record." },
        { status: 500 }
      );
    }

    const customerPhone = typeof snap.phone_number === "string" ? snap.phone_number.trim() : "";
    const customerName = typeof snap.recipient_name === "string" ? snap.recipient_name.trim() : "Patron";
    if (customerPhone && result.awbCode) {
      sendWhatsAppOrderUpdate({
        to: customerPhone,
        orderNumber: order.order_number,
        statusLabel: "Dispatched",
        messageText: `Namaste ${customerName}! Your Avsaraa order #${order.order_number} has been dispatched via ${result.courierName || "Shiprocket"}. AWB Tracking: ${result.awbCode}.`,
      }).catch(() => {});
    }

    await recordAdminAuditLog(supabase, {
      actorEmail: getAdminActorEmail(auth),
      action: "shiprocket.create_shipment",
      entityType: "order",
      entityId: order.id,
      summary: `Created Shiprocket shipment for order #${order.order_number}${result.awbCode ? ` (AWB: ${result.awbCode})` : ""}`,
      metadata: {
        shipmentId: result.shipmentId || null,
        awbCode: result.awbCode || null,
        courierName: result.courierName || null,
      },
    });

    return NextResponse.json({
      success: true,
      message: result.message,
      shipment: result,
      order: updatedOrder,
    });
  } catch (err: unknown) {
    console.error("Shiprocket create-shipment error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to create Shiprocket shipment." },
      { status: 500 }
    );
  }
}
