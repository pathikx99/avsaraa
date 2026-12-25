"use client";

import React from "react";
import type { PaymentMethod } from "@/types/order";

interface CheckoutPaymentSectionProps {
  paymentMethod: PaymentMethod;
  setPaymentMethod: (method: PaymentMethod) => void;
  orderNotes: string;
  setOrderNotes: (notes: string) => void;
}

export default function CheckoutPaymentSection({
  paymentMethod,
  setPaymentMethod,
  orderNotes,
  setOrderNotes,
}: CheckoutPaymentSectionProps) {
  return (
    <>
      <div
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: "16px",
          padding: "28px",
          border: "1px solid rgba(38, 27, 19, 0.08)",
          boxShadow: "0 4px 20px rgba(38, 27, 19, 0.03)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "20px" }}>
          <div
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              backgroundColor: "#261B13",
              color: "#FAF7F2",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "14px",
              fontWeight: 600,
            }}
          >
            2
          </div>
          <h2
            style={{
              fontFamily: "var(--font-serif), serif",
              fontSize: "19px",
              fontWeight: 600,
              letterSpacing: "0.03em",
              margin: 0,
            }}
          >
            Payment Method
          </h2>
        </div>

        <div role="radiogroup" aria-label="Payment Method" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div
            role="radio"
            aria-checked={paymentMethod === "Razorpay"}
            tabIndex={0}
            onClick={() => setPaymentMethod("Razorpay")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setPaymentMethod("Razorpay");
              }
            }}
            style={{
              border:
                paymentMethod === "Razorpay"
                  ? "2px solid #261B13"
                  : "1px solid rgba(38, 27, 19, 0.12)",
              borderRadius: "12px",
              padding: "16px",
              cursor: "pointer",
              backgroundColor:
                paymentMethod === "Razorpay" ? "rgba(197, 168, 128, 0.08)" : "#FFFFFF",
              transition: "all 0.2s ease",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "18px",
                    height: "18px",
                    flexShrink: 0,
                    borderRadius: "50%",
                    border:
                      paymentMethod === "Razorpay"
                        ? "5px solid #261B13"
                        : "2px solid #C5A880",
                    backgroundColor: "#FFFFFF",
                  }}
                />
                <div>
                  <span style={{ fontWeight: 600, fontSize: "14px", color: "#261B13" }}>
                    Razorpay — Secure Online Payment
                  </span>
                  <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#866951" }}>
                    Credit / Debit Cards, UPI, Wallets &amp; NetBanking — Instant &amp; Insured
                  </p>
                </div>
              </div>
              <span
                style={{
                  fontSize: "10px",
                  padding: "3px 8px",
                  borderRadius: "12px",
                  backgroundColor: "rgba(40, 167, 69, 0.12)",
                  color: "#28a745",
                  fontWeight: 600,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                }}
              >
                Instant Dispatch
              </span>
            </div>
          </div>

          <div
            role="radio"
            aria-checked={paymentMethod === "COD"}
            tabIndex={0}
            onClick={() => setPaymentMethod("COD")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setPaymentMethod("COD");
              }
            }}
            style={{
              border:
                paymentMethod === "COD"
                  ? "2px solid #261B13"
                  : "1px solid rgba(38, 27, 19, 0.12)",
              borderRadius: "12px",
              padding: "16px",
              cursor: "pointer",
              backgroundColor:
                paymentMethod === "COD" ? "rgba(197, 168, 128, 0.08)" : "#FFFFFF",
              transition: "all 0.2s ease",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "18px",
                    height: "18px",
                    flexShrink: 0,
                    borderRadius: "50%",
                    border:
                      paymentMethod === "COD"
                        ? "5px solid #261B13"
                        : "2px solid #C5A880",
                    backgroundColor: "#FFFFFF",
                  }}
                />
                <div>
                  <span style={{ fontWeight: 600, fontSize: "14px", color: "#261B13" }}>
                    Cash on Delivery (COD)
                  </span>
                  <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#866951" }}>
                    Pay with cash or UPI directly to the courier agent upon doorstep delivery
                  </p>
                </div>
              </div>
              <span
                style={{
                  fontSize: "10px",
                  padding: "3px 8px",
                  borderRadius: "12px",
                  backgroundColor: "rgba(134, 105, 81, 0.1)",
                  color: "#866951",
                  fontWeight: 600,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                }}
              >
                Available
              </span>
            </div>
          </div>
        </div>
      </div>

      <div
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: "16px",
          padding: "24px 28px",
          border: "1px solid rgba(38, 27, 19, 0.08)",
        }}
      >
        <label
          style={{
            display: "block",
            fontSize: "12px",
            fontWeight: 600,
            textTransform: "uppercase",
            letterSpacing: "0.06em",
            color: "#261B13",
            marginBottom: "8px",
          }}
        >
          Special Delivery Instructions (Optional)
        </label>
        <textarea
          rows={2}
          placeholder="e.g. Call before delivery, leave with building security or concierge, etc."
          value={orderNotes}
          onChange={(e) => setOrderNotes(e.target.value)}
          style={{
            width: "100%",
            padding: "10px 14px",
            borderRadius: "8px",
            border: "1px solid rgba(38, 27, 19, 0.15)",
            fontSize: "13px",
            backgroundColor: "#FAF7F2",
            color: "#261B13",
            resize: "vertical",
          }}
        />
      </div>
    </>
  );
}
