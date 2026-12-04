export interface OrderInventoryState {
  payment_method?: string | null;
  payment_status?: string | null;
  order_status?: string | null;
}

/**
 * Determines whether cancelling an order should restore product inventory.
 * Inventory is deducted immediately upon placement for COD orders, and only
 * upon successful payment capture/order confirmation for online (Razorpay) orders.
 * Cancelling an unpaid "Pending" online order must not increment stock.
 */
export function shouldRestoreInventoryOnCancel(order: OrderInventoryState | null | undefined): boolean {
  if (!order) return false;

  const paymentMethod = String(order.payment_method || "").trim().toUpperCase();
  const paymentStatus = String(order.payment_status || "").trim().toLowerCase();
  const orderStatus = String(order.order_status || "").trim();

  if (orderStatus === "Cancelled") return false;
  if (paymentMethod === "COD") return true;
  if (paymentStatus === "paid") return true;

  return orderStatus !== "" && orderStatus !== "Pending";
}
