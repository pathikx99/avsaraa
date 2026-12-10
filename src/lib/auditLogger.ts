import "server-only";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";

export interface AdminAuditEntry {
  actorEmail?: string | null;
  action: string;
  entityType: "product" | "order" | "exchange" | "gift_card" | "coupon" | "waitlist" | "customer" | "system";
  entityId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
}

/**
 * Records an admin action in public.admin_audit_logs (best-effort, non-blocking on schema absence).
 */
export async function recordAdminAuditLog(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  entry: AdminAuditEntry
): Promise<void> {
  try {
    await adminClient.from("admin_audit_logs").insert({
      actor_email: entry.actorEmail || "super-admin",
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId || null,
      summary: entry.summary.slice(0, 500),
      metadata: entry.metadata || {},
      created_at: new Date().toISOString(),
    });
  } catch {
    // Non-blocking if audit table is pending migration
  }
}
