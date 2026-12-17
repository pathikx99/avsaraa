"use client";

import React from "react";
import Image from "next/image";
import type { Product } from "@/types/product";
import { getProductCategories, getProductDetailRows } from "@/lib/productUtils";
import { ShoppingBagIcon, EyeIcon, EditIcon, TrashIcon } from "@/components/Icons";

interface ProductsAdminTabProps {
  products: Product[];
  filteredProducts: Product[];
  searchQuery: string;
  categoryFilter: string;
  isReorderingShowcase: boolean;
  draggedProductIndex: number | null;
  dragOverProductIndex: number | null;
  selectedProductIds: string[];
  isBulkMutating: boolean;
  inlineEditProductId: string | null;
  inlineStockInput: string;
  inlinePriceInput: string;
  inlinePublishInput: "published" | "draft" | "scheduled" | "archived";
  isSavingInline: boolean;
  onSetSearchQuery: (q: string) => void;
  onSetCategoryFilter: (cat: string) => void;
  onOpenAddProductModal: () => void;
  onSetSelectedProductIds: React.Dispatch<React.SetStateAction<string[]>>;
  onBulkProductAction: (action: "delete" | "publish_status", value?: string) => void;
  onProductDragStart: (e: React.DragEvent<HTMLTableRowElement>, idx: number) => void;
  onProductDragOver: (e: React.DragEvent<HTMLTableRowElement>, idx: number) => void;
  onProductDragEnd: () => void;
  onProductDrop: (e: React.DragEvent<HTMLTableRowElement>, idx: number) => void;
  onNudgeProductOrder: (idx: number, dir: "up" | "down") => void;
  onStartInlineProductEdit: (product: Product) => void;
  onCancelInlineProductEdit: () => void;
  onSetInlinePriceInput: (v: string) => void;
  onSetInlineStockInput: (v: string) => void;
  onSetInlinePublishInput: (v: "published" | "draft" | "scheduled" | "archived") => void;
  onSaveInlineProductEdit: (product: Product) => void;
  onViewProduct: (product: Product) => void;
  onEditProduct: (product: Product) => void;
  onCloneProduct: (product: Product) => void;
  onDeleteProduct: (product: Product) => void;
}

