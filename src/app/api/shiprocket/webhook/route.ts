import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import {
  markWebhookProcessed,
  mapShiprocketStatusToOrderStatus,
  claimWebhookEventDb,
} from "@/lib/webhooks";
import { reportCriticalError } from "@/lib/monitoring";
import { shouldRestoreInventoryOnCancel } from "@/lib/orderLifecycle";
import { restoreInventory } from "@/lib/inventory";
import { awardOrderRewardPointsOnce } from "@/lib/rewardsAndGiftCards";

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function GET() {
  return NextResponse.json({
    success: true,
    message: "Fulfillment & tracking webhook endpoint active. Send POST requests with payload.",
  });
}

export async function POST(request: Request) {
  try {
    // 1. Authenticate Shiprocket Webhook token/secret across supported auth types
    const authHeader = request.headers.get("authorization") || "";
    const bearerOrTokenMatch = authHeader.replace(/^(Bearer|Token)\s+/i, "").trim();

    const incomingToken =
      request.headers.get("x-api-key") ||
      request.headers.get("x-shiprocket-token") ||
      request.headers.get("token") ||
      bearerOrTokenMatch;

    const expectedSecret =
      process.env.SHIPROCKET_WEBHOOK_TOKEN ||
      process.env.SHIPROCKET_WEBHOOK_SECRET ||
      (process.env.NODE_ENV !== "production" ? "avsaraa_test_shiprocket_token_2026" : "");

    if (!expectedSecret || !incomingToken || !timingSafeMatch(incomingToken, expectedSecret)) {
      return NextResponse.json(
        { success: false, error: "Unauthorized webhook request: missing or invalid credentials." },
        { status: 401 }
      );
    }

    interface ShiprocketWebhookPayload {
      event_id?: string;
      awb?: string;
      order_id?: string;
      custom_order_id?: string;
      current_status?: string;
      current_timestamp?: string;
      etd?: string;
      updated_at?: string;
      courier_name?: string;
      tracking_number?: string;
      [key: string]: unknown;
    }

    let event: ShiprocketWebhookPayload;
    try {
      event = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON webhook payload." },
        { status: 400 }
      );
    }
    const fallbackParts = [
      event.awb || event.tracking_number,
      event.current_status,
      event.current_timestamp || event.etd || event.updated_at,
    ].filter(Boolean);
    const deterministicHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(event))
      .digest("hex")
      .slice(0, 24);
    const eventId = String(
      event.event_id || (fallbackParts.length >= 2 ? fallbackParts.join(":") : `ship_${deterministicHash}`)
    );

    // Database-first idempotency guard
    const adminClient = getAdminSupabaseClient();
    const claim = await claimWebhookEventDb(adminClient, {
      webhookId: eventId,
      source: "shiprocket",
      payload: event,
    });
    if (claim.alreadyProcessed) {
      return NextResponse.json({
        success: true,
        message: "Duplicate Shiprocket event handled.",
        eventId,
      });
    }
    if (!claim.claimed) {
      return NextResponse.json(
        { success: false, error: "Temporary error verifying webhook idempotency." },
        { status: 503 }
      );
    }

    // Map Shiprocket status to Avsaraa order_status using safe exact/negative-aware mapper
    const orderId = event.order_id || event.custom_order_id;
    const mappedStatus = mapShiprocketStatusToOrderStatus(event.current_status);

    if (orderId && mappedStatus) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId);
      const lookupColumn = isUuid ? "id" : "order_number";
      const { data: existingOrder } = await adminClient
        .from("orders")
        .select("id, user_id, total_amount, order_status, payment_status, payment_method, delivered_at, shipping_address_snapshot")
        .eq(lookupColumn, orderId)
        .maybeSingle();

      if (
        existingOrder &&
        existingOrder.order_status !== "Cancelled" &&
        existingOrder.order_status !== "Exchanged" &&
        existingOrder.order_status !== "Exchange Requested"
      ) {
        const STATUS_RANK: Record<string, number> = {
          Pending: 0,
          Confirmed: 1,
          Processing: 2,
          Dispatched: 3,
          "Out for Delivery": 4,
          Delivered: 5,
        };
        const currentRank = STATUS_RANK[existingOrder.order_status] ?? 0;
        const nextRank = STATUS_RANK[mappedStatus] ?? 0;
        const isMonotonicForward = mappedStatus === "Cancelled" || nextRank >= currentRank;

        if (isMonotonicForward) {
          const nowIso = new Date().toISOString();
          const existingSnap =
            existingOrder.shipping_address_snapshot && typeof existingOrder.shipping_address_snapshot === "object"
              ? { ...(existingOrder.shipping_address_snapshot as Record<string, unknown>) }
              : {};
          const updatePayload: Record<string, unknown> = {
            order_status: mappedStatus,
            courier_partner: event.courier_name || "Shiprocket Express",
            tracking_number: event.awb || event.tracking_number,
            updated_at: nowIso,
          };

          if (mappedStatus === "Delivered") {
            const deliveredStamp =
              (typeof existingSnap.delivered_at === "string" && existingSnap.delivered_at) ||
              existingOrder.delivered_at ||
              nowIso;
            updatePayload.delivered_at = deliveredStamp;
            updatePayload.shipping_address_snapshot = {
              ...existingSnap,
              delivered_at: deliveredStamp,
            };
            if (existingOrder.payment_method === "COD") {
              updatePayload.payment_status = "Paid";
            }
          }

          let updateQuery = adminClient
            .from("orders")
            .update(updatePayload)
            .eq("id", existingOrder.id)
            .eq("order_status", existingOrder.order_status);

          if (mappedStatus === "Cancelled") {
            updateQuery = updateQuery.neq("order_status", "Cancelled");
          }

          const { data: updatedOrder } = await updateQuery.select("id").maybeSingle();

          // Sync COD settlement row & idempotent loyalty points on Delivered webhook
          if (updatedOrder && mappedStatus === "Delivered") {
            if (existingOrder.payment_method === "COD") {
              await adminClient
                .from("payments")
                .update({ status: "Paid" })
                .eq("order_id", existingOrder.id)
                .neq("status", "Paid");
            }
            if (existingOrder.payment_method === "COD" || existingOrder.payment_status === "Paid") {
              await awardOrderRewardPointsOnce(adminClient, {
                id: existingOrder.id,
                user_id: existingOrder.user_id,
                total_amount: existingOrder.total_amount,
                payment_status: "Paid",
                shipping_address_snapshot:
                  (updatePayload.shipping_address_snapshot as Record<string, unknown> | undefined) ?? existingSnap,
              });
            }
          }

          // Atomically restore inventory (aggregate + variants) only if this webhook transitioned a stock-deducted order -> Cancelled
          if (updatedOrder && mappedStatus === "Cancelled" && shouldRestoreInventoryOnCancel(existingOrder)) {
            const { data: items } = await adminClient
              .from("order_items")
              .select("product_id, quantity, color, size")
              .eq("order_id", existingOrder.id);
            if (items && items.length > 0) {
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
          }
        }
      }
    }

    markWebhookProcessed(eventId);

    return NextResponse.json({
      success: true,
      message: "Shiprocket webhook processed.",
      eventId,
    });
  } catch (err: unknown) {
    await reportCriticalError({
      scope: "shiprocket.webhook",
      severity: "critical",
      message: "Unhandled exception in Shiprocket webhook handler",
      error: err,
    });
    return NextResponse.json({ success: false, error: "Webhook processing failed." }, { status: 500 });
  }
}
