"use client";

import React from "react";
import { CloseIcon } from "@/components/Icons";

interface BulkImportModalProps {
  bulkCsvFile: File | null;
  bulkParsedProducts: Array<Record<string, unknown>>;
  bulkImporting: boolean;
  bulkImportError: string | null;
  onFileSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onExecuteImport: () => void;
  onClose: () => void;
}

export default function BulkImportModal({
  bulkCsvFile,
  bulkParsedProducts,
  bulkImporting,
  bulkImportError,
  onFileSelected: handleCsvFileSelected,
  onExecuteImport: handleExecuteBulkImport,
  onClose,
}: BulkImportModalProps) {
  const setShowBulkImportModal = (open: boolean) => {
    if (!open) onClose();
  };
  return (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !bulkImporting) setShowBulkImportModal(false);
          }}
        >
          <div className="admin-modal-card admin-modal-lg">
            <div className="admin-modal-header" style={{ marginBottom: "18px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase" }}>
                  Bulk Upload
                </span>
                <h3 style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  Upload Products Spreadsheet (CSV)
                </h3>
                <p style={{ fontSize: "12.5px", color: "#6E5B4E", marginTop: "4px" }}>
                  Upload a CSV file from Excel or Google Sheets to add many products at once.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkImportModal(false)}
                disabled={bulkImporting}
                style={{ padding: "6px", color: "#866951", background: "none", border: "none", cursor: "pointer" }}
              >
                <CloseIcon size={18} />
              </button>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", marginBottom: "20px", padding: "12px 14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px dashed #CFBEAD" }}>
              <div style={{ flex: "1 1 200px", fontSize: "12px", color: "#5A4535" }}>
                <strong>Need the format?</strong> Download our verified pre-filled spreadsheet template with sample sarees and dresses.
              </div>
              <a
                href="/api/admin/products/template"
                download="avsaraa-products-template.csv"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "8px 12px",
                  backgroundColor: "#261B13",
                  color: "#FAF7F2",
                  borderRadius: "6px",
                  fontSize: "12px",
                  fontWeight: 600,
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                }}
              >
                <span>📥 Download Template</span>
              </a>
            </div>

            {/* Upload Area */}
            <div
              style={{
                border: "2px dashed #CFBEAD",
                borderRadius: "12px",
                padding: "24px",
                textAlign: "center",
                backgroundColor: "#FCFAF7",
                marginBottom: "20px",
              }}
            >
              <input
                type="file"
                id="csv-file-input"
                accept=".csv,text/csv"
                onChange={handleCsvFileSelected}
                disabled={bulkImporting}
                style={{ display: "none" }}
              />
              <label
                htmlFor="csv-file-input"
                style={{
                  cursor: bulkImporting ? "not-allowed" : "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <span style={{ fontSize: "28px" }}>📄</span>
                <span style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13" }}>
                  {bulkCsvFile ? bulkCsvFile.name : "Click to select or drop CSV spreadsheet"}
                </span>
                <span style={{ fontSize: "11px", color: "#866951" }}>
                  {bulkCsvFile ? `${(bulkCsvFile.size / 1024).toFixed(1)} KB` : "Standard .csv file from Excel or Google Sheets"}
                </span>
              </label>
            </div>

            {/* Error Message */}
            {bulkImportError && (
              <div
                style={{
                  padding: "10px 14px",
                  backgroundColor: "#FDF2F2",
                  color: "#991B1B",
                  borderRadius: "8px",
                  fontSize: "12px",
                  marginBottom: "16px",
                  border: "1px solid #FCA5A5",
                }}
              >
                {bulkImportError}
              </div>
            )}

            {/* Preview Parsed Rows */}
            {bulkParsedProducts.length > 0 && (
              <div style={{ marginBottom: "20px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                  <span style={{ fontSize: "12.5px", fontWeight: 700, color: "#1E5E3A" }}>
                    ✓ Ready to Import: {bulkParsedProducts.length} Valid Products
                  </span>
                  <span style={{ fontSize: "11px", color: "#866951" }}>
                    Showing first {Math.min(5, bulkParsedProducts.length)} items
                  </span>
                </div>

                <div
                  style={{
                    maxHeight: "180px",
                    overflow: "auto",
                    borderRadius: "8px",
                    border: "1px solid #EAE0D5",
                    fontSize: "11.5px",
                  }}
                >
                  <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                    <thead>
                      <tr style={{ backgroundColor: "#F7F2EE", borderBottom: "1px solid #EAE0D5" }}>
                        <th style={{ padding: "8px 10px" }}>#</th>
                        <th style={{ padding: "8px 10px" }}>Name</th>
                        <th style={{ padding: "8px 10px" }}>Category</th>
                        <th style={{ padding: "8px 10px" }}>Price</th>
                        <th style={{ padding: "8px 10px" }}>Stock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bulkParsedProducts.slice(0, 5).map((p, idx) => (
                        <tr key={idx} style={{ borderBottom: "1px solid #F0E8DF" }}>
                          <td style={{ padding: "6px 10px", color: "#866951" }}>{idx + 1}</td>
                          <td style={{ padding: "6px 10px", fontWeight: 600, color: "#261B13" }}>{String(p.name)}</td>
                          <td style={{ padding: "6px 10px", color: "#6E5B4E" }}>{String(p.category)}</td>
                          <td style={{ padding: "6px 10px", color: "#261B13", fontWeight: 600 }}>₹{Number(p.price).toLocaleString("en-IN")}</td>
                          <td style={{ padding: "6px 10px", color: "#1E5E3A" }}>{String(p.stock_count || 10)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="admin-modal-actions">
              <button
                type="button"
                onClick={() => setShowBulkImportModal(false)}
                disabled={bulkImporting}
                style={{
                  padding: "10px 16px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#866951",
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleExecuteBulkImport}
                disabled={bulkImporting || bulkParsedProducts.length === 0}
                style={{
                  padding: "10px 20px",
                  borderRadius: "8px",
                  backgroundColor: bulkParsedProducts.length > 0 ? "#1E5E3A" : "#CFBEAD",
                  color: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  border: "none",
                  cursor: bulkParsedProducts.length > 0 && !bulkImporting ? "pointer" : "not-allowed",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <span>{bulkImporting ? "Importing to Catalog..." : `Import ${bulkParsedProducts.length} Products`}</span>
              </button>
            </div>
          </div>
        </div>
  );
}
