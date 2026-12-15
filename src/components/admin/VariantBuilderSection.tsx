"use client";

import React, { useState } from "react";
import { PlusIcon } from "@/components/Icons";
import { formatColorSkuCode, formatVariantSku } from "@/lib/idGenerator";
import { ProductCategory } from "@/types/product";

export interface AdminColorVariantSize {
  size: string;
  stock: number;
  sku?: string;
}

export interface AdminColorVariant {
  name: string;
  hex: string;
  code?: string;
  image_url: string;
  gallery_images?: string[];
  stock?: number;
  sizes?: AdminColorVariantSize[];
}

export interface VariantBuilderProps {
  productName: string;
  primaryCategory: ProductCategory;
  styleSequence: number;
  mainImageUrl: string;
  availableSizes: string[];
  sizeInventory: Record<string, number>;
  colorVariants: AdminColorVariant[];
  uploadingColorVariantIdx: number | null;
  setUploadingColorVariantIdx: (idx: number | null) => void;
  onChange: (patch: {
    available_sizes?: string[];
    size_inventory?: Record<string, number>;
    color_variants?: AdminColorVariant[];
    stock_count?: string;
    image_url?: string;
  }) => void;
  showToast: (msg: string, type?: "success" | "error") => void;
  getUploadAuthHeaders?: () => Promise<Record<string, string>>;
  onAuthExpired?: () => void;
}

const SHADE_PRESETS: Array<{ name: string; hex: string; code: string }> = [
  { name: "Pure White", hex: "#FAF9F6", code: "WHT" },
  { name: "Ivory", hex: "#F5F1E6", code: "IVR" },
  { name: "Crimson Red", hex: "#8B0000", code: "CRM" },
  { name: "Maroon", hex: "#5E1914", code: "MRN" },
  { name: "Emerald Green", hex: "#0F5E3F", code: "EMR" },
  { name: "Indigo", hex: "#1D3557", code: "IND" },
  { name: "Royal Blue", hex: "#1E3A8A", code: "RYL" },
  { name: "Marigold Yellow", hex: "#E09F1F", code: "MGD" },
  { name: "Blush Pink", hex: "#E6B8B8", code: "BLS" },
  { name: "Midnight Black", hex: "#1C1917", code: "BLK" },
  { name: "Antique Gold", hex: "#C5A059", code: "GLD" },
];

const PERFUME_EDITION_PRESETS: Array<{ name: string; hex: string; code: string }> = [
  { name: "Eau de Parfum", hex: "#C5A059", code: "EDP" },
  { name: "Extrait de Parfum", hex: "#5E1914", code: "EXT" },
  { name: "Pure Attar", hex: "#E09F1F", code: "ATR" },
  { name: "Gift Coffret", hex: "#261B13", code: "GFT" },
  { name: "Travel Edition", hex: "#866951", code: "TRV" },
];

const JEWELRY_FINISH_PRESETS: Array<{ name: string; hex: string; code: string }> = [
  { name: "22k Antique Gold", hex: "#C5A059", code: "GLD" },
  { name: "Rose Gold", hex: "#D8A39D", code: "RSG" },
  { name: "Oxidised Silver", hex: "#A8A9AD", code: "SLV" },
  { name: "Kundan Pearl", hex: "#F5F1E6", code: "KDN" },
  { name: "Meenakari Ruby", hex: "#8B0000", code: "RBY" },
  { name: "Emerald Kundan", hex: "#0F5E3F", code: "EMR" },
];

type SizePresetGroup = "women" | "mens" | "perfumes" | "jewelry";

const SIZE_PRESETS: Array<{ label: string; sizes: string[]; defaultStock: number; groups: SizePresetGroup[] }> = [
  { label: "Saree (Free Size)", sizes: ["Free Size"], defaultStock: 10, groups: ["women"] },
  { label: "S–XL", sizes: ["S", "M", "L", "XL"], defaultStock: 10, groups: ["women", "mens"] },
  { label: "XS–XXL", sizes: ["XS", "S", "M", "L", "XL", "XXL"], defaultStock: 10, groups: ["women", "mens"] },
  { label: "Men's 38–44", sizes: ["38 (S)", "40 (M)", "42 (L)", "44 (XL)"], defaultStock: 10, groups: ["mens"] },
  { label: "Perfume 30–100ml", sizes: ["30 ml", "50 ml", "100 ml"], defaultStock: 15, groups: ["perfumes"] },
  { label: "Discovery 15–50ml", sizes: ["15 ml", "30 ml", "50 ml"], defaultStock: 15, groups: ["perfumes"] },
  { label: "Attar 12ml", sizes: ["12 ml Attar"], defaultStock: 20, groups: ["perfumes"] },
  { label: "Jewelry Free/Adj", sizes: ["Free Size", "Adjustable"], defaultStock: 15, groups: ["jewelry"] },
  { label: "Bangles 2.4–2.8", sizes: ["2.4", "2.6", "2.8"], defaultStock: 10, groups: ["jewelry"] },
  { label: "Ring Sizes 12–18", sizes: ["12", "14", "16", "18"], defaultStock: 10, groups: ["jewelry"] },
];

