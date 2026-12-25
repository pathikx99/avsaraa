import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("Section B hardening & refactors", () => {
  it("uses database-backed fields only for coupons (no couponsMetadata.json)", () => {
    assert.equal(
      fs.existsSync(path.resolve("src/data/couponsMetadata.json")),
      false,
      "couponsMetadata.json should be removed"
    );

    const managerSrc = fs.readFileSync(path.resolve("src/lib/couponManager.ts"), "utf-8");
    assert.equal(managerSrc.includes("couponsMetadata.json"), false);
    assert.equal(managerSrc.includes("writeFileSync"), false);
    assert.equal(managerSrc.includes("readCouponsMetadata"), false);
    assert.equal(managerSrc.includes("saveCouponMetadata"), false);
    assert.match(managerSrc, /coupon\.discount_type === "free_shipping"/);
    assert.match(managerSrc, /coupon\.per_user_limit/);

    const routeSrc = fs.readFileSync(path.resolve("src/app/api/admin/coupons/route.ts"), "utf-8");
    assert.equal(routeSrc.includes("saveCouponMetadata"), false);
    assert.equal(routeSrc.includes("removeCouponMetadata"), false);
  });

  it("does not generate fake BLUEDART- tracking IDs before dispatch", () => {
    const ordersRoute = fs.readFileSync(path.resolve("src/app/api/orders/route.ts"), "utf-8");
    const rzpRoute = fs.readFileSync(path.resolve("src/app/api/razorpay/create-order/route.ts"), "utf-8");

    assert.equal(ordersRoute.includes("BLUEDART-"), false);
    assert.equal(rzpRoute.includes("BLUEDART-"), false);
    assert.match(ordersRoute, /tracking_number:\s*null/);
    assert.match(rzpRoute, /tracking_number:\s*null/);
  });

  it("prevents empty-state CLS in ProductsSection and Wishlist page", () => {
    const productsSection = fs.readFileSync(path.resolve("src/components/ProductsSection.tsx"), "utf-8");
    assert.match(
      productsSection,
      /className="responsive-product-grid"\s+style=\{\{\s*minHeight:\s*"620px"\s*\}\}/
    );

    const wishlistPage = fs.readFileSync(path.resolve("src/app/wishlist/page.tsx"), "utf-8");
    assert.match(wishlistPage, /minHeight:\s*"560px"/);
    assert.equal(wishlistPage.includes("!isLoaded ? null"), false);
    assert.match(wishlistPage, /aria-label="Loading wishlist"/);
  });

  it("keeps admin/page.tsx and checkout/page.tsx modularized", () => {
    const adminLines = fs.readFileSync(path.resolve("src/app/admin/page.tsx"), "utf-8").split("\n").length;
    const checkoutLines = fs.readFileSync(path.resolve("src/app/checkout/page.tsx"), "utf-8").split("\n").length;
    assert.ok(adminLines < 5000, `Expected admin/page.tsx < 5000 lines, got ${adminLines}`);
    assert.ok(checkoutLines < 2000, `Expected checkout/page.tsx < 2000 lines, got ${checkoutLines}`);
  });
});
