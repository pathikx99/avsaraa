export interface OrderInventoryState {
  payment_method?: string | null;
  payment_status?: string | null;
  order_status?: string | null;
  stock_reserved?: boolean | null;
  shipping_address_snapshot?: { stock_reserved?: boolean | null } | null;
}

/**
 * Determines whether cancelling an order should restore product inventory.
 * Inventory is deducted immediately upon placement for COD orders, reserved online
 * orders (stock_reserved === true), and Paid/Confirmed orders.
 * Cancelling an unreserved unpaid "Pending" online order must not increment stock.
 */
export function shouldRestoreInventoryOnCancel(order: OrderInventoryState | null | undefined): boolean {
  if (!order) return false;

  const paymentMethod = String(order.payment_method || "").trim().toUpperCase();
  const paymentStatus = String(order.payment_status || "").trim().toLowerCase();
  const orderStatus = String(order.order_status || "").trim();
  const hasStockReservation = Boolean(
    order.stock_reserved || order.shipping_address_snapshot?.stock_reserved
  );

  if (orderStatus === "Cancelled") return false;
  if (hasStockReservation) return true;
  if (paymentMethod === "COD") return true;
  if (paymentStatus === "paid") return true;

  return orderStatus !== "" && orderStatus !== "Pending";
}
