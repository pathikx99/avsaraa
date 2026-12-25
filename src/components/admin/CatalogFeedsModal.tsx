"use client";

import React from "react";
import { CloseIcon } from "@/components/Icons";

interface CatalogFeedsModalProps {
  onClose: () => void;
  showToast: (text: string, type?: "success" | "error" | "info") => void;
}

export default function CatalogFeedsModal({ onClose, showToast }: CatalogFeedsModalProps) {
  const setShowCatalogFeedsModal = (open: boolean) => {
    if (!open) onClose();
  };
  return (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCatalogFeedsModal(false);
          }}
        >
          <div className="admin-modal-card admin-modal-lg">
            <div className="admin-modal-header" style={{ marginBottom: "18px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase" }}>
                  Shopping Channels
                </span>
                <h3 style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  Store Links &amp; Marketplace Files
                </h3>
                <p style={{ fontSize: "12.5px", color: "#6E5B4E", marginTop: "4px" }}>
                  Copy these links for Facebook, Instagram, or Google Shopping, or download product spreadsheets for Amazon, Myntra, and Ajio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCatalogFeedsModal(false)}
                style={{ padding: "6px", color: "#866951", background: "none", border: "none", cursor: "pointer" }}
              >
                <CloseIcon size={18} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div style={{ padding: "14px 16px", backgroundColor: "#FAF7F2", borderRadius: "12px", border: "1px solid #E6DACF" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", color: "#261B13" }}>
                    Meta (Facebook / Instagram) &amp; Google Merchant Center — XML Feed URL
                  </strong>
                  <span style={{ fontSize: "10px", fontWeight: 700, color: "#1E5E3A", backgroundColor: "#E8F5E9", padding: "2px 8px", borderRadius: "999px" }}>
                    LIVE LINK
                  </span>
                </div>
                <p style={{ fontSize: "11.5px", color: "#6E5B4E", marginBottom: "8px" }}>
                  Paste this link in Meta Commerce Manager (Data Feed → Use a URL) or Google Merchant Center.
                </p>
                <div className="admin-feed-row">
                  <input
                    type="text"
                    readOnly
                    value={`${typeof window !== "undefined" ? window.location.origin : "https://avsaraa.in"}/api/catalog/feed?format=xml`}
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      borderRadius: "6px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FFFFFF",
                      fontSize: "12px",
                      fontFamily: "monospace",
                      color: "#261B13",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/api/catalog/feed?format=xml`;
                      void navigator.clipboard.writeText(url);
                      showToast("XML Catalog Feed URL copied!");
                    }}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "6px",
                      backgroundColor: "#261B13",
                      color: "#FAF7F2",
                      fontSize: "12px",
                      fontWeight: 600,
                      border: "none",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Copy URL
                  </button>
                </div>
              </div>

              <div style={{ padding: "14px 16px", backgroundColor: "#FAF7F2", borderRadius: "12px", border: "1px solid #E6DACF" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", color: "#261B13" }}>
                    Meta &amp; Google Merchant Center — CSV Feed URL
                  </strong>
                  <span style={{ fontSize: "10px", fontWeight: 700, color: "#1E5E3A", backgroundColor: "#E8F5E9", padding: "2px 8px", borderRadius: "999px" }}>
                    LIVE LINK
                  </span>
                </div>
                <div className="admin-feed-row">
                  <input
                    type="text"
                    readOnly
                    value={`${typeof window !== "undefined" ? window.location.origin : "https://avsaraa.in"}/api/catalog/feed?format=csv`}
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      borderRadius: "6px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FFFFFF",
                      fontSize: "12px",
                      fontFamily: "monospace",
                      color: "#261B13",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/api/catalog/feed?format=csv`;
                      void navigator.clipboard.writeText(url);
                      showToast("CSV Catalog Feed URL copied!");
                    }}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "6px",
                      backgroundColor: "#261B13",
                      color: "#FAF7F2",
                      fontSize: "12px",
                      fontWeight: 600,
                      border: "none",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Copy URL
                  </button>
                  <a
                    href="/api/catalog/feed?format=csv&download=1"
                    download="avsaraa-meta-google-catalog.csv"
                    style={{
                      padding: "8px 12px",
                      borderRadius: "6px",
                      backgroundColor: "#FFFFFF",
                      color: "#866951",
                      border: "1px solid #CFBEAD",
                      fontSize: "12px",
                      fontWeight: 600,
                      textDecoration: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Download
                  </a>
                </div>
              </div>

              <div style={{ padding: "14px 16px", backgroundColor: "#FFFFFF", borderRadius: "12px", border: "1px solid #E6DACF" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", color: "#261B13" }}>
                    Amazon, Myntra &amp; Ajio — Bulk Marketplace Sheets
                  </strong>
                  <span style={{ fontSize: "10px", fontWeight: 700, color: "#866951", backgroundColor: "#F7F2EE", padding: "2px 8px", borderRadius: "999px" }}>
                    FILE UPLOAD
                  </span>
                </div>
                <p style={{ fontSize: "11.5px", color: "#6E5B4E", marginBottom: "12px" }}>
                  Amazon Seller Central, Myntra Partner Portal, and Ajio Seller Portal do not support pasting external catalog URLs; download their formatted CSV sheets below to upload inside each seller portal.
                </p>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <a
                    href="/api/catalog/feed?channel=amazon"
                    download="avsaraa-amazon-catalog.csv"
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid #CFBEAD",
                      color: "#261B13",
                      fontSize: "12px",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    📥 Amazon CSV
                  </a>
                  <a
                    href="/api/catalog/feed?channel=myntra"
                    download="avsaraa-myntra-catalog.csv"
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid #CFBEAD",
                      color: "#261B13",
                      fontSize: "12px",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    📥 Myntra CSV
                  </a>
                  <a
                    href="/api/catalog/feed?channel=ajio"
                    download="avsaraa-ajio-catalog.csv"
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid #CFBEAD",
                      color: "#261B13",
                      fontSize: "12px",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    📥 Ajio CSV
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
  );
}
