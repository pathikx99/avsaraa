"use client";

import React, { useState, useEffect, useCallback } from "react";
import { ShieldCheckIcon, RefreshIcon, SpinnerIcon } from "@/components/Icons";

interface AuditLogRow {
  id: string;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

interface RecentWebhookRow {
  webhook_id: string;
  source: string;
  processed_at: string;
}

interface AuditLogsAdminTabProps {
  getAuthHeaders: () => Promise<Record<string, string>>;
  showToast: (text: string, type?: "success" | "error" | "info") => void;
}

export default function AuditLogsAdminTab({ getAuthHeaders, showToast }: AuditLogsAdminTabProps) {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [webhooks, setWebhooks] = useState<RecentWebhookRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/audit-logs?limit=100", { headers });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to fetch audit logs");
      }
      setLogs(Array.isArray(json.logs) ? json.logs : []);
      setWebhooks(Array.isArray(json.recentWebhooks) ? json.recentWebhooks : []);
      setNotice(json.notice || null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load audit logs", "error");
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, showToast]);

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch("/api/admin/audit-logs?limit=100", { headers });
        const json = await res.json();
        if (!active) return;
        if (res.ok && json.success) {
          setLogs(Array.isArray(json.logs) ? json.logs : []);
          setWebhooks(Array.isArray(json.recentWebhooks) ? json.recentWebhooks : []);
          setNotice(json.notice || null);
        } else {
          showToast(json.error || "Failed to load audit logs", "error");
        }
      } catch (err) {
        if (!active) return;
        showToast(err instanceof Error ? err.message : "Failed to load audit logs", "error");
      } finally {
        if (active) setLoading(false);
      }
    }
    loadInitial();
    return () => {
      active = false;
    };
  }, [getAuthHeaders, showToast]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <div
        style={{
          backgroundColor: "#FFFFFF",
          border: "1px solid #E8DED3",
          borderRadius: "14px",
          padding: "18px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <ShieldCheckIcon size={20} color="#6F42C1" />
          <div>
            <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#261B13" }}>
              Admin Activity &amp; Webhook Audit Log
            </h3>
            <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#866951" }}>
              Database-backed trace of product quick edits, order updates, refunds, gift cards, exchange approvals, and deduplicated webhooks.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadLogs}
          disabled={loading}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "8px 14px",
            borderRadius: "8px",
            border: "1px solid #CFBEAD",
            backgroundColor: "#FAF7F2",
            color: "#261B13",
            fontSize: "12.5px",
            fontWeight: 600,
            cursor: loading ? "wait" : "pointer",
          }}
        >
          {loading ? <SpinnerIcon size={14} color="#866951" /> : <RefreshIcon size={14} color="#866951" />}
          <span>Refresh Logs</span>
        </button>
      </div>

      {notice && (
        <div style={{ padding: "12px 16px", borderRadius: "10px", backgroundColor: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E", fontSize: "12.5px" }}>
          {notice}
        </div>
      )}

      <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E8DED3", borderRadius: "14px", overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", backgroundColor: "#FAF7F2", borderBottom: "1px solid #E8DED3", fontSize: "13px", fontWeight: 700, color: "#261B13" }}>
          Admin Audit Events ({logs.length})
        </div>
        <div className="admin-table-wrap">
          <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "12.5px" }}>
            <thead>
              <tr style={{ backgroundColor: "#FCFAF7", borderBottom: "1px solid #E8DED3", color: "#866951" }}>
                <th style={{ padding: "10px 14px" }}>Timestamp</th>
                <th style={{ padding: "10px 14px" }}>Actor</th>
                <th style={{ padding: "10px 14px" }}>Action</th>
                <th style={{ padding: "10px 14px" }}>Summary</th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ padding: "28px", textAlign: "center", color: "#866951" }}>
                    {loading ? "Loading audit events..." : "No admin audit events logged yet."}
                  </td>
                </tr>
              ) : (
                logs.map((row) => (
                  <tr key={row.id} style={{ borderBottom: "1px solid #F0E8DF" }}>
                    <td style={{ padding: "10px 14px", color: "#866951", whiteSpace: "nowrap" }}>
                      {new Date(row.created_at).toLocaleString("en-IN")}
                    </td>
                    <td style={{ padding: "10px 14px", fontWeight: 600, color: "#261B13" }}>{row.actor_email}</td>
                    <td style={{ padding: "10px 14px" }}>
                      <span style={{ fontFamily: "monospace", fontSize: "11px", padding: "2px 7px", borderRadius: "5px", backgroundColor: "#F4EFFC", color: "#6F42C1", fontWeight: 700 }}>
                        {row.action}
                      </span>
                    </td>
                    <td style={{ padding: "10px 14px", color: "#543E2E" }}>{row.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E8DED3", borderRadius: "14px", overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", backgroundColor: "#FAF7F2", borderBottom: "1px solid #E8DED3", fontSize: "13px", fontWeight: 700, color: "#261B13" }}>
          Deduplicated Webhooks ({webhooks.length})
        </div>
        <div className="admin-table-wrap">
          <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "12.5px" }}>
            <thead>
              <tr style={{ backgroundColor: "#FCFAF7", borderBottom: "1px solid #E8DED3", color: "#866951" }}>
                <th style={{ padding: "10px 14px" }}>Processed At</th>
                <th style={{ padding: "10px 14px" }}>Source</th>
                <th style={{ padding: "10px 14px" }}>Webhook ID</th>
              </tr>
            </thead>
            <tbody>
              {webhooks.length === 0 ? (
                <tr>
                  <td colSpan={3} style={{ padding: "24px", textAlign: "center", color: "#866951" }}>
                    No processed webhook records found.
                  </td>
                </tr>
              ) : (
                webhooks.map((wh) => (
                  <tr key={wh.webhook_id} style={{ borderBottom: "1px solid #F0E8DF" }}>
                    <td style={{ padding: "10px 14px", color: "#866951", whiteSpace: "nowrap" }}>
                      {new Date(wh.processed_at).toLocaleString("en-IN")}
                    </td>
                    <td style={{ padding: "10px 14px", fontWeight: 700, color: "#261B13", textTransform: "uppercase" }}>
                      {wh.source}
                    </td>
                    <td style={{ padding: "10px 14px", fontFamily: "monospace", color: "#543E2E" }}>{wh.webhook_id}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
