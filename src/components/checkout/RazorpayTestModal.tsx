"use client";

import React from "react";
import { SpinnerIcon } from "@/components/Icons";
import { formatINR } from "@/lib/productUtils";
import type { RazorpaySandboxData } from "./types";

interface RazorpayTestModalProps {
  data: RazorpaySandboxData;
  submittingOrder: boolean;
  onSuccess: () => void;
  onDismiss: () => void;
}

export default function RazorpayTestModal({
  data,
  submittingOrder,
  onSuccess,
  onDismiss,
}: RazorpayTestModalProps) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(12, 35, 64, 0.75)",
        backdropFilter: "blur(5px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 3500,
        padding: "20px",
      }}
    >
      <div
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: "16px",
          padding: "0",
          maxWidth: "460px",
          width: "100%",
          overflow: "hidden",
          boxShadow: "0 24px 48px rgba(0, 0, 0, 0.35)",
          border: "1px solid #E2E8F0",
        }}
      >
        <div
          style={{
            backgroundColor: "#0C2340",
            color: "#FFFFFF",
            padding: "24px 28px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <span
              style={{
                fontSize: "10px",
                fontWeight: 700,
                letterSpacing: "0.15em",
                textTransform: "uppercase",
                color: "#528FF0",
                display: "block",
              }}
            >
              Razorpay Sandbox · Test Mode
            </span>
            <h3 style={{ fontSize: "18px", margin: "4px 0 0", fontWeight: 600 }}>
              AVSARAA Checkout
            </h3>
          </div>
          <div style={{ textAlign: "right" }}>
            <span style={{ fontSize: "11px", color: "#A0AEC0", display: "block" }}>Payable</span>
            <strong style={{ fontSize: "18px", color: "#FFFFFF" }}>
              {formatINR(data.amount / 100)}
            </strong>
          </div>
        </div>

        <div style={{ padding: "24px 28px" }}>
          <div
            style={{
              backgroundColor: "#F7FAFC",
              border: "1px solid #EDF2F7",
              borderRadius: "8px",
              padding: "14px 16px",
              marginBottom: "20px",
              fontSize: "12px",
              color: "#4A5568",
              lineHeight: 1.6,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
              <span>Order Number:</span>
              <strong>{data.orderNumber}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
              <span>Test Gateway ID:</span>
              <code style={{ fontSize: "11px" }}>{data.paymentId}</code>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Verification:</span>
              <span style={{ color: "#2E7D32", fontWeight: 600 }}>HMAC-SHA256 Ready</span>
            </div>
          </div>

          <p style={{ fontSize: "13px", color: "#4A5568", margin: "0 0 20px", lineHeight: 1.5 }}>
            You are in <strong>Razorpay Test Sandbox</strong> mode. Clicking below simulates bank authorization, generates a cryptographic payment signature, confirms the order, and dispatches the GST tax invoice via Resend.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <button
              type="button"
              onClick={onSuccess}
              disabled={submittingOrder}
              style={{
                height: "46px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#0C2340",
                color: "#FFFFFF",
                fontSize: "14px",
                fontWeight: 600,
                cursor: submittingOrder ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                boxShadow: "0 4px 12px rgba(12, 35, 64, 0.2)",
              }}
            >
              {submittingOrder ? (
                <>
                  <SpinnerIcon size={18} color="#FFFFFF" />
                  <span>Verifying &amp; Sending Invoice...</span>
                </>
              ) : (
                <span>Simulate Successful Payment →</span>
              )}
            </button>

            <button
              type="button"
              onClick={onDismiss}
              disabled={submittingOrder}
              style={{
                height: "40px",
                borderRadius: "8px",
                border: "1px solid #CBD5E0",
                backgroundColor: "transparent",
                color: "#718096",
                fontSize: "13px",
                fontWeight: 500,
                cursor: submittingOrder ? "not-allowed" : "pointer",
              }}
            >
              Cancel / Close Payment Window
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
