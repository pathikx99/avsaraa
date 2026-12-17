import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { markWebhookProcessed, claimWebhookEventDb } from "@/lib/webhooks";
import { reportCriticalError } from "@/lib/monitoring";
import { dispatchOrderSuccessEmails } from "@/lib/emailService";
import { deductInventory, restoreInventory } from "@/lib/inventory";
import { incrementCouponUsage, decrementCouponUsage } from "@/lib/couponManager";
import { awardOrderRewardPointsOnce, creditRewardPoints, restoreGiftCardBalance } from "@/lib/rewardsAndGiftCards";
import { consumeContactProofTokens } from "@/lib/contactVerification";
import { syncConfirmedOrderToShiprocket } from "@/lib/shiprocketService";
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

    // 2. Database-First Webhook Deduplication: Handle Code 23505 primary key conflict
    const claim = await claimWebhookEventDb(adminClient, {
      webhookId: eventId,
      source: "razorpay",
      payload: event,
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

    // 3. Process Payment Event
    if (event.event === "payment.captured" || event.event === "order.paid") {
      const notes = (paymentEntity?.notes || {}) as Record<string, string | undefined>;
      const orderId = notes.order_id || notes.orderId;

      if (orderId) {
        const actualOrderId = await resolveOrderUuid(orderId);

        // Order-payment binding & amount validation (require razorpay_order_id binding on capture events)
        const webhookRzpOrderId = paymentEntity?.order_id ? String(paymentEntity.order_id).trim() : null;
        if (!webhookRzpOrderId) {
          return NextResponse.json(
            { success: false, error: "Webhook event missing payment.entity.order_id binding." },
            { status: 400 }
          );
        }
        const { data: existingOrder } = await adminClient
          .from("orders")
          .select("id, order_number, total_amount, order_status, payment_status, notes, shipping_address_snapshot")
          .eq("id", actualOrderId)
          .maybeSingle();

        {
          const { data: orderPayments } = await adminClient
            .from("payments")
            .select("id, transaction_id, raw_payload")
            .eq("order_id", actualOrderId);
          const snapRzpId = (
            existingOrder?.shipping_address_snapshot as { razorpay_order_id?: string } | null
          )?.razorpay_order_id;
          const hasPaymentBinding = Boolean(
            orderPayments?.some((p) => {
              const raw = (p.raw_payload || {}) as Record<string, unknown>;
              return p.transaction_id === webhookRzpOrderId || raw.razorpay_order_id === webhookRzpOrderId;
            })
          );
          const hasSnapshotBinding = Boolean(snapRzpId && snapRzpId === webhookRzpOrderId);
          if ((orderPayments && orderPayments.length > 0 && !hasPaymentBinding) || (snapRzpId && !hasSnapshotBinding)) {
            return NextResponse.json(
              { success: false, error: "Webhook razorpay_order_id does not match target order." },
              { status: 400 }
            );
          }
        }

        if (existingOrder) {
          const paidCurrency = String(paymentEntity?.currency || "INR").toUpperCase();
          if (paidCurrency !== "INR") {
            console.error(
              `Security Alert: Razorpay webhook currency mismatch for order ${actualOrderId}. Received: ${paidCurrency}`
            );
            return NextResponse.json(
              { success: false, error: "Invalid payment currency for INR order." },
              { status: 400 }
            );
          }

          const paidAmountPaise = Number(paymentEntity?.amount || 0);
          const expectedAmountPaise = Math.round(Number(existingOrder.total_amount) * 100);

          if (paidAmountPaise < expectedAmountPaise) {
            console.error(
              `Security Alert: Razorpay webhook amount mismatch for order ${actualOrderId}. Paid: ${paidAmountPaise} paise, Expected: ${expectedAmountPaise} paise.`
            );
            await adminClient
              .from("orders")
              .update({
                payment_status: "Failed",
                notes: `Security warning: Underpaid transaction: received ₹${paidAmountPaise / 100}, expected ₹${expectedAmountPaise / 100}`,
                updated_at: new Date().toISOString(),
              })
              .eq("id", actualOrderId);

            return NextResponse.json(
              { success: false, error: "Payment amount does not match required order total." },
              { status: 400 }
            );
          }
        }

        // Concurrency Guard: Only update if not already Paid and not Cancelled
        const { data: updatedOrder } = await adminClient
          .from("orders")
          .update({
            payment_status: "Paid",
            order_status: "Confirmed",
            updated_at: new Date().toISOString(),
          })
          .eq("id", actualOrderId)
          .neq("payment_status", "Paid")
          .neq("order_status", "Cancelled")
          .select(`
            *,
            order_items (*)
          `)
          .maybeSingle();

        if (updatedOrder) {
          // This webhook won the race: record payment and trigger emails
          const webhookTxnId = String(paymentEntity?.id || `TXN_${Date.now()}`);
          const { data: pendingPayment } = webhookRzpOrderId
            ? await adminClient
                .from("payments")
                .select("id")
                .eq("order_id", actualOrderId)
                .eq("transaction_id", webhookRzpOrderId)
                .maybeSingle()
            : { data: null };

          if (pendingPayment?.id) {
            await adminClient
              .from("payments")
              .update({
                gateway: "Razorpay Webhook",
                transaction_id: webhookTxnId,
                amount: Number(paymentEntity?.amount || 0) / 100,
                currency: String(paymentEntity?.currency || "INR"),
                status: "Paid",
                raw_payload: event,
              })
              .eq("id", pendingPayment.id);
          } else {
            await adminClient.from("payments").insert({
              order_id: actualOrderId,
              gateway: "Razorpay Webhook",
              transaction_id: webhookTxnId,
              amount: Number(paymentEntity?.amount || 0) / 100,
              currency: String(paymentEntity?.currency || "INR"),
              status: "Paid",
              raw_payload: event,
            });
          }

          const snapshot = updatedOrder.shipping_address_snapshot as {
            stock_reserved?: boolean;
            verification_tokens?: { phone_token?: string; email_token?: string };
          } | null;

          // Deduct inventory stock only if not already reserved during create-order
          if (!snapshot?.stock_reserved) {
            try {
              const itemsToDeduct = (updatedOrder.order_items || []) as OrderItem[];
              const invResult = await deductInventory(adminClient, itemsToDeduct);
              if (!invResult.success) {
                console.error(
                  `[RazorpayWebhook:StockConflict] Order ${actualOrderId} paid but stock deduction failed:`,
                  invResult.failedProducts
                );
                const failedIds = new Set(invResult.failedProducts.map((f) => f.productId));
                const itemsToRestore = itemsToDeduct.filter((item) => item.product_id && !failedIds.has(item.product_id));
                if (itemsToRestore.length > 0) {
                  await restoreInventory(adminClient, itemsToRestore);
                }
                const conflictNote = `[STOCK CONFLICT] Out-of-stock at webhook capture for: ${invResult.failedProducts.map((f) => f.productId).join(", ")}`;
                await adminClient
                  .from("orders")
                  .update({
                    notes: updatedOrder.notes ? `${updatedOrder.notes}\n${conflictNote}` : conflictNote,
                  })
                  .eq("id", actualOrderId);
              }
            } catch (invErr) {
              console.warn("Notice: Razorpay webhook inventory deduction notice:", invErr);
            }

            if (updatedOrder.coupon_code) {
              await incrementCouponUsage(adminClient, updatedOrder.coupon_code);
            }

            if (snapshot && typeof snapshot === "object" && snapshot.verification_tokens) {
              await consumeContactProofTokens(snapshot.verification_tokens);
            }
          }

          // Idempotently award loyalty reward points if webhook captured before /verify
          await awardOrderRewardPointsOnce(adminClient, {
            id: updatedOrder.id,
            user_id: (updatedOrder as { user_id?: string | null }).user_id,
            total_amount: (updatedOrder as { total_amount?: number | string }).total_amount,
            payment_status: "Paid",
            shipping_address_snapshot: snapshot as Record<string, unknown> | null,
          });
          invalidateProductsCache();

          // Asynchronous Shiprocket sync & email dispatch (Customer GST Tax Invoice + Admin Alert)
          syncConfirmedOrderToShiprocket(adminClient, updatedOrder.id).catch(() => {});
          dispatchOrderSuccessEmails(updatedOrder as Order).catch((e) =>
            console.warn("Notice: webhook background email dispatch error:", e)
          );
        } else if (existingOrder?.order_status === "Cancelled") {
          const webhookTxnId = String(paymentEntity?.id || `TXN_${Date.now()}`);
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
      }
    } else if (event.event === "payment.failed") {
      const notes = (paymentEntity?.notes || {}) as Record<string, string | undefined>;
      const orderId = notes.order_id || notes.orderId;

      if (orderId) {
        try {
          const actualOrderId = await resolveOrderUuid(orderId);
          const { data: failedOrder } = await adminClient
            .from("orders")
            .update({
              payment_status: "Failed",
              updated_at: new Date().toISOString(),
            })
            .eq("id", actualOrderId)
            .eq("order_status", "Pending")
            .neq("payment_status", "Paid")
            .select("id, user_id, coupon_code, reward_points_used, gift_card_code, gift_card_amount, shipping_address_snapshot, order_items (product_id, quantity, color, size)")
            .maybeSingle();

          const snap = (failedOrder?.shipping_address_snapshot || {}) as Record<string, unknown>;
          if (failedOrder) {
            if (snap.stock_reserved) {
              const items = (failedOrder.order_items || []) as Array<{
                product_id?: string | null;
                quantity: number;
                color?: string;
                size?: string;
              }>;
              await restoreInventory(
                adminClient,
                items.map((it) => ({
                  product_id: it.product_id || undefined,
                  quantity: it.quantity,
                  color: it.color,
                  size: it.size,
                }))
              );
            }
            if (failedOrder.coupon_code) {
              await decrementCouponUsage(adminClient, failedOrder.coupon_code);
            }
            const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
            const ptsUsed = Math.floor(
              Number((failedOrder as { reward_points_used?: number }).reward_points_used ?? snap.reward_points_used ?? 0)
            );
            if (ptsUsed > 0 && failedOrder.user_id && failedOrder.user_id !== GUEST_SYSTEM_USER_ID) {
              await creditRewardPoints(adminClient, failedOrder.user_id, ptsUsed);
            }
            const gcCode = String(
              (failedOrder as { gift_card_code?: string }).gift_card_code ?? snap.gift_card_code ?? ""
            ).trim();
            const gcAmount = Number(
              (failedOrder as { gift_card_amount?: number }).gift_card_amount ?? snap.gift_card_amount ?? 0
            );
            if (gcCode && gcAmount > 0) {
              await restoreGiftCardBalance(adminClient, gcCode, gcAmount);
            }

            if (snap.stock_reserved || ptsUsed > 0 || gcAmount > 0) {
              await adminClient
                .from("orders")
                .update({
                  shipping_address_snapshot: {
                    ...snap,
                    stock_reserved: false,
                    rewards_restored_on_failure: true,
                  },
                  updated_at: new Date().toISOString(),
                })
                .eq("id", actualOrderId);
            }
          }
        } catch {
          // Ignore
        }
      }
    }

    markWebhookProcessed(eventId);

    return NextResponse.json({
      success: true,
      message: "Webhook processed successfully",
      eventId,
    });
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
