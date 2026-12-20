import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { processOrderRefundCore } from "../../src/lib/refundCore.ts";
import {
  enqueueAndRunPostCommitJobsCore,
  processPendingBackgroundJobsCore,
  type BackgroundJobRecord,
} from "../../src/lib/jobQueueCore.ts";

function createRefundMockDb(initialTotal = 1000) {
  const order: Record<string, unknown> = {
    id: "ord-uuid-1",
    user_id: "7a3b2e24-820f-4706-8cc3-4218b42b0da3",
    order_number: "AVS-20261218-00001",
    order_status: "Cancelled",
    payment_status: "Paid",
    total_amount: initialTotal,
    currency: "INR",
    notes: "",
    shipping_address_snapshot: { email: "patron@example.com", recipient_name: "Meera" },
    payments: [{ id: "pay-row-1", status: "Paid", transaction_id: "pay_Live123" }],
  };
  const intents: Array<Record<string, unknown>> = [];
  const giftCards: Array<Record<string, unknown>> = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  const db = {
    order,
    intents,
    giftCards,
    auditLogs,
    from(table: string) {
      const state: { filters: Array<(r: Record<string, unknown>) => boolean>; limitN?: number } = {
        filters: [],
      };
      const rowsForTable = () => {
        if (table === "orders") return [order];
        if (table === "order_refunds") return intents;
        if (table === "gift_cards") return giftCards;
        return [];
      };
      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          state.filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          state.filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        order() {
          return builder;
        },
        limit(n: number) {
          state.limitN = n;
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          const rec = { id: `${table}-${Date.now()}-${Math.random()}`, ...payload };
          if (table === "gift_cards") giftCards.push(rec);
          if (table === "admin_audit_logs") auditLogs.push(rec);
          return {
            select() {
              return {
                async single() {
                  return { data: rec, error: null };
                },
              };
            },
            then(resolve: (v: { error: null }) => void) {
              resolve({ error: null });
            },
          };
        },
        async maybeSingle() {
          const matched = rowsForTable().filter((r) => state.filters.every((f) => f(r)));
          return { data: matched[0] || null, error: null };
        },
      };
      return builder;
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "create_refund_intent_atomic") {
        const existing = intents.find((i) => i.idempotency_key === args.p_idempotency_key);
        if (existing) {
          return { data: { action: "existing", intent: existing, order }, error: null };
        }
        if (order.order_status !== "Cancelled") {
          return { data: { action: "invalid_order_status", order_status: order.order_status }, error: null };
        }
        if (order.payment_status !== "Paid") {
          return { data: { action: "invalid_payment_status", payment_status: order.payment_status }, error: null };
        }
        const committed = intents
          .filter((i) => i.order_id === args.p_order_id && ["pending", "settled", "ambiguous"].includes(String(i.status)))
          .reduce((s, i) => s + Number(i.amount), 0);
        const amt = Number(args.p_amount);
        if (committed + amt > Number(order.total_amount) + 0.01) {
          return {
            data: { action: "exceeds_total", remaining: Math.max(0, Number(order.total_amount) - committed) },
            error: null,
          };
        }
        const created = {
          id: `intent-${intents.length + 1}`,
          order_id: args.p_order_id,
          payment_id: args.p_payment_id,
          idempotency_key: args.p_idempotency_key,
          mode: args.p_mode,
          amount: amt,
          currency: "INR",
          status: "pending",
          reason: args.p_reason,
          actor_email: args.p_actor_email,
          created_at: new Date().toISOString(),
        };
        intents.push(created);
        return { data: { action: "created", intent: created, order }, error: null };
      }
      if (fn === "settle_refund_intent_atomic") {
        const intent = intents.find((i) => i.id === args.p_intent_id);
        if (!intent) return { data: { updated: false }, error: null };
        if (intent.status === "settled") {
          return { data: { updated: false, already_settled: true, intent, order }, error: null };
        }
        intent.status = args.p_status;
        if (args.p_provider_refund_id) intent.provider_refund_id = args.p_provider_refund_id;
        if (args.p_gift_card_id) intent.gift_card_id = args.p_gift_card_id;
        if (args.p_gift_card_code) intent.gift_card_code = args.p_gift_card_code;
        if (args.p_error_message) intent.error_message = args.p_error_message;
        let fullyRefunded = false;
        let totalSettled = 0;
        if (args.p_status === "settled") {
          totalSettled = intents
            .filter((i) => i.order_id === order.id && i.status === "settled")
            .reduce((s, i) => s + Number(i.amount), 0);
          fullyRefunded = totalSettled + 0.01 >= Number(order.total_amount);
          if (fullyRefunded) {
            order.payment_status = "Refunded";
          }
        }
        return {
          data: { updated: true, fully_refunded: fullyRefunded, total_settled: totalSettled, intent, order },
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };
  return db;
}

describe("Issue 16: Durable Refund Intents & Reconciliation", () => {
  test("timeout/ambiguous Razorpay refund leaves order Paid and reconciles on retry without double refund", async () => {
    const db = createRefundMockDb(1000);
    let postCalls = 0;

    // 1. Timeout on first refund call
    const res1 = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-uuid-1",
      mode: "razorpay",
      reason: "Customer cancelled",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "req-timeout-1",
      keyId: "rzp_test_key",
      keySecret: "rzp_test_sec",
      fetchFn: async (url, init) => {
        if (init?.method === "POST") {
          postCalls++;
          assert.equal(new Headers(init.headers).get("x-razorpay-idempotency"), "req-timeout-1");
          throw new Error("network timeout");
        }
        return new Response(null, { status: 404 });
      },
    });

    assert.equal(res1.status, 504);
    assert.equal(res1.body.ambiguous, true);
    assert.equal(db.order.payment_status, "Paid", "Order must NOT be marked Refunded on timeout");
    assert.equal(db.intents[0].status, "ambiguous");
    assert.equal(postCalls, 1);

    // 2. Retry with same idempotencyKey reconciles via GET /refunds without calling POST again
    const res2 = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-uuid-1",
      mode: "razorpay",
      reason: "Customer cancelled",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "req-timeout-1",
      keyId: "rzp_test_key",
      keySecret: "rzp_test_sec",
      fetchFn: async (url, init) => {
        if (init?.method === "POST") {
          postCalls++;
          assert.fail("Must not issue duplicate POST refund while reconciling ambiguous intent");
        }
        assert.match(String(url), /\/payments\/pay_Live123\/refunds/);
        return Response.json({
          items: [
            {
              id: "rfnd_reconciled_1",
              amount: 100000,
              status: "processed",
              notes: { refund_intent_id: db.intents[0].id },
            },
          ],
        });
      },
    });

    assert.equal(res2.status, 200);
    assert.equal(res2.body.reconciled, true);
    assert.equal(res2.body.refundId, "rfnd_reconciled_1");
    assert.equal(db.order.payment_status, "Refunded");
    assert.equal(postCalls, 1);

    // 3. Duplicate retry after settlement is idempotent
    const res3 = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-uuid-1",
      mode: "razorpay",
      reason: "Customer cancelled",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "req-timeout-1",
      keyId: "rzp_test_key",
      keySecret: "rzp_test_sec",
      fetchFn: async () => assert.fail("Idempotent settled replay should not hit Razorpay"),
    });
    assert.equal(res3.status, 200);
    assert.equal(res3.body.idempotent, true);
  });

  test("partial refunds settle cumulatively and block over-refunding", async () => {
    const db = createRefundMockDb(1000);
    let seq = 0;
    const mockFetch = async () => Response.json({ id: `rfnd_part_${++seq}`, status: "processed" });

    const r1 = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-uuid-1",
      mode: "razorpay",
      amountRupees: 400,
      reason: "Partial 1",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "part-1",
      keyId: "k",
      keySecret: "s",
      fetchFn: mockFetch,
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.body.fullyRefunded, false);
    assert.equal(db.order.payment_status, "Paid");

    // Attempting 700 when only 600 remains must be rejected
    const rOver = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-uuid-1",
      mode: "razorpay",
      amountRupees: 700,
      reason: "Over refund",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "part-over",
      keyId: "k",
      keySecret: "s",
      fetchFn: mockFetch,
    });
    assert.equal(rOver.status, 409);

    const r2 = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-uuid-1",
      mode: "razorpay",
      amountRupees: 600,
      reason: "Partial 2",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "part-2",
      keyId: "k",
      keySecret: "s",
      fetchFn: mockFetch,
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.fullyRefunded, true);
    assert.equal(db.order.payment_status, "Refunded");
  });

  test("store credit refund settles gift card and transitions order to Refunded", async () => {
    const db = createRefundMockDb(1500);
    const res = await processOrderRefundCore({
      supabase: db,
      orderId: "ord-uuid-1",
      mode: "store_credit",
      reason: "Patron requested store credit",
      actorEmail: "admin@avsaraa.in",
      idempotencyKey: "sc-1",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.mode, "store_credit");
    assert.equal(db.giftCards.length, 1);
    assert.equal(db.order.payment_status, "Refunded");
    assert.equal(db.intents[0].status, "settled");
  });
});

