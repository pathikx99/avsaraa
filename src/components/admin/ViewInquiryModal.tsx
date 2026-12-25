"use client";

import React from "react";
import { CloseIcon } from "@/components/Icons";
import type { ContactInquiry } from "@/types/admin";

interface ViewInquiryModalProps {
  inquiry: ContactInquiry;
  sendingAckId: string | null;
  onUpdateStatus: (id: string, status: ContactInquiry["status"]) => void;
  onSendAck: (inq: ContactInquiry) => void;
  onClose: () => void;
}

export default function ViewInquiryModal({
  inquiry: viewingInquiry,
  sendingAckId,
  onUpdateStatus: handleUpdateInquiryStatus,
  onSendAck: handleSendInquiryAcknowledgement,
  onClose,
}: ViewInquiryModalProps) {
  const setViewingInquiry = (inq: ContactInquiry | null) => {
    if (!inq) onClose();
  };
  return (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingInquiry(null);
          }}
        >
          <div className="admin-modal-card admin-modal-lg">
            <div className="admin-modal-header" style={{ marginBottom: "16px" }}>
              <div>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "3px 8px",
                    borderRadius: "12px",
                    backgroundColor: viewingInquiry.status === "Unread" ? "#FFF8ED" : "#EBF8F2",
                    color: viewingInquiry.status === "Unread" ? "#B78103" : "#0F7A50",
                  }}
                >
                  {viewingInquiry.status}
                </span>
                <h3 style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginTop: "8px" }}>
                  {viewingInquiry.subject}
                </h3>
              </div>
              <button onClick={() => setViewingInquiry(null)} style={{ padding: "6px", color: "#866951" }}>
                <CloseIcon size={18} />
              </button>
            </div>

            <div
              style={{
                padding: "14px",
                borderRadius: "10px",
                backgroundColor: "#FAF7F2",
                border: "1px solid #E8DED3",
                marginBottom: "16px",
                fontSize: "13px",
              }}
            >
              <div style={{ fontWeight: 600, color: "#261B13" }}>From: {viewingInquiry.full_name}</div>
              <div style={{ color: "#866951" }}>Email: {viewingInquiry.email}</div>
              {viewingInquiry.phone_number && <div style={{ color: "#866951" }}>Phone: {viewingInquiry.phone_number}</div>}
              <div style={{ color: "#866951", fontSize: "11px", marginTop: "4px" }}>
                Received: {new Date(viewingInquiry.created_at).toLocaleString()}
              </div>
            </div>

            <div style={{ marginBottom: "20px" }}>
              <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", marginBottom: "6px" }}>
                Message Content
              </label>
              <div
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  backgroundColor: "#FCFAF7",
                  border: "1px solid #CFBEAD",
                  fontSize: "13.5px",
                  color: "#261B13",
                  lineHeight: "1.6",
                  whiteSpace: "pre-wrap",
                }}
              >
                {viewingInquiry.message}
              </div>
            </div>

            <div className="admin-modal-actions-between">
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                <button
                  type="button"
                  onClick={() => handleUpdateInquiryStatus(viewingInquiry.id, "Resolved")}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    backgroundColor: "#0F7A50",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  Mark as Resolved
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateInquiryStatus(viewingInquiry.id, "In Progress")}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    color: "#261B13",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  Mark In Progress
                </button>
                <button
                  type="button"
                  disabled={sendingAckId === viewingInquiry.id}
                  onClick={() => handleSendInquiryAcknowledgement(viewingInquiry)}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #C5A265",
                    backgroundColor: "#FBF7EF",
                    color: "#846124",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: sendingAckId === viewingInquiry.id ? "not-allowed" : "pointer",
                    opacity: sendingAckId === viewingInquiry.id ? 0.7 : 1,
                  }}
                >
                  {sendingAckId === viewingInquiry.id ? "Sending..." : "✉️ Send Reply Email (support@avsaraa.in)"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setViewingInquiry(null)}
                style={{
                  padding: "8px 16px",
                  borderRadius: "8px",
                  backgroundColor: "#261B13",
                  color: "#F7F2EE",
                  fontSize: "12px",
                  fontWeight: 600,
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
  );
}
