import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { validateProductVariantForCheckout } from "../../src/lib/variantValidation.ts";
import { normalizePhoneNumber } from "../../src/lib/phoneUtils.ts";
import { getClientIp } from "../../src/lib/requestIp.ts";

describe("Features & Security Unit Regression Suite", () => {
  describe("1. Variant & Publish Status Checkout Validation", () => {
    const baseProduct = {
      id: "prod-1",
      name: "Kanjeevaram Zari Silk Saree",
      price: 12999,
      stock_count: 8,
      publish_status: "published",
      available_sizes: ["Free Size"],
      color_variants: [
        {
          name: "Crimson Red",
          stock: 5,
          sizes: [
            { size: "M", stock: 3, price: 13499 },
            { size: "L", stock: 0, price: 13499 },
          ],
        },
      ],
    };

    test("Blocks draft, scheduled, and archived products at checkout", () => {
      for (const status of ["draft", "scheduled", "archived"]) {
        const res = validateProductVariantForCheckout(
          { ...baseProduct, publish_status: status },
          { color: "Crimson Red", size: "M", quantity: 1 }
        );
        assert.equal(res.valid, false);
        assert.match(res.error || "", /unavailable for purchase/i);
      }
    });

    test("Validates matching color/size stock and applies variant size price", () => {
      const ok = validateProductVariantForCheckout(baseProduct, {
        color: "Crimson Red",
        size: "M",
        quantity: 2,
      });
      assert.equal(ok.valid, true);
      assert.equal(ok.unitPrice, 13499);
      assert.equal(ok.availableStock, 3);
    });

    test("Rejects out-of-stock variant size and invalid colour names", () => {
      const oos = validateProductVariantForCheckout(baseProduct, {
        color: "Crimson Red",
        size: "L",
        quantity: 1,
      });
      assert.equal(oos.valid, false);
      assert.match(oos.error || "", /insufficient stock/i);

      const badColor = validateProductVariantForCheckout(baseProduct, {
        color: "Neon Green",
        size: "M",
        quantity: 1,
      });
      assert.equal(badColor.valid, false);
      assert.match(badColor.error || "", /not available/i);
    });
  });

  describe("2. Strict Phone Normalization (HIGH-01 Query Injection Guard)", () => {
    test("Rejects PostgREST filter injection characters and malformed phones", () => {
      const maliciousInputs = [
        "+919876543210,email.eq.admin@example.com",
        "+919876543210) or (id.neq.0",
        "9876543210abc",
        "+9112345",
        "",
      ];
      for (const bad of maliciousInputs) {
        const res = normalizePhoneNumber(bad);
        assert.equal(res.isValid, false, `Expected invalid for "${bad}"`);
      }
    });

    test("Accepts clean 10-digit Indian and E.164 international phones", () => {
      const indian = normalizePhoneNumber("98765 43210");
      assert.equal(indian.isValid, true);
      assert.equal(indian.normalized, "+919876543210");

      const intl = normalizePhoneNumber("+44 7700 900123");
      assert.equal(intl.isValid, true);
      assert.equal(intl.normalized, "+447700900123");
    });
  });

  describe("3. Trusted Proxy Client IP Extraction (MEDIUM-05)", () => {
    test("Prefers platform single-IP headers over spoofable x-forwarded-for", () => {
      const h = new Headers({
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
        "cf-connecting-ip": "9.9.9.9",
      });
      assert.equal(getClientIp(h), "9.9.9.9");
    });

    test("Uses rightmost x-forwarded-for entry when only x-forwarded-for is present", () => {
      const h = new Headers({
        "x-forwarded-for": "127.0.0.1, 203.0.113.55",
      });
      assert.equal(getClientIp(h), "203.0.113.55");
    });
  });

  describe("4. 7-Day Exchange Policy & Security Source Invariants", () => {
    test("Exchange API defines 6 reasons, enforces 7-day post-delivery window, and has no return flow", () => {
      const src = fs.readFileSync(
        path.resolve("src/app/api/orders/[id]/exchange/route.ts"),
        "utf-8"
      );
      assert.match(src, /EXCHANGE_REASONS\s*=\s*\[/);
      assert.match(src, /daysSinceDelivery\s*>\s*7/);
      assert.match(src, /deductInventory/);
      assert.match(src, /createShiprocketShipment/);
      assert.match(src, /no return\/refund option/i);
    });

    test("adminConstants contains no hardcoded personal admin email literals", () => {
      const src = fs.readFileSync(
        path.resolve("src/lib/adminConstants.ts"),
        "utf-8"
      );
      assert.equal(src.includes("gmail.com"), false);
      assert.match(src, /process\.env\?\.ADMIN_EMAIL/);
    });
  });
});
