"use client";

import React from "react";
import Image from "next/image";
import { CameraIcon, CloseIcon } from "@/components/Icons";

interface MediaPreviewModalProps {
  media: { url: string; title?: string };
  onClose: () => void;
}

export default function MediaPreviewModal({
  media: previewMediaModal,
  onClose,
}: MediaPreviewModalProps) {
  const setPreviewMediaModal = (m: { url: string; title?: string } | null) => {
    if (!m) onClose();
  };
  return (
        <div
          className="admin-modal-backdrop"
          style={{
            zIndex: 9999,
            backgroundColor: "rgba(18, 12, 8, 0.85)",
            backdropFilter: "blur(10px)",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewMediaModal(null);
          }}
        >
          <div
            className="admin-modal-card-padded admin-modal-lg"
            style={{
              backgroundColor: "#1C140E",
              border: "1px solid #C5A059",
              overflow: "hidden",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.5)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "16px 20px",
                borderBottom: "1px solid rgba(197, 160, 89, 0.2)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <CameraIcon size={18} color="#C5A059" />
                <span
                  style={{
                    fontSize: "14px",
                    fontWeight: 600,
                    color: "#F7F2EE",
                    fontFamily: "var(--font-playfair), serif",
                  }}
                >
                  {previewMediaModal.title || "Customer Photo"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewMediaModal(null)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#CFBEAD",
                  cursor: "pointer",
                  padding: "4px",
                }}
              >
                <CloseIcon size={20} />
              </button>
            </div>

            <div
              style={{
                padding: "16px",
                display: "flex",
                justifyContent: "center",
                backgroundColor: "#0F0A07",
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  height: "clamp(240px, 58dvh, 500px)",
                }}
              >
                <Image
                  src={previewMediaModal.url}
                  alt={previewMediaModal.title || "Customer Photo"}
                  fill
                  style={{ objectFit: "contain" }}
                />
              </div>
            </div>

            <div
              style={{
                padding: "12px 20px",
                display: "flex",
                justifyContent: "flex-end",
                backgroundColor: "#1C140E",
                borderTop: "1px solid rgba(197, 160, 89, 0.2)",
              }}
            >
              <button
                type="button"
                onClick={() => setPreviewMediaModal(null)}
                style={{
                  padding: "8px 18px",
                  borderRadius: "8px",
                  backgroundColor: "#C5A059",
                  color: "#1C140E",
                  fontSize: "13px",
                  fontWeight: 700,
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
  );
}