export default function ProductsAdminTab({
  products,
  filteredProducts,
  searchQuery,
  categoryFilter,
  isReorderingShowcase,
  draggedProductIndex,
  dragOverProductIndex,
  selectedProductIds,
  isBulkMutating,
  inlineEditProductId,
  inlineStockInput,
  inlinePriceInput,
  inlinePublishInput,
  isSavingInline,
  onSetSearchQuery,
  onSetCategoryFilter,
  onOpenAddProductModal,
  onSetSelectedProductIds,
  onBulkProductAction,
  onProductDragStart,
  onProductDragOver,
  onProductDragEnd,
  onProductDrop,
  onNudgeProductOrder,
  onStartInlineProductEdit,
  onCancelInlineProductEdit,
  onSetInlinePriceInput,
  onSetInlineStockInput,
  onSetInlinePublishInput,
  onSaveInlineProductEdit,
  onViewProduct,
  onEditProduct,
  onCloneProduct,
  onDeleteProduct,
}: ProductsAdminTabProps) {
  return (
    <div
      style={{
        backgroundColor: "#FFFFFF",
        border: "1px solid #E8DED3",
        borderRadius: "14px",
        boxShadow: "0 4px 20px rgba(38,27,19,0.04)",
        overflow: "hidden",
      }}
    >
      {/* Drag & Drop Showcase Ordering Banner */}
      <div
        style={{
          padding: "10px 18px",
          backgroundColor: "#FAF7F2",
          borderBottom: "1px solid #E8DED3",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "8px",
          fontSize: "12px",
          color: "#6E5B4E",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span style={{ fontSize: "14px" }}>✦</span>
          <span>
            <strong>Product Order:</strong> Drag rows using the <strong>⋮⋮ handle</strong> (or click ▲ / ▼) to change the order shown on the website. Changes save right away.
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {isReorderingShowcase && (
            <span style={{ fontSize: "11px", color: "#C5A059", fontWeight: 700 }}>
              ⚡ Saving Order...
            </span>
          )}
          <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600 }}>
            {products.length} Products
          </span>
        </div>
      </div>

      {/* Bulk Selection Action Bar */}
      {selectedProductIds.length > 0 && (
        <div
          style={{
            padding: "10px 18px",
            backgroundColor: "#261B13",
            color: "#FAF7F2",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "10px",
            fontSize: "12.5px",
          }}
        >
          <span style={{ fontWeight: 700 }}>
            {selectedProductIds.length} product{selectedProductIds.length > 1 ? "s" : ""} selected
          </span>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={isBulkMutating}
              onClick={() => onBulkProductAction("publish_status", "published")}
              style={{ padding: "5px 10px", borderRadius: "6px", border: "1px solid #C5A059", backgroundColor: "#0F7A50", color: "#FFFFFF", fontSize: "11.5px", fontWeight: 700, cursor: "pointer" }}
            >
              Publish
            </button>
            <button
              type="button"
              disabled={isBulkMutating}
              onClick={() => onBulkProductAction("publish_status", "draft")}
              style={{ padding: "5px 10px", borderRadius: "6px", border: "1px solid #CFBEAD", backgroundColor: "#FAF7F2", color: "#261B13", fontSize: "11.5px", fontWeight: 600, cursor: "pointer" }}
            >
              Move to Draft
            </button>
            <button
              type="button"
              disabled={isBulkMutating}
              onClick={() => onBulkProductAction("publish_status", "archived")}
              style={{ padding: "5px 10px", borderRadius: "6px", border: "1px solid #866951", backgroundColor: "#423225", color: "#FAF7F2", fontSize: "11.5px", fontWeight: 600, cursor: "pointer" }}
            >
              Archive
            </button>
            <button
              type="button"
              disabled={isBulkMutating}
              onClick={() => onBulkProductAction("delete")}
              style={{ padding: "5px 10px", borderRadius: "6px", border: "none", backgroundColor: "#DC2626", color: "#FFFFFF", fontSize: "11.5px", fontWeight: 700, cursor: "pointer" }}
            >
              Delete Selected
            </button>
            <button
              type="button"
              onClick={() => onSetSelectedProductIds([])}
              style={{ padding: "5px 10px", borderRadius: "6px", border: "1px solid #866951", backgroundColor: "transparent", color: "#CFBEAD", fontSize: "11.5px", cursor: "pointer" }}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Products catalog table">
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
          <thead>
            <tr style={{ backgroundColor: "#FAF7F2", borderBottom: "1px solid #E8DED3", color: "#866951" }}>
              <th style={{ padding: "14px 10px", width: "36px", textAlign: "center" }}>
                <input
                  type="checkbox"
                  aria-label="Select all visible products"
                  checked={filteredProducts.length > 0 && filteredProducts.every((p) => selectedProductIds.includes(p.id))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      onSetSelectedProductIds(filteredProducts.map((p) => p.id));
                    } else {
                      onSetSelectedProductIds([]);
                    }
                  }}
                />
              </th>
              <th style={{ padding: "14px 12px", fontWeight: 700, width: "70px", textAlign: "center" }}>⋮⋮ Order</th>
              <th style={{ padding: "14px 18px", fontWeight: 700 }}>Product</th>
              <th style={{ padding: "14px 18px", fontWeight: 700 }}>Category &amp; Offer</th>
              <th style={{ padding: "14px 18px", fontWeight: 700 }}>Price &amp; Discount</th>
              <th style={{ padding: "14px 18px", fontWeight: 700 }}>Stock</th>
              <th style={{ padding: "14px 18px", fontWeight: 700 }}>Description</th>
              <th style={{ padding: "14px 18px", fontWeight: 700, textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredProducts.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ padding: "48px 24px", textAlign: "center" }}>
                  <div style={{ maxWidth: "340px", margin: "0 auto", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
                    <div style={{ width: "48px", height: "48px", borderRadius: "50%", backgroundColor: "#FAF7F2", border: "1px solid #E8DED3", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <ShoppingBagIcon size={22} color="#866951" />
                    </div>
                    <div style={{ fontSize: "15px", fontWeight: 600, color: "#261B13" }}>No products found</div>
                    <p style={{ fontSize: "12.5px", color: "#866951", lineHeight: "1.4" }}>
                      No products match your search or filters. Clear your filters or add a new product.
                    </p>
                    <div style={{ display: "flex", gap: "8px", marginTop: "6px" }}>
                      {(searchQuery || categoryFilter !== "ALL") && (
                        <button
                          onClick={() => {
                            onSetSearchQuery("");
                            onSetCategoryFilter("ALL");
                          }}
                          style={{
                            padding: "7px 14px",
                            borderRadius: "6px",
                            backgroundColor: "#FAF7F2",
                            border: "1px solid #CFBEAD",
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#866951",
                            cursor: "pointer",
                          }}
                        >
                          Clear Filters
                        </button>
                      )}
                      <button
                        onClick={onOpenAddProductModal}
                        style={{
                          padding: "7px 14px",
                          borderRadius: "6px",
                          backgroundColor: "#261B13",
                          border: "none",
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "#FAF7F2",
                          cursor: "pointer",
                        }}
                      >
                        + Add New Product
                      </button>
                    </div>
                  </div>
                </td>
              </tr>
            ) : (
              filteredProducts.map((product) => {
                const masterIndex = products.findIndex((p) => p.id === product.id);
                const isBeingDragged = draggedProductIndex === masterIndex;
                const isDragOver = dragOverProductIndex === masterIndex;

                return (
                  <tr
                    key={product.id}
                    draggable={!searchQuery && categoryFilter === "ALL"}
                    onDragStart={(e) => onProductDragStart(e, masterIndex)}
                    onDragOver={(e) => onProductDragOver(e, masterIndex)}
                    onDragEnd={onProductDragEnd}
                    onDrop={(e) => onProductDrop(e, masterIndex)}
                    style={{
                      borderBottom: "1px solid #F0E8DF",
                      transition: "all 0.15s ease",
                      backgroundColor: isDragOver
                        ? "rgba(197, 160, 89, 0.12)"
                        : isBeingDragged
                        ? "#FAF6F0"
                        : "transparent",
                      opacity: isBeingDragged ? 0.4 : 1,
                      borderTop: isDragOver ? "3px solid #C5A059" : "none",
                      cursor: !searchQuery && categoryFilter === "ALL" ? "grab" : "default",
                    }}
                    onMouseEnter={(e) => {
                      if (!isDragOver && !isBeingDragged) {
                        e.currentTarget.style.backgroundColor = "#FCFAF7";
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isDragOver && !isBeingDragged) {
                        e.currentTarget.style.backgroundColor = "transparent";
                      }
                    }}
                  >
                    <td style={{ padding: "14px 10px", textAlign: "center", verticalAlign: "middle" }}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${product.name}`}
                        checked={selectedProductIds.includes(product.id)}
                        onChange={(e) => {
                          onSetSelectedProductIds((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, product.id]))
                              : prev.filter((id) => id !== product.id)
                          );
                        }}
                      />
                    </td>

                    <td style={{ padding: "14px 10px", textAlign: "center", verticalAlign: "middle" }}>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "2px" }}>
                        <div
                          title="Drag to reorder showcase sequence"
                          style={{
                            cursor: !searchQuery && categoryFilter === "ALL" ? "grab" : "default",
                            color: "#866951",
                            fontSize: "12px",
                            fontWeight: 700,
                            userSelect: "none",
                            padding: "2px 6px",
                            borderRadius: "4px",
                            backgroundColor: "#FAF7F2",
                            border: "1px solid #E8DED3",
                            lineHeight: 1.2,
                          }}
                        >
                          ⋮⋮ #{masterIndex + 1}
                        </div>
                        <div style={{ display: "flex", gap: "2px", marginTop: "2px" }}>
                          <button
                            type="button"
                            disabled={masterIndex <= 0}
                            onClick={() => onNudgeProductOrder(masterIndex, "up")}
                            title="Move Up in Showcase"
                            style={{
                              border: "none",
                              background: "none",
                              cursor: masterIndex <= 0 ? "not-allowed" : "pointer",
                              opacity: masterIndex <= 0 ? 0.3 : 0.8,
                              fontSize: "10px",
                              padding: "1px 3px",
                              color: "#261B13",
                            }}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            disabled={masterIndex < 0 || masterIndex >= products.length - 1}
                            onClick={() => onNudgeProductOrder(masterIndex, "down")}
                            title="Move Down in Showcase"
                            style={{
                              border: "none",
                              background: "none",
                              cursor: masterIndex < 0 || masterIndex >= products.length - 1 ? "not-allowed" : "pointer",
                              opacity: masterIndex < 0 || masterIndex >= products.length - 1 ? 0.3 : 0.8,
                              fontSize: "10px",
                              padding: "1px 3px",
                              color: "#261B13",
                            }}
                          >
                            ▼
                          </button>
                        </div>
                      </div>
                    </td>

                    <td style={{ padding: "14px 18px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <div
                          style={{
                            width: "48px",
                            height: "64px",
                            position: "relative",
                            borderRadius: "8px",
                            overflow: "hidden",
                            backgroundColor: "#FAF7F2",
                            border: "1px solid #E8DED3",
                            flexShrink: 0,
                          }}
                        >
                          <Image src={product.image_url} alt={product.name} fill style={{ objectFit: "cover" }} sizes="48px" />
                          {product.stock_count === 0 && (
                            <div
                              style={{
                                position: "absolute",
                                inset: 0,
                                backgroundColor: "rgba(185, 28, 28, 0.4)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "9px",
                                fontWeight: 700,
                                color: "#FFFFFF",
                                letterSpacing: "0.04em",
                              }}
                            >
                              OOS
                            </div>
                          )}
                        </div>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            <span style={{ fontWeight: 600, color: "#261B13" }}>{product.name}</span>
                            {product.publish_status && product.publish_status !== "published" && (
                              <span
                                style={{
                                  fontSize: "10px",
                                  fontWeight: 700,
                                  textTransform: "uppercase",
                                  padding: "1px 6px",
                                  borderRadius: "4px",
                                  backgroundColor:
                                    product.publish_status === "draft"
                                      ? "#FEF3C7"
                                      : product.publish_status === "scheduled"
                                      ? "#DBEAFE"
                                      : "#F3F4F6",
                                  color:
                                    product.publish_status === "draft"
                                      ? "#92400E"
                                      : product.publish_status === "scheduled"
                                      ? "#1D4ED8"
                                      : "#4B5563",
                                  border: "1px solid rgba(0,0,0,0.08)",
                                }}
                              >
                                {product.publish_status}
                              </span>
                            )}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "11px", color: "#866951", marginTop: "2px" }}>
                            {(product.sku || (typeof product.specifications?.sku === "string" && product.specifications.sku)) && (
                              <span style={{ fontFamily: "monospace", fontWeight: 700, color: "#543E2E", backgroundColor: "#FAF7F2", padding: "1px 6px", borderRadius: "4px", border: "1px solid #E8DED3" }}>
                                {product.sku || String(product.specifications?.sku)}
                              </span>
                            )}
                            <span>Added: {product.created_at ? new Date(product.created_at).toLocaleDateString() : "Catalog Item"}</span>
                          </div>

                          {product.color_variants && product.color_variants.length > 0 && (
                            <div style={{ display: "flex", alignItems: "center", gap: "4px", marginTop: "4px" }}>
                              {product.color_variants.slice(0, 5).map((cv, cvIdx) => (
                                <span
                                  key={cvIdx}
                                  title={cv.name}
                                  style={{
                                    width: "12px",
                                    height: "12px",
                                    borderRadius: "50%",
                                    backgroundColor: cv.hex || "#261B13",
                                    border: "1px solid #CFBEAD",
                                    display: "inline-block",
                                    boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
                                  }}
                                />
                              ))}
                              {product.color_variants.length > 5 && (
                                <span style={{ fontSize: "10px", color: "#866951" }}>+{product.color_variants.length - 5}</span>
                              )}
                              <span style={{ fontSize: "11px", color: "#866951", marginLeft: "2px" }}>
                                {(() => {
                                  const totalSkus = product.color_variants.reduce(
                                    (sum, cv) => sum + (cv.sizes && cv.sizes.length > 0 ? cv.sizes.length : 1),
                                    0
                                  );
                                  return `${product.color_variants.length} ${product.color_variants.length === 1 ? "shade" : "shades"} · ${totalSkus} ${totalSkus === 1 ? "SKU" : "SKUs"}`;
                                })()}
                              </span>
                            </div>
                          )}

                          {product.available_sizes && product.available_sizes.length > 0 && (
                            <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginTop: "4px" }}>
                              {product.available_sizes.slice(0, 4).map((sz, szIdx) => (
                                <span
                                  key={szIdx}
                                  style={{
                                    fontSize: "10px",
                                    padding: "1px 5px",
                                    borderRadius: "3px",
                                    backgroundColor: "#FAF7F2",
                                    border: "1px solid #E8DED3",
                                    color: "#6E5B4E",
                                    fontWeight: 600,
                                  }}
                                >
                                  {sz}
                                </span>
                              ))}
                              {product.available_sizes.length > 4 && (
                                <span style={{ fontSize: "10px", color: "#866951" }}>+{product.available_sizes.length - 4}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td style={{ padding: "14px 18px" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "flex-start" }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                          {getProductCategories(product).map((catName) => (
                            <span
                              key={catName}
                              style={{
                                display: "inline-block",
                                padding: "3px 9px",
                                borderRadius: "20px",
                                fontSize: "11px",
                                fontWeight: 600,
                                backgroundColor: "#FAF7F2",
                                color: "#866951",
                                border: "1px solid #CFBEAD",
                              }}
                            >
                              {catName}
                            </span>
                          ))}
                        </div>
                        {product.occasion_tags &&
                          product.occasion_tags.length > 0 &&
                          product.occasion_tags.map((tag, tIdx) => (
                            <span
                              key={tIdx}
                              style={{
                                display: "inline-block",
                                padding: "2px 7px",
                                borderRadius: "12px",
                                fontSize: "10.5px",
                                fontWeight: 700,
                                backgroundColor: tag.toLowerCase().includes("promo") || tag.toLowerCase().includes("sale") || tag.toLowerCase().includes("under") || tag.toLowerCase().includes("best seller") ? "#FEF3C7" : "#F3E8FF",
                                color: tag.toLowerCase().includes("promo") || tag.toLowerCase().includes("sale") || tag.toLowerCase().includes("under") || tag.toLowerCase().includes("best seller") ? "#92400E" : "#6B21A8",
                                border: "1px solid rgba(0,0,0,0.06)",
                              }}
                            >
                              🏷️ {tag}
                            </span>
                          ))}
                      </div>
                    </td>

                    <td style={{ padding: "14px 18px" }}>
                      {inlineEditProductId === product.id ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "105px" }}>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={inlinePriceInput}
                            onChange={(e) => onSetInlinePriceInput(e.target.value)}
                            aria-label="Quick edit price"
                            style={{ width: "92px", padding: "4px 6px", fontSize: "12px", borderRadius: "6px", border: "1px solid #C5A059" }}
                          />
                          <select
                            value={inlinePublishInput}
                            onChange={(e) =>
                              onSetInlinePublishInput(e.target.value as "published" | "draft" | "scheduled" | "archived")
                            }
                            aria-label="Quick edit visibility"
                            style={{ width: "102px", padding: "3px 5px", fontSize: "11px", borderRadius: "6px", border: "1px solid #CFBEAD" }}
                          >
                            <option value="published">Published</option>
                            <option value="draft">Draft</option>
                            <option value="scheduled">Scheduled</option>
                            <option value="archived">Archived</option>
                          </select>
                        </div>
                      ) : (
                        <>
                          <div style={{ fontWeight: 700, color: "#261B13", fontSize: "14px" }}>
                            ₹{Number(product.price).toLocaleString("en-IN")}
                          </div>
                          {product.mrp && Number(product.mrp) > Number(product.price) && (
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "2px" }}>
                              <span style={{ textDecoration: "line-through", color: "#A08D80", fontSize: "11.5px" }}>
                                ₹{Number(product.mrp).toLocaleString("en-IN")}
                              </span>
                              <span
                                style={{
                                  backgroundColor: "#FEF2F2",
                                  color: "#DC2626",
                                  padding: "1px 5px",
                                  borderRadius: "4px",
                                  fontSize: "10px",
                                  fontWeight: 700,
                                  border: "1px solid #FECACA",
                                }}
                              >
                                {product.discount_percent || Math.round(((Number(product.mrp) - Number(product.price)) / Number(product.mrp)) * 100)}% OFF
                              </span>
                            </div>
                          )}
                        </>
                      )}
                    </td>

                    <td style={{ padding: "14px 18px" }}>
                      {inlineEditProductId === product.id ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "5px", minWidth: "105px" }}>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={inlineStockInput}
                            onChange={(e) => onSetInlineStockInput(e.target.value)}
                            aria-label="Quick edit stock"
                            style={{ width: "80px", padding: "4px 6px", fontSize: "12px", borderRadius: "6px", border: "1px solid #C5A059" }}
                          />
                          <div style={{ display: "flex", gap: "4px" }}>
                            <button
                              type="button"
                              disabled={isSavingInline}
                              onClick={() => onSaveInlineProductEdit(product)}
                              style={{ padding: "3px 8px", borderRadius: "5px", border: "none", backgroundColor: "#0F7A50", color: "#FFFFFF", fontSize: "10.5px", fontWeight: 700, cursor: "pointer" }}
                            >
                              {isSavingInline ? "..." : "Save"}
                            </button>
                            <button
                              type="button"
                              onClick={onCancelInlineProductEdit}
                              style={{ padding: "3px 6px", borderRadius: "5px", border: "1px solid #CFBEAD", backgroundColor: "#FFFFFF", color: "#6E5B4E", fontSize: "10.5px", cursor: "pointer" }}
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "4px" }}>
                          {product.stock_count === 0 ? (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#B91C1C", fontWeight: 700, fontSize: "11.5px", backgroundColor: "#FEF2F2", padding: "3px 9px", borderRadius: "20px", border: "1px solid #FCA5A5" }}>
                              ● Sold Out (0)
                            </span>
                          ) : product.stock_count !== undefined && product.stock_count <= 3 ? (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#D97706", fontWeight: 700, fontSize: "11.5px", backgroundColor: "#FFFBEB", padding: "3px 9px", borderRadius: "20px", border: "1px solid #FDE68A" }}>
                              ⚠️ Low: {product.stock_count} left
                            </span>
                          ) : (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#0F7A50", fontWeight: 600, fontSize: "11.5px", backgroundColor: "#EBF8F2", padding: "3px 9px", borderRadius: "20px", border: "1px solid #B5E8D2" }}>
                              ● {product.stock_count !== undefined ? `${product.stock_count} in stock` : "In stock"}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onStartInlineProductEdit(product)}
                            style={{ background: "none", border: "none", padding: 0, fontSize: "10.5px", color: "#866951", textDecoration: "underline", cursor: "pointer" }}
                          >
                            Quick Edit
                          </button>
                        </div>
                      )}
                    </td>

                    <td style={{ padding: "14px 18px", color: "#543E2E", maxWidth: "340px" }}>
                      {(() => {
                        const detailSummary = getProductDetailRows(product)
                          .slice(0, 3)
                          .map((r) => `${r.label}: ${r.value}`)
                          .join(" · ");
                        return (
                          <div
                            style={{
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              fontSize: "12.5px",
                              lineHeight: "1.4",
                            }}
                          >
                            {detailSummary || product.description || "—"}
                          </div>
                        );
                      })()}
                    </td>

                    <td style={{ padding: "14px 18px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "6px" }}>
                        <button
                          onClick={() => onViewProduct(product)}
                          title="View Product"
                          style={{ padding: "7px", borderRadius: "8px", border: "1px solid #E8DED3", backgroundColor: "#FFFFFF", color: "#866951" }}
                        >
                          <EyeIcon size={14} />
                        </button>
                        <button
                          onClick={() => onEditProduct(product)}
                          title="Edit Product"
                          style={{ padding: "7px", borderRadius: "8px", border: "1px solid #E8DED3", backgroundColor: "#FFFFFF", color: "#261B13" }}
                        >
                          <EditIcon size={14} />
                        </button>
                        <button
                          onClick={() => onCloneProduct(product)}
                          title="Duplicate / Clone Product"
                          style={{ padding: "7px", borderRadius: "8px", border: "1px solid #E8DED3", backgroundColor: "#FFFFFF", color: "#866951" }}
                        >
                          <span style={{ fontSize: "13px", display: "inline-block", lineHeight: 1 }}>📑</span>
                        </button>
                        <button
                          onClick={() => onDeleteProduct(product)}
                          title="Delete Product"
                          style={{ padding: "7px", borderRadius: "8px", border: "1px solid #FCA5A5", backgroundColor: "#FFF5F5", color: "#DC2626" }}
                        >
                          <TrashIcon size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
