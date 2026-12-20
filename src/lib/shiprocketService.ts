import { canFulfillOrder } from "@/lib/orderLifecycle";
import "server-only";
import type { Order } from "@/types/order";
import { reportCriticalError } from "@/lib/monitoring";

let cachedToken: { token: string; expiresAt: number } | null = null;
let inFlightAuthPromise: Promise<{ token?: string; error?: string; configured: boolean }> | null = null;

export interface ShiprocketShipmentResult {
  success: boolean;
  configured: boolean;
  shiprocketOrderId?: string | number;
  shipmentId?: string | number;
  awbCode?: string;
  courierName?: string;
  labelUrl?: string;
  message: string;
}

export interface ShiprocketReversePickupResult {
  success: boolean;
  configured: boolean;
  returnOrderId?: string | number;
  shipmentId?: string | number;
  awbCode?: string;
  courierName?: string;
  message: string;
}

export async function authenticateShiprocket(forceRefresh = false): Promise<{ token?: string; error?: string; configured: boolean }> {
  const directToken = process.env.SHIPROCKET_API_TOKEN?.trim();
  if (directToken) {
    return { configured: true, token: directToken };
  }

  const email = process.env.SHIPROCKET_EMAIL?.trim();
  const password = process.env.SHIPROCKET_PASSWORD?.trim();
  if (!email || !password) {
    return { configured: false, error: "Shiprocket credentials are not configured." };
  }

  if (!forceRefresh && cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return { configured: true, token: cachedToken.token };
  }

  if (inFlightAuthPromise) {
    return inFlightAuthPromise;
  }

  inFlightAuthPromise = (async () => {
    try {
      const res = await fetch("https://apiv2.shiprocket.in/v1/external/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        return {
          configured: true,
          error: data?.message || `Shiprocket login failed (${res.status}).`,
        };
      }
      cachedToken = {
        token: String(data.token),
        expiresAt: Date.now() + 8 * 24 * 60 * 60 * 1000, // ~8 days (tokens last 10 days)
      };
      return { configured: true, token: cachedToken.token };
    } catch (err) {
      return {
        configured: true,
        error: err instanceof Error ? err.message : "Shiprocket network error.",
      };
    } finally {
      inFlightAuthPromise = null;
    }
  })();

  return inFlightAuthPromise;
}

