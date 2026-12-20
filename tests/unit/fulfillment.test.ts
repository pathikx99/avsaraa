import { test } from "node:test";
import assert from "node:assert/strict";
import { canFulfillOrder, shouldRestoreInventoryOnCancel } from "../../src/lib/orderLifecycle.ts";

for (const [method, status, expected] of [
  ["Razorpay", "Pending", false], ["Razorpay", "Paid", true],
  ["Razorpay", "Failed", false], ["COD", "Pending", true],
  ["COD", "Refunded", false], ["COD", "Failed", false],
] as const) {
  test(`fulfillment eligibility for ${method} / ${status}`, () => {
    const order = { payment_method: method, payment_status: status };
    assert.equal(canFulfillOrder({ ...order, order_status: "Confirmed" }), expected);
    assert.equal(canFulfillOrder({ ...order, order_status: "Cancelled" }), false);
  });
}

test("released inventory cannot ship or be restored twice after late capture", () => {
  const paid = { payment_status: "Paid", order_status: "Confirmed" };
  const released = { ...paid, shipping_address_snapshot: { stock_reserved: false } };
  assert.equal(canFulfillOrder(released), false);
  assert.equal(shouldRestoreInventoryOnCancel(released), false);
  assert.equal(canFulfillOrder({ ...paid, shipping_address_snapshot: { reservation_conflict: true } }), false);
  assert.equal(canFulfillOrder({ ...paid, shipping_address_snapshot: { stock_reserved: false, pre_order_only: true } }), true);
});
