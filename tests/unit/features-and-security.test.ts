import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { validateProductVariantForCheckout } from "../../src/lib/variantValidation.ts";
import { ensureColorwayImagesForProduct } from "../../src/lib/colorwayGenerator.ts";
import { normalizePhoneNumber } from "../../src/lib/phoneUtils.ts";
import { getClientIp } from "../../src/lib/requestIp.ts";
import { claimWebhookEventDb, clearProcessedWebhooks } from "../../src/lib/webhooks.ts";
import { signAdminToken, verifyAdminToken, revokeAdminToken } from "../../src/lib/jwtAdmin.ts";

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

    test("Rejects missing/Default colour and empty/Standard size bypasses when variants require explicit selection", () => {
      const noColor = validateProductVariantForCheckout(baseProduct, {
        color: "",
        size: "M",
        quantity: 1,
      });
      assert.equal(noColor.valid, false);
      assert.match(noColor.error || "", /select a colour/i);

      const defaultColor = validateProductVariantForCheckout(baseProduct, {
        color: "Default",
        size: "M",
        quantity: 1,
      });
      assert.equal(defaultColor.valid, false);

      const emptySize = validateProductVariantForCheckout(baseProduct, {
        color: "Crimson Red",
        size: "",
        quantity: 1,
      });
      assert.equal(emptySize.valid, false);
      assert.match(emptySize.error || "", /select a size/i);

      const standardSize = validateProductVariantForCheckout(baseProduct, {
        color: "Crimson Red",
        size: "Standard",
        quantity: 1,
      });
      assert.equal(standardSize.valid, false);
      assert.match(standardSize.error || "", /not available/i);
    });

    test("Validates colour-level stock when sizes array is empty []", () => {
      const colourOnlyProduct = {
        ...baseProduct,
        stock_count: 4,
        color_variants: [
          {
            name: "Ivory",
            stock: 2,
            sizes: [],
          },
        ],
      };

      const ok = validateProductVariantForCheckout(colourOnlyProduct, {
        color: "Ivory",
        size: "Free Size",
        quantity: 2,
      });
      assert.equal(ok.valid, true);
      assert.equal(ok.availableStock, 2);

      const tooMany = validateProductVariantForCheckout(colourOnlyProduct, {
        color: "Ivory",
        size: "Free Size",
        quantity: 3,
      });
      assert.equal(tooMany.valid, false);
      assert.match(tooMany.error || "", /insufficient stock/i);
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
      assert.match(src, /createShiprocketReversePickup/);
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

  describe("5. DB-First Webhook Dedup, Zero-Rupee Checkout & Rich Product SEO", () => {
    test("claimWebhookEventDb deduplicates via Postgres 23505 unique constraint and fast-path cache", async () => {
      clearProcessedWebhooks();
      let inserts = 0;
      const mockDb = {
        from: () => ({
          insert: async () => {
            inserts++;
            if (inserts > 1) return { error: { code: "23505", message: "duplicate" } };
            return { error: null };
          },
        }),
      };

      const first = await claimWebhookEventDb(mockDb, { webhookId: "evt_unique_1", source: "razorpay" });
      assert.equal(first.alreadyProcessed, false);
      assert.equal(first.claimed, true);

      const second = await claimWebhookEventDb(mockDb, { webhookId: "evt_unique_1", source: "razorpay" });
      assert.equal(second.alreadyProcessed, true);
      assert.equal(second.claimed, false);

      // Simulate fresh worker memory seeing same DB 23505 conflict
      clearProcessedWebhooks();
      const third = await claimWebhookEventDb(mockDb, { webhookId: "evt_unique_1", source: "razorpay" });
      assert.equal(third.alreadyProcessed, true);
    });

    test("Zero-rupee full gift card orders mark Confirmed + Paid immediately", () => {
      const ordersSrc = fs.readFileSync(path.resolve("src/app/api/orders/route.ts"), "utf-8");
      assert.match(ordersSrc, /isZeroPayable\s*=\s*financials\.totalAmount\s*===\s*0/);
      assert.match(ordersSrc, /if\s*\(isCOD\s*\|\|\s*isZeroPayable\)/);
    });

    test("Product detail JSON-LD includes MerchantReturnPolicy and AggregateRating support", () => {
      const pageSrc = fs.readFileSync(path.resolve("src/app/products/[id]/page.tsx"), "utf-8");
      assert.match(pageSrc, /hasMerchantReturnPolicy/);
      assert.match(pageSrc, /merchantReturnDays:\s*7/);
      assert.match(pageSrc, /AggregateRating/);
    });

    test("Unified schema.sql includes gift_cards, abandoned_cart_reminders, and admin_audit_logs", () => {
      const sqlSrc = fs.readFileSync(path.resolve("supabase/schema.sql"), "utf-8");
      assert.match(sqlSrc, /CREATE TABLE IF NOT EXISTS public\.gift_cards/);
      assert.match(sqlSrc, /CREATE TABLE IF NOT EXISTS public\.abandoned_cart_reminders/);
      assert.match(sqlSrc, /CREATE TABLE IF NOT EXISTS public\.admin_audit_logs/);
    });

    test("GET /api/orders/[id] closes unauthenticated Order Existence Oracle and drops raw ?contact= access", () => {
      const ordersIdSrc = fs.readFileSync(path.resolve("src/app/api/orders/[id]/route.ts"), "utf-8");
      const preAuthIdx = ordersIdSrc.indexOf("!isAdmin && !user && guestCookieIds.length === 0 && !proofTokenParam");
      const dbQueryIdx = ordersIdSrc.indexOf('.from("orders")');
      assert.ok(preAuthIdx !== -1 && dbQueryIdx !== -1 && preAuthIdx < dbQueryIdx);
      assert.doesNotMatch(ordersIdSrc, /isContactVerified/);
    });

    test("Order tracking route validates unauthenticated contact before DB lookup to block order enumeration", () => {
      const trackSrc = fs.readFileSync(path.resolve("src/app/api/order/track/route.ts"), "utf-8");
      const preGuardIdx = trackSrc.indexOf("if (!authenticatedUserId && !rawContact)");
      const dbQueryIdx = trackSrc.indexOf('.from("orders")');
      assert.ok(preGuardIdx !== -1 && dbQueryIdx !== -1 && preGuardIdx < dbQueryIdx);
    });

    test("Admin packing slip escapes customer shipping inputs against Stored XSS", () => {
      const ordersTabSrc = fs.readFileSync(path.resolve("src/components/admin/OrdersAdminTab.tsx"), "utf-8");
      assert.match(ordersTabSrc, /escapeHtml\(snap\?\.recipient_name\)/);
      assert.match(ordersTabSrc, /escapeHtml\(it\.product_name\)/);
    });

    test("Gift card and coupon lookups neutralize SQL ILIKE wildcards and fix sub-rupee rounding", () => {
      const rewardsSrc = fs.readFileSync(path.resolve("src/lib/rewardsAndGiftCards.ts"), "utf-8");
      const couponSrc = fs.readFileSync(path.resolve("src/lib/couponManager.ts"), "utf-8");
      assert.match(rewardsSrc, /escapeIlikePattern/);
      assert.match(rewardsSrc, /VALID_GIFT_CARD_CODE_REGEX/);
      assert.doesNotMatch(rewardsSrc, /Math\.floor\(Math\.max\(0,\s*remainingPayable\)\)/);
      assert.match(couponSrc, /\/\^\[A-Z0-9_-\]\+\$\//);
      assert.match(couponSrc, /escapeIlike/);
    });

    test("Refund and Exchange approval lock order/intent atomically before external/stock side effects", () => {
      const refundSrc = fs.readFileSync(path.resolve("src/lib/refundCore.ts"), "utf-8");
      const exchangeSrc = fs.readFileSync(path.resolve("src/app/api/orders/[id]/exchange/route.ts"), "utf-8");
      const refundIntentIdx = refundSrc.indexOf("create_refund_intent_atomic");
      const rzpCallIdx = refundSrc.indexOf("/refund`,");
      assert.ok(refundIntentIdx !== -1 && rzpCallIdx !== -1 && refundIntentIdx < rzpCallIdx);
      assert.match(refundSrc, /settle_refund_intent_atomic/);

      const exchLockIdx = exchangeSrc.indexOf('order_status: "Exchanged"');
      const exchDeductIdx = exchangeSrc.indexOf("await deductInventory");
      assert.ok(exchLockIdx !== -1 && exchDeductIdx !== -1 && exchLockIdx < exchDeductIdx);
      assert.match(exchangeSrc, /Pending Top-Up Payment/);
      assert.match(exchangeSrc, /top_up_status !== "paid"/);
    });

    test("PUT /api/admin/products permits single-field updates and LoginForm avoids unsafe decodeURIComponent", () => {
      const adminProdSrc = fs.readFileSync(path.resolve("src/app/api/admin/products/route.ts"), "utf-8");
      const loginSrc = fs.readFileSync(path.resolve("src/components/LoginForm.tsx"), "utf-8");
      assert.match(adminProdSrc, /const updatePayload:\s*Record<string,\s*unknown>\s*=\s*\{\s*updated_at:/);
      assert.match(adminProdSrc, /Object\.keys\(updatePayload\)\.length <= 1/);
      assert.doesNotMatch(loginSrc, /decodeURIComponent\(urlError\)/);
    });

    test("claimWebhookEventDb fails closed on unexpected non-23505 database errors", async () => {
      clearProcessedWebhooks();
      const failingDb = {
        from() {
          return {
            async insert() {
              return { error: { code: "XX000", message: "connection failure" } };
            },
          };
        },
      };
      const res = await claimWebhookEventDb(failingDb, { webhookId: "evt_fail_1", source: "razorpay" });
      assert.equal(res.alreadyProcessed, false);
      assert.equal(res.claimed, false);
    });

    test("Hardened schema.sql protects review moderation, restricts contact/subscription inserts, and defines performance indexes", () => {
      const sql = fs.readFileSync(path.resolve("supabase/schema.sql"), "utf-8");
      assert.match(sql, /status TEXT NOT NULL DEFAULT 'pending'/);
      assert.match(sql, /NEW\.status := 'pending'/);
      assert.doesNotMatch(sql, /CREATE POLICY "Anyone can submit a review"/);
      assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_orders_user_created/);
      assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_product_reviews_prod_status_created/);
    });

    test("WhatsApp restock alert fails closed in production, abandoned carts queries cart_updated_at, and proxy allows slugs", async () => {
      const waSrc = fs.readFileSync(path.resolve("src/lib/whatsappService.ts"), "utf-8");
      const cronSrc = fs.readFileSync(path.resolve("src/app/api/cron/abandoned-carts/route.ts"), "utf-8");
      const proxySrc = fs.readFileSync(path.resolve("src/proxy.ts"), "utf-8");
      const otpVerifySrc = fs.readFileSync(path.resolve("src/app/api/auth/otp/verify/route.ts"), "utf-8");
      const waitlistModalSrc = fs.readFileSync(path.resolve("src/components/admin/AdminWaitlistModal.tsx"), "utf-8");

      assert.match(waSrc, /WhatsApp messaging gateway is not configured in production/);
      assert.match(waSrc, /AbortSignal\.timeout\(8000\)/);
      assert.match(cronSrc, /cart_updated_at/);
      assert.match(proxySrc, /if \(isUuid \|\| isSku\)/);
      assert.match(otpVerifySrc, /Verification purpose does not match contact type/);
      assert.match(waitlistModalSrc, /row\.display_email/);
      assert.match(waitlistModalSrc, /toLowerCase\(\)\s*===\s*"notified"/);
    });

    test("Styled 404 page, JWT iss/aud claims, catalog cache tag, and Shiprocket single-flight retry are wired", () => {
      assert.equal(fs.existsSync(path.resolve("src/app/not-found.tsx")), true);
      assert.equal(fs.existsSync(path.resolve("src/components/ReviewModal.tsx")), false);
      const jwtSrc = fs.readFileSync(path.resolve("src/lib/jwtAdmin.ts"), "utf-8");
      const catalogSrc = fs.readFileSync(path.resolve("src/lib/serverCatalog.ts"), "utf-8");
      const shipSrc = fs.readFileSync(path.resolve("src/lib/shiprocketService.ts"), "utf-8");
      assert.match(jwtSrc, /setIssuer\("avsaraa-admin"\)/);
      assert.match(jwtSrc, /audience:\s*"avsaraa-admin-portal"/);
      assert.match(catalogSrc, /unstable_cache/);
      assert.match(catalogSrc, /tags:\s*\["products"\]/);
      assert.match(shipSrc, /inFlightAuthPromise/);
      assert.match(shipSrc, /fetchShiprocketWithTokenRetry/);
    });

    test("Admin JWT jti revocation, image optimization, dynamic admin code-splitting, atomic RPCs, and CI gate are active", async () => {
      const prevSecret = process.env.ADMIN_JWT_SECRET;
      process.env.ADMIN_JWT_SECRET = "unit-test-secret-0123456789abcdef0123456789";
      try {
        const token = await signAdminToken({ email: "admin@avsaraa.in", role: "admin" });
        const validSession = await verifyAdminToken(token);
        assert.equal(validSession.valid, true);
        assert.equal(validSession.payload?.email, "admin@avsaraa.in");
        assert.ok(typeof validSession.payload?.jti === "string" && validSession.payload.jti.length >= 16);

        await revokeAdminToken(token);
        const revokedSession = await verifyAdminToken(token);
        assert.equal(revokedSession.valid, false);
        assert.match(revokedSession.error || "", /revoked/i);
      } finally {
        if (prevSecret === undefined) delete process.env.ADMIN_JWT_SECRET;
        else process.env.ADMIN_JWT_SECRET = prevSecret;
      }

      const logoSrc = fs.readFileSync(path.resolve("src/components/AvsaraaLogo.tsx"), "utf-8");
      const nextCfgSrc = fs.readFileSync(path.resolve("next.config.ts"), "utf-8");
      const adminPageSrc = fs.readFileSync(path.resolve("src/app/admin/page.tsx"), "utf-8");
      const schemaSrc = fs.readFileSync(path.resolve("supabase/schema.sql"), "utf-8");
      const ordersRouteSrc = fs.readFileSync(path.resolve("src/app/api/orders/route.ts"), "utf-8");
      const rzpCreateSrc = fs.readFileSync(path.resolve("src/app/api/razorpay/create-order/route.ts"), "utf-8");
      const vercelCfg = JSON.parse(fs.readFileSync(path.resolve("vercel.json"), "utf-8"));

      assert.doesNotMatch(logoSrc, /\bunoptimized\b/);
      assert.match(nextCfgSrc, /upgrade-insecure-requests;/);
      assert.match(adminPageSrc, /from "next\/dynamic"/);
      assert.match(adminPageSrc, /const OrdersAdminTab = dynamic\(/);
      assert.match(schemaSrc, /CREATE TABLE IF NOT EXISTS public\.store_settings/);
      assert.match(schemaSrc, /CREATE OR REPLACE FUNCTION public\.deduct_variant_stock_atomic/);
      assert.match(schemaSrc, /CREATE OR REPLACE FUNCTION public\.increment_coupon_usage_for_user_atomic/);
      assert.match(ordersRouteSrc, /perUserLimit:\s*validatedCouponPerUserLimit/);
      assert.match(rzpCreateSrc, /perUserLimit:\s*validatedCouponPerUserLimit/);
      assert.equal(fs.existsSync(path.resolve(".github/workflows/ci.yml")), true);
      assert.ok(
        Array.isArray(vercelCfg.crons) &&
          vercelCfg.crons.some((c: { path?: string }) => c.path === "/api/cron/abandoned-carts")
      );
    });

    test("Admin image upload sends Bearer auth + credentials, supports server Bearer verification, and handles 401 expiry gracefully", () => {
      const adminAuthSrc = fs.readFileSync(path.resolve("src/lib/adminAuth.ts"), "utf-8");
      const adminPageSrc = fs.readFileSync(path.resolve("src/app/admin/page.tsx"), "utf-8");
      const variantSrc = fs.readFileSync(path.resolve("src/components/admin/VariantBuilderSection.tsx"), "utf-8");
      const authRouteSrc = fs.readFileSync(path.resolve("src/app/api/admin/auth/route.ts"), "utf-8");

      assert.match(adminAuthSrc, /verifyAdminToken\(bearerToken\)/);
      assert.match(adminAuthSrc, /auth\.getUser\(bearerToken\)/);
      assert.match(adminPageSrc, /getUploadAuthHeaders/);
      assert.match(adminPageSrc, /handleSessionExpired/);
      assert.match(adminPageSrc, /showSessionExpiredModal/);
      assert.match(variantSrc, /getUploadAuthHeaders/);
      assert.match(variantSrc, /res\.status === 401/);
      assert.match(authRouteSrc, /isHttpsRequest\(request\)/);
    });

    test("Guards empty sizes arrays in SQL/inventory, restores variant stock on partial failure, and sanitizes variant image URLs", () => {
      const schemaSrc = fs.readFileSync(path.resolve("supabase/schema.sql"), "utf-8");
      const inventorySrc = fs.readFileSync(path.resolve("src/lib/inventory.ts"), "utf-8");
      const ordersSrc = fs.readFileSync(path.resolve("src/app/api/orders/route.ts"), "utf-8");
      const verifySrc = fs.readFileSync(path.resolve("src/app/api/razorpay/verify/route.ts"), "utf-8");
      const webhookSrc = fs.readFileSync(path.resolve("src/app/api/razorpay/webhook/route.ts"), "utf-8");

      assert.match(schemaSrc, /jsonb_array_length\(v_var->'sizes'\)\s*>\s*0/);
      assert.match(inventorySrc, /Array\.isArray\(variant\.sizes\)\s*&&\s*variant\.sizes\.length\s*>\s*0/);
      assert.doesNotMatch(ordersSrc, /rpc\("increment_stock"/);
      assert.doesNotMatch(verifySrc, /rpc\("increment_stock"/);
      assert.doesNotMatch(webhookSrc, /rpc\("increment_stock"/);

      const sanitized = ensureColorwayImagesForProduct(
        "https://cdn.example.com/hero.webp",
        ["https://cdn.example.com/g1.webp"],
        [
          {
            name: "Crimson Red",
            hex: "#8B0000",
            image_url: "javascript:alert(1)",
            primary_image: "data:text/html,<script>",
            gallery_images: ["javascript:alert(2)", "https://cdn.example.com/red.webp"],
          },
        ]
      );
      assert.equal(sanitized[0].image_url, "https://cdn.example.com/hero.webp");
      assert.equal(sanitized[0].primary_image, "https://cdn.example.com/hero.webp");
      assert.deepEqual(sanitized[0].gallery_images, ["https://cdn.example.com/red.webp"]);
    });

    test("Admin photo uploads snapshot FileList before resetting input value and handle bucket fallback cleanly", () => {
      const variantSrc = fs.readFileSync(path.resolve("src/components/admin/VariantBuilderSection.tsx"), "utf-8");
      const adminPageSrc = fs.readFileSync(path.resolve("src/app/admin/page.tsx"), "utf-8");
      const storageSrc = fs.readFileSync(path.resolve("src/lib/storageClient.ts"), "utf-8");

      assert.match(variantSrc, /Array\.from\(e\.target\.files\)/);
      assert.match(variantSrc, /Array\.from\(files\)/);
      assert.match(adminPageSrc, /Array\.from\(inputEl\.files\)/);
      assert.match(storageSrc, /cacheControl:\s*"31536000"/);
      assert.match(storageSrc, /createBucket\(bucket/);
    });
  });
});