async function fetchShiprocketWithTokenRetry(
  url: string,
  init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> },
  initialToken: string
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${initialToken}`,
      "Content-Type": "application/json",
    },
  });
  if (res.status === 401) {
    cachedToken = null;
    const refreshed = await authenticateShiprocket(true);
    if (refreshed.token) {
      return fetch(url, {
        ...init,
        headers: {
          ...(init.headers || {}),
          Authorization: `Bearer ${refreshed.token}`,
          "Content-Type": "application/json",
        },
      });
    }
  }
  return res;
}

/**
 * Creates a Shiprocket ad-hoc order, attempts AWB assignment, and generates shipping label URL.
 */
export async function createShiprocketShipment(
  order: Order,
  options?: { isExchange?: boolean; overrideItems?: Array<{ name: string; sku: string; units: number; price: number }> }
): Promise<ShiprocketShipmentResult> {
  const auth = await authenticateShiprocket();
  if (!auth.configured || !auth.token) {
    return {
      success: false,
      configured: auth.configured,
      message: auth.error || "Shiprocket is not configured.",
    };
  }

  const snap = order.shipping_address_snapshot;
  const fullName = (snap?.recipient_name || "Avsaraa Customer").trim();
  const [firstName, ...restName] = fullName.split(" ");
  const lastName = restName.join(" ") || "-";
  const cleanPhone = String(snap?.phone_number || "9999999999").replace(/\D/g, "").slice(-10) || "9999999999";

  const itemsPayload = options?.overrideItems
    ? options.overrideItems.map((i) => ({
        name: i.name,
        sku: i.sku,
        units: i.units,
        selling_price: i.price,
      }))
    : (order.order_items || []).map((item, idx) => ({
        name: `${item.product_name}${item.color ? ` (${item.color})` : ""}${item.size ? ` - ${item.size}` : ""}`,
        sku: `${item.product_id || "AVS"}-${idx + 1}`,
        units: item.quantity || 1,
        selling_price: Number(item.unit_price || 0),
      }));

  if (itemsPayload.length === 0) {
    itemsPayload.push({
      name: `Avsaraa Order ${order.order_number}`,
      sku: order.order_number,
      units: 1,
      selling_price: Number(order.total_amount || 1000),
    });
  }

  const suffix = options?.isExchange ? `-EXC-${Date.now().toString().slice(-4)}` : "";

  try {
    const createRes = await fetchShiprocketWithTokenRetry(
      "https://apiv2.shiprocket.in/v1/external/orders/create/adhoc",
      {
        method: "POST",
        body: JSON.stringify({
          order_id: `${order.order_number}${suffix}`,
          order_date: new Date().toISOString().slice(0, 16).replace("T", " "),
          pickup_location: process.env.SHIPROCKET_PICKUP_LOCATION || "Primary",
          billing_customer_name: firstName,
          billing_last_name: lastName,
          billing_address: snap?.address_line1 || "Customer Address",
          billing_address_2: snap?.address_line2 || "",
          billing_city: snap?.city || "Surat",
          billing_pincode: snap?.postal_code || "395007",
          billing_state: snap?.state || "Gujarat",
          billing_country: snap?.country || "India",
          billing_email: snap?.email || "orders@avsaraa.in",
          billing_phone: cleanPhone,
          shipping_is_billing: true,
          order_items: itemsPayload,
          payment_method: !options?.isExchange && order.payment_method === "COD" ? "COD" : "Prepaid",
          sub_total: options?.isExchange ? 0 : Number(order.total_amount || 0),
          length: 34,
          breadth: 26,
          height: 6,
          weight: 0.65,
        }),
        signal: AbortSignal.timeout(10000),
      },
      auth.token
    );

    const createData = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !createData?.shipment_id) {
      return {
        success: false,
        configured: true,
        message: createData?.message || `Shiprocket order creation failed (${createRes.status}).`,
      };
    }

    const shiprocketOrderId = createData.order_id;
    const shipmentId = createData.shipment_id;
    let awbCode = createData.awb_code ? String(createData.awb_code) : undefined;
    let courierName = createData.courier_name ? String(createData.courier_name) : undefined;
    let labelUrl: string | undefined;

    // Attempt automatic AWB assignment
    try {
      const awbRes = await fetchShiprocketWithTokenRetry(
        "https://apiv2.shiprocket.in/v1/external/courier/assign/awb",
        {
          method: "POST",
          body: JSON.stringify({ shipment_id: shipmentId }),
          signal: AbortSignal.timeout(8000),
        },
        auth.token
      );
      const awbData = await awbRes.json().catch(() => ({}));
      const assigned = awbData?.response?.data;
      if (assigned?.awb_code) {
        awbCode = String(assigned.awb_code);
        courierName = assigned.courier_name ? String(assigned.courier_name) : courierName;
      }
    } catch {
      // AWB may be assigned manually in Shiprocket dashboard if wallet/courier pending
    }

    // Attempt shipping label PDF generation
    if (shipmentId) {
      try {
        const labelRes = await fetchShiprocketWithTokenRetry(
          "https://apiv2.shiprocket.in/v1/external/courier/generate/label",
          {
            method: "POST",
            body: JSON.stringify({ shipment_id: [shipmentId] }),
            signal: AbortSignal.timeout(8000),
          },
          auth.token
        );
        const labelData = await labelRes.json().catch(() => ({}));
        if (labelData?.label_url) {
          labelUrl = String(labelData.label_url);
        }
      } catch {
        // Optional label
      }
    }

    return {
      success: true,
      configured: true,
      shiprocketOrderId,
      shipmentId,
      awbCode,
      courierName: courierName || "Shiprocket Express",
      labelUrl,
      message: awbCode
        ? `Shiprocket shipment created with AWB ${awbCode}.`
        : `Shiprocket shipment #${shipmentId} created (assign AWB in Shiprocket once wallet/courier is ready).`,
    };
  } catch (err) {
    await reportCriticalError({
      scope: "shiprocket.create_shipment",
      message: "Unhandled error while creating Shiprocket forward shipment",
      error: err,
      meta: { orderNumber: order.order_number, isExchange: Boolean(options?.isExchange) },
    });
    return {
      success: false,
      configured: true,
      message: err instanceof Error ? err.message : "Shiprocket shipment error.",
    };
  }
}

/**
 * Creates a Shiprocket reverse pickup return shipment so original items are collected from customer
 * automatically when an exchange is approved.
 */