function createJobMockDb() {
  const jobs: BackgroundJobRecord[] = [];
  const db = {
    jobs,
    from(table: string) {
      assert.equal(table, "background_jobs");
      const filters: Array<(j: BackgroundJobRecord) => boolean> = [];
      let pendingUpdate: Partial<BackgroundJobRecord> | null = null;
      const builder = {
        async upsert(rows: Array<{ job_type: BackgroundJobRecord["job_type"]; dedup_key: string; payload: Record<string, unknown> }>) {
          for (const row of rows) {
            if (!jobs.some((j) => j.dedup_key === row.dedup_key)) {
              jobs.push({
                id: `job-${jobs.length + 1}`,
                job_type: row.job_type,
                dedup_key: row.dedup_key,
                payload: row.payload,
                status: "pending",
                attempts: 0,
                max_attempts: 5,
                run_after: new Date().toISOString(),
                locked_at: null,
                last_error: null,
              });
            }
          }
          return { error: null };
        },
        select() {
          return builder;
        },
        update(patch: Partial<BackgroundJobRecord>) {
          pendingUpdate = patch;
          return builder;
        },
        eq(col: keyof BackgroundJobRecord, val: unknown) {
          filters.push((j) => j[col] === val);
          return builder;
        },
        in(col: keyof BackgroundJobRecord, vals: unknown[]) {
          filters.push((j) => vals.includes(j[col]));
          return builder;
        },
        lte(col: keyof BackgroundJobRecord, val: string) {
          filters.push((j) => String(j[col]) <= val);
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        async maybeSingle() {
          const match = jobs.find((j) => filters.every((f) => f(j)));
          if (!match) return { data: null, error: null };
          if (pendingUpdate) Object.assign(match, pendingUpdate);
          return { data: { ...match }, error: null };
        },
        then(resolve: (res: { data: BackgroundJobRecord[]; error: null }) => void) {
          const matched = jobs.filter((j) => filters.every((f) => f(j)));
          if (pendingUpdate) {
            for (const m of matched) Object.assign(m, pendingUpdate);
          }
          resolve({ data: matched.map((m) => ({ ...m })), error: null });
        },
      };
      return builder;
    },
    async rpc(fn: string, args: { p_limit?: number }) {
      if (fn !== "claim_background_jobs") return { data: null, error: new Error("missing") };
      const nowIso = new Date().toISOString();
      const due = jobs
        .filter((j) => (j.status === "pending" && j.run_after <= nowIso) || j.status === "processing")
        .slice(0, args.p_limit || 10);
      for (const j of due) {
        j.status = "processing";
        j.attempts += 1;
        j.locked_at = nowIso;
      }
      return { data: due.map((j) => ({ ...j })), error: null };
    },
  };
  return db;
}

describe("Issue 17: Durable Post-Commit Background Jobs & Crash Replay", () => {
  test("persists jobs, retries failed Shiprocket/email jobs on replay, and never duplicates completed jobs", async () => {
    const db = createJobMockDb();
    let shiprocketCalls = 0;
    let emailCalls = 0;
    let rewardCalls = 0;
    let failShiprocketOnce = true;

    // 1. Initial capture run: Shiprocket throws, email & rewards succeed
    const firstRun = await enqueueAndRunPostCommitJobsCore(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      db as any,
      {
        orderId: "ord-99",
        orderNumber: "AVS-99",
        totalAmount: 4500,
        recipientName: "Aarav",
        phoneNumber: "+919876543210",
      },
      {
        awardRewards: async () => {
          rewardCalls++;
        },
        syncShiprocket: async () => {
          shiprocketCalls++;
          if (failShiprocketOnce) {
            failShiprocketOnce = false;
            throw new Error("Shiprocket 503");
          }
        },
        sendOrderEmails: async () => {
          emailCalls++;
        },
        sendWhatsApp: async () => {},
      }
    );

    assert.equal(firstRun.executed, 3);
    assert.equal(firstRun.failed, 1);
    const failedJob = db.jobs.find((j) => j.job_type === "shiprocket_sync")!;
    assert.equal(failedJob.status, "pending");
    assert.match(failedJob.last_error || "", /Shiprocket 503/);

    // Simulate time passing so backoff window is due, then replay via cron runner
    failedJob.run_after = new Date(Date.now() - 1000).toISOString();
    const replay = await processPendingBackgroundJobsCore(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      db as any,
      {
        handlers: {
          awardRewards: async () => {
            rewardCalls++;
          },
          syncShiprocket: async () => {
            shiprocketCalls++;
          },
          sendOrderEmails: async () => {
            emailCalls++;
          },
          sendWhatsApp: async () => {},
        },
      }
    );

    assert.equal(replay.claimed, 1);
    assert.equal(replay.completed, 1);
    assert.equal(shiprocketCalls, 2);
    assert.equal(emailCalls, 1, "Completed email job must NOT re-run");
    assert.equal(rewardCalls, 1, "Completed reward job must NOT re-run");

    // Re-enqueuing duplicate capture jobs for same orderId is a no-op for completed jobs
    await enqueueAndRunPostCommitJobsCore(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      db as any,
      {
        orderId: "ord-99",
        orderNumber: "AVS-99",
        totalAmount: 4500,
        recipientName: "Aarav",
        phoneNumber: "+919876543210",
      },
      {
        awardRewards: async () => assert.fail("Must not duplicate rewards"),
        syncShiprocket: async () => assert.fail("Must not duplicate Shiprocket shipment"),
        sendOrderEmails: async () => assert.fail("Must not duplicate emails"),
        sendWhatsApp: async () => assert.fail("Must not duplicate WhatsApp"),
      }
    );
  });
});
