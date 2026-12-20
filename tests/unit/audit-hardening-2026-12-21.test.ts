import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { processOrderRefundCore } from "../../src/lib/refundCore.ts";
import { enqueueAndRunPostCommitJobsCore, type BackgroundJobRecord } from "../../src/lib/jobQueueCore.ts";
import { generateLogisticsMilestones, trackShiprocketShipment } from "../../src/lib/shiprocket.ts";

function createMultiOrderRefundMockDb() {
  const orders: Record<string, Record<string, unknown>> = {
    "ord-a": {
      id: "ord-a",
      user_id: "7a3b2e24-820f-4706-8cc3-4218b42b0da3",
      order_number: "AVS-A",
      order_status: "Cancelled",
      payment_status: "Paid",
      total_amount: 1000,
      currency: "INR",
      notes: "",
      shipping_address_snapshot: { email: "a@example.com", recipient_name: "A" },
      payments: [{ id: "pay-a", status: "Paid", transaction_id: "pay_OrderA" }],
    },
    "ord-b": {
      id: "ord-b",
      user_id: "7a3b2e24-820f-4706-8cc3-4218b42b0da3",
      order_number: "AVS-B",
      order_status: "Cancelled",
      payment_status: "Paid",
      total_amount: 2000,
      currency: "INR",
      notes: "",
      shipping_address_snapshot: { email: "b@example.com", recipient_name: "B" },
      payments: [{ id: "pay-b", status: "Paid", transaction_id: "pay_OrderB" }],
    },
  };
  const intents: Array<Record<string, unknown>> = [];
  const giftCards: Array<Record<string, unknown>> = [];
  let failSettle = false;

  const db = {
    orders,
    intents,
    giftCards,
    setFailSettle(v: boolean) {
      failSettle = v;
    },
    from(table: string) {
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      const rowsForTable = () => {
        if (table === "orders") return Object.values(orders);
        if (table === "order_refunds") return intents;
        if (table === "gift_cards") return giftCards;
        return [];
      };
      const builder = {
        select() { return builder; },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        order() { return builder; },
        limit() { return builder; },
        insert(payload: Record<string, unknown>) {
          const rec = { id: `${table}-${giftCards.length + 1}`, ...payload };
          if (table === "gift_cards") giftCards.push(rec);
          return {
            select() {
              return { async single() { return { data: rec, error: null }; } };
            },
          };
        },
        async maybeSingle() {
          const matched = rowsForTable().filter((r) => filters.every((f) => f(r)));
          return { data: matched[0] || null, error: null };
        },
      };
      return builder;
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "create_refund_intent_atomic") {
        const existing = intents.find((i) => i.idempotency_key === args.p_idempotency_key);
        const order = orders[String(args.p_order_id)];
        if (existing) return { data: { action: "existing", intent: existing, order }, error: null };
        const created = {
          id: `intent-${intents.length + 1}`,
          order_id: args.p_order_id,
          idempotency_key: args.p_idempotency_key,
          mode: args.p_mode,
          amount: Number(args.p_amount),
          currency: "INR",
          status: "pending",
        };
        intents.push(created);
        return { data: { action: "created", intent: created, order }, error: null };
      }
      if (fn === "settle_refund_intent_atomic") {
        if (failSettle) return { data: null, error: { message: "db connection lost" } };
        const intent = intents.find((i) => i.id === args.p_intent_id);
        if (!intent) return { data: { updated: false }, error: null };
        intent.status = args.p_status;
        if (args.p_provider_refund_id) intent.provider_refund_id = args.p_provider_refund_id;
        const order = orders[String(intent.order_id)];
        let fullyRefunded = false;
        if (args.p_status === "settled") {
          const settledSum = intents
            .filter((i) => i.order_id === order.id && i.status === "settled")
            .reduce((s, i) => s + Number(i.amount), 0);
          fullyRefunded = settledSum + 0.01 >= Number(order.total_amount);
          if (fullyRefunded) order.payment_status = "Refunded";
        }
        return { data: { updated: true, fully_refunded: fullyRefunded, intent, order }, error: null };
      }
      return { data: null, error: null };
    },
  };
  return db;
}