export async function createShiprocketReversePickup(
  order: Order,
  options?: { itemName?: string; sku?: string; units?: number; price?: number }
): Promise<ShiprocketReversePickupResult> {
  const auth = await authenticateShiprocket();
  if (!auth.configured || !auth.token) {
    return {
      success: false,
      configured: auth.configured,
      message: auth.error || "Shiprocket is not configured.",
    };
  }

  const snap = order.shipping_address_snapshot;
  const fullName = (snap?.recipient_name || "Avsaraa Customer").trim();
  const [firstName, ...restName] = fullName.split(" ");
  const lastName = restName.join(" ") || "-";
  const cleanPhone = String(snap?.phone_number || "9999999999").replace(/\D/g, "").slice(-10) || "9999999999";

  const firstItem = order.order_items?.[0];
  const itemName = options?.itemName || firstItem?.product_name || `Avsaraa Exchange Pickup #${order.order_number}`;
  const itemSku = options?.sku || `${firstItem?.product_id || "AVS"}-RET`;
  const units = Math.max(1, Number(options?.units || firstItem?.quantity || 1));
  const sellingPrice = Math.max(1, Number(options?.price || firstItem?.unit_price || order.total_amount || 1000));

  try {
    const res = await fetchShiprocketWithTokenRetry(
      "https://apiv2.shiprocket.in/v1/external/orders/create/return",
      {
        method: "POST",
        body: JSON.stringify({
          order_id: `${order.order_number}-RET-${Date.now().toString().slice(-4)}`,
          order_date: new Date().toISOString().slice(0, 10),
          pickup_customer_name: firstName,
          pickup_last_name: lastName,
          pickup_address: snap?.address_line1 || "Customer Address",
          pickup_address_2: snap?.address_line2 || "",
          pickup_city: snap?.city || "Surat",
          pickup_state: snap?.state || "Gujarat",
          pickup_country: snap?.country || "India",
          pickup_pincode: snap?.postal_code || "395007",
          pickup_email: snap?.email || "orders@avsaraa.in",
          pickup_phone: cleanPhone,
          shipping_customer_name: process.env.SHIPROCKET_PICKUP_NAME || "Avsaraa Atelier",
          shipping_address: process.env.SHIPROCKET_PICKUP_ADDRESS || "Avsaraa Studio Warehouse",
          shipping_city: process.env.SHIPROCKET_PICKUP_CITY || "Surat",
          shipping_pincode: process.env.SHIPROCKET_PICKUP_PINCODE || "395007",
          shipping_country: "India",
          shipping_state: process.env.SHIPROCKET_PICKUP_STATE || "Gujarat",
          shipping_email: process.env.ADMIN_NOTIFICATION_EMAIL || "orders@avsaraa.in",
          shipping_phone: process.env.SHIPROCKET_PICKUP_PHONE || "9999999999",
          order_items: [
            {
              name: itemName,
              sku: itemSku,
              units,
              selling_price: sellingPrice,
            },
          ],
          payment_method: "Prepaid",
          sub_total: sellingPrice,
          length: 34,
          breadth: 26,
          height: 6,
          weight: 0.65,
        }),
        signal: AbortSignal.timeout(10000),
      },
      auth.token
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok || (!data?.shipment_id && !data?.order_id)) {
      return {
        success: false,
        configured: true,
        message: data?.message || `Shiprocket reverse pickup failed (${res.status}).`,
      };
    }

    const shipmentId = data.shipment_id;
    let awbCode = data.awb_code ? String(data.awb_code) : undefined;
    let courierName = data.courier_name ? String(data.courier_name) : undefined;

    if (shipmentId && !awbCode) {
      try {
        const awbRes = await fetch("https://apiv2.shiprocket.in/v1/external/courier/assign/awb", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${auth.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ shipment_id: shipmentId, is_return: 1 }),
          signal: AbortSignal.timeout(8000),
        });
        const awbData = await awbRes.json().catch(() => ({}));
        const assigned = awbData?.response?.data;
        if (assigned?.awb_code) {
          awbCode = String(assigned.awb_code);
          courierName = assigned.courier_name ? String(assigned.courier_name) : courierName;
        }
      } catch {
        // Optional reverse AWB generation
      }
    }

    return {
      success: true,
      configured: true,
      returnOrderId: data.order_id,
      shipmentId,
      awbCode,
      courierName: courierName || "Shiprocket Reverse Express",
      message: awbCode
        ? `Reverse pickup scheduled (AWB ${awbCode}).`
        : `Reverse pickup order #${data.order_id || shipmentId} scheduled.`,
    };
  } catch (err) {
    await reportCriticalError({
      scope: "shiprocket.create_reverse_pickup",
      message: "Unhandled error while creating Shiprocket reverse pickup",
      error: err,
      meta: { orderNumber: order.order_number },
    });
    return {
      success: false,
      configured: true,
      message: err instanceof Error ? err.message : "Shiprocket reverse pickup error.",
    };
  }
}

/**
 * Cancels an order and/or AWB shipment inside Shiprocket when an Avsaraa order is cancelled.
 */
