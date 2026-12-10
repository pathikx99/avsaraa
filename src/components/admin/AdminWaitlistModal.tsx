"use client";

import React from "react";
import { CloseIcon } from "@/components/Icons";

export interface WaitlistSummaryItem {
  product_id: string;
  product_name: string;
  stock_count: number;
  pending_count: number;
  notified_count: number;
}

export interface WaitlistRow {
  id: string;
  product_id: string;
  product_name: string;
  customer_name?: string;
  email?: string | null;
  display_email?: string | null;
  phone?: string | null;
  phone_number?: string | null;
  status: string;
  created_at: string;
}

interface AdminWaitlistModalProps {
  isOpen: boolean;
  loading: boolean;
  summary: WaitlistSummaryItem[];
  rows: WaitlistRow[];
  notifyingWaitlistId: string | null;
  onClose: () => void;
  onNotify: (productId?: string) => void;
}

export default function AdminWaitlistModal({
  isOpen,
  loading,
  summary,
  rows,
  notifyingWaitlistId,
  onClose,
  onNotify,
}: AdminWaitlistModalProps) {
  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(28, 20, 14, 0.72)",
        backdropFilter: "blur(4px)",
        zIndex: 130,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        overscrollBehavior: "contain",
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Back-in-stock waitlist alerts"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: "780px",
          maxHeight: "88dvh",
          backgroundColor: "#FFFFFF",
          borderRadius: "14px",
          border: "1px solid #E8DED3",
          boxShadow: "0 20px 50px rgba(0,0,0,0.28)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid #E8DED3",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            backgroundColor: "#FAF7F2",
          }}
        >
          <div>
            <h3 style={{ fontSize: "16px", fontWeight: 700, color: "#261B13", margin: 0 }}>
              🔔 Back-in-Stock Waitlist Alerts
            </h3>
            <p style={{ fontSize: "12px", color: "#866951", margin: "2px 0 0" }}>
              Notify subscribed shoppers via Email &amp; WhatsApp as soon as stock is replenished.
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button
              type="button"
              disabled={notifyingWaitlistId !== null}
              onClick={() => onNotify()}
              style={{
                padding: "7px 12px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#0F7A50",
                color: "#FFFFFF",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {notifyingWaitlistId === "__ALL__" ? "Sending..." : "Notify All In-Stock"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close waitlist alerts"
              style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", color: "#543E2E" }}
            >
              <CloseIcon size={18} />
            </button>
          </div>
        </div>

        <div style={{ padding: "18px 20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "16px" }}>
          {loading ? (
            <div style={{ padding: "32px", textAlign: "center", color: "#866951", fontSize: "13px" }}>
              Loading waitlist subscribers...
            </div>
          ) : summary.length === 0 ? (
            <div style={{ padding: "32px", textAlign: "center", color: "#866951", fontSize: "13px" }}>
              No customers are currently subscribed to back-in-stock alerts.
            </div>
          ) : (
            <>
              <div style={{ display: "grid", gap: "10px" }}>
                {summary.map((item) => (
                  <div
                    key={item.product_id}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "10px",
                      border: "1px solid #E8DED3",
                      backgroundColor: "#FCFAF7",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "12px",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: "#261B13", fontSize: "13.5px" }}>{item.product_name}</div>
                      <div style={{ fontSize: "12px", color: "#6E5B4E", marginTop: "2px" }}>
                        Pending: <strong>{item.pending_count}</strong> · Sent: <strong>{item.notified_count}</strong> · Current Stock:{" "}
                        <strong style={{ color: item.stock_count > 0 ? "#0F7A50" : "#B91C1C" }}>{item.stock_count}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={item.pending_count === 0 || item.stock_count <= 0 || notifyingWaitlistId === item.product_id}
                      onClick={() => onNotify(item.product_id)}
                      style={{
                        padding: "6px 12px",
                        borderRadius: "7px",
                        border: "none",
                        backgroundColor: item.pending_count > 0 && item.stock_count > 0 ? "#261B13" : "#E8DED3",
                        color: item.pending_count > 0 && item.stock_count > 0 ? "#FAF7F2" : "#866951",
                        fontSize: "11.5px",
                        fontWeight: 700,
                        cursor: item.pending_count > 0 && item.stock_count > 0 ? "pointer" : "not-allowed",
                      }}
                    >
                      {notifyingWaitlistId === item.product_id ? "Notifying..." : "Notify Waitlist"}
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <div style={{ fontSize: "11.5px", fontWeight: 700, color: "#866951", textTransform: "uppercase", marginBottom: "8px" }}>
                  Recent Subscribers ({rows.length})
                </div>
                <div style={{ border: "1px solid #E8DED3", borderRadius: "8px", overflow: "hidden" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", textAlign: "left" }}>
                    <thead>
                      <tr style={{ backgroundColor: "#FAF7F2", color: "#866951", borderBottom: "1px solid #E8DED3" }}>
                        <th style={{ padding: "8px 10px" }}>Product</th>
                        <th style={{ padding: "8px 10px" }}>Contact</th>
                        <th style={{ padding: "8px 10px" }}>Status</th>
                        <th style={{ padding: "8px 10px" }}>Requested</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 30).map((row) => (
                        <tr key={row.id} style={{ borderBottom: "1px solid #F0E8DF" }}>
                          <td style={{ padding: "8px 10px", fontWeight: 600, color: "#261B13" }}>{row.product_name}</td>
                          <td style={{ padding: "8px 10px", color: "#543E2E" }}>
                            {row.display_email ||
                              (row.email && !row.email.endsWith("@whatsapp.avsaraa.in") ? row.email : null) ||
                              row.phone_number ||
                              row.phone ||
                              row.customer_name ||
                              "Guest"}
                          </td>
                          <td style={{ padding: "8px 10px" }}>
                            <span
                              style={{
                                padding: "2px 7px",
                                borderRadius: "10px",
                                fontSize: "10.5px",
                                fontWeight: 700,
                                backgroundColor:
                                  String(row.status || "").toLowerCase() === "notified" ? "#EBF8F2" : "#FFFBEB",
                                color:
                                  String(row.status || "").toLowerCase() === "notified" ? "#0F7A50" : "#B78103",
                              }}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td style={{ padding: "8px 10px", color: "#866951" }}>
                            {row.created_at ? new Date(row.created_at).toLocaleDateString() : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