function computeSizeInventory(
  availableSizes: string[],
  sizeInventory: Record<string, number>,
  colorVariants: AdminColorVariant[]
): Record<string, number> {
  const hasVariantSizes = colorVariants.some((v) => v.sizes && v.sizes.length > 0);
  if (!hasVariantSizes) return sizeInventory;
  const nextInv: Record<string, number> = {};
  for (const sz of availableSizes) {
    nextInv[sz] = 0;
  }
  for (const v of colorVariants) {
    for (const s of v.sizes || []) {
      const matchKey =
        availableSizes.find((sz) => sz.toLowerCase() === s.size.toLowerCase()) || s.size;
      nextInv[matchKey] = (nextInv[matchKey] || 0) + Math.max(0, Number(s.stock) || 0);
    }
  }
  return nextInv;
}

function computeTotalStock(
  availableSizes: string[],
  sizeInventory: Record<string, number>,
  colorVariants: AdminColorVariant[]
): number {
  const hasVariantSizes = colorVariants.some((v) => v.sizes && v.sizes.length > 0);
  if (hasVariantSizes) {
    return colorVariants.reduce(
      (sum, v) =>
        sum +
        (v.sizes && v.sizes.length > 0
          ? v.sizes.reduce((sSum, s) => sSum + Math.max(0, Number(s.stock) || 0), 0)
          : Math.max(0, Number(v.stock) || 0)),
      0
    );
  }
  return availableSizes.reduce(
    (sum, sz) => sum + (sizeInventory[sz] !== undefined ? Math.max(0, Number(sizeInventory[sz]) || 0) : 5),
    0
  );
}

function syncVariantSizesWithMaster(
  variant: AdminColorVariant,
  masterSizes: string[],
  sizeInventory: Record<string, number>,
  category: ProductCategory,
  styleSequence: number
): AdminColorVariant {
  const existingMap = new Map(
    (variant.sizes || []).map((s) => [s.size.toLowerCase(), s])
  );
  const colCode = formatColorSkuCode(variant.name, variant.code);
  const nextSizes: AdminColorVariantSize[] = masterSizes.map((sz) => {
    const prev = existingMap.get(sz.toLowerCase());
    const stock = prev ? prev.stock : sizeInventory[sz] !== undefined ? sizeInventory[sz] : 10;
    const sku =
      prev?.sku ||
      formatVariantSku(category, variant.name, sz, styleSequence, colCode);
    return { size: sz, stock, sku };
  });
  return {
    ...variant,
    code: colCode,
    sizes: nextSizes,
    stock: nextSizes.reduce((sum, s) => sum + s.stock, 0),
  };
}