describe("Audit Hardening 2026-12-21 — Refund, Job Queue, Tracking & Security Regressions", () => {
  test("rejects cross-order idempotency key reuse with HTTP 409", async () => {
    const db = createMultiOrderRefundMockDb();
    const resA = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-a",
      mode: "store_credit",
      reason: "Order A credit",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "shared-key-1",
    });
    assert.equal(resA.status, 200);

    const resB = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-b",
      mode: "store_credit",
      reason: "Order B credit",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "shared-key-1",
    });
    assert.equal(resB.status, 409);
    assert.equal(db.giftCards.length, 1, "Must not issue duplicate credit for reused key");
    assert.equal(db.orders["ord-b"].payment_status, "Paid");
  });

  test("rejects invalid/negative/NaN/oversized refund amounts instead of clamping to full refund", async () => {
    const db = createMultiOrderRefundMockDb();
    for (const badAmount of [-50, 0, Number.NaN, 1500]) {
      const res = await processOrderRefundCore({
        supabase: db,
        orderId: "ord-a",
        mode: "store_credit",
        amountRupees: badAmount,
        reason: "Bad amount test",
        actorEmail: "admin@avsaraa.in",
        idempotencyKey: `bad-${String(badAmount)}`,
      });
      assert.equal(res.status, 400, `Expected 400 for amount ${String(badAmount)}`);
    }
    assert.equal(db.giftCards.length, 0);
  });

  test("blocks duplicate store credit issuance when existing intent is still pending", async () => {
    const db = createMultiOrderRefundMockDb();
    db.intents.push({
      id: "intent-pending-1",
      order_id: "ord-a",
      idempotency_key: "pending-sc-key",
      mode: "store_credit",
      amount: 1000,
      currency: "INR",
      status: "pending",
    });

    const res = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-a",
      mode: "store_credit",
      reason: "Concurrent retry",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "pending-sc-key",
    });
    assert.equal(res.status, 409);
    assert.equal(db.giftCards.length, 0, "Must never issue store credit twice for pending intent");
  });

  test("keeps order Paid (HTTP 202) when Razorpay returns pending refund status", async () => {
    const db = createMultiOrderRefundMockDb();
    const res = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-a",
      mode: "razorpay",
      reason: "Async refund",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "async-rfnd-1",
      keyId: "rzp_test_k",
      keySecret: "rzp_test_s",
      fetchFn: async () => Response.json({ id: "rfnd_pending_1", status: "pending" }),
    });
    assert.equal(res.status, 202);
    assert.equal(res.body.pending, true);
    assert.equal(db.orders["ord-a"].payment_status, "Paid");
    assert.equal(db.intents[0].status, "ambiguous");
  });

  test("reports ambiguous error instead of false success when settle_refund_intent_atomic fails", async () => {
    const db = createMultiOrderRefundMockDb();
    db.setFailSettle(true);
    const res = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-a",
      mode: "razorpay",
      reason: "DB outage on settle",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "settle-fail-1",
      keyId: "rzp_test_k",
      keySecret: "rzp_test_s",
      fetchFn: async () => Response.json({ id: "rfnd_ok_1", status: "processed" }),
    });
    assert.equal(res.status, 500);
    assert.equal(res.body.ambiguous, true);
    assert.equal(db.orders["ord-a"].payment_status, "Paid");
  });

  test("persists custom WhatsApp messageText for COD background jobs instead of 'Payment received'", async () => {
    const jobs: BackgroundJobRecord[] = [];
    const db = {
      from() {
        const builder = {
          async upsert(rows: Array<{ job_type: BackgroundJobRecord["job_type"]; dedup_key: string; payload: Record<string, unknown> }>) {
            for (const row of rows) {
              jobs.push({
                id: `job-${jobs.length + 1}`,
                job_type: row.job_type,
                dedup_key: row.dedup_key,
                payload: row.payload,
                status: "pending",
                attempts: 0,
                max_attempts: 5,
                run_after: new Date().toISOString(),
              });
            }
            return { error: null };
          },
          select() { return builder; },
          update() { return builder; },
          in() { return builder; },
          eq() { return builder; },
          async maybeSingle() { return { data: null, error: null }; },
          then(resolve: (v: { data: BackgroundJobRecord[]; error: null }) => void) {
            resolve({ data: [], error: null });
          },
        };
        return builder;
      },
    };

    await enqueueAndRunPostCommitJobsCore(
      db,
      {
        orderId: "ord-cod-1",
        orderNumber: "AVS-COD-1",
        totalAmount: 1500,
        recipientName: "Kavya",
        phoneNumber: "+919876543210",
        includeRewards: false,
        whatsappMessageText: "Namaste Kavya! Your COD order #AVS-COD-1 is confirmed.",
      },
      {}
    );

    const waJob = jobs.find((j) => j.job_type === "order_whatsapp");
    assert.ok(waJob);
    assert.equal(String(waJob.payload.messageText).includes("Payment received"), false);
    assert.match(String(waJob.payload.messageText), /COD order #AVS-COD-1 is confirmed/);
  });

  test("tracking milestones never claim Pending/Cancelled orders are confirmed, and cache respects status changes", async () => {
    const pending = generateLogisticsMilestones({
      orderNumber: "AVS-P1",
      status: "Pending",
      createdAt: "2026-12-20T10:00:00Z",
      city: "Surat",
      postalCode: "395007",
      courierPartner: "Shiprocket",
    });
    assert.equal(pending.length, 1);
    assert.equal(pending[0].status, "Pending");

    const cancelled = generateLogisticsMilestones({
      orderNumber: "AVS-C1",
      status: "Cancelled",
      createdAt: "2026-12-20T10:00:00Z",
      city: "Surat",
      postalCode: "395007",
      courierPartner: "Shiprocket",
    });
    assert.equal(cancelled.length, 1);
    assert.equal(cancelled[0].status, "Cancelled");

    const res1 = await trackShiprocketShipment({
      orderNumber: "AVS-CACHE-TEST",
      awb: "BLUEDART-111222333",
      orderStatus: "Confirmed",
      createdAt: "2026-12-20T10:00:00Z",
      city: "Surat",
      postalCode: "395007",
    });
    const res2 = await trackShiprocketShipment({
      orderNumber: "AVS-CACHE-TEST",
      awb: "BLUEDART-111222333",
      orderStatus: "Dispatched",
      createdAt: "2026-12-20T10:00:00Z",
      city: "Surat",
      postalCode: "395007",
    });
    assert.equal(res1.current_status, "Confirmed");
    assert.equal(res2.current_status, "Dispatched");
  });

  test("static security & accounting regression guards across modified routes and SQL", () => {
    const read = (p: string) => fs.readFileSync(path.resolve(p), "utf-8");

    assert.match(read("src/app/api/admin/orders/refund/route.ts"), /Invalid refund mode/);
    assert.match(read("src/app/api/orders/[id]/edit/route.ts"), /consumeContactProofTokens/);
    assert.match(read("src/app/api/customer/profile/route.ts"), /consumedPhoneRes\.duplicate|consumedPhoneRes\.success/);
    assert.match(read("src/app/api/customer/claim-order/route.ts"), /\.or\(guestScopeFilter\)/);
    assert.match(read("src/lib/monitoring.ts"), /isLoopbackAllowed/);
    assert.match(read("src/app/api/admin/orders/route.ts"), /from\("payments"\)\s*\.update\(\{\s*status:\s*"Paid"/);
    assert.match(read("src/app/api/reviews/route.ts"), /\.neq\("order_status",\s*"Pending"\)/);
    assert.match(read("src/app/api/order/track/route.ts"), /delete safeReq\.admin_notes/);
    assert.match(read("supabase/migrations/20261218_transactional_hardening.sql"), /unnest\(p_product_ids\)/);
    assert.match(read("supabase/schema.sql"), /unnest\(p_product_ids\)/);
  });
});
