import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { deductInventory } from "../../src/lib/inventory.ts";

describe("Issue 15: Multi-Variant Inventory & Transactional Reservation State Machine", () => {
  test("deductInventory handles multiple variants of the same SKU via deduct_variant_stock_atomic and rolls back on partial failure", async () => {
    const stock: Record<string, number> = {
      "prod-1::Crimson::S": 2,
      "prod-1::Indigo::M": 1,
    };
    const calls: string[] = [];

    const mockClient = {
      rpc(fn: string, args: Record<string, unknown>) {
        const key = `${args.p_product_id}::${args.p_color}::${args.p_size}`;
        calls.push(`${fn}:${key}:${args.p_quantity}`);
        return {
          async single() {
            if (fn === "deduct_variant_stock_atomic") {
              const qty = Number(args.p_quantity || 0);
              if ((stock[key] ?? 0) >= qty) {
                stock[key] -= qty;
                return { data: true, error: null };
              }
              return { data: false, error: null };
            }
            if (fn === "restore_variant_stock_atomic") {
              const qty = Number(args.p_quantity || 0);
              stock[key] = (stock[key] ?? 0) + qty;
              return { data: true, error: null };
            }
            return { data: null, error: new Error("unexpected rpc") };
          },
        };
      },
    };

    // Attempt to buy 1 Crimson S (succeeds) + 2 Indigo M (only 1 left -> fails, must roll back Crimson S)
    const failRes = await deductInventory(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mockClient as any,
      [
        { product_id: "prod-1", color: "Crimson", size: "S", quantity: 1 },
        { product_id: "prod-1", color: "Indigo", size: "M", quantity: 2 },
      ]
    );
    assert.equal(failRes.success, false);
    assert.equal(stock["prod-1::Crimson::S"], 2, "Crimson S must be rolled back atomically");
    assert.equal(stock["prod-1::Indigo::M"], 1);
    assert.ok(calls.some((c) => c.startsWith("restore_variant_stock_atomic:prod-1::Crimson::S:1")));

    // Valid purchase of both variants of same SKU succeeds cleanly
    const okRes = await deductInventory(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mockClient as any,
      [
        { product_id: "prod-1", color: "Crimson", size: "S", quantity: 1 },
        { product_id: "prod-1", color: "Indigo", size: "M", quantity: 1 },
      ]
    );
    assert.equal(okRes.success, true);
    assert.equal(stock["prod-1::Crimson::S"], 1);
    assert.equal(stock["prod-1::Indigo::M"], 0);
  });

  test("PostgreSQL PGlite verification of 20261218_transactional_hardening.sql state machines", async (t) => {
    const pgDir = fs
      .readdirSync("/tmp")
      .filter((d) => d.startsWith("avsaraa-pg-"))
      .map((d) => path.join("/tmp", d, "node_modules/@electric-sql/pglite/dist/index.js"))
      .find((p) => fs.existsSync(p));

    if (!pgDir) {
      t.skip("Embedded PGlite fixture not present in /tmp");
      return;
    }

    const { PGlite } = (await import(pathToFileURL(pgDir).href)) as {
      PGlite: new () => {
        exec: (sql: string) => Promise<void>;
        query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>;
        close: () => Promise<void>;
      };
    };

    const db = new PGlite();
    try {
      await db.exec(`
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
        CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE sql AS $$ SELECT 'service_role'::text $$;
        CREATE OR REPLACE FUNCTION public.is_admin() RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT true $$;

        CREATE TABLE public.profiles (
          id UUID PRIMARY KEY,
          reward_points INTEGER DEFAULT 0,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE public.products (
          id UUID PRIMARY KEY,
          stock_count INTEGER NOT NULL DEFAULT 0,
          specifications JSONB DEFAULT '{}'::jsonb,
          color_variants JSONB DEFAULT '[]'::jsonb,
          publish_status TEXT DEFAULT 'published',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE public.product_reviews (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          product_id TEXT NOT NULL,
          rating INTEGER,
          status TEXT
        );
        CREATE TABLE public.coupons (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code TEXT UNIQUE,
          is_active BOOLEAN DEFAULT true,
          valid_until TIMESTAMPTZ,
          usage_limit INTEGER,
          used_count INTEGER DEFAULT 0,
          per_user_limit INTEGER DEFAULT 1
        );
        CREATE TABLE public.gift_cards (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code TEXT UNIQUE,
          initial_balance NUMERIC(10,2),
          balance NUMERIC(10,2),
          is_active BOOLEAN DEFAULT true,
          expires_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE public.orders (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL,
          order_number TEXT UNIQUE NOT NULL,
          total_amount NUMERIC(10,2) NOT NULL,
          coupon_code TEXT,
          order_status TEXT NOT NULL DEFAULT 'Pending',
          payment_status TEXT NOT NULL DEFAULT 'Pending',
          payment_method TEXT NOT NULL DEFAULT 'Razorpay',
          currency TEXT DEFAULT 'INR',
          notes TEXT,
          reward_points_used INTEGER DEFAULT 0,
          gift_card_code TEXT,
          gift_card_amount NUMERIC(10,2) DEFAULT 0,
          shipping_address_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
          edit_history JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE public.order_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
          product_id UUID,
          quantity INTEGER NOT NULL,
          color TEXT,
          size TEXT
        );
        CREATE TABLE public.payments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
          gateway TEXT,
          transaction_id TEXT,
          amount NUMERIC(10,2),
          currency TEXT DEFAULT 'INR',
          status TEXT DEFAULT 'Pending',
          raw_payload JSONB DEFAULT '{}'::jsonb
        );
        CREATE UNIQUE INDEX payments_razorpay_capture_unique
          ON public.payments (transaction_id) WHERE left(transaction_id, 4) = 'pay_';
      `);

      // Load atomic helper RPCs from schema.sql + new migration
      const schemaSql = fs.readFileSync(path.resolve("supabase/schema.sql"), "utf8");
      const extractFn = (name: string) => {
        const start = schemaSql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
        assert.ok(start !== -1, `Missing ${name} in schema.sql`);
        const end = schemaSql.indexOf("$$;", start);
        assert.ok(end !== -1, `Missing terminator for ${name}`);
        return schemaSql.slice(start, end + 3);
      };

      await db.exec(
        [
          extractFn("deduct_variant_stock_atomic"),
          extractFn("increment_coupon_usage_for_user_atomic"),
          extractFn("deduct_reward_points_atomic"),
          extractFn("credit_reward_points_atomic"),
          extractFn("redeem_gift_card_atomic"),
        ].join("\n")
      );

      const migrationSql = fs.readFileSync(
        path.resolve("supabase/migrations/20261218_transactional_hardening.sql"),
        "utf8"
      );
      await db.exec(migrationSql);

      // Seed 1 product with 1 Crimson S + 1 Indigo M (total stock_count = 2), 1 coupon, 1 profile, 1 gift card
      const prodId = "11111111-1111-4111-8111-111111111111";
      const userId = "22222222-2222-4222-8222-222222222222";
      const orderId = "33333333-3333-4333-8333-333333333333";
      const order2Id = "44444444-4444-4444-8444-444444444444";

      await db.exec(`
        INSERT INTO public.profiles (id, reward_points) VALUES ('${userId}', 200);
        INSERT INTO public.products (id, stock_count, color_variants) VALUES (
          '${prodId}', 2,
          '[{"name":"Crimson","sizes":[{"size":"S","stock":1}]},{"name":"Indigo","sizes":[{"size":"M","stock":1}]}]'::jsonb
        );
        INSERT INTO public.coupons (code, usage_limit, used_count, per_user_limit) VALUES ('FESTIVE', 1, 0, 1);
        INSERT INTO public.gift_cards (code, initial_balance, balance) VALUES ('AVS-GC-1', 500, 500);
      `);

      // 1. Reserve last unit of Crimson S + coupon + points + gift card for order 1
      assert.equal(
        (await db.query<{ ok: boolean }>("SELECT public.deduct_variant_stock_atomic($1, 1, 'S', 'Crimson') AS ok", [prodId])).rows[0].ok,
        true
      );
      assert.equal(
        (await db.query<{ ok: boolean }>("SELECT public.deduct_variant_stock_atomic($1, 1, 'S', 'Crimson') AS ok", [prodId])).rows[0].ok,
        false,
        "Concurrent last-unit contention on Crimson S must fail"
      );
      assert.equal(
        (await db.query<{ ok: boolean }>("SELECT public.increment_coupon_usage_for_user_atomic('FESTIVE', $1, 1, null) AS ok", [userId])).rows[0].ok,
        true
      );
      assert.equal(
        (await db.query<{ ok: boolean }>("SELECT public.deduct_reward_points_atomic($1, 50) AS ok", [userId])).rows[0].ok,
        true
      );
      assert.equal(
        Number((await db.query<{ bal: string }>("SELECT public.redeem_gift_card_atomic('AVS-GC-1', 100) AS bal")).rows[0].bal),
        400
      );

      await db.exec(`
        INSERT INTO public.orders (
          id, user_id, order_number, total_amount, coupon_code, reward_points_used,
          gift_card_code, gift_card_amount, reservation_state, shipping_address_snapshot
        ) VALUES (
          '${orderId}', '${userId}', 'AVS-1', 1500, 'FESTIVE', 50, 'AVS-GC-1', 100, 'reserved',
          '{"razorpay_order_id":"order_rzp_1","stock_reserved":true}'::jsonb
        );
        INSERT INTO public.order_items (order_id, product_id, quantity, color, size)
        VALUES ('${orderId}', '${prodId}', 1, 'Crimson', 'S');
        INSERT INTO public.payments (order_id, gateway, transaction_id, amount, status)
        VALUES ('${orderId}', 'Razorpay', 'order_rzp_1', 1500, 'Pending');
      `);

      // 2. Simulate payment.failed release TWICE -> must restore exactly ONCE!
      const rel1 = (
        await db.query<{ res: { released: boolean; resources_restored: boolean } }>(
          "SELECT public.release_order_reservations_atomic($1, 'Pending', 'Failed', 'payment.failed') AS res",
          [orderId]
        )
      ).rows[0].res;
      assert.equal(rel1.released, true);
      assert.equal(rel1.resources_restored, true);

      const rel2 = (
        await db.query<{ res: { released: boolean; resources_restored: boolean } }>(
          "SELECT public.release_order_reservations_atomic($1, 'Pending', 'Failed', 'duplicate payment.failed') AS res",
          [orderId]
        )
      ).rows[0].res;
      assert.equal(rel2.released, true);
      assert.equal(rel2.resources_restored, false, "Duplicate release must NOT double-restore");

      assert.equal((await db.query<{ stock_count: number }>("SELECT stock_count FROM public.products WHERE id = $1", [prodId])).rows[0].stock_count, 2);
      assert.equal((await db.query<{ used_count: number }>("SELECT used_count FROM public.coupons WHERE code = 'FESTIVE'")).rows[0].used_count, 0);
      assert.equal((await db.query<{ reward_points: number }>("SELECT reward_points FROM public.profiles WHERE id = $1", [userId])).rows[0].reward_points, 200);
      assert.equal(Number((await db.query<{ balance: string }>("SELECT balance FROM public.gift_cards WHERE code = 'AVS-GC-1'")).rows[0].balance), 500);

      // 3. Retry payment succeeds -> capture_razorpay_payment atomically re-claims all 4 resources inside FOR UPDATE!
      const cap1 = (
        await db.query<{ o: { order_status: string; payment_status: string; reservation_state: string } }>(
          "SELECT public.capture_razorpay_payment($1, 'order_rzp_1', 'pay_Retry1', 1500) AS o",
          [orderId]
        )
      ).rows[0].o;
      assert.equal(cap1.order_status, "Confirmed");
      assert.equal(cap1.payment_status, "Paid");
      assert.equal(cap1.reservation_state, "committed");
      assert.equal((await db.query<{ stock_count: number }>("SELECT stock_count FROM public.products WHERE id = $1", [prodId])).rows[0].stock_count, 1);
      assert.equal((await db.query<{ used_count: number }>("SELECT used_count FROM public.coupons WHERE code = 'FESTIVE'")).rows[0].used_count, 1);
      assert.equal((await db.query<{ reward_points: number }>("SELECT reward_points FROM public.profiles WHERE id = $1", [userId])).rows[0].reward_points, 150);
      assert.equal(Number((await db.query<{ balance: string }>("SELECT balance FROM public.gift_cards WHERE code = 'AVS-GC-1'")).rows[0].balance), 400);

      // 4. Subsequent release attempt on Confirmed/Paid order must be rejected
      const relAfterCap = (
        await db.query<{ res: { released: boolean } }>(
          "SELECT public.release_order_reservations_atomic($1, 'Cancelled', 'Failed', 'late abandon') AS res",
          [orderId]
        )
      ).rows[0].res;
      assert.equal(relAfterCap.released, false);

      // 5. Conflict capture test: order 2 released Crimson S, another buyer took Crimson S, then order 2 captures -> reservation_state = 'conflict'
      await db.exec(`
        INSERT INTO public.orders (
          id, user_id, order_number, total_amount, reservation_state, shipping_address_snapshot
        ) VALUES (
          '${order2Id}', '${userId}', 'AVS-2', 1200, 'released',
          '{"razorpay_order_id":"order_rzp_2","stock_reserved":false,"rewards_restored_on_failure":true}'::jsonb
        );
        INSERT INTO public.order_items (order_id, product_id, quantity, color, size)
        VALUES ('${order2Id}', '${prodId}', 1, 'Crimson', 'S');
      `);
      const capConflict = (
        await db.query<{ o: { reservation_state: string; shipping_address_snapshot: { reservation_conflict?: boolean } } }>(
          "SELECT public.capture_razorpay_payment($1, 'order_rzp_2', 'pay_Conflict2', 1200) AS o",
          [order2Id]
        )
      ).rows[0].o;
      assert.equal(capConflict.reservation_state, "conflict");
      assert.equal(capConflict.shipping_address_snapshot.reservation_conflict, true);

      // 6. Cancel order 1 atomically twice -> restores stock/coupon/points/gift-card ONCE
      const cancel1 = (
        await db.query<{ res: { cancelled: boolean; stock_restored: boolean } }>(
          "SELECT public.cancel_order_and_restore_atomic($1, ARRAY['Confirmed','Processing'], 'Admin cancel', '[Cancelled]', null) AS res",
          [orderId]
        )
      ).rows[0].res;
      assert.equal(cancel1.cancelled, true);
      assert.equal(cancel1.stock_restored, true);
      assert.equal((await db.query<{ stock_count: number }>("SELECT stock_count FROM public.products WHERE id = $1", [prodId])).rows[0].stock_count, 2);
      assert.equal((await db.query<{ reward_points: number }>("SELECT reward_points FROM public.profiles WHERE id = $1", [userId])).rows[0].reward_points, 200);

      const cancel2 = (
        await db.query<{ res: { cancelled: boolean } }>(
          "SELECT public.cancel_order_and_restore_atomic($1, ARRAY['Confirmed','Processing'], 'Dup cancel', '[Dup]', null) AS res",
          [orderId]
        )
      ).rows[0].res;
      assert.equal(cancel2.cancelled, false);

      // 7. Refund intent lifecycle in Postgres: pending -> ambiguous (order stays Paid) -> settled partial + final
      const intent1 = (
        await db.query<{ r: { action: string; intent: { id: string } } }>(
          "SELECT public.create_refund_intent_atomic($1, 'k-1', 'razorpay', 500, 'Partial', 'admin@avsaraa.in', null) AS r",
          [orderId]
        )
      ).rows[0].r;
      assert.equal(intent1.action, "created");

      await db.query(
        "SELECT public.settle_refund_intent_atomic($1, 'ambiguous', null, null, null, 'timeout', null)",
        [intent1.intent.id]
      );
      assert.equal((await db.query<{ payment_status: string }>("SELECT payment_status FROM public.orders WHERE id = $1", [orderId])).rows[0].payment_status, "Paid");

      await db.query(
        "SELECT public.settle_refund_intent_atomic($1, 'settled', 'rfnd_1', null, null, null, '{}'::jsonb)",
        [intent1.intent.id]
      );
      assert.equal((await db.query<{ payment_status: string }>("SELECT payment_status FROM public.orders WHERE id = $1", [orderId])).rows[0].payment_status, "Paid");

      const intent2 = (
        await db.query<{ r: { action: string; intent: { id: string } } }>(
          "SELECT public.create_refund_intent_atomic($1, 'k-2', 'razorpay', 1000, 'Balance', 'admin@avsaraa.in', null) AS r",
          [orderId]
        )
      ).rows[0].r;
      await db.query(
        "SELECT public.settle_refund_intent_atomic($1, 'settled', 'rfnd_2', null, null, null, '{}'::jsonb)",
        [intent2.intent.id]
      );
      assert.equal((await db.query<{ payment_status: string }>("SELECT payment_status FROM public.orders WHERE id = $1", [orderId])).rows[0].payment_status, "Refunded");

      // 8. Background jobs & catalog stats SQL functions
      await db.exec(`
        INSERT INTO public.background_jobs (job_type, dedup_key, payload)
        VALUES ('shiprocket_sync', 'shiprocket_sync:${orderId}', '{"orderId":"${orderId}"}'::jsonb)
        ON CONFLICT (dedup_key) DO NOTHING;
      `);
      const claimedJobs = (await db.query<{ id: string }>("SELECT id FROM public.claim_background_jobs(10, 120)")).rows;
      assert.equal(claimedJobs.length, 1);
      const claimedAgain = (await db.query<{ id: string }>("SELECT id FROM public.claim_background_jobs(10, 120)")).rows;
      assert.equal(claimedAgain.length, 0, "Processing job must not be double-claimed");

      await db.exec(`
        INSERT INTO public.product_reviews (product_id, rating, status)
        VALUES ('${prodId}', 5, 'published'), ('non-uuid-legacy-id', 4, 'published');
        INSERT INTO public.orders (id, user_id, order_number, total_amount, order_status, payment_status)
        VALUES ('55555555-5555-4555-8555-555555555555', '${userId}', 'AVS-3', 999, 'Pending', 'Pending');
        INSERT INTO public.order_items (order_id, product_id, quantity, color, size)
        VALUES ('55555555-5555-4555-8555-555555555555', '${prodId}', 5, 'Crimson', 'S');
      `);
      const statsRows = (await db.query<{ product_id: string; rating_avg: string; rating_count: string; total_bought: string }>("SELECT * FROM public.get_product_social_proof_stats(NULL)")).rows;
      assert.equal(statsRows.length, 1);
      assert.equal(Number(statsRows[0].rating_avg), 5);
      assert.equal(Number(statsRows[0].rating_count), 1);
      assert.equal(Number(statsRows[0].total_bought), 1, "Cancelled AVS-1 and Pending AVS-3 must be excluded; only Confirmed AVS-2 counts");
    } finally {
      await db.close();
    }
  });
});
