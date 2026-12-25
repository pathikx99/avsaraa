"use client";

import React from "react";
import { MailIcon, SpinnerIcon, WhatsAppIcon } from "@/components/Icons";
import { normalizePhoneNumber } from "@/lib/phoneUtils";

interface CheckoutVerificationModalProps {
  activePhone: string;
  resolvedCheckoutEmail: string;
  verificationStep: "whatsapp" | "email";
  verifiedProfilePhone: string | null;
  phoneProofToken: string | null;
  verifiedTokenPhone: string | null;
  verifiedAuthEmail: string | null;
  emailProofToken: string | null;
  verifiedTokenEmail: string | null;
  otpInput: string;
  setOtpInput: (val: string) => void;
  otpSuccessMessage: string | null;
  otpError: string | null;
  sendingOtp: boolean;
  verifyingOtp: boolean;
  resendCooldown: number;
  onClose: () => void;
  onVerify: () => void;
  onSendPhoneOtp: () => void;
  onSendEmailOtp: () => void;
}

export default function CheckoutVerificationModal({
  activePhone,
  resolvedCheckoutEmail,
  verificationStep,
  verifiedProfilePhone,
  phoneProofToken,
  verifiedTokenPhone,
  verifiedAuthEmail,
  emailProofToken,
  verifiedTokenEmail,
  otpInput,
  setOtpInput,
  otpSuccessMessage,
  otpError,
  sendingOtp,
  verifyingOtp,
  resendCooldown,
  onClose,
  onVerify,
  onSendPhoneOtp,
  onSendEmailOtp,
}: CheckoutVerificationModalProps) {
  const activePhoneNorm = activePhone ? normalizePhoneNumber(activePhone).normalized : "";
  const activeEmailClean = resolvedCheckoutEmail.trim().toLowerCase();

  const step1Done =
    Boolean(activePhoneNorm) &&
    ((Boolean(verifiedProfilePhone) &&
      normalizePhoneNumber(verifiedProfilePhone || "").normalized === activePhoneNorm) ||
      (Boolean(phoneProofToken) &&
        Boolean(verifiedTokenPhone) &&
        normalizePhoneNumber(verifiedTokenPhone || "").normalized === activePhoneNorm));

  const step2Done =
    Boolean(activeEmailClean) &&
    ((Boolean(verifiedAuthEmail) &&
      (verifiedAuthEmail || "").trim().toLowerCase() === activeEmailClean) ||
      (Boolean(emailProofToken) &&
        Boolean(verifiedTokenEmail) &&
        (verifiedTokenEmail || "").trim().toLowerCase() === activeEmailClean));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Verify WhatsApp and Email before completing order"
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(38, 27, 19, 0.65)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 3000,
        padding: "20px",
      }}
    >
      <div
        style={{
          backgroundColor: "#FAF7F2",
          borderRadius: "16px",
          padding: "28px 24px",
          maxWidth: "460px",
          width: "100%",
          boxShadow: "0 20px 40px rgba(0,0,0,0.25)",
          border: "1px solid #EAE3D9",
          position: "relative",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "12px",
            marginBottom: "20px",
            padding: "8px 12px",
            backgroundColor: "#EFE6DC",
            borderRadius: "10px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "12px",
              fontWeight: 600,
              color: step1Done ? "#1B5E20" : verificationStep === "whatsapp" ? "#25D366" : "#7E6E62",
            }}
          >
            <WhatsAppIcon
              size={14}
              color={step1Done ? "#1B5E20" : verificationStep === "whatsapp" ? "#25D366" : "#7E6E62"}
            />
            <span>1. WhatsApp {step1Done ? "✓" : ""}</span>
          </div>
          <span style={{ color: "#B8A89A", fontSize: "12px" }}>→</span>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "12px",
              fontWeight: 600,
              color: step2Done ? "#1B5E20" : verificationStep === "email" ? "#866951" : "#7E6E62",
            }}
          >
            <MailIcon
              size={14}
              color={step2Done ? "#1B5E20" : verificationStep === "email" ? "#866951" : "#7E6E62"}
            />
            <span>2. Email {step2Done ? "✓" : ""}</span>
          </div>
        </div>

        <div style={{ textAlign: "center", marginBottom: "18px" }}>
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "50%",
              backgroundColor: verificationStep === "whatsapp" ? "rgba(37, 211, 102, 0.15)" : "rgba(134, 105, 81, 0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 12px",
            }}
          >
            {verificationStep === "whatsapp" ? (
              <WhatsAppIcon size={24} color="#25D366" />
            ) : (
              <MailIcon size={24} color="#866951" />
            )}
          </div>
          <h3 style={{ fontSize: "19px", color: "#261B13", margin: "0 0 6px", fontWeight: 600 }}>
            {verificationStep === "whatsapp"
              ? "Verify WhatsApp Mobile"
              : "Verify Email Address"}
          </h3>
          <p style={{ fontSize: "13px", color: "#6A5C52", margin: 0, lineHeight: 1.5 }}>
            {verificationStep === "whatsapp" ? (
              <>
                Enter the 6-digit verification code sent to your WhatsApp at{" "}
                <strong>{activePhone}</strong>.
              </>
            ) : (
              <>
                Enter the 6-digit verification code sent to{" "}
                <strong>{resolvedCheckoutEmail}</strong> from support@avsaraa.in.
              </>
            )}
          </p>
        </div>

        {otpSuccessMessage && (
          <div
            style={{
              padding: "10px 14px",
              backgroundColor: "rgba(40, 167, 69, 0.1)",
              border: "1px solid rgba(40, 167, 69, 0.3)",
              borderRadius: "8px",
              color: "#1e7e34",
              fontSize: "12px",
              marginBottom: "16px",
              textAlign: "center",
            }}
          >
            {otpSuccessMessage}
          </div>
        )}

        {otpError && (
          <div
            style={{
              padding: "10px 14px",
              backgroundColor: "rgba(220, 53, 69, 0.1)",
              border: "1px solid rgba(220, 53, 69, 0.3)",
              borderRadius: "8px",
              color: "#dc3545",
              fontSize: "12px",
              marginBottom: "16px",
              textAlign: "center",
            }}
          >
            {otpError}
          </div>
        )}

        <div style={{ marginBottom: "20px" }}>
          <label
            style={{
              display: "block",
              fontSize: "12px",
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "#5A4535",
              marginBottom: "8px",
              textAlign: "center",
            }}
          >
            Enter 6-Digit Code
          </label>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            value={otpInput}
            onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
            placeholder="• • • • • •"
            autoFocus
            style={{
              width: "100%",
              height: "50px",
              textAlign: "center",
              fontSize: "24px",
              letterSpacing: "0.3em",
              fontWeight: 700,
              color: "#261B13",
              backgroundColor: "#FFFFFF",
              border: `1.5px solid ${verificationStep === "whatsapp" ? "#25D366" : "#C5A265"}`,
              borderRadius: "8px",
              outline: "none",
            }}
          />
        </div>

        <div style={{ display: "flex", gap: "10px", marginBottom: "16px" }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              flex: 1,
              height: "44px",
              borderRadius: "22px",
              border: "1px solid #D4BEAA",
              backgroundColor: "transparent",
              color: "#5A4535",
              fontSize: "13px",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onVerify}
            disabled={verifyingOtp || otpInput.trim().length !== 6}
            style={{
              flex: 2,
              height: "44px",
              borderRadius: "22px",
              border: "none",
              backgroundColor: verificationStep === "whatsapp" ? "#25D366" : "#261B13",
              color: "#FAF7F2",
              fontSize: "13px",
              fontWeight: 600,
              cursor: verifyingOtp || otpInput.trim().length !== 6 ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
            }}
          >
            {verifyingOtp ? (
              <>
                <SpinnerIcon size={16} color="#FAF7F2" />
                <span>Verifying...</span>
              </>
            ) : (
              <span>
                {verificationStep === "whatsapp" && !step2Done
                  ? "Verify & Continue to Email →"
                  : "Verify & Confirm Order →"}
              </span>
            )}
          </button>
        </div>

        <div style={{ textAlign: "center" }}>
          <button
            type="button"
            onClick={() => {
              if (verificationStep === "whatsapp") {
                onSendPhoneOtp();
              } else {
                onSendEmailOtp();
              }
            }}
            disabled={sendingOtp || resendCooldown > 0}
            style={{
              background: "none",
              border: "none",
              color: resendCooldown > 0 ? "#A3978C" : "#866951",
              fontSize: "12px",
              cursor: resendCooldown > 0 ? "default" : "pointer",
              textDecoration: resendCooldown > 0 ? "none" : "underline",
            }}
          >
            {sendingOtp
              ? "Resending code..."
              : resendCooldown > 0
              ? `Resend code in ${resendCooldown}s`
              : verificationStep === "whatsapp"
              ? "Didn't receive WhatsApp code? Resend"
              : "Didn't receive email code? Resend"}
          </button>
        </div>
      </div>
    </div>
  );
}
