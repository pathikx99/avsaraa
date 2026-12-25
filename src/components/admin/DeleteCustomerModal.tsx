"use client";

import React from "react";
import { TrashIcon } from "@/components/Icons";
import type { CustomerProfile } from "@/types/admin";

interface DeleteCustomerModalProps {
  customer: CustomerProfile;
  isSubmitting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function DeleteCustomerModal({
  customer: deletingCustomer,
  isSubmitting,
  onConfirm: handleDeleteCustomer,
  onClose,
}: DeleteCustomerModalProps) {
  const setDeletingCustomer = (c: CustomerProfile | null) => {
    if (!c) onClose();
  };
  return (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeletingCustomer(null);
          }}
        >
          <div
            className="admin-modal-card admin-modal-sm"
            style={{
              textAlign: "center",
            }}
          >
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "50%",
                backgroundColor: "#FEE2E2",
                color: "#DC2626",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
              }}
            >
              <TrashIcon size={22} color="#DC2626" />
            </div>

            <h3 style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginBottom: "8px" }}>
              Delete Customer Account?
            </h3>
            <p style={{ fontSize: "13px", color: "#866951", lineHeight: "1.5", marginBottom: "24px" }}>
              Are you sure you want to delete the profile for <strong>{deletingCustomer.full_name}</strong>?
            </p>

            <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "10px" }}>
              <button
                type="button"
                onClick={() => setDeletingCustomer(null)}
                style={{
                  padding: "10px 18px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#866951",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleDeleteCustomer}
                style={{
                  padding: "10px 20px",
                  borderRadius: "8px",
                  backgroundColor: "#DC2626",
                  color: "#FFFFFF",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                {isSubmitting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
  );
}
