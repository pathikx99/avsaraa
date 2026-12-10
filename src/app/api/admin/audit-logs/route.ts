import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest } from "@/lib/adminAuth";

export async function GET(request: Request) {
  try {
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") || 100);
    const limit = Math.min(200, Math.max(10, Number.isFinite(limitParam) ? limitParam : 100));

    const supabase = getAdminSupabaseClient();
    const [{ data: logs, error }, { data: webhooks }] = await Promise.all([
      supabase
        .from("admin_audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase
        .from("processed_webhooks")
        .select("webhook_id, source, processed_at")
        .order("processed_at", { ascending: false })
        .limit(25),
    ]);

    if (error) {
      return NextResponse.json({
        success: true,
        logs: [],
        recentWebhooks: webhooks || [],
        notice: "Run updated supabase/schema.sql to create public.admin_audit_logs.",
      });
    }

    return NextResponse.json({
      success: true,
      logs: logs || [],
      recentWebhooks: webhooks || [],
    });
  } catch (err) {
    console.error("Audit logs GET error:", err);
    return NextResponse.json({ success: false, error: "Failed to load audit logs." }, { status: 500 });
  }
}