export default function VariantBuilderSection({
  productName,
  primaryCategory,
  styleSequence,
  mainImageUrl,
  availableSizes,
  sizeInventory,
  colorVariants,
  uploadingColorVariantIdx,
  setUploadingColorVariantIdx,
  onChange,
  showToast,
  getUploadAuthHeaders,
  onAuthExpired,
}: VariantBuilderProps) {
  const [customSizeInput, setCustomSizeInput] = useState("");
  const [bulkStockInput, setBulkStockInput] = useState("10");
  const [expandedSkuCards, setExpandedSkuCards] = useState<Record<number, boolean>>({});
  const [expandedUrlCards, setExpandedUrlCards] = useState<Record<number, boolean>>({});

  const applySizesAcrossAll = (nextSizes: string[], nextInv: Record<string, number>) => {
    const syncedVariants = colorVariants.map((v) =>
      syncVariantSizesWithMaster(v, nextSizes, nextInv, primaryCategory, styleSequence)
    );
    const total = computeTotalStock(nextSizes, nextInv, syncedVariants);
    onChange({
      available_sizes: nextSizes,
      size_inventory: nextInv,
      color_variants: syncedVariants,
      stock_count: String(total),
    });
  };

  const handleAddCustomSize = () => {
    const val = customSizeInput.trim();
    if (!val || availableSizes.includes(val)) return;
    const nextSizes = [...availableSizes, val];
    const nextInv = { ...sizeInventory, [val]: Math.max(0, parseInt(bulkStockInput, 10) || 10) };
    applySizesAcrossAll(nextSizes, nextInv);
    setCustomSizeInput("");
  };

  const handleAddColour = (preset?: { name: string; hex: string; code: string }) => {
    const shadeName = preset?.name || "";
    const shadeHex = preset?.hex || "#8B0000";
    const shadeCode = preset?.code || formatColorSkuCode(shadeName);
    const defaultQty = Math.max(0, parseInt(bulkStockInput, 10) || 10);

    const initialSizes: AdminColorVariantSize[] = availableSizes.map((sz) => ({
      size: sz,
      stock: sizeInventory[sz] !== undefined ? sizeInventory[sz] : defaultQty,
      sku: formatVariantSku(
        primaryCategory,
        shadeName || `Shade${colorVariants.length + 1}`,
        sz,
        styleSequence,
        shadeCode
      ),
    }));

    const nextVariants: AdminColorVariant[] = [
      ...colorVariants,
      {
        name: shadeName,
        hex: shadeHex,
        code: shadeCode,
        image_url: "",
        gallery_images: [],
        sizes: initialSizes,
        stock: initialSizes.reduce((s, x) => s + x.stock, 0),
      },
    ];
    onChange({
      color_variants: nextVariants,
      size_inventory: computeSizeInventory(availableSizes, sizeInventory, nextVariants),
      stock_count: String(computeTotalStock(availableSizes, sizeInventory, nextVariants)),
    });
  };

  const handleApplyBulkStock = () => {
    const qty = Math.max(0, parseInt(bulkStockInput, 10) || 0);
    const nextInv: Record<string, number> = {};
    for (const sz of availableSizes) nextInv[sz] = qty;
    const nextVariants = colorVariants.map((v) => {
      const baseSizes: AdminColorVariantSize[] =
        v.sizes && v.sizes.length > 0
          ? v.sizes
          : availableSizes.map((sz) => ({ size: sz, stock: qty }));
      const sizes = baseSizes.map((s) => ({
        ...s,
        stock: qty,
        sku: s.sku || formatVariantSku(primaryCategory, v.name, s.size, styleSequence, v.code),
      }));
      return {
        ...v,
        sizes,
        stock: sizes.reduce((sum, s) => sum + s.stock, 0),
      };
    });
    onChange({
      size_inventory: nextInv,
      color_variants: nextVariants,
      stock_count: String(computeTotalStock(availableSizes, nextInv, nextVariants)),
    });
    showToast(`Applied ${qty} pcs stock across all sizes & colours.`);
  };

  const handleUploadColourPhotos = async (vIdx: number, files: FileList | null) => {
    if (!files || files.length === 0) return;
    const variant = colorVariants[vIdx];
    if (!variant) return;

    setUploadingColorVariantIdx(vIdx);
    const uploadedUrls: string[] = [];
    let lastErrorMessage: string | null = null;
    try {
      const headers = getUploadAuthHeaders ? await getUploadAuthHeaders() : {};
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const formData = new FormData();
        formData.append("file", file);
        formData.append("folder", "products");
        if (productName) formData.append("product_name", productName);
        if (primaryCategory) formData.append("category", primaryCategory);
        const colorRole = (variant.name || `shade-${vIdx + 1}`).toLowerCase().replace(/[^a-z0-9]/g, "-");
        formData.append("role", `color-${colorRole}-${(variant.gallery_images?.length || 0) + i + 1}`);

        const res = await fetch("/api/admin/upload", {
          method: "POST",
          headers,
          credentials: "include",
          body: formData,
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          onAuthExpired?.();
          throw new Error(data.error || "Admin session expired. Please sign in again to continue.");
        }
        if (res.ok && data.success && data.url) {
          uploadedUrls.push(data.url);
        } else if (data?.error) {
          lastErrorMessage = data.error;
        }
      }

      if (uploadedUrls.length === 0) {
        throw new Error(lastErrorMessage || "Failed to upload photo(s) for colour");
      }

      const existingGallery = Array.isArray(variant.gallery_images) ? variant.gallery_images : [];
      const mergedGallery = Array.from(new Set([...(variant.image_url ? [variant.image_url] : []), ...existingGallery, ...uploadedUrls]));
      const nextPrimary = variant.image_url || uploadedUrls[0];

      const nextVariants = colorVariants.map((v, i) =>
        i === vIdx
          ? {
              ...v,
              image_url: nextPrimary,
              gallery_images: mergedGallery,
            }
          : v
      );

      onChange({
        color_variants: nextVariants,
        ...(!mainImageUrl ? { image_url: nextPrimary } : {}),
      });
      showToast(`Uploaded ${uploadedUrls.length} photo(s) for ${variant.name || `Colour #${vIdx + 1}`}!`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Upload error";
      showToast(msg, "error");
    } finally {
      setUploadingColorVariantIdx(null);
    }
  };

  const isPerfume = primaryCategory === "Perfumes";
  const isJewelry = primaryCategory === "Jewelry";
  const activeGroup: SizePresetGroup = isPerfume
    ? "perfumes"
    : isJewelry
    ? "jewelry"
    : primaryCategory === "Men's Wear"
    ? "mens"
    : "women";
  const filteredSizePresets = SIZE_PRESETS.filter((p) => p.groups.includes(activeGroup));
  const activeVariantPresets = isPerfume
    ? PERFUME_EDITION_PRESETS
    : isJewelry
    ? JEWELRY_FINISH_PRESETS
    : SHADE_PRESETS;
  const variantNoun = isPerfume ? "Edition" : isJewelry ? "Finish" : "Colour";
  const variantNounPlural = isPerfume ? "Editions" : isJewelry ? "Finishes" : "Colours";
  const unitNoun = isPerfume ? "Volume" : "Size";
  const unitNounPlural = isPerfume ? "Volumes" : "Sizes";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* Step 1: Master Sizes + Quick Fill */}
      <div style={{ padding: "14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
          <label style={{ fontSize: "11.5px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            1. {unitNounPlural} &amp; Stock ({availableSizes.length} {unitNounPlural.toLowerCase()})
          </label>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {filteredSizePresets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  const inv: Record<string, number> = {};
                  preset.sizes.forEach((s) => {
                    inv[s] = preset.defaultStock;
                  });
                  applySizesAcrossAll(preset.sizes, inv);
                }}
                style={{
                  fontSize: "11px",
                  padding: "3px 8px",
                  borderRadius: "4px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FFFFFF",
                  color: "#866951",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
          {availableSizes.map((sz, idx) => {
            const stockVal = sizeInventory[sz] !== undefined ? sizeInventory[sz] : 10;
            const isOos = stockVal === 0;
            return (
              <span
                key={`${sz}-${idx}`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "4px 8px",
                  borderRadius: "6px",
                  backgroundColor: isOos ? "#FEF2F2" : "#FFFFFF",
                  border: isOos ? "1px solid #FCA5A5" : "1px solid #CFBEAD",
                  color: "#261B13",
                  fontSize: "12px",
                  fontWeight: 600,
                }}
              >
                <span>{sz}</span>
                {colorVariants.length === 0 && (
                  <>
                    <span style={{ fontSize: "10px", color: "#866951" }}>Stock:</span>
                    <input
                      type="number"
                      min="0"
                      value={stockVal}
                      onChange={(e) => {
                        const num = Math.max(0, parseInt(e.target.value, 10) || 0);
                        const newInv = { ...sizeInventory, [sz]: num };
                        onChange({
                          size_inventory: newInv,
                          stock_count: String(computeTotalStock(availableSizes, newInv, colorVariants)),
                        });
                      }}
                      style={{
                        width: "46px",
                        padding: "2px 4px",
                        border: isOos ? "1px solid #EF4444" : "1px solid #CFBEAD",
                        borderRadius: "4px",
                        fontSize: "11px",
                        fontWeight: 700,
                        color: isOos ? "#DC2626" : "#261B13",
                        textAlign: "center",
                      }}
                    />
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const nextSizes = availableSizes.filter((_, i) => i !== idx);
                    const nextInv = { ...sizeInventory };
                    delete nextInv[sz];
                    const nextVariants = colorVariants.map((v) => {
                      const filtered = (v.sizes || []).filter((s) => s.size !== sz);
                      return {
                        ...v,
                        sizes: filtered,
                        stock: filtered.reduce((sum, s) => sum + s.stock, 0),
                      };
                    });
                    onChange({
                      available_sizes: nextSizes,
                      size_inventory: nextInv,
                      color_variants: nextVariants,
                      stock_count: String(computeTotalStock(nextSizes, nextInv, nextVariants)),
                    });
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#866951",
                    cursor: "pointer",
                    fontSize: "11px",
                    padding: 0,
                    lineHeight: 1,
                  }}
                >
                  ✕
                </button>
              </span>
            );
          })}
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            value={customSizeInput}
            onChange={(e) => setCustomSizeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddCustomSize();
              }
            }}
            placeholder={
              primaryCategory === "Perfumes"
                ? "Add custom volume (e.g. 50 ml, 100 ml) & press Enter"
                : primaryCategory === "Jewelry"
                ? "Add custom size (e.g. 2.4, Adjustable) & press Enter"
                : "Add custom size (e.g. 38, Custom) & press Enter"
            }
            style={{
              flex: "1 1 180px",
              minWidth: "0",
              padding: "7px 10px",
              borderRadius: "6px",
              border: "1px solid #CFBEAD",
              backgroundColor: "#FFFFFF",
              fontSize: "12px",
              color: "#261B13",
            }}
          />
          <button
            type="button"
            onClick={handleAddCustomSize}
            style={{
              padding: "7px 14px",
              borderRadius: "6px",
              backgroundColor: "#866951",
              color: "#FFFFFF",
              border: "none",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            + Add {unitNoun}
          </button>

          <div style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: "6px", marginLeft: "auto" }}>
            <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600 }}>Bulk Stock:</span>
            <input
              type="number"
              min="0"
              value={bulkStockInput}
              onChange={(e) => setBulkStockInput(e.target.value)}
              style={{
                width: "54px",
                padding: "6px 6px",
                borderRadius: "6px",
                border: "1px solid #CFBEAD",
                backgroundColor: "#FFFFFF",
                fontSize: "12px",
                textAlign: "center",
              }}
            />
            <button
              type="button"
              onClick={handleApplyBulkStock}
              style={{
                padding: "6px 10px",
                borderRadius: "6px",
                border: "1px solid #866951",
                backgroundColor: "#FFFFFF",
                color: "#261B13",
                fontSize: "11px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Fill All
            </button>
          </div>
        </div>
      </div>

      {/* Step 2: Vertical-Specific Variants, Photos & Auto SKUs */}
      <div style={{ padding: "16px", backgroundColor: "#FCFAF7", borderRadius: "10px", border: "1px solid #E8DED3" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px", gap: "10px", flexWrap: "wrap" }}>
          <div>
            <label style={{ fontSize: "11.5px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.06em", display: "block" }}>
              2. {variantNounPlural}, Photos &amp; Stock by {unitNoun} ({colorVariants.length})
            </label>
            <span style={{ fontSize: "11px", color: "#6E5B4E", lineHeight: "1.4", display: "block", marginTop: "2px" }}>
              {isPerfume
                ? "Pick a fragrance edition below (or add your own) to upload bottle photos and set stock per volume. SKUs generate automatically."
                : isJewelry
                ? "Pick a plating / finish below (or add your own) to upload finish photos and set stock per size. SKUs generate automatically."
                : "Pick a colour below (or add your own) to upload colour photos and set stock for each size. Product codes are created automatically."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleAddColour()}
            style={{
              padding: "6px 12px",
              borderRadius: "6px",
              backgroundColor: "#261B13",
              color: "#FAF7F2",
              border: "none",
              fontSize: "11.5px",
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              whiteSpace: "nowrap",
            }}
          >
            <PlusIcon size={13} color="#FFFFFF" />
            <span>+ Custom {variantNoun}</span>
          </button>
        </div>

        {/* Quick Variant Chips */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "12px" }}>
          {activeVariantPresets.map((preset) => {
            const alreadyAdded = colorVariants.some(
              (v) => v.name.trim().toLowerCase() === preset.name.toLowerCase()
            );
            return (
              <button
                key={preset.code + preset.name}
                type="button"
                disabled={alreadyAdded}
                onClick={() => handleAddColour(preset)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "4px 9px",
                  borderRadius: "999px",
                  border: alreadyAdded ? "1px solid #0F7A50" : "1px solid #CFBEAD",
                  backgroundColor: alreadyAdded ? "#EBF8F2" : "#FFFFFF",
                  color: alreadyAdded ? "#0F7A50" : "#261B13",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: alreadyAdded ? "default" : "pointer",
                  opacity: alreadyAdded ? 0.85 : 1,
                }}
              >
                <span
                  style={{
                    width: "11px",
                    height: "11px",
                    borderRadius: "50%",
                    backgroundColor: preset.hex,
                    border: "1px solid rgba(0,0,0,0.2)",
                  }}
                />
                <span>{preset.name}</span>
                <span style={{ fontSize: "9.5px", color: "#866951", fontFamily: "monospace" }}>
                  {alreadyAdded ? "✓" : preset.code}
                </span>
              </button>
            );
          })}
        </div>

        {colorVariants.length === 0 ? (
          <div style={{ fontSize: "11.5px", color: "#866951", fontStyle: "italic", textAlign: "center", padding: "12px", backgroundColor: "#F7F2EE", borderRadius: "6px" }}>
            Pick {isPerfume ? "an edition" : isJewelry ? "a finish" : "a colour"} above (or click <strong>&quot;+ Custom {variantNoun}&quot;</strong>) to add photos and set stock for each {unitNoun.toLowerCase()}.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {colorVariants.map((variant, vIdx) => {
              const effectiveCode = formatColorSkuCode(variant.name, variant.code);
              const galleryList = Array.from(
                new Set(
                  [
                    ...(variant.image_url ? [variant.image_url] : []),
                    ...(variant.gallery_images || []),
                  ].filter(Boolean)
                )
              );
              const variantTotalStock =
                variant.sizes?.reduce((acc, s) => acc + (Number(s.stock) || 0), 0) || 0;

              return (
                <div
                  key={vIdx}
                  style={{
                    padding: "14px",
                    borderRadius: "8px",
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #CFBEAD",
                    boxShadow: "0 2px 6px rgba(0,0,0,0.03)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <span
                        style={{
                          width: "20px",
                          height: "20px",
                          borderRadius: "50%",
                          backgroundColor: variant.hex || "#261B13",
                          border: "2px solid #FFFFFF",
                          boxShadow: "0 0 0 1px #CFBEAD",
                          display: "inline-block",
                        }}
                      />
                      <span style={{ fontSize: "12.5px", fontWeight: 700, color: "#261B13" }}>
                        {variantNoun} #{vIdx + 1}: {variant.name || `New ${variantNoun}`}
                      </span>
                      <span style={{ fontSize: "10.5px", fontFamily: "monospace", backgroundColor: "#F2EBE3", color: "#5A4535", padding: "2px 6px", borderRadius: "4px", fontWeight: 700 }}>
                        {effectiveCode}
                      </span>
                      <span
                        style={{
                          fontSize: "10.5px",
                          fontWeight: 600,
                          color: variantTotalStock > 0 ? "#0F7A50" : "#B91C1C",
                          backgroundColor: variantTotalStock > 0 ? "#EBF8F2" : "#FEF2F2",
                          padding: "2px 7px",
                          borderRadius: "999px",
                        }}
                      >
                        {variantTotalStock} pcs
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextVariants = colorVariants.filter((_, i) => i !== vIdx);
                        onChange({
                          color_variants: nextVariants,
                          size_inventory: computeSizeInventory(availableSizes, sizeInventory, nextVariants),
                          stock_count: String(computeTotalStock(availableSizes, sizeInventory, nextVariants)),
                        });
                      }}
                      style={{
                        fontSize: "11px",
                        color: "#B91C1C",
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        fontWeight: 600,
                      }}
                    >
                      ✕ Remove {variantNoun}
                    </button>
                  </div>

                  {/* Name, 3-Letter Code, Swatch Hex */}
                  <div className="admin-variant-color-grid">
                    <div>
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                        {isPerfume ? "Edition / Concentration *" : isJewelry ? "Finish / Plating *" : "Colour Name *"}
                      </label>
                      <input
                        type="text"
                        required
                        value={variant.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          const nextCode = formatColorSkuCode(val);
                          const nextVariants = colorVariants.map((v, i) => {
                            if (i !== vIdx) return v;
                            const updatedSizes = (v.sizes || []).map((s) => ({
                              ...s,
                              sku: formatVariantSku(primaryCategory, val, s.size, styleSequence, nextCode),
                            }));
                            return { ...v, name: val, code: nextCode, sizes: updatedSizes };
                          });
                          onChange({ color_variants: nextVariants });
                        }}
                        placeholder={
                          isPerfume
                            ? "e.g. Eau de Parfum, Gift Coffret"
                            : isJewelry
                            ? "e.g. 22k Antique Gold, Oxidised Silver"
                            : "e.g. Pure White, Crimson Red"
                        }
                        style={{
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: "6px",
                          border: "1px solid #CFBEAD",
                          fontSize: "12.5px",
                          color: "#261B13",
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                        Short Code (3 Letters)
                      </label>
                      <input
                        type="text"
                        maxLength={3}
                        value={variant.code || effectiveCode}
                        onChange={(e) => {
                          const codeVal = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
                          const nextVariants = colorVariants.map((v, i) => {
                            if (i !== vIdx) return v;
                            const updatedSizes = (v.sizes || []).map((s) => ({
                              ...s,
                              sku: formatVariantSku(primaryCategory, v.name, s.size, styleSequence, codeVal),
                            }));
                            return { ...v, code: codeVal, sizes: updatedSizes };
                          });
                          onChange({ color_variants: nextVariants });
                        }}
                        style={{
                          width: "100%",
                          padding: "7px 8px",
                          borderRadius: "6px",
                          border: "1px solid #CFBEAD",
                          fontSize: "12px",
                          fontFamily: "monospace",
                          fontWeight: 700,
                          textTransform: "uppercase",
                          textAlign: "center",
                          color: "#261B13",
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                        Colour Picker
                      </label>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <input
                          type="color"
                          value={variant.hex || "#8B0000"}
                          onChange={(e) => {
                            const hexVal = e.target.value;
                            onChange({
                              color_variants: colorVariants.map((v, i) =>
                                i === vIdx ? { ...v, hex: hexVal } : v
                              ),
                            });
                          }}
                          style={{
                            width: "32px",
                            height: "32px",
                            padding: 0,
                            border: "1px solid #CFBEAD",
                            borderRadius: "6px",
                            cursor: "pointer",
                          }}
                        />
                        <input
                          type="text"
                          value={variant.hex || ""}
                          onChange={(e) => {
                            const hexVal = e.target.value;
                            onChange({
                              color_variants: colorVariants.map((v, i) =>
                                i === vIdx ? { ...v, hex: hexVal } : v
                              ),
                            });
                          }}
                          style={{
                            width: "74px",
                            padding: "7px 6px",
                            borderRadius: "6px",
                            border: "1px solid #CFBEAD",
                            fontSize: "11.5px",
                            fontFamily: "monospace",
                            color: "#261B13",
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Per-Colour Multi-Photo Upload & Gallery Strip */}
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px", gap: "8px", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <label style={{ fontSize: "11px", fontWeight: 600, color: "#866951" }}>
                          Photos for {variant.name || `Colour #${vIdx + 1}`} ({galleryList.length})
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedUrlCards((prev) => ({ ...prev, [vIdx]: !prev[vIdx] }))
                          }
                          style={{
                            background: "none",
                            border: "none",
                            padding: 0,
                            fontSize: "10.5px",
                            color: "#866951",
                            textDecoration: "underline",
                            cursor: "pointer",
                            fontWeight: 500,
                          }}
                        >
                          {expandedUrlCards[vIdx] ? "Hide URL" : "Paste URL"}
                        </button>
                      </div>
                      <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                        {variant.image_url && variant.image_url !== mainImageUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              onChange({ image_url: variant.image_url });
                              showToast(`Set ${variant.name || "colour"} photo as Main Product Cover!`);
                            }}
                            style={{
                              padding: "3px 8px",
                              borderRadius: "4px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FAF7F2",
                              color: "#261B13",
                              fontSize: "10.5px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            ★ Use as Main Cover
                          </button>
                        )}
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "4px 10px",
                            borderRadius: "4px",
                            backgroundColor: uploadingColorVariantIdx === vIdx ? "#CFBEAD" : "#866951",
                            color: "#FAF7F2",
                            fontSize: "11px",
                            fontWeight: 600,
                            cursor: uploadingColorVariantIdx === vIdx ? "not-allowed" : "pointer",
                          }}
                        >
                          <input
                            type="file"
                            multiple
                            accept="image/jpeg,image/png,image/webp,image/jpg"
                            disabled={uploadingColorVariantIdx === vIdx}
                            onChange={(e) => {
                              handleUploadColourPhotos(vIdx, e.target.files);
                              e.target.value = "";
                            }}
                            style={{ display: "none" }}
                          />
                          <span>{uploadingColorVariantIdx === vIdx ? "Uploading..." : "📷 Upload Photos"}</span>
                        </label>
                      </div>
                    </div>

                    {expandedUrlCards[vIdx] && (
                      <input
                        type="text"
                        value={variant.image_url || ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          onChange({
                            color_variants: colorVariants.map((v, i) =>
                              i === vIdx ? { ...v, image_url: val } : v
                            ),
                          });
                        }}
                        placeholder="Primary image URL for this colour"
                        style={{
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: "6px",
                          border: "1px solid #CFBEAD",
                          fontSize: "12px",
                          color: "#261B13",
                          marginBottom: galleryList.length > 0 ? "8px" : "0",
                        }}
                      />
                    )}

                    {galleryList.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "4px" }}>
                        {galleryList.map((imgUrl, gIdx) => {
                          const isPrimary = imgUrl === variant.image_url;
                          return (
                            <div
                              key={`${imgUrl}-${gIdx}`}
                              style={{
                                position: "relative",
                                width: "54px",
                                height: "68px",
                                borderRadius: "6px",
                                overflow: "hidden",
                                border: isPrimary ? "2px solid #866951" : "1px solid #CFBEAD",
                                backgroundColor: "#F2EBE3",
                              }}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={imgUrl}
                                alt={`${variant.name} ${gIdx + 1}`}
                                onClick={() => {
                                  onChange({
                                    color_variants: colorVariants.map((v, i) =>
                                      i === vIdx ? { ...v, image_url: imgUrl } : v
                                    ),
                                  });
                                }}
                                title="Click to set as primary photo for this colour"
                                style={{ width: "100%", height: "100%", objectFit: "cover", cursor: "pointer" }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextGallery = galleryList.filter((u) => u !== imgUrl);
                                  onChange({
                                    color_variants: colorVariants.map((v, i) =>
                                      i === vIdx
                                        ? {
                                            ...v,
                                            image_url: isPrimary ? (nextGallery[0] || "") : v.image_url,
                                            gallery_images: nextGallery,
                                          }
                                        : v
                                    ),
                                  });
                                }}
                                style={{
                                  position: "absolute",
                                  top: "2px",
                                  right: "2px",
                                  width: "16px",
                                  height: "16px",
                                  borderRadius: "50%",
                                  border: "none",
                                  backgroundColor: "rgba(38,27,19,0.78)",
                                  color: "#FFFFFF",
                                  fontSize: "9px",
                                  cursor: "pointer",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                ✕
                              </button>
                              {isPrimary && (
                                <span
                                  style={{
                                    position: "absolute",
                                    bottom: "2px",
                                    left: "2px",
                                    fontSize: "8.5px",
                                    fontWeight: 700,
                                    backgroundColor: "#261B13",
                                    color: "#FAF7F2",
                                    padding: "1px 4px",
                                    borderRadius: "3px",
                                  }}
                                >
                                  MAIN
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Sizes, Stock & Auto Variant SKUs */}
                  <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "1px dashed #E8DED3" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                          Stock by {unitNoun} ({variant.sizes?.length || 0})
                        </span>
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            color: variantTotalStock > 0 ? "#0F7A50" : "#B91C1C",
                            backgroundColor: variantTotalStock > 0 ? "#EBF8F2" : "#FEF2F2",
                            padding: "2px 6px",
                            borderRadius: "4px",
                          }}
                        >
                          Total: {variantTotalStock} pcs
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSkuCards((prev) => ({ ...prev, [vIdx]: !prev[vIdx] }))
                          }
                          style={{
                            fontSize: "10.5px",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            border: "1px solid #E8DED3",
                            backgroundColor: expandedSkuCards[vIdx] ? "#F2EBE3" : "#FAF7F2",
                            color: "#5A4535",
                            cursor: "pointer",
                            fontWeight: 600,
                          }}
                        >
                          {expandedSkuCards[vIdx] ? "Hide SKUs" : "Edit SKUs"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const synced = syncVariantSizesWithMaster(
                              variant,
                              availableSizes,
                              sizeInventory,
                              primaryCategory,
                              styleSequence
                            );
                            const nextVariants = colorVariants.map((v, i) => (i === vIdx ? synced : v));
                            onChange({
                              color_variants: nextVariants,
                              size_inventory: computeSizeInventory(availableSizes, sizeInventory, nextVariants),
                              stock_count: String(computeTotalStock(availableSizes, sizeInventory, nextVariants)),
                            });
                          }}
                          style={{
                            fontSize: "10.5px",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FFFFFF",
                            color: "#866951",
                            cursor: "pointer",
                            fontWeight: 600,
                          }}
                        >
                          ↻ Sync Sizes
                        </button>
                      </div>
                    </div>

                    <div
                      className={expandedSkuCards[vIdx] ? "admin-variant-sku-grid" : undefined}
                      style={
                        expandedSkuCards[vIdx]
                          ? undefined
                          : {
                              display: "grid",
                              gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))",
                              gap: "8px",
                            }
                      }
                    >
                      {(variant.sizes || []).map((szObj, szIdx) => {
                        const autoSku =
                          szObj.sku ||
                          formatVariantSku(primaryCategory, variant.name, szObj.size, styleSequence, effectiveCode);
                        const isOos = Number(szObj.stock) === 0;
                        return (
                          <div
                            key={`${szObj.size}-${szIdx}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: "6px",
                              padding: "6px 8px",
                              borderRadius: "6px",
                              backgroundColor: isOos ? "#FEF2F2" : "#FAF7F2",
                              border: isOos ? "1px solid #FCA5A5" : "1px solid #E8DED3",
                              fontSize: "11.5px",
                            }}
                          >
                            <span style={{ fontWeight: 700, color: "#261B13", minWidth: "28px" }}>
                              {szObj.size}
                            </span>
                            <input
                              type="number"
                              min="0"
                              aria-label={`${variant.name || `Colour ${vIdx + 1}`} ${szObj.size} stock`}
                              value={szObj.stock}
                              onChange={(e) => {
                                const num = Math.max(0, parseInt(e.target.value, 10) || 0);
                                const nextVariants = colorVariants.map((v, i) => {
                                  if (i !== vIdx) return v;
                                  const nextSizes = (v.sizes || []).map((s, si) =>
                                    si === szIdx ? { ...s, stock: num } : s
                                  );
                                  return {
                                    ...v,
                                    sizes: nextSizes,
                                    stock: nextSizes.reduce((sum, s) => sum + s.stock, 0),
                                  };
                                });
                                onChange({
                                  color_variants: nextVariants,
                                  size_inventory: computeSizeInventory(availableSizes, sizeInventory, nextVariants),
                                  stock_count: String(computeTotalStock(availableSizes, sizeInventory, nextVariants)),
                                });
                              }}
                              style={{
                                width: "48px",
                                padding: "3px 4px",
                                border: isOos ? "1px solid #EF4444" : "1px solid #CFBEAD",
                                borderRadius: "4px",
                                fontSize: "11.5px",
                                fontWeight: 700,
                                textAlign: "center",
                                color: isOos ? "#DC2626" : "#261B13",
                                backgroundColor: "#FFFFFF",
                              }}
                            />
                            {expandedSkuCards[vIdx] && (
                              <input
                                type="text"
                                value={autoSku}
                                onChange={(e) => {
                                  const skuVal = e.target.value.toUpperCase();
                                  const nextVariants = colorVariants.map((v, i) =>
                                    i === vIdx
                                      ? {
                                          ...v,
                                          sizes: (v.sizes || []).map((s, si) =>
                                            si === szIdx ? { ...s, sku: skuVal } : s
                                          ),
                                        }
                                      : v
                                  );
                                  onChange({ color_variants: nextVariants });
                                }}
                                title="Variant SKU (AVS-CAT-COL-SIZE-0001)"
                                style={{
                                  flex: 1,
                                  minWidth: "0",
                                  padding: "3px 6px",
                                  border: "1px solid #E8DED3",
                                  borderRadius: "4px",
                                  fontSize: "10.5px",
                                  fontFamily: "monospace",
                                  color: "#5A4535",
                                  backgroundColor: "#FFFFFF",
                                }}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
