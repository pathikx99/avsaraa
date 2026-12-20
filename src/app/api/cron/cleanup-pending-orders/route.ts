import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { releasePendingOrder } from "@/lib/pendingOrderRelease";
import { recordAdminAuditLog } from "@/lib/auditLogger";

function timingSafeBearerMatch(authHeader: string | null, secret: string | undefined): boolean {
  if (!authHeader || !secret) return false;
  const expected = `Bearer ${secret}`;
  const hashA = crypto.createHash("sha256").update(authHeader, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function authorizeCronOrAdmin(
  request: Request,
  enforceCsrf: boolean
): Promise<{ authorized: boolean; status: number; actorEmail: string }> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (timingSafeBearerMatch(authHeader, cronSecret)) {
    return { authorized: true, status: 200, actorEmail: "system-cron" };
  }
  if (enforceCsrf) {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return { authorized: false, status: 403, actorEmail: "unauthorized" };
    }
  }
  const adminAuth = await authenticateAdminRequest();
  return {
    authorized: adminAuth.authorized,
    status: adminAuth.authorized ? 200 : 401,
    actorEmail: adminAuth.authorized ? getAdminActorEmail(adminAuth) : "unauthorized",
  };
}

async function runCleanup(actorEmail: string, options?: { cutoffMinutes?: number; batchSize?: number; maxBatches?: number }) {
  const adminClient = getAdminSupabaseClient();
  const rawCutoff = Number(options?.cutoffMinutes);
  const rawBatch = Number(options?.batchSize);
  const rawMaxBatches = Number(options?.maxBatches);
  const cutoffMinutes = Math.max(15, Math.min(1440, Number.isFinite(rawCutoff) && rawCutoff > 0 ? rawCutoff : 30));
  const batchSize = Math.max(10, Math.min(200, Number.isFinite(rawBatch) && rawBatch > 0 ? Math.floor(rawBatch) : 100));
  const maxBatches = Math.max(1, Math.min(10, Number.isFinite(rawMaxBatches) && rawMaxBatches > 0 ? Math.floor(rawMaxBatches) : 5));
  const cutoffIso = new Date(Date.now() - cutoffMinutes * 60 * 1000).toISOString();
  const deadlineMs = Date.now() + 20_000;

  let checked = 0;
  let releasedCount = 0;
  let batches = 0;
  const seenIds = new Set<string>();
  let lastCreatedAt: string | null = null;

  for (let batch = 0; batch < maxBatches && Date.now() < deadlineMs; batch++) {
    let query = adminClient
      .from("orders")
      .select("id, created_at")
      .eq("order_status", "Pending")
      .neq("payment_status", "Paid")
      .lte("created_at", cutoffIso)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(batchSize);

    if (lastCreatedAt) {
      query = query.gte("created_at", lastCreatedAt);
    }

    const { data: staleOrders } = await query;
    if (!staleOrders || staleOrders.length === 0) break;

    const unseenOrders = staleOrders.filter((o) => o?.id && !seenIds.has(String(o.id)));
    if (unseenOrders.length === 0) break;

    batches += 1;
    checked += unseenOrders.length;
    lastCreatedAt = unseenOrders[unseenOrders.length - 1]?.created_at || lastCreatedAt;

    for (const ord of unseenOrders) {
      seenIds.add(String(ord.id));
      if (Date.now() >= deadlineMs) break;
      const res = await releasePendingOrder(
        adminClient,
        ord.id,
        `Pending payment expired after ${cutoffMinutes} minutes`
      );
      if (res.released) releasedCount += 1;
    }

    if (staleOrders.length < batchSize) break;
  }

  await recordAdminAuditLog(adminClient, {
    actorEmail,
    action: "cron.cleanup_pending_orders",
    entityType: "system",
    summary: `Checked ${checked} stale pending order(s) across ${batches} batch(es); released ${releasedCount}.`,
    metadata: { cutoffMinutes, batchSize, batches, checked, releasedCount },
  });

  return { checked, releasedCount, batches, cutoffMinutes };
}

export async function GET(request: Request) {
  const auth = await authorizeCronOrAdmin(request, false);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: auth.status });
  }
  const url = new URL(request.url);
  const summary = await runCleanup(auth.actorEmail, {
    cutoffMinutes: Number(url.searchParams.get("cutoffMinutes") || 30),
    batchSize: Number(url.searchParams.get("batchSize") || 100),
  });
  return NextResponse.json({ success: true, ...summary });
}

export async function POST(request: Request) {
  const auth = await authorizeCronOrAdmin(request, true);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: auth.status });
  }
  const body = await request.json().catch(() => ({}));
  const summary = await runCleanup(auth.actorEmail, {
    cutoffMinutes: Number(body?.cutoffMinutes || 30),
    batchSize: Number(body?.batchSize || 100),
  });
  return NextResponse.json({ success: true, ...summary });
}
