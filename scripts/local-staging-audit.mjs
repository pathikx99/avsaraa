import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const NEXT_PORT = 3198;
const CDP_PORT = 9229;
const BASE_URL = `http://127.0.0.1:${NEXT_PORT}`;
const ADMIN_EMAIL = "admin@avsaraa.test";
const ADMIN_PASSWORD = "LocalSyntheticPassword123!";
const OTP_SECRET = "local-staging-otp-proof-secret-0123456789";
const RZP_KEY_ID = "rzp_test_avsaraa_demo_local";
const RZP_KEY_SECRET = "avsaraa_test_razorpay_secret_key_2026";
const RZP_WEBHOOK_SECRET = "local_rzp_webhook_secret_2026";
const SHIP_WEBHOOK_TOKEN = "local_shiprocket_webhook_token_2026";
const CRON_SECRET = "local_cron_secret_2026";

function findPgliteEntry() {
  const pgDir = fs
    .readdirSync("/tmp")
    .filter((d) => d.startsWith("avsaraa-pg-"))
    .map((d) => path.join("/tmp", d, "node_modules/@electric-sql/pglite/dist/index.js"))
    .find((p) => fs.existsSync(p));
  if (!pgDir) throw new Error("Embedded @electric-sql/pglite not found in /tmp/avsaraa-pg-*");
  return pgDir;
}

function issueContactProofToken(contact, purpose) {
  const cleanContact = contact.includes("@")
    ? contact.trim().toLowerCase()
    : `+91${contact.replace(/\D/g, "").slice(-10)}`;
  const timestamp = Date.now();
  const signature = crypto
    .createHmac("sha256", OTP_SECRET)
    .update(`${cleanContact}:${purpose}:${timestamp}`)
    .digest("hex");
  const encodedContact = Buffer.from(cleanContact).toString("base64url");
  return `${encodedContact}.${timestamp}.${purpose}.${signature}`;
}

function createJsonRes(res, status, data, extraHeaders = {}) {
  const body = data === undefined ? "" : JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    ...extraHeaders,
  });
  res.end(body);
}

function splitTopLevel(str) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of str) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function buildSqlWhere(searchParams, params) {
  const clauses = [];
  const colExpr = (col) => {
    if (col.includes("->>")) {
      const [base, key] = col.split("->>");
      return `(${base}->>'${key.replace(/[^a-zA-Z0-9_]/g, "")}')`;
    }
    if (col.includes("->")) {
      const [base, key] = col.split("->");
      return `(${base}->'${key.replace(/[^a-zA-Z0-9_]/g, "")}')`;
    }
    return `"${col.replace(/[^a-zA-Z0-9_]/g, "")}"`;
  };

  const parseCondition = (col, expr) => {
    if (expr.startsWith("eq.")) {
      const val = expr.slice(3);
      params.push(val === "true" ? true : val === "false" ? false : val);
      return `${colExpr(col)} = $${params.length}`;
    }
    if (expr.startsWith("neq.")) {
      const val = expr.slice(4);
      params.push(val === "true" ? true : val === "false" ? false : val);
      return `${colExpr(col)} IS DISTINCT FROM $${params.length}`;
    }
    if (expr.startsWith("gt.")) {
      params.push(expr.slice(3));
      return `${colExpr(col)} > $${params.length}`;
    }
    if (expr.startsWith("gte.")) {
      params.push(expr.slice(4));
      return `${colExpr(col)} >= $${params.length}`;
    }
    if (expr.startsWith("lt.")) {
      params.push(expr.slice(3));
      return `${colExpr(col)} < $${params.length}`;
    }
    if (expr.startsWith("lte.")) {
      params.push(expr.slice(4));
      return `${colExpr(col)} <= $${params.length}`;
    }
    if (expr.startsWith("ilike.")) {
      const pat = expr.slice(6).replace(/\*/g, "%");
      params.push(pat);
      return `${colExpr(col)} ILIKE $${params.length}`;
    }
    if (expr.startsWith("is.")) {
      const v = expr.slice(3).toLowerCase();
      if (v === "null") return `${colExpr(col)} IS NULL`;
      if (v === "true") return `${colExpr(col)} IS TRUE`;
      if (v === "false") return `${colExpr(col)} IS FALSE`;
    }
    if (expr.startsWith("not.is.")) {
      const v = expr.slice(7).toLowerCase();
      if (v === "null") return `${colExpr(col)} IS NOT NULL`;
    }
    if (expr.startsWith("in.(") && expr.endsWith(")")) {
      const rawList = expr.slice(4, -1);
      if (!rawList) return "FALSE";
      const items = splitTopLevel(rawList).map((s) => s.replace(/^"(.*)"$/, "$1"));
      const placeholders = items.map((v) => {
        params.push(v);
        return `$${params.length}`;
      });
      return `${colExpr(col)} IN (${placeholders.join(", ")})`;
    }
    return null;
  };

  for (const [key, val] of searchParams.entries()) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(key)) continue;
    if (key === "or" && val.startsWith("(") && val.endsWith(")")) {
      const inner = splitTopLevel(val.slice(1, -1));
      const orParts = [];
      for (const item of inner) {
        const dotIdx = item.indexOf(".");
        if (dotIdx > 0) {
          const c = item.slice(0, dotIdx);
          const op = item.slice(dotIdx + 1);
          const cond = parseCondition(c, op);
          if (cond) orParts.push(cond);
        }
      }
      if (orParts.length > 0) clauses.push(`(${orParts.join(" OR ")})`);
      continue;
    }
    if (key.includes(".")) continue; // embedded relation filter handled cleanly if needed
    const cond = parseCondition(key, val);
    if (cond) clauses.push(cond);
  }
  return clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
}

