import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { shouldRestoreInventoryOnCancel } from "../../src/lib/orderLifecycle.ts";

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Universal Audit Phase 5 Security, Inventory & UI Regressions", () => {
  describe("1. Inventory Restoration Guard on Cancellation", () => {
    it("does NOT restore stock when cancelling an unpaid Pending Razorpay order", () => {
      assert.equal(
        shouldRestoreInventoryOnCancel({
          payment_method: "Razorpay",
          payment_status: "Pending",
          order_status: "Pending",
        }),
        false
      );
    });

    it("restores stock for COD orders (stock deducted at placement)", () => {
      assert.equal(
        shouldRestoreInventoryOnCancel({
          payment_method: "COD",
          payment_status: "Pending",
          order_status: "Pending",
        }),
        true
      );
    });

    it("restores stock for paid or confirmed online orders", () => {
      assert.equal(
        shouldRestoreInventoryOnCancel({
          payment_method: "Razorpay",
          payment_status: "Paid",
          order_status: "Confirmed",
        }),
        true
      );
      assert.equal(
        shouldRestoreInventoryOnCancel({
          payment_method: "Razorpay",
          payment_status: "Pending",
          order_status: "Confirmed",
        }),
        true
      );
    });

    it("does NOT restore stock if order is already Cancelled or missing", () => {
      assert.equal(
        shouldRestoreInventoryOnCancel({
          payment_method: "COD",
          payment_status: "Pending",
          order_status: "Cancelled",
        }),
        false
      );
      assert.equal(shouldRestoreInventoryOnCancel(null), false);
    });

    it("enforces shouldRestoreInventoryOnCancel in customer cancel, admin orders, and shiprocket webhook", () => {
      const cancelRoute = readProjectFile("src/app/api/orders/[id]/cancel/route.ts");
      const adminOrders = readProjectFile("src/app/api/admin/orders/route.ts");
      const webhookRoute = readProjectFile("src/app/api/shiprocket/webhook/route.ts");

      assert.match(cancelRoute, /shouldRestoreInventoryOnCancel\(order\)/);
      assert.match(adminOrders, /shouldRestoreInventoryOnCancel\(preCancelOrder\)/);
      assert.match(webhookRoute, /shouldRestoreInventoryOnCancel\(existingOrder\)/);
    });
  });

  describe("2. Guest PII & Verification Token Sanitization", () => {
    it("redacts edit_history on masked guest order responses and strips verification_tokens in GET /api/orders/[id]", () => {
      const orderGetRoute = readProjectFile("src/app/api/orders/[id]/route.ts");
      assert.match(orderGetRoute, /edit_history:\s*\[\]/);
      assert.match(orderGetRoute, /sanitizeEditHistory/);
      assert.match(orderGetRoute, /delete cleaned\.verification_tokens/);
    });

    it("strips verification_tokens before saving edit_history snapshots in POST /api/orders/[id]/edit", () => {
      const editRoute = readProjectFile("src/app/api/orders/[id]/edit/route.ts");
      assert.match(editRoute, /stripTokens\(order\.shipping_address_snapshot\)/);
      assert.match(editRoute, /stripTokens\(updateFields\.shipping_address_snapshot\)/);
    });

    it("strips verification_tokens on idempotent razorpay/verify and already-claimed claim-order paths", () => {
      const verifyRoute = readProjectFile("src/app/api/razorpay/verify/route.ts");
      const claimRoute = readProjectFile("src/app/api/customer/claim-order/route.ts");

      assert.match(verifyRoute, /order:\s*sanitizeOrderResponse\(existingOrder\)/);
      assert.match(claimRoute, /order:\s*sanitizeOrderSnapshot\(order\)/);
      assert.match(claimRoute, /order:\s*sanitizeOrderSnapshot\(updatedOrder\)/);
    });
  });

  describe("3. Database RLS, Trigger & RPC Hardening", () => {
    it("hardens profile concierge_notes, draft products visibility, coupons RLS, and phone/email lookup RPC grants", () => {
      const sql = readProjectFile("supabase/schema.sql");
      assert.match(sql, /NEW\.concierge_notes\s*:=\s*OLD\.concierge_notes;/);
      assert.match(sql, /publish_status IS NULL OR publish_status = 'published' OR public\.is_admin\(\)/);
      assert.match(sql, /CREATE POLICY "Active coupons are viewable by admins only"/);
      assert.match(sql, /REVOKE ALL ON FUNCTION public\.check_phone_exists\(TEXT, UUID\) FROM PUBLIC, anon, authenticated;/);
      assert.match(sql, /REVOKE ALL ON FUNCTION public\.check_email_exists\(TEXT, UUID\) FROM PUBLIC, anon, authenticated;/);
      assert.doesNotMatch(sql, /image\/svg\+xml/);
    });
  });

  describe("4. Admin Product, Cart & Auth Input Hardening", () => {
    it("blocks protocol-relative // URLs, preserves existing image_url fallback, and guards empty PUT payloads in admin/products", () => {
      const adminProducts = readProjectFile("src/app/api/admin/products/route.ts");
      assert.match(adminProducts, /SAFE_URL_REGEX\s*=\s*\/\^\(\\\/\(\?!\\\/\)\|https\?:\\\/\\\/\)\/i/);
      assert.match(adminProducts, /select\("category, specifications, image_url, available_sizes"\)/);
      assert.match(adminProducts, /Object\.keys\(updatePayload\)\.length <= 1/);
    });

    it("validates cart items structure, integer quantities, positive prices, and payload size in /api/customer/cart", () => {
      const cartRoute = readProjectFile("src/app/api/customer/cart/route.ts");
      assert.match(cartRoute, /!Array\.isArray\(body\.items\)/);
      assert.match(cartRoute, /Number\.isInteger\(qty\)/);
      assert.match(cartRoute, /JSON\.stringify\(sanitizedItems\)\.length > 65536/);
    });

    it("avoids double-encoded phone lookup and silent upsert failure in auth routes", () => {
      const regCheck = readProjectFile("src/app/api/auth/register-check/route.ts");
      const valPhone = readProjectFile("src/app/api/auth/validate-phone/route.ts");
      const waLogin = readProjectFile("src/app/api/auth/whatsapp/login/route.ts");

      assert.doesNotMatch(regCheck, /encodeURIComponent\(normalized\)/);
      assert.doesNotMatch(valPhone, /encodeURIComponent\(normalized\)/);
      assert.match(waLogin, /const \{ error: upsertErr \} = await adminClient\.from\("profiles"\)\.upsert/);
    });
  });

  describe("5. Frontend UX, Accuracy & Guest Error Elimination", () => {
    it("displays actual payment_status and shipping_fee on /order-success/[orderId]", () => {
      const orderSuccess = readProjectFile("src/app/order-success/[orderId]/page.tsx");
      assert.doesNotMatch(orderSuccess, /\?\s*"Cash on Delivery \(Pending\)"\s*:\s*"Online Verified \(Paid\)"/);
      assert.match(orderSuccess, /order\?\.shipping_fee \|\| 0/);
    });

    it("filters out non-published products in productDetailData helpers", () => {
      const detailData = readProjectFile("src/lib/productDetailData.ts");
      assert.match(detailData, /isPublishedProduct/);
      assert.match(detailData, /publish_status\.is\.null,publish_status\.eq\.published/);
    });

    it("guards guest /api/customer/profile calls, reports real footer newsletter errors, and preserves full_name on Email OTP login", () => {
      const pdpClient = readProjectFile("src/app/products/[id]/ProductDetailClient.tsx");
      const footer = readProjectFile("src/components/Footer.tsx");
      const loginForm = readProjectFile("src/components/LoginForm.tsx");
      const productCard = readProjectFile("src/components/home/ProductCard.tsx");

      assert.match(pdpClient, /supabase\.auth\s*\n?\s*\.getSession\(\)/);
      assert.match(footer, /fetch\("\/api\/newsletter\/subscribe"/);
      assert.match(footer, /if \(res\.ok && data\.success\)/);
      assert.match(footer, /Unable to subscribe right now/);
      assert.match(loginForm, /ignoreDuplicates:\s*true/);
      assert.doesNotMatch(productCard, /opacity:\s*imgLoaded\s*\?\s*1\s*:\s*0/);
    });
  });
});
