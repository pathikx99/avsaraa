"use client";

import React from "react";
import dynamic from "next/dynamic";
import { CloseIcon } from "@/components/Icons";
import SizeChartEditorSection from "./SizeChartEditorSection";
import type { AdminColorVariant } from "./VariantBuilderSection";
import {
  Product,
  ProductCategory,
  ProductSizeChart,
  WOMEN_APPAREL_CATEGORIES,
  SECONDARY_SECTION_CATEGORIES,
  SUBCATEGORIES_BY_SECTION,
  OCCASIONS_LIST,
  GST_RATE_OPTIONS,
  HSN_CODE_PRESETS,
} from "@/types/product";
import { parseDescriptionToDetailRows } from "@/lib/productUtils";

const VariantBuilderSection = dynamic(() => import("./VariantBuilderSection"), { ssr: false });

export type ProductModalStep = "basics" | "pricing" | "variants" | "details";

export interface AdminProductFormState {
  name: string;
  category: ProductCategory;
  categories: ProductCategory[];
  subcategories: string[];
  price: string;
  mrp: string;
  discount_percent: string;
  stock_count: string;
  sales_count: string;
  publish_status: "published" | "draft" | "scheduled" | "archived";
  promo_tag: string;
  occasion_tags: string[];
  image_url: string;
  gallery_images: string[];
  available_sizes: string[];
  size_inventory: Record<string, number>;
  size_chart: ProductSizeChart | null;
  color_variants: AdminColorVariant[];
  description: string;
  fabric: string;
  weave: string;
  sku: string;
  hsn_code: string;
  gst_rate: string;
  cluster_origin: string;
  extra_specs: {
    pattern: string;
    fit: string;
    occasion: string;
    set_includes: string;
    product_length: string;
    care_instructions: string;
    custom_details: Array<{ label: string; value: string }>;
    fragrance_family: string;
    concentration: string;
    top_notes: string;
    heart_notes: string;
    base_notes: string;
    longevity: string;
    surface_only: boolean;
    base_metal: string;
    plating: string;
    stone_type: string;
    closure_type: string;
    pierced_hygiene: boolean;
  };
}

interface ProductFormModalProps {
  showAddProductModal: boolean;
  editingProduct: Product | null;
  productForm: AdminProductFormState;
  setProductForm: React.Dispatch<React.SetStateAction<AdminProductFormState>>;
  productModalStep: ProductModalStep;
  setProductModalStep: React.Dispatch<React.SetStateAction<ProductModalStep>>;
  isSubmitting: boolean;
  isUploadingProductPhoto: boolean;
  productPhotoUploadNotice: string | null;
  isUploadingGallery: boolean;
  galleryUploadNotice: string | null;
  showProductUrlInput: boolean;
  setShowProductUrlInput: React.Dispatch<React.SetStateAction<boolean>>;
  draggingGallerySource: number | "main" | null;
  setDraggingGallerySource: React.Dispatch<React.SetStateAction<number | "main" | null>>;
  dragOverGalleryTarget: number | "main" | null;
  setDragOverGalleryTarget: React.Dispatch<React.SetStateAction<number | "main" | null>>;
  uploadingColorVariantIdx: number | null;
  setUploadingColorVariantIdx: React.Dispatch<React.SetStateAction<number | null>>;
  showDescriptionImport: boolean;
  setShowDescriptionImport: React.Dispatch<React.SetStateAction<boolean>>;
  legacyDescriptionDraft: string;
  setLegacyDescriptionDraft: React.Dispatch<React.SetStateAction<string>>;
  nextStyleSequence: number;
  getUploadAuthHeaders: () => Promise<Record<string, string>>;
  handleSessionExpired: () => void;
  showToast: (text: string, type?: "success" | "error" | "info") => void;
  handleCreateProduct: (e: React.FormEvent) => void;
  handleUpdateProduct: (e: React.FormEvent) => void;
  handleUploadProductPhoto: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleUploadGalleryPhotos: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleRemoveGalleryImage: (indexToRemove: number) => void;
  handlePromoteGalleryToMain: (idx: number) => void;
  handleDropProductImage: (target: number | "main") => void;
  onClose: () => void;
}

