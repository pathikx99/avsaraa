import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { verifyAdminSession } from "@/lib/jwtAdmin";
import { isSuperAdminUser } from "@/lib/adminConstants";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { validateCsrfOrigin } from "@/lib/csrf";
import { dispatchBackInStockAlerts } from "@/lib/backInStockNotifier";
import { shouldRestoreInventoryOnCancel } from "@/lib/orderLifecycle";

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

    const serverClient = await createSupabaseServerClient();
    const { data: { user } } = await serverClient.auth.getUser();
    if (!user) {
      return NextResponse.json({ success: false, message: "Sign in to cancel an order." }, { status: 401 });
    }

    const rateCheck = await checkDbRateLimit(`order-cancel:${user.id}`, 5, 300);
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
    if (fetchErr || !order) {
      return NextResponse.json({ success: false, message: "Order not found." }, { status: 404 });
    }

    const adminSession = await verifyAdminSession(request);
    const isAdmin = Boolean(adminSession.authorized || isSuperAdminUser(user));
    if (order.user_id !== user.id && !isAdmin) {
      return NextResponse.json({ success: false, message: "Unauthorized to cancel this order." }, { status: 403 });
    }

    const nonCancellable = ["Delivered", "Cancelled", "Exchange Requested", "Exchanged"];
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
      edited_by: user.id,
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

    // Restore inventory stock only for orders where stock was actually deducted
    if (stockWasDeducted) {
      try {
        const { data: items } = await adminClient
          .from("order_items")
          .select("product_id, quantity")
          .eq("order_id", order.id);
        if (items) {
          const restoredIds = new Set<string>();
          for (const item of items) {
            if (item.product_id) {
              await adminClient.rpc("increment_stock", { p_id: item.product_id, p_qty: item.quantity });
              restoredIds.add(item.product_id);
            }
          }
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
