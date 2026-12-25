"use client";

import React from "react";
import Image from "next/image";
import { CloseIcon } from "@/components/Icons";
import { getProductDetailRows } from "@/lib/productUtils";
import type { Product } from "@/types/product";

interface ViewProductModalProps {
  product: Product;
  onClose: () => void;
}

export default function ViewProductModal({
  product: viewingProduct,
  onClose,
}: ViewProductModalProps) {
  const setViewingProduct = (p: Product | null) => {
    if (!p) onClose();
  };
  return (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingProduct(null);
          }}
        >
          <div className="admin-modal-card admin-modal-lg">
            <div className="admin-modal-header" style={{ marginBottom: "16px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase" }}>
                  {viewingProduct.category}
                </span>
                <h3 style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  {viewingProduct.name}
                </h3>
              </div>
              <button onClick={() => setViewingProduct(null)} style={{ padding: "6px", color: "#866951" }}>
                <CloseIcon size={18} />
              </button>
            </div>

            <div
              style={{
                width: "100%",
                height: "clamp(190px, 42vw, 260px)",
                position: "relative",
                borderRadius: "12px",
                overflow: "hidden",
                marginBottom: "18px",
                backgroundColor: "#FAF7F2",
              }}
            >
              <Image
                src={viewingProduct.image_url}
                alt={viewingProduct.name}
                fill
                style={{ objectFit: "cover" }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <div style={{ fontSize: "22px", fontWeight: 700, color: "#261B13" }}>
                ₹{Number(viewingProduct.price).toLocaleString("en-IN")}
              </div>
              <span
                style={{
                  fontSize: "12px",
                  padding: "4px 10px",
                  borderRadius: "20px",
                  backgroundColor: "#EBF8F2",
                  color: "#0F7A50",
                  fontWeight: 600,
                }}
              >
                Active in Store
              </span>
            </div>

            {(() => {
              const rows = getProductDetailRows(viewingProduct);
              if (rows.length === 0) {
                return (
                  <p style={{ fontSize: "13px", color: "#866951", fontStyle: "italic", marginTop: "10px" }}>
                    No product detail rows configured yet.
                  </p>
                );
              }
              return (
                <div style={{ marginTop: "14px", marginBottom: "14px" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                    Product Detail Table ({rows.length})
                  </span>
                  <div className="product-detail-table-wrap" tabIndex={0} role="region" aria-label="Product Detail Table">
                    <table className="product-detail-table">
                      <tbody>
                        {rows.map((row, idx) => (
                          <tr key={`${row.label}-${idx}`}>
                            <th scope="row">{row.label}</th>
                            <td>{row.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* Sizes in View Modal */}
            {viewingProduct.available_sizes && viewingProduct.available_sizes.length > 0 && (() => {
              const hasVariantSizes = Boolean(
                viewingProduct.color_variants?.some((v) => Array.isArray(v.sizes) && v.sizes.length > 0)
              );
              const aggregatedSizeStock: Record<string, number> = {};
              if (hasVariantSizes && viewingProduct.color_variants) {
                for (const cv of viewingProduct.color_variants) {
                  for (const s of cv.sizes || []) {
                    const key = s.size.trim().toLowerCase();
                    aggregatedSizeStock[key] =
                      (aggregatedSizeStock[key] || 0) + Math.max(0, Number(s.stock) || 0);
                  }
                }
              }
              const sizeInv =
                viewingProduct.size_inventory ||
                ((viewingProduct.specifications as Record<string, unknown> | undefined)?.size_inventory as
                  | Record<string, number>
                  | undefined);

              return (
                <div style={{ marginTop: "14px", marginBottom: "14px" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                    Available Sizes & Stock ({viewingProduct.available_sizes.length})
                  </span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {viewingProduct.available_sizes.map((sz, idx) => {
                      const stock = hasVariantSizes
                        ? (aggregatedSizeStock[sz.trim().toLowerCase()] ?? sizeInv?.[sz])
                        : sizeInv?.[sz];
                      return (
                        <span
                          key={idx}
                          style={{
                            padding: "3px 8px",
                            borderRadius: "4px",
                            backgroundColor: stock === 0 ? "#FEF2F2" : "#FAF7F2",
                            border: stock === 0 ? "1px solid #FCA5A5" : "1px solid #CFBEAD",
                            fontSize: "11.5px",
                            fontWeight: 600,
                            color: "#261B13",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                          }}
                        >
                          <span>{sz}</span>
                          {stock !== undefined && (
                            <span style={{ fontSize: "10px", color: stock === 0 ? "#DC2626" : "#866951", fontWeight: stock === 0 ? 700 : 500 }}>
                              ({stock === 0 ? "Out of Stock" : `${stock} pcs`})
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Colourways in View Modal */}
            {viewingProduct.color_variants && viewingProduct.color_variants.length > 0 && (
              <div style={{ marginTop: "14px", marginBottom: "14px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                  Colours &amp; Stock ({viewingProduct.color_variants.length})
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {viewingProduct.color_variants.map((v, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: "8px 10px",
                        borderRadius: "6px",
                        backgroundColor: "#FAF7F2",
                        border: "1px solid #E8DED3",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: v.sizes && v.sizes.length > 0 ? "6px" : "0" }}>
                        <span
                          style={{
                            width: "18px",
                            height: "18px",
                            borderRadius: "50%",
                            backgroundColor: v.hex || "#261B13",
                            border: "1px solid #CFBEAD",
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ fontSize: "12px", fontWeight: 600, color: "#261B13", flex: 1 }}>
                          {v.name}
                        </span>
                        {v.stock !== undefined && (
                          <span style={{ fontSize: "11px", color: v.stock === 0 ? "#DC2626" : "#0F7A50", fontWeight: 600 }}>
                            {v.stock === 0 ? "Out of stock" : `${v.stock} in stock`}
                          </span>
                        )}
                        {(v.image_url || v.primary_image) && (
                          <div
                            style={{
                              width: "30px",
                              height: "40px",
                              borderRadius: "4px",
                              overflow: "hidden",
                              border: "1px solid #CFBEAD",
                              flexShrink: 0,
                              position: "relative",
                            }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={v.image_url || v.primary_image}
                              alt={v.name}
                              style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            />
                          </div>
                        )}
                      </div>
                      {v.sizes && v.sizes.length > 0 ? (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginLeft: "clamp(0px, 4vw, 28px)" }}>
                          {v.sizes.map((s, sIdx) => (
                            <span
                              key={sIdx}
                              style={{
                                fontSize: "10.5px",
                                padding: "2px 6px",
                                borderRadius: "3px",
                                backgroundColor: Number(s.stock) === 0 ? "#FEF2F2" : "#FFFFFF",
                                border: Number(s.stock) === 0 ? "1px solid #FCA5A5" : "1px solid #CFBEAD",
                                color: Number(s.stock) === 0 ? "#DC2626" : "#261B13",
                                fontWeight: 500,
                              }}
                            >
                              {s.size}: {Number(s.stock) === 0 ? "OOS" : `${s.stock} pcs`}
                              {s.sku ? ` · ${s.sku}` : ""}
                            </span>
                          ))}
                        </div>
                      ) : v.sku ? (
                        <div style={{ fontSize: "10.5px", fontFamily: "monospace", color: "#866951", marginLeft: "clamp(0px, 4vw, 28px)", marginTop: "4px" }}>
                          SKU: {v.sku}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "24px" }}>
              <button
                onClick={() => setViewingProduct(null)}
                style={{
                  padding: "10px 18px",
                  borderRadius: "8px",
                  backgroundColor: "#261B13",
                  color: "#F7F2EE",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
  );
}