export async function cancelShiprocketForOrder(params: {
  shiprocketOrderId?: string | number | null;
  awbCode?: string | null;
}): Promise<{ success: boolean; configured: boolean; message: string }> {
  const { shiprocketOrderId, awbCode } = params;
  if (!shiprocketOrderId && !awbCode) {
    return { success: true, configured: true, message: "No Shiprocket shipment linked." };
  }

  const auth = await authenticateShiprocket();
  if (!auth.configured || !auth.token) {
    return { success: false, configured: auth.configured, message: auth.error || "Shiprocket is not configured." };
  }

  try {
    if (awbCode && !String(awbCode).startsWith("BLUEDART-") && !String(awbCode).startsWith("BD-")) {
      await fetchShiprocketWithTokenRetry(
        "https://apiv2.shiprocket.in/v1/external/orders/cancel/shipment/awbs",
        {
          method: "POST",
          body: JSON.stringify({ awbs: [String(awbCode)] }),
          signal: AbortSignal.timeout(8000),
        },
        auth.token
      ).catch(() => null);
    }

    if (shiprocketOrderId) {
      const numericId = Number(shiprocketOrderId);
      const idPayload = Number.isFinite(numericId) && numericId > 0 ? numericId : shiprocketOrderId;
      const res = await fetchShiprocketWithTokenRetry(
        "https://apiv2.shiprocket.in/v1/external/orders/cancel",
        {
          method: "POST",
          body: JSON.stringify({ ids: [idPayload] }),
          signal: AbortSignal.timeout(8000),
        },
        auth.token
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return {
          success: false,
          configured: true,
          message: errData?.message || `Shiprocket cancel failed (${res.status}).`,
        };
      }
    }

    return { success: true, configured: true, message: "Cancelled in Shiprocket." };
  } catch (err) {
    return {
      success: false,
      configured: true,
      message: err instanceof Error ? err.message : "Shiprocket cancel error.",
    };
  }
}

/**
 * Idempotently pushes a confirmed order to Shiprocket (creating order, assigning AWB & label)
 * without duplicating shipments across concurrent verify + webhook calls.
 */
export async function syncConfirmedOrderToShiprocket(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  orderId: string
): Promise<ShiprocketShipmentResult | null> {
  if (!adminClient || !orderId) return null;

  const auth = await authenticateShiprocket();
  if (!auth.configured || !auth.token) {
    return null;
  }

  try {
    const { data: order } = await adminClient
      .from("orders")
      .select("*, order_items (*)")
      .eq("id", orderId)
      .maybeSingle();

    if (!order || !canFulfillOrder(order)) {
      return null;
    }

    const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
    if (snap.shiprocket_shipment_id || snap.shiprocket_order_id) {
      return null;
    }

    // Atomic optimistic claim so concurrent verify & webhook don't create duplicate Shiprocket orders
    const claimMarker = new Date().toISOString();
    const { data: claimed } = await adminClient
      .from("orders")
      .update({
        shipping_address_snapshot: {
          ...snap,
          shiprocket_sync_started_at: claimMarker,
        },
      })
      .eq("id", order.id)
      .eq("order_status", order.order_status)
      .eq("payment_status", order.payment_status)
      .is("shipping_address_snapshot->shiprocket_sync_started_at", null)
      .is("shipping_address_snapshot->shiprocket_shipment_id", null)
      .select("id")
      .maybeSingle();

    if (!claimed) {
      return null;
    }

    const result = await createShiprocketShipment(order as Order);
    if (!result.success) {
      // Clear lock marker so admin can retry later
      await adminClient
        .from("orders")
        .update({
          shipping_address_snapshot: {
            ...snap,
            shiprocket_last_error: result.message,
          },
        })
        .eq("id", order.id);
      return result;
    }

    const nextSnap = {
      ...snap,
      shiprocket_sync_started_at: claimMarker,
      shiprocket_order_id: result.shiprocketOrderId || null,
      shiprocket_shipment_id: result.shipmentId || null,
      shiprocket_awb: result.awbCode || null,
      shiprocket_label_url: result.labelUrl || null,
    };

    const nextStatus =
      result.awbCode && (order.order_status === "Confirmed" || order.order_status === "Processing")
        ? "Dispatched"
        : order.order_status;

    const { data: synced, error: syncError } = await adminClient
      .from("orders")
      .update({
        order_status: nextStatus,
        courier_partner: result.courierName || order.courier_partner,
        ...(result.awbCode ? { tracking_number: result.awbCode } : {}),
        shipping_address_snapshot: nextSnap,
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      .eq("order_status", order.order_status)
      .eq("payment_status", order.payment_status)
      .select("id")
      .maybeSingle();
    if (syncError || !synced) throw new Error("Shipment requires reconciliation after order change.");

    return result;
  } catch (err) {
    console.warn("Shiprocket auto-sync notice:", err);
    return null;
  }
}
