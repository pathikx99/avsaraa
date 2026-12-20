import "server-only";
import { sendEmail } from "@/lib/emailService";
import { escapeHtml } from "@/lib/emailTemplates";

export interface CriticalErrorReport {
  scope: string;
  message: string;
  severity?: "error" | "critical";
  error?: unknown;
  meta?: Record<string, unknown>;
}

/**
 * Emits structured critical telemetry and optionally notifies admin email / alert webhook
 * without blocking or throwing inside the primary request path.
 */
export async function reportCriticalError(report: CriticalErrorReport): Promise<void> {
  const errMsg =
    report.error instanceof Error
      ? report.error.message
      : typeof report.error === "string"
      ? report.error
      : report.error
      ? JSON.stringify(report.error)
      : undefined;

  const entry = {
    level: report.severity || "error",
    scope: report.scope,
    message: report.message,
    error: errMsg,
    meta: report.meta || {},
    timestamp: new Date().toISOString(),
  };

  console.error("[MONITOR_ALERT]", JSON.stringify(entry));

  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
  const isLoopbackAllowed = process.env.NODE_ENV !== "production";
  const isAllowedAlertUrl =
    Boolean(webhookUrl) &&
    (/^https:\/\//i.test(webhookUrl!) ||
      (isLoopbackAllowed && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(webhookUrl!)));
  if (webhookUrl && isAllowedAlertUrl) {
    fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `[AVSARAA ${entry.level.toUpperCase()}] ${entry.scope}: ${entry.message}${errMsg ? ` (${errMsg})` : ""}`,
        ...entry,
      }),
      signal: AbortSignal.timeout(4000),
    }).catch(() => {});
  }

  if (entry.level === "critical") {
    const adminEmail =
      process.env.ADMIN_NOTIFICATION_EMAIL?.trim() ||
      process.env.ADMIN_EMAIL?.trim();
    if (adminEmail && process.env.RESEND_API_KEY?.trim()) {
      sendEmail({
        to: adminEmail,
        subject: `[AVSARAA CRITICAL ALERT] ${report.scope}`,
        html: `<div style="font-family:monospace;padding:16px;background:#FEF2F2;border:1px solid #FCA5A5;border-radius:8px;">
          <h3 style="margin:0 0 8px;color:#991B1B;">${escapeHtml(report.scope)}</h3>
          <p style="margin:0 0 8px;">${escapeHtml(report.message)}</p>
          ${errMsg ? `<pre style="background:#FFF;padding:8px;overflow:auto;">${escapeHtml(errMsg)}</pre>` : ""}
          <pre style="background:#FFF;padding:8px;overflow:auto;">${escapeHtml(JSON.stringify(entry.meta, null, 2))}</pre>
        </div>`,
      }).catch(() => {});
    }
  }
}
