export type ReservationState = "none" | "reserved" | "released" | "committed" | "conflict";

export interface OrderInventoryState {
  payment_method?: string | null;
  payment_status?: string | null;
  order_status?: string | null;
  stock_reserved?: boolean | null;
  reservation_state?: ReservationState | string | null;
  shipping_address_snapshot?: {
    stock_reserved?: boolean | null;
    reservation_conflict?: boolean;
    pre_order_only?: boolean | null;
    pre_order_item_keys?: string[] | null;
  } | null;
}

export interface OrderItemPreOrderLike {
  product_id?: string | null;
  color?: string | null;
  size?: string | null;
  is_pre_order?: boolean | null;
}

/**
 * Builds a normalized key for matching order items against persisted pre-order item keys
 * stored in `shipping_address_snapshot.pre_order_item_keys`.
 */
export function buildPreOrderItemKey(item: {
  product_id?: string | null;
  color?: string | null;
  size?: string | null;
}): string {
  return `${String(item.product_id || "").trim()}::${String(item.color || "").trim().toLowerCase()}::${String(item.size || "").trim().toLowerCase()}`;
}

/**
 * Filters out pre-order items whose stock was never deducted on order placement,
 * preventing cancellation or release handlers from creating phantom inventory.
 */
export function filterRestorableOrderItems<T extends OrderItemPreOrderLike>(
  items: T[],
  snapshot?: Record<string, unknown> | null
): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  if (snapshot?.pre_order_only === true) return [];
  const rawKeys = Array.isArray(snapshot?.pre_order_item_keys)
    ? (snapshot.pre_order_item_keys as unknown[]).filter((k): k is string => typeof k === "string" && k.length > 0)
    : [];
  const preOrderKeySet = new Set(rawKeys);
  return items.filter((item) => {
    if (item.is_pre_order) return false;
    if (preOrderKeySet.size > 0 && preOrderKeySet.has(buildPreOrderItemKey(item))) {
      return false;
    }
    return true;
  });
}

/**
 * Determines whether cancelling an order should restore product inventory.
 * Inventory is deducted immediately upon placement for COD orders, reserved online
 * orders (stock_reserved === true), and Paid/Confirmed orders.
 * Cancelling an unreserved unpaid "Pending" online order or pre-order-only order must not increment stock.
 */
export function shouldRestoreInventoryOnCancel(order: OrderInventoryState | null | undefined): boolean {
  if (!order) return false;
  if (order.shipping_address_snapshot?.pre_order_only === true) return false;

  const paymentMethod = String(order.payment_method || "").trim().toUpperCase();
  const paymentStatus = String(order.payment_status || "").trim().toLowerCase();
  const orderStatus = String(order.order_status || "").trim();
  const hasStockReservation = Boolean(
    order.stock_reserved || order.shipping_address_snapshot?.stock_reserved
  );

  if (orderStatus === "Cancelled") return false;
  if (order.reservation_state === "released") return false;
  if (order.reservation_state === "reserved" || order.reservation_state === "committed") return true;
  if (hasStockReservation) return true;
  if (order.shipping_address_snapshot?.stock_reserved === false) return false;
  if (paymentMethod === "COD") return true;
  if (paymentStatus === "paid") return true;

  return orderStatus !== "" && orderStatus !== "Pending";
}

/** Only collected payments and outstanding cash on delivery may enter fulfillment. */
export function canFulfillOrder(order: OrderInventoryState): boolean {
  const snapshot = order.shipping_address_snapshot;
  if (order.reservation_state === "conflict") {
    return false;
  }
  if (order.reservation_state === "released" && !snapshot?.pre_order_only) {
    return false;
  }
  if (snapshot?.reservation_conflict || (snapshot?.stock_reserved === false && !snapshot.pre_order_only)) {
    return false;
  }
  return order.order_status !== "Cancelled" &&
    (order.payment_status === "Paid" ||
      (order.payment_method === "COD" && order.payment_status === "Pending"));
}
