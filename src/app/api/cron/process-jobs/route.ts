import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { processPendingBackgroundJobs } from "@/lib/jobQueue";

function timingSafeBearerMatch(authHeader: string | null, secret: string | undefined): boolean {
  if (!authHeader || !secret) return false;
  const expected = `Bearer ${secret}`;
  const hashA = crypto.createHash("sha256").update(authHeader, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function authorizeCronOrAdmin(request: Request, enforceCsrf: boolean): Promise<{ authorized: boolean; status: number }> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (timingSafeBearerMatch(authHeader, cronSecret)) {
    return { authorized: true, status: 200 };
  }
  if (enforceCsrf) {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return { authorized: false, status: 403 };
    }
  }
  const adminAuth = await authenticateAdminRequest();
  return { authorized: adminAuth.authorized, status: adminAuth.authorized ? 200 : 401 };
}

export async function GET(request: Request) {
  const auth = await authorizeCronOrAdmin(request, false);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: auth.status });
  }
  const adminClient = getAdminSupabaseClient();
  const summary = await processPendingBackgroundJobs(adminClient, { limit: 25, staleSeconds: 120 });
  return NextResponse.json({ success: true, ...summary });
}

export async function POST(request: Request) {
  const auth = await authorizeCronOrAdmin(request, true);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: auth.status });
  }
  const adminClient = getAdminSupabaseClient();
  const summary = await processPendingBackgroundJobs(adminClient, { limit: 25, staleSeconds: 120 });
  return NextResponse.json({ success: true, ...summary });
}
