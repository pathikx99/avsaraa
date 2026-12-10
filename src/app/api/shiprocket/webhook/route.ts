import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import {
  processedWebhooksMemory,
  markWebhookProcessed,
  mapShiprocketStatusToOrderStatus,
} from "@/lib/webhooks";
import { shouldRestoreInventoryOnCancel } from "@/lib/orderLifecycle";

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

    // Deduplication via in-memory and database
    if (processedWebhooksMemory.has(eventId)) {
      return NextResponse.json({
        success: true,
        message: "Duplicate Shiprocket event acknowledged.",
        eventId,
      });
    }

    const adminClient = getAdminSupabaseClient();
    try {
      const { error: dedupErr } = await adminClient.from("processed_webhooks").insert({
        webhook_id: eventId,
        source: "shiprocket",
        payload: event,
        processed_at: new Date().toISOString(),
      });

      if (dedupErr && dedupErr.code === "23505") {
        markWebhookProcessed(eventId);
        return NextResponse.json({
          success: true,
          message: "Duplicate Shiprocket event handled.",
          eventId,
        });
      }
    } catch {
      // Memory fallback
    }

    // Map Shiprocket status to Avsaraa order_status using safe exact/negative-aware mapper
    const orderId = event.order_id || event.custom_order_id;
    const mappedStatus = mapShiprocketStatusToOrderStatus(event.current_status);

    if (orderId && mappedStatus) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId);
      const lookupColumn = isUuid ? "id" : "order_number";
      const { data: existingOrder } = await adminClient
        .from("orders")
        .select("id, order_status, payment_status, payment_method")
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
          const updatePayload: Record<string, unknown> = {
            order_status: mappedStatus,
            courier_partner: event.courier_name || "Shiprocket Express",
            tracking_number: event.awb || event.tracking_number,
            updated_at: new Date().toISOString(),
          };

          if (mappedStatus === "Delivered" && existingOrder.payment_method === "COD") {
            updatePayload.payment_status = "Paid";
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

          // Sync COD settlement row on Delivered webhook (COD orders only)
          if (updatedOrder && mappedStatus === "Delivered" && existingOrder.payment_method === "COD") {
            await adminClient
              .from("payments")
              .update({ status: "Paid" })
              .eq("order_id", existingOrder.id)
              .neq("status", "Paid");
          }

          // Atomically restore inventory only if this webhook transitioned a stock-deducted order -> Cancelled
          if (updatedOrder && mappedStatus === "Cancelled" && shouldRestoreInventoryOnCancel(existingOrder)) {
            const { data: items } = await adminClient
              .from("order_items")
              .select("product_id, quantity")
              .eq("order_id", existingOrder.id);
            if (items) {
              for (const item of items) {
                if (item.product_id) {
                  await adminClient.rpc("increment_stock", { p_id: item.product_id, p_qty: item.quantity });
                }
              }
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
    console.error("Shiprocket webhook error:", err);
    return NextResponse.json({ success: false, error: "Webhook processing failed." }, { status: 500 });
  }
}
