import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { calculateExchangeAdjustment } from "../../src/lib/exchangePricing.ts";

describe("Exchange pricing & adjustment (both directions)", () => {
  it("handles ₹1,500 → ₹1,200 (lower price) without coupon: ₹300 store credit", () => {
    const res = calculateExchangeAdjustment({
      paidUnitPrice: 1500,
      replacementUnitPrice: 1200,
      quantity: 1,
      orderSubtotal: 1500,
      orderDiscountAmount: 0,
      giftCardAmount: 0,
    });
    assert.equal(res.direction, "lower");
    assert.equal(res.effectivePaidUnitPrice, 1500);
    assert.equal(res.storeCreditPerUnit, 300);
    assert.equal(res.storeCreditTotal, 300);
    assert.equal(res.topUpTotal, 0);
    assert.equal(res.topUpPaise, 0);
  });

  it("handles ₹1,500 → ₹1,200 with 10% coupon (₹1,350 net paid): ₹150 store credit", () => {
    const res = calculateExchangeAdjustment({
      paidUnitPrice: 1500,
      replacementUnitPrice: 1200,
      quantity: 1,
      orderSubtotal: 1500,
      orderDiscountAmount: 150,
      giftCardAmount: 0,
    });
    assert.equal(res.direction, "lower");
    assert.equal(res.effectivePaidUnitPrice, 1350);
    assert.equal(res.storeCreditTotal, 150);
    assert.equal(res.topUpTotal, 0);
  });

  it("preserves gift card face value on ₹1,500 → ₹1,200 (₹500 gift card + ₹1,000 paid): ₹300 store credit", () => {
    const res = calculateExchangeAdjustment({
      paidUnitPrice: 1500,
      replacementUnitPrice: 1200,
      quantity: 1,
      orderSubtotal: 1500,
      orderDiscountAmount: 500,
      giftCardAmount: 500,
    });
    assert.equal(res.direction, "lower");
    assert.equal(res.effectivePaidUnitPrice, 1500);
    assert.equal(res.storeCreditTotal, 300);
  });

  it("handles ₹1,200 → ₹1,500 (higher price) without coupon: ₹300 top-up (30000 paise)", () => {
    const res = calculateExchangeAdjustment({
      paidUnitPrice: 1200,
      replacementUnitPrice: 1500,
      quantity: 1,
      orderSubtotal: 1200,
      orderDiscountAmount: 0,
      giftCardAmount: 0,
    });
    assert.equal(res.direction, "higher");
    assert.equal(res.effectivePaidUnitPrice, 1200);
    assert.equal(res.topUpPerUnit, 300);
    assert.equal(res.topUpTotal, 300);
    assert.equal(res.topUpPaise, 30000);
    assert.equal(res.storeCreditTotal, 0);
  });

  it("handles ₹1,200 → ₹1,500 with 10% coupon (₹1,080 net paid): ₹420 top-up (42000 paise)", () => {
    const res = calculateExchangeAdjustment({
      paidUnitPrice: 1200,
      replacementUnitPrice: 1500,
      quantity: 1,
      orderSubtotal: 1200,
      orderDiscountAmount: 120,
      giftCardAmount: 0,
    });
    assert.equal(res.direction, "higher");
    assert.equal(res.effectivePaidUnitPrice, 1080);
    assert.equal(res.topUpPerUnit, 420);
    assert.equal(res.topUpTotal, 420);
    assert.equal(res.topUpPaise, 42000);
  });

  it("scales both directions properly by item quantity", () => {
    const lower = calculateExchangeAdjustment({
      paidUnitPrice: 1500,
      replacementUnitPrice: 1200,
      quantity: 2,
    });
    assert.equal(lower.storeCreditTotal, 600);

    const higher = calculateExchangeAdjustment({
      paidUnitPrice: 1200,
      replacementUnitPrice: 1500,
      quantity: 2,
    });
    assert.equal(higher.topUpTotal, 600);
    assert.equal(higher.topUpPaise, 60000);
  });

  it("handles equal price and sub-₹1 rounding edges cleanly", () => {
    const equal = calculateExchangeAdjustment({
      paidUnitPrice: 1500,
      replacementUnitPrice: 1500,
      quantity: 1,
    });
    assert.equal(equal.direction, "equal");
    assert.equal(equal.storeCreditTotal, 0);
    assert.equal(equal.topUpTotal, 0);

    const tinyDiff = calculateExchangeAdjustment({
      paidUnitPrice: 1200,
      replacementUnitPrice: 1200.5,
      quantity: 1,
    });
    assert.equal(tinyDiff.direction, "equal");
    assert.equal(tinyDiff.topUpTotal, 0);
    assert.equal(tinyDiff.topUpPaise, 0);
  });

  it("enforces security, capture verification, and idempotency on exchange top-up & approval", () => {
    const exchangeSrc = fs.readFileSync(
      path.resolve("src/app/api/orders/[id]/exchange/route.ts"),
      "utf-8"
    );
    const verifySrc = fs.readFileSync(
      path.resolve("src/app/api/orders/[id]/exchange/verify-topup/route.ts"),
      "utf-8"
    );
    const accountTabSrc = fs.readFileSync(
      path.resolve("src/components/account/OrdersAccountTab.tsx"),
      "utf-8"
    );
    const adminTabSrc = fs.readFileSync(
      path.resolve("src/components/admin/OrdersAdminTab.tsx"),
      "utf-8"
    );

    // Exchange POST uses shared helper & keeps order Delivered until top-up paid
    assert.match(exchangeSrc, /calculateExchangeAdjustment/);
    assert.match(exchangeSrc, /Pending Top-Up Payment/);
    // Admin PATCH blocks unpaid top-up approval & prevents duplicate store credit issuance
    assert.match(exchangeSrc, /top_up_status !== "paid"/);
    assert.match(exchangeSrc, /if \(storeCreditDiff > 0 && !issuedCreditCode\)/);

    // verify-topup enforces CSRF, rate limit, auth, timingSafeEqual, Razorpay capture, idempotency
    assert.match(verifySrc, /validateCsrfOrigin/);
    assert.match(verifySrc, /checkDbRateLimit/);
    assert.match(verifySrc, /timingSafeEqual/);
    assert.match(verifySrc, /fetchCapture/);
    assert.match(verifySrc, /alreadyVerified:\s*true/);
    assert.match(verifySrc, /Razorpay \(Exchange Top-Up\)/);

    // Frontend preview uses shared helper (matches server) & admin disables unpaid approve
    assert.match(accountTabSrc, /calculateExchangeAdjustment/);
    assert.match(accountTabSrc, /verify-topup/);
    assert.match(adminTabSrc, /Awaiting Top-Up Payment/);
  });
});