export default function ProductFormModal({
  editingProduct,
  productForm,
  setProductForm,
  productModalStep,
  setProductModalStep,
  isSubmitting,
  isUploadingProductPhoto,
  productPhotoUploadNotice,
  isUploadingGallery,
  galleryUploadNotice,
  showProductUrlInput,
  setShowProductUrlInput,
  draggingGallerySource,
  setDraggingGallerySource,
  dragOverGalleryTarget,
  setDragOverGalleryTarget,
  uploadingColorVariantIdx,
  setUploadingColorVariantIdx,
  showDescriptionImport,
  setShowDescriptionImport,
  legacyDescriptionDraft,
  setLegacyDescriptionDraft,
  nextStyleSequence,
  getUploadAuthHeaders,
  handleSessionExpired,
  showToast,
  handleCreateProduct,
  handleUpdateProduct,
  handleUploadProductPhoto,
  handleUploadGalleryPhotos,
  handleRemoveGalleryImage,
  handlePromoteGalleryToMain,
  handleDropProductImage,
  onClose,
}: ProductFormModalProps) {
  const setShowAddProductModal = (open: boolean) => {
    if (!open) onClose();
  };
  const setEditingProduct = (p: Product | null) => {
    if (!p) onClose();
  };
  return (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowAddProductModal(false);
              setEditingProduct(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-modal-title"
            className="admin-modal-card admin-modal-xl"
          >
            <div className="admin-modal-header" style={{ alignItems: "center", marginBottom: "14px", paddingBottom: "14px", borderBottom: "1px solid #E8DED3" }}>
              <div>
                <h3 id="product-modal-title" style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", margin: 0 }}>
                  {editingProduct ? "Edit Product" : "Add New Product"}
                </h3>
                <p style={{ fontSize: "12px", color: "#866951", margin: "3px 0 0" }}>
                  Step through the tabs below, or save anytime once Name, Photo, and Price are filled.
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                {productForm.price && (
                  <span style={{ fontSize: "12px", fontWeight: 700, color: "#261B13", backgroundColor: "#FAF7F2", border: "1px solid #E8DED3", padding: "5px 10px", borderRadius: "999px" }}>
                    ₹{Number(productForm.price).toLocaleString("en-IN")}
                    {Number(productForm.discount_percent) > 0 ? ` · ${productForm.discount_percent}% OFF` : ""}
                    {` · ${productForm.stock_count || 0} in stock`}
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Close product modal"
                  onClick={() => {
                    setShowAddProductModal(false);
                    setEditingProduct(null);
                  }}
                  style={{ padding: "6px", color: "#866951", background: "none", border: "none", cursor: "pointer" }}
                >
                  <CloseIcon size={18} />
                </button>
              </div>
            </div>

            {/* Guided 4-Tab Step Bar */}
            <div
              role="tablist"
              aria-label="Product editor sections"
              style={{
                display: "flex",
                gap: "6px",
                flexWrap: "wrap",
                padding: "5px",
                backgroundColor: "#EFE8E1",
                borderRadius: "12px",
                marginBottom: "18px",
              }}
            >
              {(
                [
                  {
                    id: "basics",
                    label: "1. Basics & Photos",
                    ready: Boolean(productForm.name.trim() && productForm.image_url.trim()),
                  },
                  {
                    id: "pricing",
                    label: "2. Price & Sizes",
                    ready: Boolean(productForm.price && Number(productForm.price) > 0),
                  },
                  {
                    id: "variants",
                    label: `3. Colours (${productForm.color_variants.length})`,
                    ready: productForm.color_variants.length > 0,
                  },
                  {
                    id: "details",
                    label: "4. Details & Tax",
                    ready: Boolean(
                      productForm.fabric.trim() ||
                        productForm.weave.trim() ||
                        productForm.extra_specs.pattern.trim() ||
                        productForm.extra_specs.fit.trim() ||
                        productForm.extra_specs.occasion.trim() ||
                        productForm.extra_specs.set_includes.trim() ||
                        productForm.extra_specs.product_length.trim() ||
                        productForm.extra_specs.care_instructions.trim() ||
                        productForm.extra_specs.fragrance_family.trim() ||
                        productForm.extra_specs.base_metal.trim() ||
                        productForm.extra_specs.custom_details.some((r) => r.label.trim() && r.value.trim()) ||
                        productForm.cluster_origin.trim() ||
                        productForm.hsn_code.trim()
                    ),
                  },
                ] as const
              ).map((step) => {
                const isCurrent = productModalStep === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    onClick={() => setProductModalStep(step.id)}
                    style={{
                      flex: "1 1 130px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "none",
                      backgroundColor: isCurrent ? "#261B13" : "transparent",
                      color: isCurrent ? "#FAF7F2" : "#5A4535",
                      fontSize: "12.5px",
                      fontWeight: isCurrent ? 700 : 600,
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span>{step.label}</span>
                    {step.ready && (
                      <span
                        style={{
                          fontSize: "10px",
                          color: isCurrent ? "#4ADE80" : "#0F7A50",
                          fontWeight: 700,
                        }}
                        aria-hidden="true"
                      >
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <form onSubmit={editingProduct ? handleUpdateProduct : handleCreateProduct} noValidate>
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                {/* STEP 1: BASICS & PHOTOS */}
                {productModalStep === "basics" && (
                  <>
                    <div className="admin-form-grid-2">
                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                          Product Name *
                        </label>
                        <input
                          type="text"
                          value={productForm.name}
                          onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                          placeholder={
                            (productForm.categories[0] || productForm.category) === "Perfumes"
                              ? "e.g. Royal Saffron & Mysore Sandalwood EDP"
                              : (productForm.categories[0] || productForm.category) === "Jewelry"
                              ? "e.g. Heritage Antique Gold Kundan Choker Set"
                              : (productForm.categories[0] || productForm.category) === "Men's Wear"
                              ? "e.g. Ivory Raw Silk Ceremonial Kurta Set"
                              : "e.g. Royal Banarasi Katan Silk Saree"
                          }
                          style={{
                            width: "100%",
                            padding: "10px 14px",
                            borderRadius: "8px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FCFAF7",
                            fontSize: "14px",
                            color: "#261B13",
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                          Storefront Visibility
                        </label>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "6px" }}>
                          {(
                            [
                              { value: "published", label: "● Live (Published)" },
                              { value: "draft", label: "📝 Draft (Hidden)" },
                              { value: "scheduled", label: "⏰ Scheduled" },
                              { value: "archived", label: "📦 Archived" },
                            ] as const
                          ).map((opt) => {
                            const active = productForm.publish_status === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => setProductForm((prev) => ({ ...prev, publish_status: opt.value }))}
                                style={{
                                  padding: "7px 10px",
                                  borderRadius: "8px",
                                  border: active ? "1px solid #261B13" : "1px solid #CFBEAD",
                                  backgroundColor: active ? "#261B13" : "#FFFFFF",
                                  color: active ? "#FAF7F2" : "#543E2E",
                                  fontSize: "11.5px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  textAlign: "left",
                                }}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px" }}>
                        <label style={{ fontSize: "12px", fontWeight: 600, color: "#866951" }}>
                          Category * <span style={{ fontWeight: 400, fontSize: "11px" }}>(Primary: <strong>{productForm.categories[0] || productForm.category}</strong>)</span>
                        </label>
                        <span style={{ fontSize: "11px", color: "#866951" }}>
                          Sets default sizes &amp; GST automatically
                        </span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "12px", borderRadius: "10px", border: "1px solid #CFBEAD", backgroundColor: "#FCFAF7" }}>
                        <div>
                          <span style={{ display: "block", fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#866951", marginBottom: "5px" }}>
                            Women&apos;s Apparel (Select 1 or more)
                          </span>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                            {WOMEN_APPAREL_CATEGORIES.map((cat) => {
                              const selected = productForm.categories.includes(cat);
                              const isPrimary = productForm.categories[0] === cat;
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => {
                                    setProductForm((prev) => {
                                      const womenOnlyPrev = prev.categories.filter(
                                        (c) => !SECONDARY_SECTION_CATEGORIES.includes(c)
                                      );
                                      const already = womenOnlyPrev.includes(cat);
                                      if (already && womenOnlyPrev.length === 1) return prev;
                                      const nextCats = already
                                        ? womenOnlyPrev.filter((c) => c !== cat)
                                        : [...womenOnlyPrev, cat];
                                      const nextPrimary = nextCats[0] || cat;
                                      const autoWomenPatch: Partial<typeof prev> =
                                        !editingProduct && SECONDARY_SECTION_CATEGORIES.includes(prev.category)
                                          ? {
                                              hsn_code:
                                                nextPrimary === "Sarees"
                                                  ? "5007"
                                                  : nextPrimary === "Lehenga" || nextPrimary === "Chaniya Choli"
                                                  ? "6211"
                                                  : "6204",
                                              gst_rate: "5",
                                              available_sizes: nextPrimary === "Sarees" ? ["Free Size"] : ["S", "M", "L", "XL"],
                                              size_inventory:
                                                nextPrimary === "Sarees"
                                                  ? { "Free Size": 10 }
                                                  : { S: 10, M: 10, L: 10, XL: 10 },
                                              ...(prev.color_variants.length === 0
                                                ? { stock_count: nextPrimary === "Sarees" ? "10" : "40" }
                                                : {}),
                                            }
                                          : {};
                                      return {
                                        ...prev,
                                        ...autoWomenPatch,
                                        categories: nextCats.length > 0 ? nextCats : [cat],
                                        category: nextPrimary,
                                        subcategories: [],
                                      };
                                    });
                                  }}
                                  style={{
                                    padding: "5px 11px",
                                    borderRadius: "999px",
                                    border: selected ? "1px solid #261B13" : "1px solid #CFBEAD",
                                    backgroundColor: selected ? "#261B13" : "#FFFFFF",
                                    color: selected ? "#FAF7F2" : "#5A4535",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "4px",
                                  }}
                                >
                                  <span>{cat}</span>
                                  {isPrimary && <span style={{ fontSize: "9px", color: "#ECC880" }}>★</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div style={{ borderTop: "1px dashed #DFD2C4", paddingTop: "8px" }}>
                          <span style={{ display: "block", fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#866951", marginBottom: "5px" }}>
                            Other Sections (Men&apos;s · Perfumes · Jewelry)
                          </span>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                            {SECONDARY_SECTION_CATEGORIES.map((cat) => {
                              const selected = productForm.categories.includes(cat);
                              const isPrimary = productForm.categories[0] === cat;
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => {
                                    setProductForm((prev) => {
                                      const already = prev.categories.includes(cat) && prev.categories[0] === cat;
                                      if (already) return prev;
                                      const nextCats: ProductCategory[] = [cat];
                                      const nextPrimary = cat;
                                      const autoTaxPatch: Partial<typeof prev> =
                                        !editingProduct
                                          ? nextPrimary === "Perfumes"
                                            ? {
                                                hsn_code: "3303",
                                                gst_rate: "18",
                                                available_sizes: ["30 ml", "50 ml", "100 ml"],
                                                size_inventory: { "30 ml": 15, "50 ml": 15, "100 ml": 10 },
                                                ...(prev.color_variants.length === 0 ? { stock_count: "40" } : {}),
                                                extra_specs: { ...prev.extra_specs, surface_only: true },
                                              }
                                            : nextPrimary === "Jewelry"
                                            ? {
                                                hsn_code: "7117",
                                                gst_rate: "3",
                                                available_sizes: ["Free Size"],
                                                size_inventory: { "Free Size": 15 },
                                                ...(prev.color_variants.length === 0 ? { stock_count: "15" } : {}),
                                              }
                                            : nextPrimary === "Men's Wear"
                                            ? {
                                                hsn_code: "6205",
                                                gst_rate: "5",
                                                available_sizes: ["38 (S)", "40 (M)", "42 (L)", "44 (XL)"],
                                                size_inventory: { "38 (S)": 10, "40 (M)": 10, "42 (L)": 10, "44 (XL)": 10 },
                                                ...(prev.color_variants.length === 0 ? { stock_count: "40" } : {}),
                                              }
                                            : {}
                                          : {};
                                      return {
                                        ...prev,
                                        ...autoTaxPatch,
                                        categories: nextCats,
                                        category: nextPrimary,
                                        subcategories: prev.category === nextPrimary ? prev.subcategories : [],
                                      };
                                    });
                                  }}
                                  style={{
                                    padding: "5px 11px",
                                    borderRadius: "999px",
                                    border: selected ? "1px solid #866951" : "1px solid #CFBEAD",
                                    backgroundColor: selected ? "#866951" : "#FFFFFF",
                                    color: selected ? "#FAF7F2" : "#5A4535",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "4px",
                                  }}
                                >
                                  <span>{cat}</span>
                                  {isPrimary && <span style={{ fontSize: "9px", color: "#ECC880" }}>★</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {(() => {
                          const activePrimary = productForm.categories[0] || productForm.category;
                          const subOptions = SUBCATEGORIES_BY_SECTION[activePrimary];
                          if (!subOptions || subOptions.length === 0) return null;
                          return (
                            <div style={{ borderTop: "1px dashed #DFD2C4", paddingTop: "8px" }}>
                              <span style={{ display: "block", fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#866951", marginBottom: "5px" }}>
                                {activePrimary === "Jewelry" ? "Jewelry Sub-categories" : "Men's Sub-categories"} (Select 1 or more)
                              </span>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                                {subOptions.map((sub) => {
                                  const selected = productForm.subcategories.includes(sub);
                                  const isPrimary = productForm.subcategories[0] === sub;
                                  return (
                                    <button
                                      key={sub}
                                      type="button"
                                      onClick={() => {
                                        setProductForm((prev) => {
                                          const already = prev.subcategories.includes(sub);
                                          const nextSubs = already
                                            ? prev.subcategories.filter((s) => s !== sub)
                                            : [...prev.subcategories, sub];
                                          return {
                                            ...prev,
                                            subcategories: nextSubs,
                                          };
                                        });
                                      }}
                                      style={{
                                        padding: "5px 11px",
                                        borderRadius: "999px",
                                        border: selected ? "1px solid #261B13" : "1px solid #CFBEAD",
                                        backgroundColor: selected ? "#261B13" : "#FFFFFF",
                                        color: selected ? "#FAF7F2" : "#5A4535",
                                        fontSize: "12px",
                                        fontWeight: 600,
                                        cursor: "pointer",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "4px",
                                      }}
                                    >
                                      <span>{sub}</span>
                                      {isPrimary && <span style={{ fontSize: "9px", color: "#ECC880" }}>★</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="admin-form-grid-wide-2">
                      <div style={{ padding: "14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                          <div>
                            <label style={{ fontSize: "12px", fontWeight: 700, color: "#261B13", display: "block" }}>
                              Main Product Photo *
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowProductUrlInput((prev) => !prev)}
                              style={{
                                background: "none",
                                border: "none",
                                padding: 0,
                                fontSize: "11px",
                                color: "#866951",
                                textDecoration: "underline",
                                cursor: "pointer",
                              }}
                            >
                              {showProductUrlInput ? "Hide image URL" : "Or paste image URL"}
                            </button>
                          </div>
                          <label
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "6px 12px",
                              borderRadius: "8px",
                              backgroundColor: isUploadingProductPhoto ? "#CFBEAD" : "#261B13",
                              color: "#FAF7F2",
                              fontSize: "11.5px",
                              fontWeight: 600,
                              cursor: isUploadingProductPhoto ? "not-allowed" : "pointer",
                              userSelect: "none",
                              transition: "background-color 0.2s ease",
                            }}
                          >
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/jpg,image/avif,image/heic,image/heif"
                              disabled={isUploadingProductPhoto}
                              onChange={handleUploadProductPhoto}
                              style={{ display: "none" }}
                            />
                            <span>{isUploadingProductPhoto ? "Uploading..." : productForm.image_url ? "Change Photo" : "📷 Upload Photo"}</span>
                          </label>
                        </div>

                        {showProductUrlInput && (
                          <input
                            type="text"
                            value={productForm.image_url}
                            onChange={(e) => setProductForm({ ...productForm, image_url: e.target.value })}
                            placeholder="https://... (Paste image URL)"
                            style={{
                              width: "100%",
                              padding: "8px 12px",
                              borderRadius: "8px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#261B13",
                              marginBottom: "8px",
                            }}
                          />
                        )}

                        {productPhotoUploadNotice && (
                          <div style={{ fontSize: "11px", color: "#1E5E3A", marginTop: "4px", fontWeight: 600 }}>
                            {productPhotoUploadNotice}
                          </div>
                        )}

                        {productForm.image_url ? (
                          <div
                            draggable
                            onDragStart={(e) => {
                              setDraggingGallerySource("main");
                              e.dataTransfer.effectAllowed = "move";
                              e.dataTransfer.setData("text/plain", "main");
                            }}
                            onDragOver={(e) => {
                              if (typeof draggingGallerySource === "number") {
                                e.preventDefault();
                                e.dataTransfer.dropEffect = "move";
                                if (dragOverGalleryTarget !== "main") setDragOverGalleryTarget("main");
                              }
                            }}
                            onDragLeave={() => {
                              if (dragOverGalleryTarget === "main") setDragOverGalleryTarget(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleDropProductImage("main");
                            }}
                            onDragEnd={() => {
                              setDraggingGallerySource(null);
                              setDragOverGalleryTarget(null);
                            }}
                            style={{
                              marginTop: "6px",
                              display: "flex",
                              alignItems: "center",
                              gap: "12px",
                              padding: "8px",
                              backgroundColor: dragOverGalleryTarget === "main" ? "#F7EFE4" : "#FFFFFF",
                              borderRadius: "8px",
                              border: dragOverGalleryTarget === "main" ? "2px dashed #866951" : "1px solid #E8DED3",
                              opacity: draggingGallerySource === "main" ? 0.5 : 1,
                              cursor: "grab",
                              transition: "border 0.15s ease, background-color 0.15s ease",
                            }}
                          >
                            <div
                              style={{
                                width: "52px",
                                height: "66px",
                                borderRadius: "6px",
                                overflow: "hidden",
                                border: "1px solid #CFBEAD",
                                position: "relative",
                                backgroundColor: "#F2EBE3",
                                flexShrink: 0,
                              }}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={productForm.image_url}
                                alt="Preview"
                                style={{ width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }}
                              />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: "12px", fontWeight: 600, color: "#0F7A50" }}>✓ Main cover photo ready</div>
                              <div style={{ fontSize: "11px", color: "#866951", marginTop: "2px" }}>
                                {dragOverGalleryTarget === "main"
                                  ? "Drop here to set as Main Cover photo"
                                  : "Drag an extra photo here to swap as Main Cover."}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div
                            onDragOver={(e) => {
                              if (typeof draggingGallerySource === "number") {
                                e.preventDefault();
                                e.dataTransfer.dropEffect = "move";
                                if (dragOverGalleryTarget !== "main") setDragOverGalleryTarget("main");
                              }
                            }}
                            onDragLeave={() => {
                              if (dragOverGalleryTarget === "main") setDragOverGalleryTarget(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleDropProductImage("main");
                            }}
                            style={{
                              padding: "14px",
                              borderRadius: "8px",
                              border: dragOverGalleryTarget === "main" ? "2px dashed #866951" : "1px dashed #CFBEAD",
                              backgroundColor: dragOverGalleryTarget === "main" ? "#F7EFE4" : "#FFFFFF",
                              textAlign: "center",
                              fontSize: "12px",
                              color: "#866951",
                            }}
                          >
                            Upload a main cover photo (JPG, PNG, or WebP)
                          </div>
                        )}
                      </div>

                      {/* Additional Gallery Photos Section */}
                      <div style={{ padding: "14px", backgroundColor: "#F7F3EE", borderRadius: "10px", border: "1px dashed #CFBEAD" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                          <div>
                            <label style={{ fontSize: "12px", fontWeight: 600, color: "#866951", display: "block" }}>
                              Extra Product Photos ({productForm.gallery_images?.length || 0})
                            </label>
                            <span style={{ fontSize: "10.5px", color: "#866951" }}>
                              Drag photos to reorder · Drop on Main Cover or click ★ to swap
                            </span>
                          </div>
                          <label
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "5px 10px",
                              borderRadius: "6px",
                              backgroundColor: isUploadingGallery ? "#CFBEAD" : "#866951",
                              color: "#FAF7F2",
                              fontSize: "11.5px",
                              fontWeight: 600,
                              cursor: isUploadingGallery ? "not-allowed" : "pointer",
                              userSelect: "none",
                              transition: "background-color 0.2s ease",
                            }}
                          >
                            <input
                              type="file"
                              multiple
                              accept="image/jpeg,image/png,image/webp,image/jpg,image/avif,image/heic,image/heif"
                              disabled={isUploadingGallery}
                              onChange={handleUploadGalleryPhotos}
                              style={{ display: "none" }}
                            />
                            <span>{isUploadingGallery ? "Uploading..." : "📷 + Add Photos"}</span>
                          </label>
                        </div>

                        {galleryUploadNotice && (
                          <div style={{ fontSize: "11px", color: "#1E5E3A", marginBottom: "8px", fontWeight: 600 }}>
                            {galleryUploadNotice}
                          </div>
                        )}

                        {productForm.gallery_images && productForm.gallery_images.length > 0 ? (
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(70px, 1fr))", gap: "8px", marginTop: "8px" }}>
                            {productForm.gallery_images.map((imgUrl, idx) => {
                              const isDragging = draggingGallerySource === idx;
                              const isDragOver = dragOverGalleryTarget === idx && draggingGallerySource !== idx;
                              return (
                                <div
                                  key={`${imgUrl}-${idx}`}
                                  draggable
                                  onDragStart={(e) => {
                                    setDraggingGallerySource(idx);
                                    e.dataTransfer.effectAllowed = "move";
                                    e.dataTransfer.setData("text/plain", String(idx));
                                  }}
                                  onDragOver={(e) => {
                                    if (draggingGallerySource !== null && draggingGallerySource !== idx) {
                                      e.preventDefault();
                                      e.dataTransfer.dropEffect = "move";
                                      if (dragOverGalleryTarget !== idx) setDragOverGalleryTarget(idx);
                                    }
                                  }}
                                  onDragLeave={() => {
                                    if (dragOverGalleryTarget === idx) setDragOverGalleryTarget(null);
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    handleDropProductImage(idx);
                                  }}
                                  onDragEnd={() => {
                                    setDraggingGallerySource(null);
                                    setDragOverGalleryTarget(null);
                                  }}
                                  title="Drag to reorder or drop on Main Cover"
                                  style={{
                                    position: "relative",
                                    width: "100%",
                                    paddingTop: "125%",
                                    borderRadius: "6px",
                                    overflow: "hidden",
                                    border: isDragOver ? "2px dashed #866951" : "1px solid #CFBEAD",
                                    backgroundColor: "#EDE4D8",
                                    opacity: isDragging ? 0.45 : 1,
                                    transform: isDragOver ? "scale(1.04)" : "none",
                                    cursor: "grab",
                                    transition: "transform 0.15s ease, opacity 0.15s ease, border 0.15s ease",
                                  }}
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={imgUrl}
                                    alt={`Gallery ${idx + 1}`}
                                    style={{
                                      position: "absolute",
                                      top: 0,
                                      left: 0,
                                      width: "100%",
                                      height: "100%",
                                      objectFit: "cover",
                                      pointerEvents: "none",
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handlePromoteGalleryToMain(idx);
                                    }}
                                    title="Set as Main Cover photo"
                                    style={{
                                      position: "absolute",
                                      top: "3px",
                                      left: "3px",
                                      backgroundColor: "rgba(38, 27, 19, 0.75)",
                                      color: "#ECC880",
                                      border: "none",
                                      borderRadius: "50%",
                                      width: "18px",
                                      height: "18px",
                                      fontSize: "10px",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      cursor: "pointer",
                                    }}
                                  >
                                    ★
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRemoveGalleryImage(idx);
                                    }}
                                    title="Remove image"
                                    style={{
                                      position: "absolute",
                                      top: "3px",
                                      right: "3px",
                                      backgroundColor: "rgba(38, 27, 19, 0.75)",
                                      color: "#FFFFFF",
                                      border: "none",
                                      borderRadius: "50%",
                                      width: "18px",
                                      height: "18px",
                                      fontSize: "10px",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      cursor: "pointer",
                                    }}
                                  >
                                    ✕
                                  </button>
                                  <span
                                    style={{
                                      position: "absolute",
                                      bottom: "2px",
                                      left: "3px",
                                      fontSize: "9px",
                                      color: "#FFFFFF",
                                      backgroundColor: "rgba(0,0,0,0.5)",
                                      padding: "1px 4px",
                                      borderRadius: "3px",
                                    }}
                                  >
                                    #{idx + 1}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div style={{ fontSize: "11px", color: "#866951", fontStyle: "italic", textAlign: "center", padding: "8px 0" }}>
                            No extra photos added yet. Click &quot;+ Add Photos&quot; to upload more views.
                          </div>
                        )}
                      </div>
                    </div>

                    {(() => {
                      const activeCat = productForm.categories[0] || productForm.category;
                      const isPerfumeCat = activeCat === "Perfumes";
                      const isJewelryCat = activeCat === "Jewelry";
                      const isMensCat = activeCat === "Men's Wear";

                      const standardRows: Array<{
                        key: string;
                        label: string;
                        placeholder: string;
                        value: string;
                        onChange: (val: string) => void;
                      }> = isPerfumeCat
                        ? [
                            {
                              key: "fragrance_family",
                              label: "Fragrance Family",
                              placeholder: "e.g. Amber · Saffron · Oud",
                              value: productForm.extra_specs.fragrance_family,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, fragrance_family: val } })),
                            },
                            {
                              key: "concentration",
                              label: "Concentration",
                              placeholder: "e.g. Eau de Parfum (20%)",
                              value: productForm.extra_specs.concentration,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, concentration: val } })),
                            },
                            {
                              key: "top_notes",
                              label: "Top Notes",
                              placeholder: "e.g. Saffron, Bergamot",
                              value: productForm.extra_specs.top_notes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, top_notes: val } })),
                            },
                            {
                              key: "heart_notes",
                              label: "Heart Notes",
                              placeholder: "e.g. Kannauj Rose, Jasmine",
                              value: productForm.extra_specs.heart_notes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, heart_notes: val } })),
                            },
                            {
                              key: "base_notes",
                              label: "Base Notes",
                              placeholder: "e.g. Mysore Sandalwood, Musk",
                              value: productForm.extra_specs.base_notes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, base_notes: val } })),
                            },
                            {
                              key: "longevity",
                              label: "Longevity",
                              placeholder: "e.g. 8–12 Hours on Skin",
                              value: productForm.extra_specs.longevity,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, longevity: val } })),
                            },
                            {
                              key: "occasion",
                              label: "Occasion",
                              placeholder: "e.g. Evening, Festive, Wedding",
                              value: productForm.extra_specs.occasion,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, occasion: val } })),
                            },
                            {
                              key: "set_includes",
                              label: "Box Includes",
                              placeholder: "e.g. 1 Glass Flacon in Keepsake Box",
                              value: productForm.extra_specs.set_includes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, set_includes: val } })),
                            },
                            {
                              key: "product_length",
                              label: "Shelf Life / Volume",
                              placeholder: "e.g. 50 ml · 36 Months",
                              value: productForm.extra_specs.product_length,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, product_length: val } })),
                            },
                            {
                              key: "care_instructions",
                              label: "Storage & Care",
                              placeholder: "e.g. Store cool & dry away from sun",
                              value: productForm.extra_specs.care_instructions,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, care_instructions: val } })),
                            },
                          ]
                        : isJewelryCat
                        ? [
                            {
                              key: "base_metal",
                              label: "Base Metal",
                              placeholder: "e.g. Lead-Free Brass Alloy",
                              value: productForm.extra_specs.base_metal,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, base_metal: val } })),
                            },
                            {
                              key: "plating",
                              label: "Plating / Finish",
                              placeholder: "e.g. 22k Antique Gold",
                              value: productForm.extra_specs.plating,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, plating: val } })),
                            },
                            {
                              key: "stone_type",
                              label: "Stone / Craft",
                              placeholder: "e.g. Uncut Polki & Pearls",
                              value: productForm.extra_specs.stone_type,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, stone_type: val } })),
                            },
                            {
                              key: "closure_type",
                              label: "Closure / Fit",
                              placeholder: "e.g. Adjustable Dori / Push-Back",
                              value: productForm.extra_specs.closure_type,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, closure_type: val } })),
                            },
                            {
                              key: "occasion",
                              label: "Occasion",
                              placeholder: "e.g. Bridal, Festive, Reception",
                              value: productForm.extra_specs.occasion,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, occasion: val } })),
                            },
                            {
                              key: "set_includes",
                              label: "Set Includes",
                              placeholder: "e.g. 1 Choker + 1 Pair Jhumkas",
                              value: productForm.extra_specs.set_includes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, set_includes: val } })),
                            },
                            {
                              key: "product_length",
                              label: "Dimensions",
                              placeholder: "e.g. Necklace 18 in · Adjustable",
                              value: productForm.extra_specs.product_length,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, product_length: val } })),
                            },
                            {
                              key: "care_instructions",
                              label: "Care Instructions",
                              placeholder: "e.g. Wipe with dry cloth; keep in velvet box",
                              value: productForm.extra_specs.care_instructions,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, care_instructions: val } })),
                            },
                          ]
                        : [
                            {
                              key: "fabric",
                              label: "Fabric",
                              placeholder: isMensCat ? "e.g. Pure Indian Raw Silk & Linen" : "e.g. Pure Mulberry Katan Silk",
                              value: productForm.fabric,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, fabric: val })),
                            },
                            {
                              key: "weave",
                              label: "Work / Embroidery",
                              placeholder: isMensCat ? "e.g. Mandarin Collar & Pintuck Placket" : "e.g. Real Gold Zari Kadhwa Weave",
                              value: productForm.weave,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, weave: val })),
                            },
                            {
                              key: "pattern",
                              label: "Pattern",
                              placeholder: "e.g. Floral Boota / Solid / Block Print",
                              value: productForm.extra_specs.pattern,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, pattern: val } })),
                            },
                            {
                              key: "fit",
                              label: "Fit",
                              placeholder: "e.g. Regular Fit / Flared / Relaxed",
                              value: productForm.extra_specs.fit,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, fit: val } })),
                            },
                            {
                              key: "occasion",
                              label: "Occasion",
                              placeholder: "e.g. Festive, Wedding, Casual",
                              value: productForm.extra_specs.occasion,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, occasion: val } })),
                            },
                            {
                              key: "set_includes",
                              label: "Set Includes",
                              placeholder: "e.g. 1 Saree + 0.8m Unstitched Blouse Piece",
                              value: productForm.extra_specs.set_includes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, set_includes: val } })),
                            },
                            {
                              key: "product_length",
                              label: "Product Length",
                              placeholder: "e.g. Top 28 in / Saree 5.5m",
                              value: productForm.extra_specs.product_length,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, product_length: val } })),
                            },
                            {
                              key: "care_instructions",
                              label: "Care Instructions",
                              placeholder: "e.g. Dry clean only / Gentle cold wash",
                              value: productForm.extra_specs.care_instructions,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, care_instructions: val } })),
                            },
                          ];

                      const handleSplitLegacyText = () => {
                        const parsed = parseDescriptionToDetailRows(legacyDescriptionDraft);
                        if (parsed.length === 0) {
                          showToast("Paste some description text or Key: Value lines first.", "error");
                          return;
                        }
                        setProductForm((prev) => {
                          let nextFabric = prev.fabric;
                          let nextWeave = prev.weave;
                          const nextSpecs = { ...prev.extra_specs };
                          const extraCustom = [...prev.extra_specs.custom_details];
                          const existingLabels = new Set(extraCustom.map((r) => r.label.trim().toLowerCase()));

                          for (const row of parsed) {
                            const key = row.label.trim().toLowerCase();
                            if (!isPerfumeCat && !isJewelryCat && key === "fabric" && !nextFabric.trim()) {
                              nextFabric = row.value;
                            } else if (!isPerfumeCat && !isJewelryCat && (key === "work / embroidery" || key === "work" || key === "weave") && !nextWeave.trim()) {
                              nextWeave = row.value;
                            } else if (key === "pattern" && !nextSpecs.pattern.trim()) {
                              nextSpecs.pattern = row.value;
                            } else if (key === "fit" && !nextSpecs.fit.trim()) {
                              nextSpecs.fit = row.value;
                            } else if (key === "occasion" && !nextSpecs.occasion.trim()) {
                              nextSpecs.occasion = row.value;
                            } else if ((key === "set includes" || key === "box includes") && !nextSpecs.set_includes.trim()) {
                              nextSpecs.set_includes = row.value;
                            } else if ((key === "product length" || key === "dimensions" || key === "shelf life / volume") && !nextSpecs.product_length.trim()) {
                              nextSpecs.product_length = row.value;
                            } else if ((key === "care instructions" || key === "storage & care") && !nextSpecs.care_instructions.trim()) {
                              nextSpecs.care_instructions = row.value;
                            } else if (!existingLabels.has(key)) {
                              existingLabels.add(key);
                              extraCustom.push({ label: row.label, value: row.value });
                            }
                          }
                          nextSpecs.custom_details = extraCustom;
                          return {
                            ...prev,
                            fabric: nextFabric,
                            weave: nextWeave,
                            extra_specs: nextSpecs,
                          };
                        });
                        setLegacyDescriptionDraft("");
                        setShowDescriptionImport(false);
                        showToast(`Added ${parsed.length} row(s) into the Product Details Table.`);
                      };

                      const filledCount =
                        standardRows.filter((r) => r.value.trim().length > 0).length +
                        productForm.extra_specs.custom_details.filter((r) => r.label.trim() && r.value.trim()).length;

                      return (
                        <div style={{ padding: "14px", borderRadius: "10px", border: "1px solid #DFD2C4", backgroundColor: "#FAF7F2" }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                            <div>
                              <span style={{ display: "block", fontSize: "12.5px", fontWeight: 700, color: "#261B13" }}>
                                Product Details Table ({filledCount} filled)
                              </span>
                              <span style={{ fontSize: "11px", color: "#6E5B4E" }}>
                                Displayed in table form under the Product Details tab on the storefront. Blank rows are hidden.
                              </span>
                            </div>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                onClick={() => setShowDescriptionImport((prev) => !prev)}
                                style={{
                                  padding: "5px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid #CFBEAD",
                                  backgroundColor: "#FFFFFF",
                                  color: "#543E2E",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                {showDescriptionImport ? "Close Text Splitter" : "Paste Text to Split"}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setProductForm((prev) => ({
                                    ...prev,
                                    extra_specs: {
                                      ...prev.extra_specs,
                                      custom_details: [...prev.extra_specs.custom_details, { label: "", value: "" }],
                                    },
                                  }))
                                }
                                style={{
                                  padding: "5px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid #C5A059",
                                  backgroundColor: "#261B13",
                                  color: "#FAF7F2",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                + Add Custom Row
                              </button>
                            </div>
                          </div>

                          {showDescriptionImport && (
                            <div style={{ padding: "10px", borderRadius: "8px", border: "1px dashed #C5A059", backgroundColor: "#FFFFFF", marginBottom: "10px" }}>
                              <textarea
                                rows={3}
                                value={legacyDescriptionDraft}
                                onChange={(e) => setLegacyDescriptionDraft(e.target.value)}
                                placeholder={"Paste lines like:\nFabric: Pure Mulberry Silk\nSleeve: 3/4th Bell Sleeve\nOr multi-sentence text to split into table rows..."}
                                style={{
                                  width: "100%",
                                  padding: "8px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid #CFBEAD",
                                  backgroundColor: "#FCFAF7",
                                  fontSize: "12px",
                                  color: "#261B13",
                                  marginBottom: "8px",
                                  resize: "vertical",
                                }}
                              />
                              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                                <button
                                  type="button"
                                  onClick={handleSplitLegacyText}
                                  style={{
                                    padding: "5px 12px",
                                    borderRadius: "6px",
                                    border: "none",
                                    backgroundColor: "#261B13",
                                    color: "#FAF7F2",
                                    fontSize: "11.5px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                >
                                  Break into Table Rows
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="product-detail-table-wrap">
                            <table className="product-detail-table">
                              <thead>
                                <tr>
                                  <th style={{ width: "36%", backgroundColor: "#EFE6DC", color: "#261B13", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                    Detail Label
                                  </th>
                                  <th style={{ backgroundColor: "#EFE6DC", color: "#261B13", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                    Value (Shown in Storefront Table)
                                  </th>
                                  <th style={{ width: "44px", backgroundColor: "#EFE6DC" }} aria-label="Actions" />
                                </tr>
                              </thead>
                              <tbody>
                                {standardRows.map((row) => (
                                  <tr key={row.key}>
                                    <th scope="row" style={{ verticalAlign: "middle" }}>
                                      {row.label}
                                    </th>
                                    <td style={{ padding: "6px 8px" }}>
                                      <input
                                        type="text"
                                        value={row.value}
                                        onChange={(e) => row.onChange(e.target.value)}
                                        placeholder={row.placeholder}
                                        aria-label={row.label}
                                        style={{
                                          width: "100%",
                                          padding: "7px 10px",
                                          borderRadius: "6px",
                                          border: "1px solid #CFBEAD",
                                          backgroundColor: "#FFFFFF",
                                          fontSize: "12.5px",
                                          color: "#261B13",
                                        }}
                                      />
                                    </td>
                                    <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                                      {row.value.trim() ? (
                                        <button
                                          type="button"
                                          aria-label={`Clear ${row.label}`}
                                          onClick={() => row.onChange("")}
                                          style={{
                                            width: "26px",
                                            height: "26px",
                                            borderRadius: "6px",
                                            border: "1px solid #E8DED3",
                                            backgroundColor: "#FAF7F2",
                                            color: "#866951",
                                            fontSize: "11px",
                                            cursor: "pointer",
                                          }}
                                        >
                                          ✕
                                        </button>
                                      ) : null}
                                    </td>
                                  </tr>
                                ))}

                                {productForm.extra_specs.custom_details.map((row, rowIdx) => (
                                  <tr key={`custom-${rowIdx}`}>
                                    <th scope="row" style={{ padding: "6px 8px", verticalAlign: "middle" }}>
                                      <input
                                        type="text"
                                        value={row.label}
                                        onChange={(e) => {
                                          const next = [...productForm.extra_specs.custom_details];
                                          next[rowIdx] = { ...next[rowIdx], label: e.target.value };
                                          setProductForm({
                                            ...productForm,
                                            extra_specs: { ...productForm.extra_specs, custom_details: next },
                                          });
                                        }}
                                        placeholder="Custom Label (e.g. Sleeve)"
                                        aria-label={`Custom row ${rowIdx + 1} label`}
                                        style={{
                                          width: "100%",
                                          padding: "6px 8px",
                                          borderRadius: "6px",
                                          border: "1px solid #CFBEAD",
                                          backgroundColor: "#FFFFFF",
                                          fontSize: "12px",
                                          fontWeight: 600,
                                          color: "#261B13",
                                        }}
                                      />
                                    </th>
                                    <td style={{ padding: "6px 8px", verticalAlign: "middle" }}>
                                      <input
                                        type="text"
                                        value={row.value}
                                        onChange={(e) => {
                                          const next = [...productForm.extra_specs.custom_details];
                                          next[rowIdx] = { ...next[rowIdx], value: e.target.value };
                                          setProductForm({
                                            ...productForm,
                                            extra_specs: { ...productForm.extra_specs, custom_details: next },
                                          });
                                        }}
                                        placeholder="Detail Value (e.g. 3/4th Bell Sleeve)"
                                        aria-label={`Custom row ${rowIdx + 1} value`}
                                        style={{
                                          width: "100%",
                                          padding: "6px 8px",
                                          borderRadius: "6px",
                                          border: "1px solid #CFBEAD",
                                          backgroundColor: "#FFFFFF",
                                          fontSize: "12.5px",
                                          color: "#261B13",
                                        }}
                                      />
                                    </td>
                                    <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                                      <button
                                        type="button"
                                        aria-label="Remove detail row"
                                        onClick={() => {
                                          const next = productForm.extra_specs.custom_details.filter((_, idx) => idx !== rowIdx);
                                          setProductForm({
                                            ...productForm,
                                            extra_specs: { ...productForm.extra_specs, custom_details: next },
                                          });
                                        }}
                                        style={{
                                          width: "26px",
                                          height: "26px",
                                          borderRadius: "6px",
                                          border: "1px solid #FCA5A5",
                                          backgroundColor: "#FFF5F5",
                                          color: "#DC2626",
                                          fontSize: "11px",
                                          cursor: "pointer",
                                        }}
                                      >
                                        ✕
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}

                {/* STEP 2: PRICE, OFFERS & SIZES */}
                {productModalStep === "pricing" && (
                  <>
                    <div style={{ padding: "14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
                      <span style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", marginBottom: "10px", letterSpacing: "0.06em" }}>
                        Pricing, Discount &amp; Stock
                      </span>
                      <div className="admin-form-grid-4">
                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                            Sale Price (₹) *
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={productForm.price}
                            onChange={(e) => {
                              const p = e.target.value;
                              const numP = Number(p);
                              const numM = Number(productForm.mrp);
                              let disc = productForm.discount_percent;
                              if (numM > numP && numP > 0) {
                                disc = String(Math.round(((numM - numP) / numM) * 100));
                              } else if (numM > 0 && numP >= numM) {
                                disc = "0";
                              }
                              setProductForm({ ...productForm, price: p, discount_percent: disc });
                            }}
                            placeholder="e.g. 2499"
                            style={{
                              width: "100%",
                              padding: "9px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13.5px",
                              fontWeight: 700,
                              color: "#261B13",
                            }}
                          />
                        </div>

                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Regular Price / MRP (₹)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={productForm.mrp}
                            onChange={(e) => {
                              const m = e.target.value;
                              const numM = Number(m);
                              const numP = Number(productForm.price);
                              let disc = productForm.discount_percent;
                              if (numM > numP && numP > 0) {
                                disc = String(Math.round(((numM - numP) / numM) * 100));
                              }
                              setProductForm({ ...productForm, mrp: m, discount_percent: disc });
                            }}
                            placeholder="Optional (e.g. 3199)"
                            style={{
                              width: "100%",
                              padding: "9px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#866951",
                            }}
                          />
                        </div>

                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Discount (%)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={productForm.discount_percent}
                            onChange={(e) => {
                              const d = e.target.value;
                              const numD = Math.min(100, Math.max(0, Number(d) || 0));
                              const numM = Number(productForm.mrp);
                              const nextPrice = numM > 0 ? String(Math.round(numM * (1 - numD / 100))) : productForm.price;
                              setProductForm({ ...productForm, discount_percent: d, price: nextPrice });
                            }}
                            placeholder="0"
                            style={{
                              width: "100%",
                              padding: "9px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#261B13",
                            }}
                          />
                        </div>

                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            {productForm.color_variants.length > 0 || productForm.available_sizes.length > 1
                              ? "Total Stock (Auto)"
                              : "Stock Quantity"}
                          </label>
                          <input
                            type="number"
                            min="0"
                            readOnly={productForm.color_variants.length > 0 || productForm.available_sizes.length > 1}
                            value={productForm.stock_count}
                            onChange={(e) => {
                              const val = e.target.value;
                              const numVal = Math.max(0, Number(val) || 0);
                              setProductForm((prev) => ({
                                ...prev,
                                stock_count: val,
                                ...(prev.available_sizes.length === 1
                                  ? { size_inventory: { [prev.available_sizes[0]]: numVal } }
                                  : {}),
                              }));
                            }}
                            placeholder="10"
                            style={{
                              width: "100%",
                              padding: "9px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor:
                                productForm.color_variants.length > 0 || productForm.available_sizes.length > 1
                                  ? "#F2EBE3"
                                  : "#FFFFFF",
                              fontSize: "13px",
                              fontWeight: 600,
                              color: "#261B13",
                            }}
                          />
                        </div>
                      </div>
                      <div style={{ marginTop: "10px", maxWidth: "240px" }}>
                        <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                          Total Bought Count (Social Proof)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={productForm.sales_count}
                          onChange={(e) => setProductForm({ ...productForm, sales_count: e.target.value })}
                          placeholder="0"
                          style={{
                            width: "100%",
                            padding: "8px 10px",
                            borderRadius: "6px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FFFFFF",
                            fontSize: "13px",
                            fontWeight: 600,
                            color: "#261B13",
                          }}
                        />
                      </div>
                    </div>

                    <div className="admin-form-grid-2">
                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                          Offer Badge
                        </label>
                        <select
                          value={productForm.promo_tag}
                          onChange={(e) => setProductForm({ ...productForm, promo_tag: e.target.value })}
                          style={{
                            width: "100%",
                            padding: "10px 14px",
                            borderRadius: "8px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FCFAF7",
                            fontSize: "13.5px",
                            color: "#261B13",
                          }}
                        >
                          <option value="">None (Standard Catalog)</option>
                          <option value="Best Seller">⭐ Best Seller</option>
                          <option value="Special Promo">🏷️ Special Promo</option>
                          <option value="Festive Offer">✨ Festive Offer</option>
                          <option value="Sale">🔥 Sale</option>
                          <option value="Under ₹1,299">💎 Under ₹1,299</option>
                          <option value="Flash Deal">⚡ Flash Deal</option>
                          <option value="Limited Deal">⏳ Limited Deal</option>
                        </select>
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                          Occasion Tags
                        </label>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", padding: "8px", borderRadius: "8px", border: "1px solid #E8DED3", backgroundColor: "#FCFAF7" }}>
                          {OCCASIONS_LIST.map((occ) => {
                            const active = productForm.occasion_tags.some(
                              (t) => t.toLowerCase() === occ.title.toLowerCase()
                            );
                            return (
                              <button
                                key={occ.id}
                                type="button"
                                onClick={() => {
                                  setProductForm((prev) => {
                                    const exists = prev.occasion_tags.some(
                                      (t) => t.toLowerCase() === occ.title.toLowerCase()
                                    );
                                    return {
                                      ...prev,
                                      occasion_tags: exists
                                        ? prev.occasion_tags.filter((t) => t.toLowerCase() !== occ.title.toLowerCase())
                                        : [...prev.occasion_tags, occ.title],
                                    };
                                  });
                                }}
                                style={{
                                  padding: "4px 9px",
                                  borderRadius: "999px",
                                  border: active ? "1px solid #866951" : "1px solid #CFBEAD",
                                  backgroundColor: active ? "#866951" : "#FFFFFF",
                                  color: active ? "#FAF7F2" : "#5A4535",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                {active ? "✓ " : ""}{occ.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {productForm.color_variants.length > 0 && (
                      <div
                        style={{
                          padding: "12px 14px",
                          borderRadius: "10px",
                          backgroundColor: "#FFFBEB",
                          border: "1px solid #FDE68A",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: "10px",
                          fontSize: "12.5px",
                          color: "#92400E",
                        }}
                      >
                        <span>
                          Total stock (<strong>{productForm.stock_count || 0} pcs</strong>) is automatically summed from your <strong>{productForm.color_variants.length}</strong> colour {productForm.color_variants.length === 1 ? "variant" : "variants"} — each colour can have its own sizes, stock &amp; SKUs.
                        </span>
                        <button
                          type="button"
                          onClick={() => setProductModalStep("variants")}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid #D97706",
                            backgroundColor: "#FFFFFF",
                            color: "#92400E",
                            fontSize: "11.5px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          Edit Colour Sizes &amp; SKUs →
                        </button>
                      </div>
                    )}

                    <VariantBuilderSection
                      section="sizes"
                      productName={productForm.name}
                      primaryCategory={productForm.categories[0] || productForm.category}
                      styleSequence={nextStyleSequence}
                      mainImageUrl={productForm.image_url}
                      baseGalleryImages={productForm.gallery_images}
                      availableSizes={productForm.available_sizes}
                      sizeInventory={productForm.size_inventory}
                      colorVariants={productForm.color_variants}
                      uploadingColorVariantIdx={uploadingColorVariantIdx}
                      setUploadingColorVariantIdx={setUploadingColorVariantIdx}
                      onChange={(patch) => setProductForm((prev) => ({ ...prev, ...patch }))}
                      showToast={showToast}
                      getUploadAuthHeaders={getUploadAuthHeaders}
                      onAuthExpired={handleSessionExpired}
                    />

                    <SizeChartEditorSection
                      primaryCategory={productForm.categories[0] || productForm.category}
                      availableSizes={productForm.available_sizes}
                      sizeChart={productForm.size_chart}
                      onChange={(nextChart) => setProductForm((prev) => ({ ...prev, size_chart: nextChart }))}
                    />
                  </>
                )}

                {/* STEP 3: COLOURS & VARIANTS */}
                {productModalStep === "variants" && (
                  <VariantBuilderSection
                    section="variants"
                    productName={productForm.name}
                    primaryCategory={productForm.categories[0] || productForm.category}
                    styleSequence={nextStyleSequence}
                    mainImageUrl={productForm.image_url}
                    baseGalleryImages={productForm.gallery_images}
                    availableSizes={productForm.available_sizes}
                    sizeInventory={productForm.size_inventory}
                    colorVariants={productForm.color_variants}
                    uploadingColorVariantIdx={uploadingColorVariantIdx}
                    setUploadingColorVariantIdx={setUploadingColorVariantIdx}
                    onChange={(patch) => setProductForm((prev) => ({ ...prev, ...patch }))}
                    showToast={showToast}
                    getUploadAuthHeaders={getUploadAuthHeaders}
                    onAuthExpired={handleSessionExpired}
                  />
                )}

                {/* STEP 4: FABRIC, ORIGIN & TAX DETAILS */}
                {productModalStep === "details" && (() => {
                  const activeCat = productForm.categories[0] || productForm.category;
                  const isPerfumeCat = activeCat === "Perfumes";
                  const isJewelryCat = activeCat === "Jewelry";
                  const isMensCat = activeCat === "Men's Wear";
                  const sectionHeading = isPerfumeCat
                    ? "Origin, Courier Rules & Tax Details"
                    : isJewelryCat
                    ? "Origin, Hygiene Rules & Tax Details"
                    : "Origin & Tax Details (Optional)";
                  const filteredHsnPresets = HSN_CODE_PRESETS.filter((h) =>
                    isPerfumeCat
                      ? h.code === "3303"
                      : isJewelryCat
                      ? h.code === "7113" || h.code === "7117"
                      : isMensCat
                      ? h.code === "6205" || h.code === "5208" || h.code === "6211"
                      : !["3303", "7113", "7117"].includes(h.code)
                  );
                  return (
                    <div style={{ padding: "16px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "14px" }}>
                        <span style={{ fontSize: "13px", fontWeight: 700, color: "#261B13" }}>
                          {sectionHeading}
                        </span>
                        <span style={{ fontSize: "11.5px", fontWeight: 600, color: "#866951" }}>
                          {productForm.hsn_code ? `HSN ${productForm.hsn_code}` : "HSN Auto"} · {productForm.gst_rate === "0" ? "No GST" : `${productForm.gst_rate || 5}% GST`}
                        </span>
                      </div>

                      <div style={{ marginBottom: "12px" }}>
                        <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          {isPerfumeCat ? "Distillery / Origin" : isJewelryCat ? "Karigar Studio / Origin" : "Made In / Origin"}
                        </label>
                        <input
                          type="text"
                          value={productForm.cluster_origin}
                          onChange={(e) => setProductForm({ ...productForm, cluster_origin: e.target.value })}
                          placeholder={
                            isPerfumeCat
                              ? "e.g. Kannauj Botanical Distillery & Fragrance Atelier"
                              : isJewelryCat
                              ? "e.g. Jaipur Kundan & Heritage Karigar Guild"
                              : isMensCat
                              ? "e.g. Gujarat Raw Silk Studio, India"
                              : "e.g. Artisan Zari Guild & Varanasi Weaving Cluster"
                          }
                          style={{
                            width: "100%",
                            padding: "8px 10px",
                            borderRadius: "6px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FFFFFF",
                            fontSize: "13px",
                            color: "#261B13",
                          }}
                        />
                      </div>

                      {isPerfumeCat && (
                        <div style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid #DFD2C4", backgroundColor: "#FFFFFF", marginBottom: "12px" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: 600, color: "#261B13", cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={productForm.extra_specs.surface_only}
                              onChange={(e) => setProductForm({ ...productForm, extra_specs: { ...productForm.extra_specs, surface_only: e.target.checked } })}
                            />
                            <span>Surface-Only Courier (Alcohol / Liquid EDP)</span>
                          </label>
                        </div>
                      )}

                      {isJewelryCat && (
                        <div style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid #DFD2C4", backgroundColor: "#FFFFFF", marginBottom: "12px" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: 600, color: "#261B13", cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={productForm.extra_specs.pierced_hygiene}
                              onChange={(e) => setProductForm({ ...productForm, extra_specs: { ...productForm.extra_specs, pierced_hygiene: e.target.checked } })}
                            />
                            <span>Pierced Earring / Ear Ornament (Non-exchangeable once hygiene seal is broken)</span>
                          </label>
                        </div>
                      )}

                      <div style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid #DFD2C4", backgroundColor: "#FFFFFF", marginBottom: "12px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                        <span style={{ fontSize: "12px", color: "#543E2E" }}>
                          Product Details Table rows are configured in <strong>Step 1 (Basics &amp; Photos)</strong>.
                        </span>
                        <button
                          type="button"
                          onClick={() => setProductModalStep("basics")}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid #C5A059",
                            backgroundColor: "#FAF7F2",
                            color: "#261B13",
                            fontSize: "11.5px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Edit Detail Table →
                        </button>
                      </div>

                      <div className="admin-form-grid-3">
                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Product Code (SKU)
                          </label>
                          <input
                            type="text"
                            value={productForm.sku}
                            onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                            placeholder={
                              isPerfumeCat
                                ? `Auto (e.g. AVS-PRF-EDP-50ML-${String(nextStyleSequence).padStart(4, "0")})`
                                : isJewelryCat
                                ? `Auto (e.g. AVS-JWL-GLD-FS-${String(nextStyleSequence).padStart(4, "0")})`
                                : isMensCat
                                ? `Auto (e.g. AVS-MEN-IVR-40-${String(nextStyleSequence).padStart(4, "0")})`
                                : `Auto (e.g. AVS-DRS-WHT-M-${String(nextStyleSequence).padStart(4, "0")})`
                            }
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#261B13",
                              fontFamily: "monospace",
                            }}
                          />
                        </div>
                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Tax Code (HSN)
                          </label>
                          <input
                            type="text"
                            list="avsaraa-hsn-presets"
                            value={productForm.hsn_code}
                            onChange={(e) => setProductForm({ ...productForm, hsn_code: e.target.value })}
                            placeholder={isPerfumeCat ? "e.g. 3303" : isJewelryCat ? "e.g. 7113, 7117" : "e.g. 5007, 5208, 6204"}
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#261B13",
                              fontFamily: "monospace",
                            }}
                          />
                          <datalist id="avsaraa-hsn-presets">
                            {filteredHsnPresets.map((h) => (
                              <option key={h.code} value={h.code}>
                                {h.label}
                              </option>
                            ))}
                          </datalist>
                        </div>
                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Tax Rate (GST %)
                          </label>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "6px" }}>
                            {GST_RATE_OPTIONS.map((rate) => {
                              const isSelected = Number(productForm.gst_rate) === rate;
                              return (
                                <button
                                  key={rate}
                                  type="button"
                                  onClick={() => setProductForm({ ...productForm, gst_rate: String(rate) })}
                                  style={{
                                    minHeight: "34px",
                                    padding: "4px 6px",
                                    whiteSpace: "nowrap",
                                    borderRadius: "6px",
                                    border: isSelected ? "1px solid #261B13" : "1px solid #CFBEAD",
                                    backgroundColor: isSelected ? "#261B13" : "#FFFFFF",
                                    color: isSelected ? "#FAF7F2" : "#261B13",
                                    fontSize: "11.5px",
                                    fontWeight: 700,
                                    cursor: "pointer",
                                  }}
                                >
                                  {rate === 0 ? "No GST" : `${rate}%`}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "10px" }}>
                        {filteredHsnPresets.map((h) => (
                          <button
                            key={h.code}
                            type="button"
                            onClick={() =>
                              setProductForm({
                                ...productForm,
                                hsn_code: h.code,
                                gst_rate: String(h.defaultGst),
                              })
                            }
                            style={{
                              fontSize: "10.5px",
                              padding: "3px 9px",
                              borderRadius: "4px",
                              border: productForm.hsn_code === h.code ? "1px solid #866951" : "1px solid #E8DED3",
                              backgroundColor: productForm.hsn_code === h.code ? "#F2EBE3" : "#FFFFFF",
                              color: "#5A4535",
                              cursor: "pointer",
                            }}
                          >
                            {h.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="admin-modal-sticky-footer">
                <span style={{ fontSize: "12px", color: "#866951", fontWeight: 500 }}>
                  {productForm.color_variants.length > 0
                    ? (() => {
                        const skuTotal = productForm.color_variants.reduce(
                          (sum, cv) => sum + (cv.sizes && cv.sizes.length > 0 ? cv.sizes.length : 1),
                          0
                        );
                        return `${productForm.color_variants.length} ${productForm.color_variants.length === 1 ? "colour" : "colours"} · ${skuTotal} ${skuTotal === 1 ? "SKU" : "SKUs"} · ${productForm.stock_count || 0} units`;
                      })()
                    : `${productForm.available_sizes.length} ${productForm.available_sizes.length === 1 ? "size" : "sizes"} · ${productForm.stock_count || 0} units`}
                </span>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  {productModalStep !== "basics" && (
                    <button
                      type="button"
                      onClick={() => {
                        const order: Array<"basics" | "pricing" | "variants" | "details"> = ["basics", "pricing", "variants", "details"];
                        const idx = order.indexOf(productModalStep);
                        if (idx > 0) setProductModalStep(order[idx - 1]);
                      }}
                      style={{
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #CFBEAD",
                        backgroundColor: "#FFFFFF",
                        fontSize: "13px",
                        fontWeight: 600,
                        color: "#543E2E",
                        cursor: "pointer",
                      }}
                    >
                      ← Back
                    </button>
                  )}
                  {productModalStep !== "details" && (
                    <button
                      type="button"
                      onClick={() => {
                        const order: Array<"basics" | "pricing" | "variants" | "details"> = ["basics", "pricing", "variants", "details"];
                        const idx = order.indexOf(productModalStep);
                        if (idx < order.length - 1) setProductModalStep(order[idx + 1]);
                      }}
                      style={{
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #866951",
                        backgroundColor: "#FAF7F2",
                        fontSize: "13px",
                        fontWeight: 600,
                        color: "#261B13",
                        cursor: "pointer",
                      }}
                    >
                      Next →
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddProductModal(false);
                      setEditingProduct(null);
                    }}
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
                    type="submit"
                    disabled={isSubmitting}
                    style={{
                      padding: "10px 22px",
                      borderRadius: "8px",
                      backgroundColor: "#261B13",
                      color: "#F7F2EE",
                      fontSize: "13px",
                      fontWeight: 600,
                      border: "none",
                      cursor: isSubmitting ? "not-allowed" : "pointer",
                    }}
                  >
                    {isSubmitting ? "Saving..." : editingProduct ? "Update Product" : "Add Product"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
  );
}
