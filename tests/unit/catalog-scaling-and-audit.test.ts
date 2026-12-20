import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  fetchPublishedCatalogWithClient,
  fetchPublishedCatalogPageWithClient,
} from "../../src/lib/catalogPagination.ts";

function buildSyntheticCatalog(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
    name: `Banarasi Drape #${idx + 1}`,
    category: idx % 2 === 0 ? "Sarees" : "Lehenga",
    price: 2500 + (idx % 10) * 100,
    image_url: "/images/botanical_flowers.jpg",
    publish_status: idx % 100 === 99 ? "draft" : "published",
    sales_count: idx % 5,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, idx)).toISOString(),
  }));
}

describe("Issue 21: Catalog Scaling Beyond 1,000 Products & 20 Pages", () => {
  test("fetchPublishedCatalogWithClient paginates all >1,000 products and uses SQL social proof RPC", async () => {
    const allRows = buildSyntheticCatalog(1350);
    const publishedRows = allRows.filter((r) => r.publish_status === "published");
    let rpcCalled = false;

    const mockClient = {
      from(table: string) {
        assert.equal(table, "products");
        return {
          select() { return this; },
          or() { return this; },
          order() { return this; },
          async range(from: number, to: number) {
            return { data: publishedRows.slice(from, to + 1), error: null };
          },
        };
      },
      async rpc(fn: string) {
        if (fn === "get_product_social_proof_stats") {
          rpcCalled = true;
          return {
            data: [
              {
                product_id: publishedRows[0].id,
                rating_avg: 4.9,
                rating_count: 14,
                total_bought: 42,
              },
              {
                product_id: publishedRows[1299].id,
                rating_avg: 4.5,
                rating_count: 3,
                total_bought: 11,
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    };

    const catalog = await fetchPublishedCatalogWithClient(mockClient);
    assert.equal(rpcCalled, true);
    assert.equal(catalog.length, publishedRows.length);
    assert.ok(catalog.length > 1000);
    assert.equal(catalog[0].rating_avg, 4.9);
    assert.equal(catalog[0].total_bought, 42);
    assert.equal(catalog[1299].total_bought, 11);
  });

  test("fallback enrichment paginates past 20,000 order_items without dropping later pages", async () => {
    const products = buildSyntheticCatalog(10).map((p) => ({ ...p, publish_status: "published" }));
    const orderItems = Array.from({ length: 21_500 }, (_, i) => ({
      product_id: products[i % 10].id,
      quantity: 1,
    }));

    const mockClient = {
      from(table: string) {
        return {
          select() { return this; },
          or() { return this; },
          eq() { return this; },
          neq() { return this; },
          order() { return this; },
          async range(from: number, to: number) {
            if (table === "products") return { data: products.slice(from, to + 1), error: null };
            if (table === "product_reviews") return { data: [], error: null };
            if (table === "order_items") return { data: orderItems.slice(from, to + 1), error: null };
            return { data: [], error: null };
          },
        };
      },
      async rpc() {
        return { data: null, error: new Error("rpc missing") };
      },
    };

    const catalog = await fetchPublishedCatalogWithClient(mockClient);
    // 21,500 items distributed evenly across 10 products = 2,150 bought each
    assert.equal(catalog[0].total_bought, 2150);
    assert.equal(catalog[9].total_bought, 2150);
  });

  test("getPublishedCatalogPage returns exact DB-paginated slices and totalPages", async () => {
    const publishedRows = buildSyntheticCatalog(65).map((p) => ({ ...p, publish_status: "published" }));
    const mockClient = {
      from() {
        return {
          select() { return this; },
          or() { return this; },
          eq() { return this; },
          ilike() { return this; },
          order() { return this; },
          async range(from: number, to: number) {
            return { data: publishedRows.slice(from, to + 1), count: publishedRows.length, error: null };
          },
        };
      },
      async rpc() {
        return { data: [], error: null };
      },
    };

    const page3 = await fetchPublishedCatalogPageWithClient(mockClient, { page: 3, pageSize: 20 });
    assert.equal(page3.products.length, 20);
    assert.equal(page3.totalCount, 65);
    assert.equal(page3.totalPages, 4);

    const page4 = await fetchPublishedCatalogPageWithClient(mockClient, { page: 4, pageSize: 20 });
    assert.equal(page4.products.length, 5);
  });
});

describe("Issues 18 & 20: Cron Schedules, Post-Delivery Gate & Full Admin Audit Coverage", () => {
  test("vercel.json stays Hobby-compatible (daily crons only; frequent crons run via cron-job.org)", () => {
    const vercelCfg = JSON.parse(fs.readFileSync(path.resolve("vercel.json"), "utf-8"));
    const crons = (vercelCfg.crons || []) as Array<{ path?: string; schedule?: string }>;
    const paths = new Set(crons.map((c) => c.path));
    assert.ok(paths.has("/api/health"));
    assert.ok(paths.has("/api/cron/abandoned-carts"));
    assert.equal(paths.has("/api/cron/cleanup-pending-orders"), false, "Scheduled externally on cron-job.org for Hobby plan compatibility");
    assert.equal(paths.has("/api/cron/process-jobs"), false, "Scheduled externally on cron-job.org for Hobby plan compatibility");
    assert.equal(paths.has("/api/cron/post-delivery-nudge"), false, "Post-delivery outreach stays manual by default");
    for (const c of crons) {
      assert.match(String(c.schedule || ""), /^\d+\s+\d+\s+\*\s+\*\s+\*$/, `Cron ${c.path} must run at most once daily on Vercel Hobby`);
    }
  });

  test("all mutating admin routes record audit logs", () => {
    const adminRoutes = [
      "src/app/api/admin/products/route.ts",
      "src/app/api/admin/orders/route.ts",
      "src/app/api/admin/gift-cards/route.ts",
      "src/app/api/admin/reviews/route.ts",
      "src/app/api/admin/coupons/route.ts",
      "src/app/api/admin/users/route.ts",
      "src/app/api/admin/inquiries/route.ts",
      "src/app/api/admin/waitlist/route.ts",
      "src/app/api/admin/shiprocket/create-shipment/route.ts",
      "src/app/api/admin/upload/route.ts",
      "src/app/api/admin/auth/route.ts",
    ];
    for (const rel of adminRoutes) {
      const src = fs.readFileSync(path.resolve(rel), "utf-8");
      assert.match(src, /recordAdminAuditLog/, `${rel} must record admin audit logs`);
    }
  });
});
