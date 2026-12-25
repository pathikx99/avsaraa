"use client";

import React from "react";
import { CloseIcon, EyeIcon, ShieldCheckIcon } from "@/components/Icons";

interface SessionExpiredModalProps {
  password: string;
  setPassword: (val: string) => void;
  showPassword: boolean;
  setShowPassword: React.Dispatch<React.SetStateAction<boolean>>;
  error: string | null;
  isReauthing: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export default function SessionExpiredModal({
  password: sessionReauthPassword,
  setPassword: setSessionReauthPassword,
  showPassword: showSessionReauthPassword,
  setShowPassword: setShowSessionReauthPassword,
  error: sessionReauthError,
  isReauthing,
  onSubmit: handleAdminReauth,
  onClose,
}: SessionExpiredModalProps) {
  const setShowSessionExpiredModal = (open: boolean) => {
    if (!open) onClose();
  };
  return (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(28, 20, 14, 0.72)",
            backdropFilter: "blur(4px)",
            zIndex: 1300,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "400px",
              backgroundColor: "#FFFFFF",
              borderRadius: "16px",
              border: "1px solid #E8DED3",
              padding: "24px",
              boxShadow: "0 20px 48px rgba(38,27,19,0.22)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <ShieldCheckIcon size={20} color="#866951" />
                <h3 style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "#261B13" }}>
                  Admin Session Expired
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSessionExpiredModal(false)}
                aria-label="Close"
                style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", color: "#866951" }}
              >
                <CloseIcon size={18} />
              </button>
            </div>
            <p style={{ fontSize: "12.5px", color: "#6B5240", lineHeight: 1.5, margin: "0 0 14px" }}>
              Your admin session timed out. Re-enter your admin password to continue without losing your form changes.
            </p>
            {sessionReauthError && (
              <div
                style={{
                  backgroundColor: "#FEE2E2",
                  border: "1px solid #FCA5A5",
                  color: "#B91C1C",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  fontSize: "12px",
                  marginBottom: "12px",
                }}
              >
                {sessionReauthError}
              </div>
            )}
            <form onSubmit={handleAdminReauth} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={{ position: "relative" }}>
                <input
                  type={showSessionReauthPassword ? "text" : "password"}
                  required
                  autoFocus
                  value={sessionReauthPassword}
                  onChange={(e) => setSessionReauthPassword(e.target.value)}
                  placeholder="Enter admin password"
                  style={{
                    width: "100%",
                    padding: "10px 40px 10px 12px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FCFAF7",
                    fontSize: "13.5px",
                    color: "#261B13",
                    boxSizing: "border-box",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowSessionReauthPassword((prev) => !prev)}
                  style={{
                    position: "absolute",
                    right: "8px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "#866951",
                    padding: "4px",
                    display: "flex",
                    alignItems: "center",
                  }}
                  title={showSessionReauthPassword ? "Hide password" : "Show password"}
                >
                  <EyeIcon size={16} color="#866951" />
                </button>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => setShowSessionExpiredModal(false)}
                  style={{
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    color: "#261B13",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReauthing}
                  style={{
                    padding: "9px 16px",
                    borderRadius: "8px",
                    border: "none",
                    backgroundColor: isReauthing ? "#866951" : "#261B13",
                    color: "#FAF7F2",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    cursor: isReauthing ? "not-allowed" : "pointer",
                  }}
                >
                  {isReauthing ? "Verifying..." : "Renew Session"}
                </button>
              </div>
            </form>
          </div>
        </div>
  );
}
