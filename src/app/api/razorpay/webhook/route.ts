import { matchesCapture } from "@/lib/razorpayCapture";
import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { markWebhookProcessed, claimWebhookEventDb, releaseWebhookClaimDb } from "@/lib/webhooks";
import { reportCriticalError } from "@/lib/monitoring";
import { dispatchOrderSuccessEmails } from "@/lib/emailService";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { awardOrderRewardPointsOnce, clawbackOrderRewardPointsOnce } from "@/lib/rewardsAndGiftCards";
import { reclaimOrderReservationsOnCapture, releasePendingOrder } from "@/lib/pendingOrderRelease";
import { syncConfirmedOrderToShiprocket } from "@/lib/shiprocketService";
import { enqueueAndRunPostCommitJobs } from "@/lib/jobQueue";
import { invalidateProductsCache } from "@/app/api/products/route";
import type { Order, OrderItem } from "@/types/order";

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-razorpay-signature");

    if (!signature) {
      return NextResponse.json(
        { success: false, error: "Missing x-razorpay-signature header" },
        { status: 400 }
      );
    }

    const webhookSecret =
      process.env.NODE_ENV === "production"
        ? process.env.RAZORPAY_WEBHOOK_SECRET?.trim()
        : (process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET)?.trim();

    if (!webhookSecret) {
      if (process.env.NODE_ENV === "production") {
        console.error("FATAL: RAZORPAY_WEBHOOK_SECRET is not configured in production environment.");
        return NextResponse.json(
          { success: false, error: "Webhook signature verification failed due to missing configuration." },
          { status: 500 }
        );
      }
      throw new Error("RAZORPAY_WEBHOOK_SECRET or RAZORPAY_KEY_SECRET must be configured for Razorpay webhook verification.");
    }

    // 1. Verify HMAC SHA256 Signature using configured secret only
    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    if (!timingSafeMatch(expectedSignature, signature)) {
      return NextResponse.json(
        { success: false, error: "Invalid webhook signature" },
        { status: 400 }
      );
    }

    let event: Record<string, unknown>;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON webhook payload" },
        { status: 400 }
      );
    }

    const payloadObj = event.payload as { payment?: { entity?: Record<string, unknown> } } | undefined;
    const paymentEntity = payloadObj?.payment?.entity;
    const headerEventId = request.headers.get("x-razorpay-event-id");
    const eventId = String(
      headerEventId ||
      event.id ||
      event.event_id ||
      (paymentEntity?.id
        ? `${paymentEntity.id}:${String(event.event || "evt")}`
        : `evt_${crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 24)}`)
    );

    const adminClient = getAdminSupabaseClient();
    let claimedNonCaptureEventId: string | null = null;
    try {
    const resolveOrderUuid = async (rawOrderId: string): Promise<string> => {
      const cleanId = String(rawOrderId).trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
      if (isUuid) return cleanId;
      const { data: matchedOrder } = await adminClient
        .from("orders")
        .select("id")
        .eq("order_number", cleanId)
        .maybeSingle();
      return matchedOrder?.id || cleanId;
    };

    // Capture is deduplicated by the transaction itself. A failed RPC must remain retryable.
    const capture = event.event === "payment.captured" || event.event === "order.paid";
    if (!capture) {
      const claim = await claimWebhookEventDb(adminClient, {
        webhookId: eventId,
        source: "razorpay",
        payload: { event: event.event },
      });
      if (claim.alreadyProcessed) {
        return NextResponse.json({
          success: true,
          message: "Duplicate webhook event acknowledged without re-processing.",
          eventId,
        });
      }
      if (!claim.claimed) {
        return NextResponse.json(
          { success: false, error: "Temporary error verifying webhook idempotency." },
          { status: 503 }
        );
      }
      claimedNonCaptureEventId = eventId;
    }

    if (capture) {
      const notes = (paymentEntity?.notes || {}) as Record<string, string | undefined>;
      const orderId = notes.order_id || notes.orderId;

      const webhookRzpOrderId = String(paymentEntity?.order_id || "");
      if (!webhookRzpOrderId) {
        return NextResponse.json({ success: false, error: "Missing gateway order." }, { status: 400 });
      }
      let lookup = adminClient.from("orders")
        .select("id, order_number, total_amount, order_status, payment_status, notes, shipping_address_snapshot")
        .eq("shipping_address_snapshot->>razorpay_order_id", webhookRzpOrderId);
      if (orderId) {
        lookup = lookup.eq("id", await resolveOrderUuid(orderId));
      }
      const { data: existingOrder, error: lookupError } = await lookup.maybeSingle();
      if (lookupError) throw lookupError;
      const paymentId = String(paymentEntity?.id || "");
      if (!existingOrder || !matchesCapture(paymentEntity, webhookRzpOrderId, paymentId, Number(existingOrder.total_amount))) {
        return NextResponse.json({ success: false, error: "Invalid payment capture." }, { status: 400 });
      }
      const actualOrderId = existingOrder.id;
      const { data: updatedOrder, error: updateError } = await adminClient.rpc("capture_razorpay_payment", {
        p_order: actualOrderId,
        p_gateway_order: webhookRzpOrderId,
        p_payment: paymentId,
        p_total: existingOrder.total_amount,
      });
      if (updateError) throw updateError;
      if (updatedOrder) {
        const snapshot = updatedOrder.shipping_address_snapshot as {
          stock_reserved?: boolean;
          pre_order_only?: boolean;
          rewards_restored_on_failure?: boolean;
          verification_tokens?: { phone_token?: string; email_token?: string };
        } | null;
        // Re-claim inventory, coupon, proof tokens, reward points & gift card if released after a failed attempt
        const latestSnapshot = await reclaimOrderReservationsOnCapture(
          adminClient,
          {
            id: updatedOrder.id,
            user_id: (updatedOrder as { user_id?: string | null }).user_id,
            order_number: updatedOrder.order_number,
            coupon_code: updatedOrder.coupon_code,
            reward_points_used: (updatedOrder as { reward_points_used?: number | null }).reward_points_used,
            gift_card_code: (updatedOrder as { gift_card_code?: string | null }).gift_card_code,
            gift_card_amount: (updatedOrder as { gift_card_amount?: number | null }).gift_card_amount,
            notes: updatedOrder.notes,
            reservation_state: (updatedOrder as { reservation_state?: string | null }).reservation_state,
            shipping_address_snapshot: snapshot as Record<string, unknown> | null,
            order_items: (updatedOrder.order_items || []) as OrderItem[],
          },
          "webhook"
        );
        invalidateProductsCache();
        const typedSnap = (latestSnapshot ?? snapshot) as {
          recipient_name?: string | null;
          phone_number?: string | null;
        } | null;
        // Durable post-commit jobs (rewards, Shiprocket, email, WhatsApp)
        await enqueueAndRunPostCommitJobs(
          adminClient,
          {
            orderId: updatedOrder.id,
            orderNumber: updatedOrder.order_number,
            totalAmount: Number((updatedOrder as { total_amount?: number | string }).total_amount || 0),
            recipientName: typedSnap?.recipient_name || null,
            phoneNumber: typedSnap?.phone_number || null,
            includeRewards: true,
          },
          {
            awardRewards: async () => {
              await awardOrderRewardPointsOnce(adminClient, {
                id: updatedOrder.id,
                user_id: (updatedOrder as { user_id?: string | null }).user_id,
                total_amount: (updatedOrder as { total_amount?: number | string }).total_amount,
                payment_status: "Paid",
                shipping_address_snapshot: latestSnapshot ?? (snapshot as Record<string, unknown> | null),
              });
            },
            syncShiprocket: async () => {
              const res = await syncConfirmedOrderToShiprocket(adminClient, updatedOrder.id);
              if (res && res.configured && !res.success) throw new Error(res.message);
            },
            sendOrderEmails: async () => {
              await dispatchOrderSuccessEmails(updatedOrder as Order);
            },
            sendWhatsApp: async (waPayload) => {
              const wa = await sendWhatsAppOrderUpdate(waPayload);
              if (!wa.success && !wa.simulated) throw new Error(wa.error || "WhatsApp send failed");
            },
          }
        ).catch((e) => console.warn("Notice: webhook post-commit job runner warning:", e));
      } else if (existingOrder?.order_status === "Cancelled") {
        const webhookTxnId = paymentId;
        const lateNote = `[LATE CAPTURE ALERT] Razorpay payment ${webhookTxnId} (₹${Number(paymentEntity?.amount || 0) / 100}) captured after order #${existingOrder.order_number} was cancelled/released. Manual review & settlement required.`;
        if (!String(existingOrder.notes || "").includes(webhookTxnId)) {
          await adminClient
            .from("orders")
            .update({
              notes: existingOrder.notes ? `${existingOrder.notes}\n${lateNote}` : lateNote,
              updated_at: new Date().toISOString(),
            })
            .eq("id", actualOrderId);
        }
        await reportCriticalError({
          scope: "razorpay.webhook.late_capture",
          severity: "critical",
          message: lateNote,
        });
      }
    } else if (event.event === "payment.failed") {
      const notes = (paymentEntity?.notes || {}) as Record<string, string | undefined>;
      const orderId = notes.order_id || notes.orderId;

      if (orderId) {
        const actualOrderId = await resolveOrderUuid(orderId);
        if (typeof paymentEntity?.order_id !== "string" || !paymentEntity.order_id) {
          return NextResponse.json({ success: false, error: "Missing gateway order." }, { status: 400 });
        }
        await releasePendingOrder(adminClient, actualOrderId, "Razorpay payment failed webhook", {
          targetOrderStatus: "Pending",
          expectedRazorpayOrderId: paymentEntity.order_id,
        });
      }
    } else if (event.event === "refund.processed" || event.event === "refund.failed") {
      const refundEntity = (event.payload as { refund?: { entity?: Record<string, unknown> } } | undefined)?.refund?.entity;
      const providerRefundId = typeof refundEntity?.id === "string" ? refundEntity.id : "";
      const refundNotes = (refundEntity?.notes || {}) as Record<string, string | undefined>;
      const refundIntentId = typeof refundNotes.refund_intent_id === "string" ? refundNotes.refund_intent_id : "";

      let targetIntentId = refundIntentId;
      if (!targetIntentId && providerRefundId) {
        const { data: matchedIntent } = await adminClient
          .from("order_refunds")
          .select("id")
          .eq("provider_refund_id", providerRefundId)
          .maybeSingle();
        if (matchedIntent?.id) targetIntentId = matchedIntent.id;
      }

      if (targetIntentId) {
        const targetStatus = event.event === "refund.processed" ? "settled" : "failed";
        const { data: settled, error: settleErr } = await adminClient.rpc("settle_refund_intent_atomic", {
          p_intent_id: targetIntentId,
          p_status: targetStatus,
          p_provider_refund_id: providerRefundId || null,
          p_gift_card_id: null,
          p_gift_card_code: null,
          p_error_message: targetStatus === "failed" ? "Razorpay refund.failed webhook" : null,
          p_raw_response: refundEntity || null,
        });
        if (settleErr) throw settleErr;
        const settledOrder = (settled as { order?: { id?: string; user_id?: string | null; shipping_address_snapshot?: Record<string, unknown> | null } } | null)?.order;
        if (targetStatus === "settled" && (settled as { fully_refunded?: boolean } | null)?.fully_refunded && settledOrder?.id) {
          await clawbackOrderRewardPointsOnce(adminClient, {
            id: settledOrder.id,
            user_id: settledOrder.user_id,
            shipping_address_snapshot: settledOrder.shipping_address_snapshot || null,
          }).catch(() => {});
        }
      }
    }

    markWebhookProcessed(eventId);

    return NextResponse.json({
      success: true,
      message: "Webhook processed successfully",
      eventId,
    });
    } catch (innerErr: unknown) {
      if (claimedNonCaptureEventId) {
        await releaseWebhookClaimDb(adminClient, claimedNonCaptureEventId);
      }
      throw innerErr;
    }
  } catch (err: unknown) {
    await reportCriticalError({
      scope: "razorpay.webhook",
      severity: "critical",
      message: "Unhandled exception in Razorpay webhook handler",
      error: err,
    });
    return NextResponse.json({ success: false, error: "Webhook processing failed." }, { status: 500 });
  }
}
