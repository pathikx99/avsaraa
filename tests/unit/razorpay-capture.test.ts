import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchCapture, matchesCapture } from "../../src/lib/razorpayCapture.ts";

const capture = {
  id: "pay_123", order_id: "order_A", amount: 1025, currency: "INR",
  status: "captured", captured: true, amount_refunded: 0,
};
for (const change of [
  { status: "authorized" }, { captured: false }, { amount: 1024 }, { amount: 1026 },
  { currency: "USD" }, { currency: undefined }, { order_id: "order_B" },
  { amount_refunded: 1 }, { id: "pay_other" }, { amount: "1025" },
]) {
  test(`reject mismatched capture ${JSON.stringify(change)}`, () => {
    assert.equal(matchesCapture({ ...capture, ...change }, "order_A", "pay_123", 10.25), false);
  });
}

test("lookup uses fixed payment endpoint, authenticated and uncached", async () => {
  const matched = await fetchCapture("test", "fixture", "order_A", "pay_123", 10.25, async (url, init) => {
    assert.equal(url, "https://api.razorpay.com/v1/payments/pay_123");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.match(new Headers(init?.headers).get("authorization") || "", /^Basic /);
    return Response.json(capture);
  });
  assert.equal(matched, true);
});

test("gateway failure propagates without confirming", async () => {
  await assert.rejects(fetchCapture("test", "fixture", "order_A", "pay_123", 10.25,
    async () => new Response(null, { status: 503 })), /unavailable/);
});

test("invalid identifier never reaches gateway", async () => {
  assert.equal(await fetchCapture("test", "fixture", "order_A", "invalid", 10.25,
    async () => assert.fail("unexpected lookup")), false);
});
