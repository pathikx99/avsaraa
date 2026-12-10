import { describe, it, test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { isSuperAdminUser } from "../../src/lib/adminConstants.ts";
import {
  clearProcessedWebhooks,
  isWebhookProcessed,
  mapShiprocketStatusToOrderStatus,
  markWebhookProcessed,
  processedWebhooksMemory,
} from "../../src/lib/webhooks.ts";
import { getShiprocketServiceability } from "../../src/lib/shipping.ts";
import { checkDbRateLimit, resetDbRateLimit } from "../../src/lib/dbRateLimit.ts";
import type { RedisLikeClient } from "../../src/lib/redisClient.ts";

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

async function resolveLiveServer(): Promise<{ baseUrl: string; isOnline: boolean }> {
  const candidates = process.env.TEST_BASE_URL
    ? [process.env.TEST_BASE_URL]
    : ["http://127.0.0.1:3018", "http://localhost:3008", "http://localhost:3000"];

  for (const candidate of candidates) {
    try {
      const res = await fetch(`${candidate}/api/health`, { signal: AbortSignal.timeout(3000) });
      if (res.status === 200 || res.status === 503) {
        const data = await res.json();
        if (data && typeof data.service === "string" && data.service.includes("Avsaraa")) {
          return { baseUrl: candidate, isOnline: true };
        }
      }
    } catch {
      // Server offline
    }
  }
  return { baseUrl: candidates[0], isOnline: false };
}

const { baseUrl: BASE_URL, isOnline: isServerOnline } = await resolveLiveServer();

describe("Universal Audit Phase 4 Security, Concurrency & Integrity Regressions", () => {
  describe("1. [CRIT-01] Contact Proof-Token Single Store & Replay Prevention", () => {
    test("Production routes invoke consumeContactProofTokens against Redis without legacy Supabase otp_codes client", () => {
      for (const relPath of [
        "src/app/api/orders/route.ts",
        "src/app/api/razorpay/verify/route.ts",
        "src/app/api/razorpay/webhook/route.ts",
      ]) {
        const src = readProjectFile(relPath);
        assert.equal(
          /consumeContactProofTokens\([^)]*adminClient/.test(src),
          false,
          `${relPath} must not pass Supabase adminClient to consumeContactProofTokens`
        );
      }

      const ordersSrc = readProjectFile("src/app/api/orders/route.ts");
      assert.ok(ordersSrc.includes("consumeResult.duplicate"));
      assert.ok(ordersSrc.includes("delete cleanedSnap.verification_tokens"));
    });
  });

  describe("2. [CRIT-02] Shiprocket Negative Status & Webhook Memory Bounds", () => {
    test("Rejects negative delivery/cancellation phrases instead of falsely settling Paid or Cancelled", () => {
      assert.equal(mapShiprocketStatusToOrderStatus("UNDELIVERED"), null);
      assert.equal(mapShiprocketStatusToOrderStatus("NOT DELIVERED"), null);
      assert.equal(mapShiprocketStatusToOrderStatus("RTO DELIVERED"), null);
      assert.equal(mapShiprocketStatusToOrderStatus("RTO INITIATED"), null);
      assert.equal(mapShiprocketStatusToOrderStatus("RETURN TO ORIGIN"), null);
      assert.equal(mapShiprocketStatusToOrderStatus("NDR PENDING"), null);
      assert.equal(mapShiprocketStatusToOrderStatus("CANCELLATION FAILED"), null);
      assert.equal(mapShiprocketStatusToOrderStatus("CANCEL REQUESTED"), null);
      assert.equal(mapShiprocketStatusToOrderStatus("SHIPMENT LOST"), null);

      assert.equal(mapShiprocketStatusToOrderStatus("DELIVERED"), "Delivered");
      assert.equal(mapShiprocketStatusToOrderStatus("SHIPMENT DELIVERED"), "Delivered");
      assert.equal(mapShiprocketStatusToOrderStatus("OUT FOR DELIVERY"), "Out for Delivery");
      assert.equal(mapShiprocketStatusToOrderStatus("IN TRANSIT"), "Dispatched");
      assert.equal(mapShiprocketStatusToOrderStatus("PICKED UP"), "Dispatched");
      assert.equal(mapShiprocketStatusToOrderStatus("MANIFEST GENERATED"), "Processing");
      assert.equal(mapShiprocketStatusToOrderStatus("CANCELLED"), "Cancelled");
      assert.equal(mapShiprocketStatusToOrderStatus("ORDER CANCELLED"), "Cancelled");
    });

    test("Bounds processedWebhooksMemory to prevent unbounded memory growth", () => {
      clearProcessedWebhooks();
      for (let i = 0; i < 5100; i++) {
        markWebhookProcessed(`evt_bound_${i}`);
      }
      assert.ok(processedWebhooksMemory.size <= 5000);
      assert.equal(isWebhookProcessed("evt_bound_5099"), true);
      assert.equal(isWebhookProcessed("evt_bound_0"), false);
      clearProcessedWebhooks();
    });

    test("Shiprocket webhook uses optimistic status lock and deterministic hash fallback", () => {
      const src = readProjectFile("src/app/api/shiprocket/webhook/route.ts");
      assert.ok(src.includes('.eq("order_status", existingOrder.order_status)'));
      assert.ok(src.includes("mapShiprocketStatusToOrderStatus"));
      assert.equal(src.includes("ship_${Date.now()}"), false);
    });
  });

  describe("3. [CRIT-03] Admin Email Confirmation & Fail-Closed Auth", () => {
    test("Rejects undefined, null, and empty email_confirmed_at for password-based admin accounts", () => {
      const origAdminEmail = process.env.ADMIN_EMAIL;
      process.env.ADMIN_EMAIL = "admin@avsaraa.test";
      try {
        assert.equal(isSuperAdminUser({ email: "admin@avsaraa.test", email_confirmed_at: undefined }), false);
        assert.equal(isSuperAdminUser({ email: "admin@avsaraa.test" }), false);
        assert.equal(isSuperAdminUser({ email: "admin@avsaraa.test", email_confirmed_at: null }), false);
        assert.equal(isSuperAdminUser({ email: "admin@avsaraa.test", email_confirmed_at: "" }), false);
        assert.equal(
          isSuperAdminUser({
            email: "admin@avsaraa.test",
            email_confirmed_at: "2026-11-28T00:00:00Z",
          }),
          true
        );
        assert.equal(
          isSuperAdminUser({
            email: "other@gmail.com",
            app_metadata: { provider: "google" },
          }),
          false
        );
      } finally {
        if (origAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
        else process.env.ADMIN_EMAIL = origAdminEmail;
      }
    });

    test("Admin auth checks NODE_ENV production default-password block and no-store cache headers", () => {
      const authSrc = readProjectFile("src/app/api/admin/auth/route.ts");
      assert.ok(authSrc.includes('process.env.NODE_ENV === "production"'));
      assert.ok(authSrc.includes('"Cache-Control": "no-store"'));
      assert.ok(authSrc.includes("if (!configuredEmail)"));
    });
  });

  describe("4. [HIGH-01..04] Inventory, Rate Limit Fallback, Serviceability & Hardening Invariants", () => {
    test("inventory.ts uses Object.hasOwn and guards prototype keys", () => {
      const src = readProjectFile("src/lib/inventory.ts");
      assert.ok(src.includes("Object.hasOwn(newInv, size)"));
      assert.ok(src.includes("__proto__"));
    });

    test("getShiprocketServiceability rejects malformed pincodes without polluting cache", async () => {
      const bad = await getShiprocketServiceability("invalid<script>");
      assert.equal(bad.serviceable, false);
      assert.equal(bad.source, "fallback_matrix");

      const first = await getShiprocketServiceability("395007");
      assert.equal(first.serviceable, true);
      const second = await getShiprocketServiceability("395007");
      assert.equal(second.serviceable, true);
      assert.equal(second.source, "cache");
    });

    test("dbRateLimit falls back to memory counting rather than failing open when Redis throws", async () => {
      const failingRedis: RedisLikeClient = {
        async get() {
          throw new Error("Redis unavailable");
        },
        async set() {
          throw new Error("Redis unavailable");
        },
        async del() {
          return 0;
        },
        async exists() {
          return 0;
        },
        async incr() {
          throw new Error("Redis unavailable");
        },
        async expire() {
          return 0;
        },
        async ttl() {
          return 0;
        },
      };

      const id = `fallback-test-${Date.now()}`;
      await resetDbRateLimit(id, null);

      const r1 = await checkDbRateLimit(id, 2, 60, failingRedis);
      const r2 = await checkDbRateLimit(id, 2, 60, failingRedis);
      const r3 = await checkDbRateLimit(id, 2, 60, failingRedis);

      assert.equal(r1.allowed, true);
      assert.equal(r2.allowed, true);
      assert.equal(r3.allowed, false);
      await resetDbRateLimit(id, null);
    });

    test("Order edit, Razorpay verify/webhook, next.config, and SQL bucket follow security invariants", () => {
      const editSrc = readProjectFile("src/app/api/orders/[id]/edit/route.ts");
      assert.ok(editSrc.includes('.eq("order_status", order.order_status)'));
      assert.ok(editSrc.includes("existingSnap"));

      const webhookSrc = readProjectFile("src/app/api/razorpay/webhook/route.ts");
      assert.ok(webhookSrc.includes('paidCurrency !== "INR"'));

      const nextCfg = readProjectFile("next.config.ts");
      assert.ok(nextCfg.includes("poweredByHeader: false"));
      assert.ok(nextCfg.includes("frame-ancestors 'none'"));

      const sqlSrc = readProjectFile("supabase/schema.sql");
      assert.equal(sqlSrc.includes("image/svg+xml"), false);
    });
  });

  describe(
    "5. Live HTTP Verification of Hardened Endpoints & Security Headers",
    {
      skip: !isServerOnline ? `Live server offline at ${BASE_URL}` : false,
    },
    () => {
      it("Security headers suppress X-Powered-By and enforce frame-ancestors CSP", async () => {
        const res = await fetch(`${BASE_URL}/`);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("x-powered-by"), null);
        const csp = res.headers.get("content-security-policy") || "";
        assert.match(csp, /frame-ancestors 'none'/);
        assert.equal(res.headers.get("x-frame-options"), "DENY");
        assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      });

      it("GET /api/products never exposes internal user_id field", async () => {
        const res = await fetch(`${BASE_URL}/api/products`);
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.success, true);
        for (const product of data.products || []) {
          assert.equal("user_id" in product, false);
        }
      });

      it("GET /api/shiprocket/serviceability rejects oversized pincode cleanly with 400", async () => {
        const res = await fetch(`${BASE_URL}/api/shiprocket/serviceability?pincode=123456789012345`);
        assert.equal(res.status, 400);
      });

      it("POST /api/orders rejects malformed JSON cleanly with 400", async () => {
        const res = await fetch(`${BASE_URL}/api/orders`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: BASE_URL },
          body: "{broken_json",
        });
        assert.equal(res.status, 400);
      });
    }
  );
});
