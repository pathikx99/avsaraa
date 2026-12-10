import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import { reportCriticalError } from "@/lib/monitoring";

/**
 * Admin-only Refund / Store Credit issuance for Cancelled Prepaid Orders.
 * Note: Customer returns do not exist (7-Day Exchange Only); this endpoint is strictly
 * for admin-approved cancellation refunds or store-credit conversions.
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

    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const body = await request.json().catch(() => null);
    const orderId = body?.orderId ? String(body.orderId).trim() : "";
    const mode = body?.mode === "store_credit" ? "store_credit" : "razorpay";
    const amountRupees = body?.amount ? Number(body.amount) : null;
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 300) : "Admin cancellation adjustment";

    if (!orderId) {
      return NextResponse.json({ success: false, error: "Order ID is required." }, { status: 400 });
    }

    const supabase = getAdminSupabaseClient();
    const { data: order, error } = await supabase
      .from("orders")
      .select("*, payments (*)")
      .eq("id", orderId)
      .maybeSingle();

    if (error || !order) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    if (order.order_status !== "Cancelled") {
      return NextResponse.json(
        {
          success: false,
          error: "Only cancelled orders are eligible for refund/store-credit issuance (Active/delivered orders are Exchange Only).",
        },
        { status: 400 }
      );
    }

    if (order.payment_status !== "Paid") {
      return NextResponse.json(
        { success: false, error: `Order payment status is "${order.payment_status}", not Paid.` },
        { status: 400 }
      );
    }

    const maxAmount = Number(order.total_amount || 0);
    const refundAmount = amountRupees && amountRupees > 0 ? Math.min(amountRupees, maxAmount) : maxAmount;
    if (refundAmount <= 0) {
      return NextResponse.json({ success: false, error: "Refundable amount must be greater than ₹0." }, { status: 400 });
    }

    const nowIso = new Date().toISOString();

    // Atomically lock payment_status "Paid" -> "Refunded" FIRST to prevent concurrent double refunds / duplicate store credit
    const { data: lockedOrder, error: lockErr } = await supabase
      .from("orders")
      .update({
        payment_status: "Refunded",
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .eq("order_status", "Cancelled")
      .eq("payment_status", "Paid")
      .select("id")
      .maybeSingle();

    if (lockErr || !lockedOrder) {
      return NextResponse.json(
        { success: false, error: "Order refund was already processed or payment status changed concurrently." },
        { status: 409 }
      );
    }

    const rollbackLock = async () => {
      await supabase
        .from("orders")
        .update({ payment_status: "Paid", updated_at: new Date().toISOString() })
        .eq("id", order.id)
        .eq("payment_status", "Refunded");
    };

    if (mode === "store_credit") {
      const creditCode = `AVS-CR-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
      const { data: card, error: cardErr } = await supabase
        .from("gift_cards")
        .insert({
          code: creditCode,
          initial_balance: refundAmount,
          balance: refundAmount,
          recipient_email: typeof snap.email === "string" ? snap.email : null,
          recipient_name: typeof snap.recipient_name === "string" ? snap.recipient_name : null,
          issued_for_order_id: order.id,
          is_active: true,
          notes: `Store credit for cancelled order ${order.order_number}: ${reason}`,
        })
        .select()
        .single();

      if (cardErr) {
        await rollbackLock();
        return NextResponse.json(
          { success: false, error: "Could not issue store credit (ensure gift_cards migration is applied)." },
          { status: 500 }
        );
      }

      const { data: updatedOrder } = await supabase
        .from("orders")
        .update({
          notes: `${order.notes ? `${order.notes}\n` : ""}[Store Credit Issued] Code: ${creditCode} (₹${refundAmount}) · ${reason}`,
          updated_at: nowIso,
        })
        .eq("id", order.id)
        .select("*, order_items (*), payments (*)")
        .maybeSingle();

      await recordAdminAuditLog(supabase, {
        actorEmail: auth.user?.email,
        action: "order.refund.store_credit",
        entityType: "order",
        entityId: order.id,
        summary: `Issued ₹${refundAmount} store credit (${creditCode}) for cancelled order #${order.order_number}`,
      });

      return NextResponse.json({
        success: true,
        mode: "store_credit",
        giftCard: card,
        message: `Store Credit ${creditCode} (₹${refundAmount.toLocaleString("en-IN")}) issued.`,
        order: updatedOrder,
      });
    }

    // Razorpay Gateway Refund
    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      await rollbackLock();
      return NextResponse.json(
        { success: false, error: "Razorpay API credentials are not configured." },
        { status: 500 }
      );
    }

    const paymentsList = Array.isArray(order.payments) ? order.payments : [];
    const paidPayment = paymentsList.find(
      (p: { status?: string; transaction_id?: string }) =>
        p.status === "Paid" && p.transaction_id && p.transaction_id.startsWith("pay_")
    );

    if (!paidPayment?.transaction_id) {
      await rollbackLock();
      return NextResponse.json(
        { success: false, error: "No captured Razorpay payment ID (pay_...) found on this order." },
        { status: 400 }
      );
    }

    const rzpRes = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paidPayment.transaction_id)}/refund`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: Math.round(refundAmount * 100),
          notes: { order_number: order.order_number, reason },
        }),
        signal: AbortSignal.timeout(8000),
      }
    );

    const rzpJson = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok) {
      await rollbackLock();
      return NextResponse.json(
        { success: false, error: rzpJson?.error?.description || `Razorpay refund failed (${rzpRes.status}).` },
        { status: 502 }
      );
    }

    const { data: updatedOrder } = await supabase
      .from("orders")
      .update({
        notes: `${order.notes ? `${order.notes}\n` : ""}[Razorpay Refund] ₹${refundAmount} (${rzpJson?.id || "processed"}) · ${reason}`,
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .select("*, order_items (*), payments (*)")
      .maybeSingle();

    await supabase
      .from("payments")
      .update({ status: "Refunded" })
      .eq("id", paidPayment.id);

    await recordAdminAuditLog(supabase, {
      actorEmail: auth.user?.email,
      action: "order.refund.razorpay",
      entityType: "order",
      entityId: order.id,
      summary: `Issued ₹${refundAmount} Razorpay refund (${rzpJson?.id || "processed"}) for cancelled order #${order.order_number}`,
    });

    return NextResponse.json({
      success: true,
      mode: "razorpay",
      refundId: rzpJson?.id || null,
      message: `Razorpay refund of ₹${refundAmount.toLocaleString("en-IN")} initiated.`,
      order: updatedOrder,
    });
  } catch (err: unknown) {
    await reportCriticalError({
      scope: "admin.orders.refund",
      severity: "critical",
      message: "Unhandled error processing admin refund",
      error: err,
    });
    return NextResponse.json({ success: false, error: "Failed to process refund." }, { status: 500 });
  }
}
