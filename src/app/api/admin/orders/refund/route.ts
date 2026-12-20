import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { processOrderRefund } from "@/lib/refundService";
import { reportCriticalError } from "@/lib/monitoring";

/**
 * Admin-only Durable Refund / Store Credit issuance for Cancelled Prepaid Orders.
 * Records a pending `order_refunds` intent before calling Razorpay or issuing store credit
 * and only transitions `orders.payment_status` to `Refunded` upon confirmed settlement.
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
    const rawMode = body?.mode;
    if (rawMode !== undefined && rawMode !== "razorpay" && rawMode !== "store_credit") {
      return NextResponse.json(
        { success: false, error: "Invalid refund mode. Must be 'razorpay' or 'store_credit'." },
        { status: 400 }
      );
    }
    const mode = rawMode === "store_credit" ? "store_credit" : "razorpay";

    let amountRupees: number | null = null;
    if (body?.amount !== undefined && body?.amount !== null && body?.amount !== "") {
      const parsedAmount = Number(body.amount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        return NextResponse.json(
          { success: false, error: "Refund amount must be a positive number." },
          { status: 400 }
        );
      }
      amountRupees = parsedAmount;
    }
    const reason =
      typeof body?.reason === "string" ? body.reason.trim().slice(0, 300) : "Admin cancellation adjustment";
    const idempotencyKey =
      (typeof body?.idempotencyKey === "string" && body.idempotencyKey.trim()) ||
      request.headers.get("x-idempotency-key") ||
      null;

    if (!orderId) {
      return NextResponse.json({ success: false, error: "Order ID is required." }, { status: 400 });
    }

    const supabase = getAdminSupabaseClient();
    const result = await processOrderRefund({
      supabase,
      orderId,
      mode,
      amountRupees,
      reason,
      actorEmail: getAdminActorEmail(auth),
      idempotencyKey,
      keyId: process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
      keySecret: process.env.RAZORPAY_KEY_SECRET,
    });

    return NextResponse.json(result.body, { status: result.status });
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