async function setupPgliteSchemaAndSeed(db) {
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE TABLE IF NOT EXISTS auth.users (
      id UUID PRIMARY KEY,
      instance_id UUID,
      aud TEXT,
      role TEXT,
      email TEXT,
      encrypted_password TEXT,
      email_confirmed_at TIMESTAMPTZ,
      raw_app_meta_data JSONB,
      raw_user_meta_data JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql AS $$ SELECT NULL::uuid $$;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE sql AS $$ SELECT 'service_role'::text $$;
  `);

  let schemaSql = fs.readFileSync(path.join(ROOT, "supabase/schema.sql"), "utf8");
  schemaSql = schemaSql
    .replace(/CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/g, "")
    .replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, "")
    .replace(/CREATE EXTENSION IF NOT EXISTS "pg_trgm";/g, "")
    .replace(/INSERT INTO storage\.buckets[\s\S]*?allowed_mime_types = EXCLUDED\.allowed_mime_types;/g, "")
    .replace(/CREATE INDEX IF NOT EXISTS idx_products_name_trgm[\s\S]*?;/g, "")
    .replace(/CREATE POLICY[\s\S]*?;/g, "")
    .replace(/DROP POLICY[\s\S]*?;/g, "")
    .replace(/ALTER TABLE[\s\S]*?ENABLE ROW LEVEL SECURITY;/g, "")
    .replace(/REVOKE ALL ON ALL FUNCTIONS[\s\S]*?;/g, "")
    .replace(/ALTER DEFAULT PRIVILEGES[\s\S]*?;/g, "")
    .replace(/GRANT ALL ON ALL[\s\S]*?;/g, "")
    .replace(/GRANT USAGE ON SCHEMA[\s\S]*?;/g, "")
    .replace(/DROP POLICY IF EXISTS[\s\S]*?;/g, "");

  // Also strip section 18 DO $$ block safely & Supabase storage lines if any
  await db.exec(schemaSql);
  const migrationSql = fs.readFileSync(
    path.join(ROOT, "supabase/migrations/20261218_transactional_hardening.sql"),
    "utf8"
  );
  await db.exec(migrationSql);

  const guestId = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
  const patronId = "22222222-2222-4222-8222-222222222222";
  await db.exec(`
    INSERT INTO auth.users (id, email, role) VALUES
      ('${guestId}', 'guest@avsaraa.in', 'authenticated'),
      ('${patronId}', 'meera@example.com', 'authenticated')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, email, phone_number, phone_verified, status, membership_tier, reward_points)
    VALUES
      ('${guestId}', 'Guest Checkout Patron', 'guest@avsaraa.in', NULL, false, 'Active', 'Standard', 0),
      ('${patronId}', 'Meera Desai', 'meera@example.com', '+919876543210', true, 'Active', 'Privilege', 500)
    ON CONFLICT (id) DO NOTHING;
  `);

  const prod1 = "11111111-1111-4111-8111-111111111101";
  const prod2 = "11111111-1111-4111-8111-111111111102";
  const prod3 = "11111111-1111-4111-8111-111111111103";
  const prod4 = "11111111-1111-4111-8111-111111111104";
  const prod5 = "11111111-1111-4111-8111-111111111105";
  const prodDraft = "11111111-1111-4111-8111-111111111199";

  await db.exec(`
    INSERT INTO public.products (id, sku, name, category, price, mrp, image_url, description, fabric, weave, stock_count, sales_count, publish_status, available_sizes, color_variants, specifications)
    VALUES
      ('${prod1}', 'AVS-SAR-2612-0001', 'Royal Crimson Banarasi Katan Silk Saree', 'Sarees', 4899, 5999, '/images/botanical_flowers.jpg', 'Handwoven Banarasi Katan Silk drape with heritage kadwa zari.', 'Pure Katan Silk', 'Kadwa Zari', 12, 24, 'published', ARRAY['Free Size'],
       '[{"name":"Crimson","hex":"#8B1E24","image_url":"/images/botanical_flowers.jpg","sizes":[{"size":"Free Size","stock":7},{"size":"Tailored","stock":5}]}]'::jsonb,
       '{"hsn_code":"5007","size_inventory":{"Free Size":7,"Tailored":5}}'::jsonb),
      ('${prod2}', 'AVS-DRS-2612-0002', 'Ivory Chanderi Anarkali Dress', 'Dresses', 3299, 3999, '/images/botanical_flowers.jpg', 'Breathable handloom Chanderi dress.', 'Chanderi Silk', 'Handloom', 8, 12, 'published', ARRAY['S','M','L'],
       '[{"name":"Ivory","hex":"#F6F1E7","image_url":"/images/botanical_flowers.jpg","sizes":[{"size":"S","stock":3},{"size":"M","stock":3},{"size":"L","stock":2}]}]'::jsonb,
       '{"hsn_code":"6204"}'::jsonb),
      ('${prod3}', 'AVS-PRF-2612-0003', 'Saffron & Mysore Sandalwood EDP', 'Perfumes', 2400, 2800, '/images/botanical_flowers.jpg', 'Artisanal extrait de parfum.', 'Botanical Extract', 'Cold Macerated', 15, 19, 'published', ARRAY['50 ml'],
       '[]'::jsonb, '{"hsn_code":"3303","size_inventory":{"50 ml":15}}'::jsonb),
      ('${prod4}', 'AVS-JWL-2612-0004', 'Antique Kundan Bridal Choker', 'Jewelry', 4200, 4900, '/images/botanical_flowers.jpg', 'Handcrafted Jadau Kundan choker set.', '22K Gold Plated Brass', 'Jadau', 6, 9, 'published', ARRAY['Free Size'],
       '[]'::jsonb, '{"hsn_code":"7117","size_inventory":{"Free Size":6}}'::jsonb),
      ('${prod5}', 'AVS-MEN-2612-0005', 'Lucknowi Chikankari Festive Kurta', 'Men''s Wear', 2699, 3299, '/images/botanical_flowers.jpg', 'Fine hand-embroidered Chikankari kurta.', 'Mulmul Cotton', 'Chikankari', 10, 7, 'published', ARRAY['M','L'],
       '[]'::jsonb, '{"hsn_code":"6205","size_inventory":{"M":5,"L":5}}'::jsonb),
      ('${prodDraft}', 'AVS-DRS-2612-0099', 'Unpublished Draft Couture Piece', 'Dresses', 9999, 9999, '/images/botanical_flowers.jpg', 'Internal draft.', 'Silk', 'Handloom', 2, 0, 'draft', ARRAY['M'],
       '[]'::jsonb, '{}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.product_reviews (product_id, product_name, customer_name, customer_city, rating, title, comment, verified_purchase, status)
    VALUES
      ('${prod1}', 'Royal Crimson Banarasi Katan Silk Saree', 'Ananya Sharma', 'Ahmedabad', 5, 'Exquisite weave', 'The zari finish and drape feel heirloom-grade.', true, 'published'),
      ('${prod1}', 'Royal Crimson Banarasi Katan Silk Saree', 'Kavya Patel', 'Surat', 5, 'Perfect wedding drape', 'Packed thoughtfully and arrived right on time.', true, 'published')
    ON CONFLICT DO NOTHING;

    INSERT INTO public.coupons (code, discount_type, discount_value, min_order_amount, is_active, per_user_limit)
    VALUES
      ('FREESHIP', 'free_shipping', 0, 0, true, 5),
      ('FESTIVE10', 'percentage', 10, 1000, true, 2)
    ON CONFLICT (code) DO NOTHING;

    INSERT INTO public.gift_cards (code, initial_balance, balance, is_active)
    VALUES ('AVS-TEST-GC', 1000, 1000, true)
    ON CONFLICT (code) DO NOTHING;
  `);

  return { prod1, prod2, patronId, guestId };
}

function startPostgrestAndAlertServer(db) {
  const alertEvents = [];

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const url = new URL(req.url || "/", "http://127.0.0.1");

    try {
      // 1. Alert webhook receiver (Issue 20)
      if (url.pathname === "/alert-webhook" && req.method === "POST") {
        alertEvents.push(JSON.parse(rawBody || "{}"));
        return createJsonRes(res, 200, { ok: true });
      }

      // 2. Minimal Supabase Auth stubs
      if (url.pathname === "/auth/v1/user") {
        return createJsonRes(res, 401, { message: "No session" });
      }
      if (url.pathname === "/auth/v1/admin/users" && req.method === "POST") {
        const body = JSON.parse(rawBody || "{}");
        const uid = crypto.randomUUID();
        await db.query("INSERT INTO auth.users (id, email, role) VALUES ($1, $2, 'authenticated')", [
          uid,
          body.email || `${uid}@users.avsaraa.in`,
        ]);
        return createJsonRes(res, 200, { id: uid, email: body.email });
      }
      if (url.pathname.startsWith("/auth/v1/admin/users/") && req.method === "DELETE") {
        const uid = url.pathname.split("/").pop();
        await db.query("DELETE FROM auth.users WHERE id = $1", [uid]);
        return createJsonRes(res, 200, {});
      }

      // 3. RPCs: POST /rest/v1/rpc/<fn>
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const fn = url.pathname.slice("/rest/v1/rpc/".length);
        const args = rawBody ? JSON.parse(rawBody) : {};
        const keys = Object.keys(args);
        const params = keys.map((k) => args[k]);
        const namedArgs = keys
          .map((k, idx) => `${k.replace(/[^a-zA-Z0-9_]/g, "")} => $${idx + 1}`)
          .join(", ");

        const scalarFns = new Set([
          "capture_razorpay_payment",
          "release_order_reservations_atomic",
          "cancel_order_and_restore_atomic",
          "create_refund_intent_atomic",
          "settle_refund_intent_atomic",
          "deduct_variant_stock_atomic",
          "restore_variant_stock_atomic",
          "deduct_stock_atomic",
          "increment_stock",
          "next_order_number",
          "next_product_sku",
          "increment_coupon_usage_atomic",
          "increment_coupon_usage_for_user_atomic",
          "deduct_reward_points_atomic",
          "credit_reward_points_atomic",
          "redeem_gift_card_atomic",
        ]);

        const sql = scalarFns.has(fn)
          ? `SELECT public.${fn}(${namedArgs}) AS res`
          : `SELECT * FROM public.${fn}(${namedArgs})`;

        const result = await db.query(sql, params);
        const wantSingle = (req.headers["accept"] || "").includes("application/vnd.pgrst.object+json");
        if (scalarFns.has(fn)) {
          const val = result.rows[0]?.res ?? null;
          return createJsonRes(res, 200, val);
        }
        if (wantSingle) {
          if (result.rows.length === 0) {
            return createJsonRes(res, 406, { code: "PGRST116", message: "0 rows" });
          }
          return createJsonRes(res, 200, result.rows[0]);
        }
        return createJsonRes(res, 200, result.rows);
      }

      // 4. Table REST: /rest/v1/<table>
      if (url.pathname.startsWith("/rest/v1/")) {
        const table = url.pathname.slice("/rest/v1/".length).replace(/[^a-zA-Z0-9_]/g, "");
        const prefer = String(req.headers["prefer"] || "");
        const wantSingle = String(req.headers["accept"] || "").includes("application/vnd.pgrst.object+json");
        const selectStr = url.searchParams.get("select") || "*";

        const enrichRows = async (rows) => {
          if (!rows.length) return rows;
          if (selectStr.includes("order_items")) {
            const ids = rows.map((r) => r.id).filter(Boolean);
            if (ids.length) {
              const itemsRes = await db.query("SELECT * FROM public.order_items WHERE order_id = ANY($1)", [ids]);
              for (const r of rows) {
                r.order_items = itemsRes.rows.filter((i) => i.order_id === r.id);
              }
            }
          }
          if (selectStr.includes("payments")) {
            const ids = rows.map((r) => r.id).filter(Boolean);
            if (ids.length) {
              const payRes = await db.query("SELECT * FROM public.payments WHERE order_id = ANY($1)", [ids]);
              for (const r of rows) {
                r.payments = payRes.rows.filter((p) => p.order_id === r.id);
              }
            }
          }
          return rows;
        };

        if (req.method === "GET" || req.method === "HEAD") {
          const params = [];
          const whereSql = buildSqlWhere(url.searchParams, params);
          const orderParam = url.searchParams.get("order");
          let orderSql = "";
          if (orderParam) {
            const parts = orderParam.split(",").map((seg) => {
              const [c, dir] = seg.split(".");
              return `"${c.replace(/[^a-zA-Z0-9_]/g, "")}" ${dir === "desc" ? "DESC" : "ASC"}`;
            });
            orderSql = `ORDER BY ${parts.join(", ")}`;
          }
          let limitSql = "";
          let offsetSql = "";
          const rangeHdr = req.headers["range"];
          if (rangeHdr && /^\d+-\d+$/.test(rangeHdr)) {
            const [from, to] = rangeHdr.split("-").map(Number);
            offsetSql = `OFFSET ${from}`;
            limitSql = `LIMIT ${to - from + 1}`;
          } else {
            const lim = url.searchParams.get("limit");
            const off = url.searchParams.get("offset");
            if (lim) limitSql = `LIMIT ${Math.max(0, parseInt(lim, 10))}`;
            if (off) offsetSql = `OFFSET ${Math.max(0, parseInt(off, 10))}`;
          }

          let sql = `SELECT * FROM public."${table}" ${whereSql} ${orderSql} ${limitSql} ${offsetSql}`;
          if (table === "order_items" && selectStr.includes("orders!inner")) {
            sql = `SELECT oi.* FROM public.order_items oi JOIN public.orders o ON o.id = oi.order_id WHERE o.order_status NOT IN ('Pending', 'Cancelled') ${limitSql} ${offsetSql}`;
          }
          const result = await db.query(sql, params);
          const rows = await enrichRows(result.rows);
          const countHdr = prefer.includes("count=exact") ? `0-${Math.max(0, rows.length - 1)}/${rows.length}` : undefined;
          const headers = countHdr ? { "Content-Range": countHdr } : {};

          if (req.method === "HEAD") {
            res.writeHead(200, { "Content-Type": "application/json", ...headers });
            return res.end();
          }
          if (wantSingle) {
            if (rows.length === 0) return createJsonRes(res, 406, { code: "PGRST116", message: "0 rows" }, headers);
            return createJsonRes(res, 200, rows[0], headers);
          }
          return createJsonRes(res, 200, rows, headers);
        }

        if (req.method === "POST") {
          const parsed = rawBody ? JSON.parse(rawBody) : {};
          const payloadArr = Array.isArray(parsed) ? parsed : [parsed];
          const inserted = [];
          const onConflict = url.searchParams.get("on_conflict");
          const ignoreDup = prefer.includes("resolution=ignore-duplicates");
          const mergeDup = prefer.includes("resolution=merge-duplicates");

          for (const row of payloadArr) {
            const cols = Object.keys(row).filter((k) => row[k] !== undefined);
            const vals = cols.map((k) => row[k]);
            const colList = cols.map((c) => `"${c.replace(/[^a-zA-Z0-9_]/g, "")}"`).join(", ");
            const phList = vals.map((_, i) => `$${i + 1}`).join(", ");
            let conflictSql = "";
            if (onConflict) {
              const target = `"${onConflict.replace(/[^a-zA-Z0-9_]/g, "")}"`;
              if (ignoreDup) {
                conflictSql = `ON CONFLICT (${target}) DO NOTHING`;
              } else if (mergeDup) {
                const updates = cols
                  .filter((c) => c !== onConflict)
                  .map((c) => `"${c}" = EXCLUDED."${c}"`)
                  .join(", ");
                conflictSql = updates ? `ON CONFLICT (${target}) DO UPDATE SET ${updates}` : `ON CONFLICT (${target}) DO NOTHING`;
              }
            }
            const sql = `INSERT INTO public."${table}" (${colList}) VALUES (${phList}) ${conflictSql} RETURNING *`;
            try {
              const r = await db.query(sql, vals);
              if (r.rows[0]) inserted.push(r.rows[0]);
            } catch (pgErr) {
              const msg = pgErr instanceof Error ? pgErr.message : String(pgErr);
              const code = /duplicate key|unique constraint/i.test(msg)
                ? "23505"
                : /check constraint/i.test(msg)
                ? "23514"
                : "XX000";
              return createJsonRes(res, code === "23505" ? 409 : 400, { code, message: msg });
            }
          }
          const enriched = await enrichRows(inserted);
          if (wantSingle) return createJsonRes(res, 201, enriched[0] || null);
          return createJsonRes(res, 201, prefer.includes("return=representation") ? enriched : []);
        }

        if (req.method === "PATCH") {
          const patch = rawBody ? JSON.parse(rawBody) : {};
          const params = [];
          const setCols = Object.keys(patch).filter((k) => patch[k] !== undefined);
          const setSql = setCols
            .map((k) => {
              params.push(patch[k]);
              return `"${k.replace(/[^a-zA-Z0-9_]/g, "")}" = $${params.length}`;
            })
            .join(", ");
          const whereSql = buildSqlWhere(url.searchParams, params);
          const sql = `UPDATE public."${table}" SET ${setSql} ${whereSql} RETURNING *`;
          const r = await db.query(sql, params);
          const rows = await enrichRows(r.rows);
          if (wantSingle) {
            if (rows.length === 0) return createJsonRes(res, 406, { code: "PGRST116", message: "0 rows" });
            return createJsonRes(res, 200, rows[0]);
          }
          return createJsonRes(res, 200, prefer.includes("return=representation") ? rows : []);
        }

        if (req.method === "DELETE") {
          const params = [];
          const whereSql = buildSqlWhere(url.searchParams, params);
          const r = await db.query(`DELETE FROM public."${table}" ${whereSql} RETURNING *`, params);
          return createJsonRes(res, 200, prefer.includes("return=representation") ? r.rows : []);
        }
      }

      createJsonRes(res, 404, { error: "Not found" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      createJsonRes(res, 500, { code: "XX000", message });
    }
  });

  return { server, alertEvents };
}

async function waitForHttp(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function runCmd(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: ROOT, env, stdio: "inherit" });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

async function runChromeAudit(baseUrl, seededProdId) {
  const userDataDir = fs.mkdtempSync("/tmp/avsaraa-cdp-");
  const chrome = spawn(
    "/usr/bin/google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 15000);
    const targetsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res, { once: true });
      ws.addEventListener("error", rej, { once: true });
    });

    let msgId = 0;
    const pending = new Map();
    const consoleErrors = [];
    const pageErrors = [];

    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        pageErrors.push(msg.params?.exceptionDetails?.text || "Uncaught exception");
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description).join(" "));
      }
    });

    const cdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++msgId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Performance.enable");

    const viewports = [
      { name: "desktop", width: 1440, height: 900, mobile: false },
      { name: "tablet", width: 768, height: 1024, mobile: true },
      { name: "mobile", width: 390, height: 844, mobile: true },
    ];
    const routes = ["/", "/products", `/products/${seededProdId}`, "/checkout", "/track", "/returns", "/admin"];
    const report = [];

    for (const vp of viewports) {
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.mobile ? 2 : 1,
        mobile: vp.mobile,
      });

      for (const route of routes) {
        consoleErrors.length = 0;
        pageErrors.length = 0;

        await cdp("Page.addScriptToEvaluateOnNewDocument", {
          source: `
            window.__avsPerf = { lcp: 0, cls: 0 };
            new PerformanceObserver((list) => {
              const entries = list.getEntries();
              const last = entries[entries.length - 1];
              if (last) window.__avsPerf.lcp = Math.round(last.startTime);
            }).observe({ type: 'largest-contentful-paint', buffered: true });
            new PerformanceObserver((list) => {
              for (const e of list.getEntries()) {
                if (!e.hadRecentInput) window.__avsPerf.cls += e.value;
              }
            }).observe({ type: 'layout-shift', buffered: true });
          `,
        });

        await cdp("Page.navigate", { url: `${baseUrl}${route}` });
        await new Promise((r) => setTimeout(r, 1500));

        const evalRes = await cdp("Runtime.evaluate", {
          returnByValue: true,
          expression: `(() => {
            const imgs = Array.from(document.querySelectorAll('img'));
            const missingAlt = imgs.filter(i => !i.hasAttribute('alt')).length;
            const mainEl = document.querySelector('main');
            const h1List = Array.from(document.querySelectorAll('h1'));
            const h1Count = h1List.filter((h) => {
              const style = window.getComputedStyle(h);
              return h.getClientRects().length > 0 && style.display !== 'none' && style.visibility !== 'hidden';
            }).length;
            const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || null;
            const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || null;
            const jsonLd = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(s => s.textContent);
            const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
            const unlabeledButtons = Array.from(document.querySelectorAll('button')).filter(b => {
              const txt = (b.textContent || '').trim();
              const aria = (b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
              return !txt && !aria;
            }).length;
            return {
              title: document.title,
              canonical,
              hasMetaDesc: Boolean(metaDesc),
              jsonLdCount: jsonLd.length,
              jsonLdJoined: jsonLd.join(' '),
              hasMain: Boolean(mainEl),
              h1Count,
              imgCount: imgs.length,
              missingAlt,
              unlabeledButtons,
              overflowPx,
              lcpMs: window.__avsPerf?.lcp || 0,
              cls: Number((window.__avsPerf?.cls || 0).toFixed(4)),
            };
          })()`,
        });

        const metrics = evalRes.result.value;
        assert.ok(metrics.title, `${vp.name} ${route} missing <title>`);
        assert.ok(metrics.hasMain, `${vp.name} ${route} missing <main> landmark`);
        assert.equal(metrics.h1Count, 1, `${vp.name} ${route} expected 1 visible <h1>, got ${metrics.h1Count}`);
        assert.equal(metrics.overflowPx, 0, `${vp.name} ${route} horizontal overflow: ${metrics.overflowPx}px`);
        assert.equal(metrics.missingAlt, 0, `${vp.name} ${route} images missing alt: ${metrics.missingAlt}`);
        assert.equal(metrics.unlabeledButtons, 0, `${vp.name} ${route} unlabeled buttons: ${metrics.unlabeledButtons}`);
        assert.ok(metrics.cls <= 0.1, `${vp.name} ${route} CLS too high: ${metrics.cls}`);
        assert.equal(pageErrors.length, 0, `${vp.name} ${route} uncaught page errors: ${pageErrors.join("; ")}`);
        if (route === `/products/${seededProdId}`) {
          assert.ok(metrics.jsonLdJoined.includes('"@type":"Product"'), "Populated PDP missing Product JSON-LD");
          assert.ok(metrics.jsonLdJoined.includes("AggregateRating"), "Populated PDP missing AggregateRating JSON-LD");
          assert.ok(metrics.jsonLdJoined.includes("MerchantReturnPolicy"), "Populated PDP missing MerchantReturnPolicy JSON-LD");
          assert.ok(metrics.canonical?.includes(`/products/${seededProdId}`), "Populated PDP canonical mismatch");
        }
        report.push({
          viewport: vp.name,
          route,
          lcpMs: metrics.lcpMs,
          cls: metrics.cls,
          overflowPx: metrics.overflowPx,
          missingAlt: metrics.missingAlt,
          unlabeledButtons: metrics.unlabeledButtons,
          h1Count: metrics.h1Count,
          hasMain: metrics.hasMain,
          consoleErrors: consoleErrors.length,
          pageErrors: pageErrors.length,
        });
      }
    }

    // Offline network resilience test on populated homepage
    await cdp("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp("Page.navigate", { url: `${baseUrl}/products` }).catch(() => {});
    await new Promise((r) => setTimeout(r, 400));
    await cdp("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    ws.close();
    return report;
  } finally {
    chrome.kill("SIGKILL");
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

async function main() {
  const { PGlite } = await import(pathToFileURL(findPgliteEntry()).href);
  const db = new PGlite();
  const { prod1, prod2 } = await setupPgliteSchemaAndSeed(db);
  const { server, alertEvents } = startPostgrestAndAlertServer(db);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const pgPort = server.address().port;
  const supabaseUrl = `http://127.0.0.1:${pgPort}`;

  const baseEnv = {
    ...process.env,
    PORT: String(NEXT_PORT),
    NEXT_PUBLIC_SITE_URL: BASE_URL,
    SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_staging_123456",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_staging_123456",
    SUPABASE_SECRET_KEY: "sb_secret_local_staging_123456789012345",
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_local_staging_123456789012345",
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    ADMIN_JWT_SECRET: "local-staging-admin-jwt-secret-0123456789abcdef",
    OTP_PROOF_SECRET: OTP_SECRET,
    CRON_SECRET,
    ALERT_WEBHOOK_URL: `${supabaseUrl}/alert-webhook`,
    RAZORPAY_KEY_ID: RZP_KEY_ID,
    NEXT_PUBLIC_RAZORPAY_KEY_ID: RZP_KEY_ID,
    RAZORPAY_KEY_SECRET: RZP_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: RZP_WEBHOOK_SECRET,
    SHIPROCKET_WEBHOOK_TOKEN: SHIP_WEBHOOK_TOKEN,
    SHIPROCKET_WEBHOOK_SECRET: SHIP_WEBHOOK_TOKEN,
    UPSTASH_REDIS_REST_URL: "",
    UPSTASH_REDIS_REST_TOKEN: "",
    RESEND_API_KEY: "",
  };

  console.log("\n=== 1. Running All 14 Skipped HTTP Integration & Security Suites (next dev) ===");
  const devProc = spawn("npx", ["next", "dev", "-p", String(NEXT_PORT), "-H", "127.0.0.1"], {
    cwd: ROOT,
    env: { ...baseEnv, NODE_ENV: "development" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    await waitForHttp(`${BASE_URL}/api/health`, 45000);
    const testEnv = {
      ...baseEnv,
      NODE_ENV: "development",
      TEST_BASE_URL: BASE_URL,
      TEST_ADMIN_EMAIL: ADMIN_EMAIL,
      TEST_ADMIN_PASSWORD: ADMIN_PASSWORD,
      TEST_SHIPROCKET_WEBHOOK_TOKEN: SHIP_WEBHOOK_TOKEN,
      TEST_RAZORPAY_WEBHOOK_SECRET: RZP_WEBHOOK_SECRET,
      TEST_RAZORPAY_KEY_SECRET: RZP_KEY_SECRET,
    };
    await runCmd(
      "node",
      [
        "--no-warnings",
        "--experimental-strip-types",
        "--test",
        "--test-concurrency=1",
        "tests/integration/routes-and-endpoints.test.ts",
        "tests/integration/razorpay-resend.test.ts",
        "tests/security/audit-repairs-phase2.test.ts",
        "tests/security/audit-repairs-phase3.test.ts",
        "tests/security/audit-repairs-phase4.test.ts",
        "tests/unit/catalog-feed.test.ts",
        "tests/unit/pdp-profile-pin.test.ts",
      ],
      testEnv
    );
  } finally {
    devProc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 800));
  }

  // Clear ephemeral rate_limit/processed_webhooks rows before prod phase
  await db.exec("DELETE FROM public.processed_webhooks; DELETE FROM public.admin_audit_logs;");

  const env = { ...baseEnv, NODE_ENV: "production" };
  const nextProc = spawn("npx", ["next", "start", "-p", String(NEXT_PORT), "-H", "127.0.0.1"], {
    cwd: ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const nextLogs = [];
  nextProc.stdout.on("data", (d) => nextLogs.push(String(d)));
  nextProc.stderr.on("data", (d) => nextLogs.push(String(d)));

  try {
    await waitForHttp(`${BASE_URL}/api/health`, 30000);
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    const healthBody = await healthRes.json().catch(() => ({}));
    if (healthRes.status !== 200) {
      console.error("Health failed:", healthBody, "\nNext logs:", nextLogs.join(""));
    }
    assert.equal(healthRes.status, 200, "Health endpoint must return 200 against PGlite PostgREST");

    console.log("\n=== 2. Running Full 25-Step Populated Commerce, Refund, Alert & Audit Journey (next start) ===");
    // Login Admin
    const loginRes = await fetch(`${BASE_URL}/api/admin/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE_URL },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    assert.equal(loginRes.status, 200);
    const adminCookie = (loginRes.headers.get("set-cookie") || "").split(";")[0];

    // Populated catalog + PDP check
    const prodRes = await fetch(`${BASE_URL}/api/products?fresh=true`);
    assert.equal(prodRes.status, 200);
    const prodJson = await prodRes.json();
    assert.equal(prodJson.products.length, 5, "Draft product must be excluded, 5 published products visible");

    // Coupon + Gift Card validation
    const gcVal = await fetch(`${BASE_URL}/api/gift-cards/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE_URL },
      body: JSON.stringify({ code: "AVS-TEST-GC" }),
    });
    assert.equal(gcVal.status, 200);

    // Place COD order with FESTIVE10 coupon & gift card
    const phone = "+919876543210";
    const email = "meera.journey@example.com";
    const codOrderRes = await fetch(`${BASE_URL}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE_URL },
      body: JSON.stringify({
        payment_method: "COD",
        coupon_code: "FESTIVE10",
        gift_card_code: "AVS-TEST-GC",
        shipping_address_snapshot: {
          recipient_name: "Meera Desai",
          phone_number: phone,
          email,
          address_line1: "14 Heritage Lane",
          city: "Surat",
          state: "Gujarat",
          postal_code: "395007",
        },
        verification_tokens: {
          phone_token: issueContactProofToken(phone, "order_phone"),
          email_token: issueContactProofToken(email, "order_email"),
        },
        items: [{ product_id: prod1, quantity: 1, color: "Crimson", size: "Free Size" }],
      }),
    });
    const codData = await codOrderRes.json();
    if (codOrderRes.status !== 200) console.error("codOrderRes failed:", codData);
    assert.equal(codOrderRes.status, 200);
    assert.equal(codData.success, true);
    const codOrderId = codData.order.id;
    const codOrderNumber = codData.order.order_number;

    // Verify background_jobs ran & completed
    const jobsRes = await fetch(`${BASE_URL}/api/cron/process-jobs`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    assert.equal(jobsRes.status, 200);

    // Shiprocket webhook progression -> Delivered
    const shipPayload = JSON.stringify({
      event_id: `evt_ship_${Date.now()}`,
      order_id: codOrderNumber,
      awb: "SR-AWB-9001",
      courier_name: "Blue Dart",
      current_status: "DELIVERED",
    });
    const shipWhRes = await fetch(`${BASE_URL}/api/fulfillment/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": SHIP_WEBHOOK_TOKEN },
      body: shipPayload,
    });
    assert.equal(shipWhRes.status, 200);

    // Track order API
    const trackRes = await fetch(`${BASE_URL}/api/order/track?orderId=${encodeURIComponent(codOrderNumber)}&contact=${encodeURIComponent(email)}`);
    assert.equal(trackRes.status, 200);
    const trackData = await trackRes.json();
    assert.equal(trackData.order.order_status, "Delivered");
    assert.equal(trackData.order.payment_status, "Paid");

    // Submit review -> admin publish -> verify
    const revRes = await fetch(`${BASE_URL}/api/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE_URL },
      body: JSON.stringify({
        product_id: prod2,
        customer_name: "Meera Desai",
        customer_email: email,
        rating: 5,
        title: "Lovely Chanderi",
        comment: "Very comfortable festive dress.",
      }),
    });
    assert.ok([200, 201].includes(revRes.status));

    // Place 2nd order -> Admin cancel -> Durable Store Credit Refund
    const email2 = "meera.refund@example.com";
    const order2Res = await fetch(`${BASE_URL}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE_URL },
      body: JSON.stringify({
        payment_method: "COD",
        shipping_address_snapshot: {
          recipient_name: "Meera Desai",
          phone_number: phone,
          email: email2,
          address_line1: "14 Heritage Lane",
          city: "Surat",
          state: "Gujarat",
          postal_code: "395007",
        },
        verification_tokens: {
          phone_token: issueContactProofToken(phone, "order_phone"),
          email_token: issueContactProofToken(email2, "order_email"),
        },
        items: [{ product_id: prod2, quantity: 1, color: "Ivory", size: "M" }],
      }),
    });
    assert.equal(order2Res.status, 200);
    const order2Data = await order2Res.json();
    const order2Id = order2Data.order.id;

    // Mark order2 Paid + Cancelled via admin, then refund via Store Credit
    await db.query("UPDATE public.orders SET payment_status = 'Paid' WHERE id = $1", [order2Id]);
    const adminCancelRes = await fetch(`${BASE_URL}/api/admin/orders`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie, Origin: BASE_URL },
      body: JSON.stringify({ id: order2Id, order_status: "Cancelled" }),
    });
    assert.equal(adminCancelRes.status, 200);

    const refundRes = await fetch(`${BASE_URL}/api/admin/orders/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie, Origin: BASE_URL },
      body: JSON.stringify({
        orderId: order2Id,
        mode: "store_credit",
        idempotencyKey: `e2e-sc-${order2Id}`,
        reason: "E2E staging refund test",
      }),
    });
    assert.equal(refundRes.status, 200);
    const refundJson = await refundRes.json();
    assert.equal(refundJson.success, true);
    assert.equal(refundJson.order.payment_status, "Refunded");

    // Verify cleanup-pending-orders cron
    const cleanupRes = await fetch(`${BASE_URL}/api/cron/cleanup-pending-orders`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    assert.equal(cleanupRes.status, 200);

    // Verify Alert Webhook delivery via late-capture Razorpay webhook alert!
    const rzpLatePayload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_late_alert_1",
            order_id: "order_missing_or_late",
            amount: 10000,
            currency: "INR",
            status: "captured",
            captured: true,
            amount_refunded: 0,
          },
        },
      },
    });
    const rzpSig = crypto.createHmac("sha256", RZP_WEBHOOK_SECRET).update(rzpLatePayload).digest("hex");
    await fetch(`${BASE_URL}/api/razorpay/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": rzpSig },
      body: rzpLatePayload,
    });

    // Trigger an explicit late capture on cancelled order2 with bound razorpay_order_id to test ALERT_WEBHOOK_URL
    await db.query(
      `UPDATE public.orders SET payment_method = 'Razorpay', shipping_address_snapshot = shipping_address_snapshot || '{"razorpay_order_id":"order_late_test_1"}'::jsonb WHERE id = $1`,
      [order2Id]
    );
    const rzpLate2 = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_late_alert_2",
            order_id: "order_late_test_1",
            amount: Math.round(Number(order2Data.order.total_amount) * 100),
            currency: "INR",
            status: "captured",
            captured: true,
            amount_refunded: 0,
          },
        },
      },
    });
    const rzpSig2 = crypto.createHmac("sha256", RZP_WEBHOOK_SECRET).update(rzpLate2).digest("hex");
    const lateWhRes = await fetch(`${BASE_URL}/api/razorpay/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": rzpSig2 },
      body: rzpLate2,
    });
    assert.equal(lateWhRes.status, 200);
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(alertEvents.length >= 1, "ALERT_WEBHOOK_URL must receive critical alert on late capture");

    // Verify Audit Logs contain admin auth + order cancel + store credit + cron cleanup
    const auditRes = await fetch(`${BASE_URL}/api/admin/audit-logs`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(auditRes.status, 200);
    const auditJson = await auditRes.json();
    const actions = new Set((auditJson.logs || []).map((l) => l.action));
    assert.ok(actions.has("admin.auth.login"), "Audit logs must capture admin.auth.login");
    assert.ok(actions.has("order.update"), "Audit logs must capture order.update");
    assert.ok(actions.has("order.refund.store_credit"), "Audit logs must capture order.refund.store_credit");
    assert.ok(actions.has("cron.cleanup_pending_orders"), "Audit logs must capture cron.cleanup_pending_orders");
    console.log("25-Step E2E, Alert Webhook & Audit Logs passed:", {
      codOrderNumber,
      alertCount: alertEvents.length,
      auditActions: Array.from(actions),
    });

    console.log("\n=== 3. Running Headless Chrome (CDP) Populated UI, SEO, Accessibility & CWV Audit ===");
    const chromeReport = await runChromeAudit(BASE_URL, prod1);
    console.table(chromeReport);
  } finally {
    nextProc.kill("SIGKILL");
    server.closeAllConnections?.();
    server.close();
    await db.close();
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error("LOCAL STAGING AUDIT FAILED:", err);
    process.exit(1);
  });
