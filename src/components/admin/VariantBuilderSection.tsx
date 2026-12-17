"use client";

import React, { useState } from "react";
import { PlusIcon } from "@/components/Icons";
import { formatColorSkuCode, formatVariantSku } from "@/lib/idGenerator";
import { prepareImageForUpload, readUploadResponse } from "@/lib/clientImageUpload";
import { reorderStringList } from "@/lib/productUtils";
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
  sku?: string;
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
  baseGalleryImages?: string[];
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
  section?: "all" | "sizes" | "variants";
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
  { label: "Free Size", sizes: ["Free Size"], defaultStock: 15, groups: ["women", "jewelry"] },
  { label: "S–XL", sizes: ["S", "M", "L", "XL"], defaultStock: 10, groups: ["women", "mens"] },
  { label: "XS–XXL", sizes: ["XS", "S", "M", "L", "XL", "XXL"], defaultStock: 10, groups: ["women", "mens"] },
  { label: "XS–XXXL", sizes: ["XS", "S", "M", "L", "XL", "XXL", "XXXL"], defaultStock: 10, groups: ["women"] },
  { label: "Men's 38–44", sizes: ["38 (S)", "40 (M)", "42 (L)", "44 (XL)"], defaultStock: 10, groups: ["mens"] },
  { label: "Men's 38–46", sizes: ["38 (S)", "40 (M)", "42 (L)", "44 (XL)", "46 (XXL)"], defaultStock: 10, groups: ["mens"] },
  { label: "Perfume 30–100ml", sizes: ["30 ml", "50 ml", "100 ml"], defaultStock: 15, groups: ["perfumes"] },
  { label: "Discovery 15–50ml", sizes: ["15 ml", "30 ml", "50 ml"], defaultStock: 15, groups: ["perfumes"] },
  { label: "Attar 12ml", sizes: ["12 ml Attar"], defaultStock: 20, groups: ["perfumes"] },
  { label: "Jewelry Free/Adj", sizes: ["Free Size", "Adjustable"], defaultStock: 15, groups: ["jewelry"] },
  { label: "Bangles 2.4–2.8", sizes: ["2.4", "2.6", "2.8"], defaultStock: 10, groups: ["jewelry"] },
  { label: "Ring Sizes 12–18", sizes: ["12", "14", "16", "18"], defaultStock: 10, groups: ["jewelry"] },
];

function deriveUnionSizes(
  availableSizes: string[],
  colorVariants: AdminColorVariant[]
): string[] {
  const variantSizes = colorVariants.flatMap((v) =>
    Array.isArray(v.sizes) ? v.sizes.map((s) => s.size.trim()).filter(Boolean) : []
  );
  if (variantSizes.length > 0) {
    return Array.from(new Set(variantSizes));
  }
  return availableSizes;
}

function computeSizeInventory(
  availableSizes: string[],
  sizeInventory: Record<string, number>,
  colorVariants: AdminColorVariant[]
): Record<string, number> {
  const hasVariantSizes = colorVariants.some((v) => v.sizes && v.sizes.length > 0);
  if (!hasVariantSizes) return sizeInventory;
  const unionSizes = deriveUnionSizes(availableSizes, colorVariants);
  const nextInv: Record<string, number> = {};
  for (const sz of unionSizes) {
    nextInv[sz] = 0;
  }
  for (const v of colorVariants) {
    for (const s of v.sizes || []) {
      const matchKey =
        unionSizes.find((sz) => sz.toLowerCase() === s.size.toLowerCase()) || s.size;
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
  if (colorVariants.length > 0) {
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

function mergeDefaultSizesIntoVariant(
  variant: AdminColorVariant,
  masterSizes: string[],
  sizeInventory: Record<string, number>,
  category: ProductCategory,
  styleSequence: number
): AdminColorVariant {
  const existingSizes = Array.isArray(variant.sizes) ? variant.sizes : [];
  const existingSet = new Set(existingSizes.map((s) => s.size.trim().toLowerCase()));
  const colCode = formatColorSkuCode(variant.name, variant.code);
  const addedSizes: AdminColorVariantSize[] = masterSizes
    .filter((sz) => !existingSet.has(sz.trim().toLowerCase()))
    .map((sz) => ({
      size: sz,
      stock: sizeInventory[sz] !== undefined ? sizeInventory[sz] : 10,
      sku: formatVariantSku(category, variant.name, sz, styleSequence, colCode),
    }));
  const nextSizes = [...existingSizes, ...addedSizes];
  return {
    ...variant,
    code: colCode,
    sizes: nextSizes,
    stock: nextSizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock) || 0), 0),
  };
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
  baseGalleryImages,
  availableSizes,
  sizeInventory,
  colorVariants,
  uploadingColorVariantIdx,
  setUploadingColorVariantIdx,
  onChange,
  showToast,
  getUploadAuthHeaders,
  onAuthExpired,
  section = "all",
}: VariantBuilderProps) {
  const [customSizeInput, setCustomSizeInput] = useState("");
  const [bulkStockInput, setBulkStockInput] = useState("10");
  const [perColorSizeInputs, setPerColorSizeInputs] = useState<Record<number, string>>({});
  const [expandedUrlCards, setExpandedUrlCards] = useState<Record<number, boolean>>({});
  const [draggingVariantImg, setDraggingVariantImg] = useState<{ vIdx: number; gIdx: number } | null>(null);
  const [dragOverVariantImg, setDragOverVariantImg] = useState<{ vIdx: number; gIdx: number } | null>(null);

  const updateVariantIdentityAndSkus = (
    vIdx: number,
    updates: { name?: string; code?: string }
  ) => {
    const nextVariants = colorVariants.map((v, i) => {
      if (i !== vIdx) return v;
      const prevCode = formatColorSkuCode(v.name, v.code);
      const nextName = updates.name !== undefined ? updates.name : v.name;
      const nextCode =
        updates.code !== undefined ? updates.code : formatColorSkuCode(nextName);
      const updatedSizes = (v.sizes || []).map((s) => {
        const prevAutoSku = formatVariantSku(
          primaryCategory,
          v.name,
          s.size,
          styleSequence,
          prevCode
        );
        const shouldRegen = !s.sku || s.sku === prevAutoSku;
        return {
          ...s,
          sku: shouldRegen
            ? formatVariantSku(primaryCategory, nextName, s.size, styleSequence, nextCode)
            : s.sku,
        };
      });
      const prevAutoColorSku = v.sizes?.[0]
        ? formatVariantSku(primaryCategory, v.name, v.sizes[0].size, styleSequence, prevCode)
        : formatVariantSku(primaryCategory, v.name, "FS", styleSequence, prevCode);
      const nextColorSku =
        !v.sku || v.sku === prevAutoColorSku
          ? updatedSizes[0]?.sku ||
            formatVariantSku(primaryCategory, nextName, "FS", styleSequence, nextCode)
          : v.sku;
      return { ...v, name: nextName, code: nextCode, sku: nextColorSku, sizes: updatedSizes };
    });
    onChange({ color_variants: nextVariants });
  };

  const applySizesAcrossAll = (nextSizes: string[], nextInv: Record<string, number>) => {
    if (colorVariants.length === 0) {
      const total = computeTotalStock(nextSizes, nextInv, colorVariants);
      onChange({
        available_sizes: nextSizes,
        size_inventory: nextInv,
        stock_count: String(total),
      });
      return;
    }
    // Preserve custom per-colour sizes when colours already exist; only update default master sizes
    onChange({
      available_sizes: nextSizes,
      size_inventory: nextInv,
    });
  };

  const handleForceSyncDefaultsToAllColours = () => {
    const syncedVariants = colorVariants.map((v) =>
      syncVariantSizesWithMaster(v, availableSizes, sizeInventory, primaryCategory, styleSequence)
    );
    const nextInv = computeSizeInventory(availableSizes, sizeInventory, syncedVariants);
    onChange({
      available_sizes: deriveUnionSizes(availableSizes, syncedVariants),
      size_inventory: nextInv,
      color_variants: syncedVariants,
      stock_count: String(computeTotalStock(availableSizes, nextInv, syncedVariants)),
    });
    showToast("Applied default sizes to all colours.");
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
        sku: initialSizes[0]?.sku || formatVariantSku(primaryCategory, shadeName || `Shade${colorVariants.length + 1}`, "FS", styleSequence, shadeCode),
        image_url: "",
        gallery_images: [],
        sizes: initialSizes,
        stock: initialSizes.reduce((s, x) => s + x.stock, 0),
      },
    ];
    const unionSizes = deriveUnionSizes(availableSizes, nextVariants);
    onChange({
      available_sizes: unionSizes,
      color_variants: nextVariants,
      size_inventory: computeSizeInventory(unionSizes, sizeInventory, nextVariants),
      stock_count: String(computeTotalStock(unionSizes, sizeInventory, nextVariants)),
    });
  };

  const handleAddSizeToColour = (vIdx: number, rawSize: string) => {
    const sizeLabel = rawSize.trim();
    const variant = colorVariants[vIdx];
    if (!variant || !sizeLabel) return;
    const existing = variant.sizes || [];
    if (existing.some((s) => s.size.trim().toLowerCase() === sizeLabel.toLowerCase())) {
      showToast(`"${sizeLabel}" is already added for ${variant.name || `Colour #${vIdx + 1}`}.`, "error");
      return;
    }
    const defaultQty = Math.max(0, parseInt(bulkStockInput, 10) || 10);
    const colCode = formatColorSkuCode(variant.name, variant.code);
    const newEntry: AdminColorVariantSize = {
      size: sizeLabel,
      stock: defaultQty,
      sku: formatVariantSku(
        primaryCategory,
        variant.name || `Shade${vIdx + 1}`,
        sizeLabel,
        styleSequence,
        colCode
      ),
    };
    const nextVariants = colorVariants.map((v, i) => {
      if (i !== vIdx) return v;
      const nextSizes = [...(v.sizes || []), newEntry];
      return {
        ...v,
        code: colCode,
        sizes: nextSizes,
        stock: nextSizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock) || 0), 0),
      };
    });
    const unionSizes = deriveUnionSizes(availableSizes, nextVariants);
    onChange({
      available_sizes: unionSizes,
      color_variants: nextVariants,
      size_inventory: computeSizeInventory(unionSizes, sizeInventory, nextVariants),
      stock_count: String(computeTotalStock(unionSizes, sizeInventory, nextVariants)),
    });
    setPerColorSizeInputs((prev) => ({ ...prev, [vIdx]: "" }));
  };

  const handleApplyPresetToColour = (vIdx: number, presetSizes: string[], defaultStock: number) => {
    const variant = colorVariants[vIdx];
    if (!variant) return;
    const existingMap = new Map((variant.sizes || []).map((s) => [s.size.trim().toLowerCase(), s]));
    const colCode = formatColorSkuCode(variant.name, variant.code);
    const nextSizes: AdminColorVariantSize[] = presetSizes.map((sz) => {
      const prev = existingMap.get(sz.trim().toLowerCase());
      return {
        size: sz,
        stock: prev ? prev.stock : defaultStock,
        sku: prev?.sku || formatVariantSku(primaryCategory, variant.name || `Shade${vIdx + 1}`, sz, styleSequence, colCode),
      };
    });
    const nextVariants = colorVariants.map((v, i) =>
      i === vIdx
        ? {
            ...v,
            code: colCode,
            sizes: nextSizes,
            stock: nextSizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock) || 0), 0),
          }
        : v
    );
    const unionSizes = deriveUnionSizes(availableSizes, nextVariants);
    onChange({
      available_sizes: unionSizes,
      color_variants: nextVariants,
      size_inventory: computeSizeInventory(unionSizes, sizeInventory, nextVariants),
      stock_count: String(computeTotalStock(unionSizes, sizeInventory, nextVariants)),
    });
  };

  const handleApplyBulkStock = () => {
    const qty = Math.max(0, parseInt(bulkStockInput, 10) || 0);
    const nextInv: Record<string, number> = {};
    for (const sz of availableSizes) nextInv[sz] = qty;
    const nextVariants = colorVariants.map((v) => {
      if (!v.sizes || v.sizes.length === 0) {
        return { ...v, stock: qty };
      }
      const sizes = v.sizes.map((s) => ({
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

  const handleUploadColourPhotos = async (vIdx: number, files: FileList | File[] | null) => {
    const fileArray = files ? Array.from(files) : [];
    if (fileArray.length === 0) return;
    const variant = colorVariants[vIdx];
    if (!variant) return;

    setUploadingColorVariantIdx(vIdx);
    const uploadedUrls: string[] = [];
    let lastErrorMessage: string | null = null;
    try {
      const headers = getUploadAuthHeaders ? await getUploadAuthHeaders() : {};
      for (let i = 0; i < fileArray.length; i++) {
        const preparedFile = await prepareImageForUpload(fileArray[i]);
        const formData = new FormData();
        formData.append("file", preparedFile);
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
        const { data, errorMessage } = await readUploadResponse(
          res,
          "Failed to upload photo(s) for colour"
        );
        if (res.status === 401) {
          onAuthExpired?.();
          throw new Error(
            (typeof data.error === "string" && data.error) ||
              "Admin session expired. Please sign in again to continue."
          );
        }
        if (res.ok && data.success && typeof data.url === "string" && data.url) {
          uploadedUrls.push(data.url);
        } else if (errorMessage) {
          lastErrorMessage = errorMessage;
        }
      }

      if (uploadedUrls.length === 0) {
        throw new Error(lastErrorMessage || "Failed to upload photo(s) for colour");
      }

      const existingGallery = Array.isArray(variant.gallery_images)
        ? variant.gallery_images.filter(Boolean)
        : [];
      const baseImageSet = new Set(
        [mainImageUrl, ...(baseGalleryImages || [])].filter(Boolean)
      );
      const isDuplicateCoverFallback = Boolean(
        mainImageUrl &&
          variant.image_url === mainImageUrl &&
          colorVariants.some((other, oi) => oi < vIdx && other.image_url === mainImageUrl) &&
          existingGallery.every((u) => baseImageSet.has(u))
      );
      const nextPrimary = isDuplicateCoverFallback
        ? uploadedUrls[0]
        : variant.image_url || uploadedUrls[0];
      const mergedGallery = isDuplicateCoverFallback
        ? uploadedUrls
        : Array.from(
            new Set([
              ...(nextPrimary ? [nextPrimary] : []),
              ...existingGallery,
              ...uploadedUrls,
            ])
          );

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
  const unitLabel = availableSizes.length === 1 ? unitNoun.toLowerCase() : unitNounPlural.toLowerCase();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* Step 1: Master Sizes + Quick Fill */}
      {(section === "all" || section === "sizes") && (
      <div style={{ padding: "14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
          <label style={{ fontSize: "11.5px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            {section === "all" ? "1. " : ""}{unitNounPlural} &amp; Stock ({availableSizes.length} {unitLabel})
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
                {colorVariants.length === 0 && availableSizes.length > 1 && (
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
                    if (colorVariants.length === 0) {
                      onChange({
                        available_sizes: nextSizes,
                        size_inventory: nextInv,
                        stock_count: String(computeTotalStock(nextSizes, nextInv, colorVariants)),
                      });
                    } else {
                      onChange({
                        available_sizes: nextSizes,
                        size_inventory: nextInv,
                      });
                    }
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
            {colorVariants.length > 0 && (
              <button
                type="button"
                onClick={handleForceSyncDefaultsToAllColours}
                style={{
                  padding: "6px 10px",
                  borderRadius: "6px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  color: "#543E2E",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Apply Defaults to All Colours
              </button>
            )}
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
      )}

      {/* Step 2: Vertical-Specific Variants, Photos & Auto SKUs */}
      {(section === "all" || section === "variants") && (
      <div style={{ padding: "16px", backgroundColor: "#FCFAF7", borderRadius: "10px", border: "1px solid #E8DED3" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px", gap: "10px", flexWrap: "wrap" }}>
          <div>
            <label style={{ fontSize: "11.5px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.06em", display: "block" }}>
              {section === "all" ? "2. " : ""}{variantNounPlural}, {unitNounPlural}, Stock &amp; SKUs ({colorVariants.length})
            </label>
            <span style={{ fontSize: "11px", color: "#6E5B4E", lineHeight: "1.4", display: "block", marginTop: "2px" }}>
              {isPerfume
                ? "Each edition can have its own volumes, photos, stock counts, and SKUs."
                : isJewelry
                ? "Each finish can have its own sizes, photos, stock counts, and SKUs."
                : "Each colour can have its own sizes, photos, stock counts, and SKUs."}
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
              const variantSizes = variant.sizes || [];
              const variantTotalStock =
                variantSizes.length > 0
                  ? variantSizes.reduce((acc, s) => acc + Math.max(0, Number(s.stock) || 0), 0)
                  : Math.max(0, Number(variant.stock) || 0);
              const variantSkuCount =
                variantSizes.length > 0
                  ? variantSizes.length
                  : variant.sku || variant.name
                  ? 1
                  : 0;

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
                          color: "#543E2E",
                          backgroundColor: "#FAF7F2",
                          border: "1px solid #E8DED3",
                          padding: "2px 7px",
                          borderRadius: "999px",
                        }}
                      >
                        {variantSizes.length} {variantSizes.length === 1 ? unitNoun.toLowerCase() : unitNounPlural.toLowerCase()} · {variantSkuCount} {variantSkuCount === 1 ? "SKU" : "SKUs"}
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
                        const unionSizes = deriveUnionSizes(availableSizes, nextVariants);
                        onChange({
                          available_sizes: unionSizes,
                          color_variants: nextVariants,
                          size_inventory: computeSizeInventory(unionSizes, sizeInventory, nextVariants),
                          stock_count: String(computeTotalStock(unionSizes, sizeInventory, nextVariants)),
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
                          updateVariantIdentityAndSkus(vIdx, {
                            name: val,
                            code: formatColorSkuCode(val),
                          });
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
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#866951", marginBottom: "4px", whiteSpace: "nowrap" }}>
                        Short Code
                      </label>
                      <input
                        type="text"
                        maxLength={3}
                        value={variant.code ?? effectiveCode}
                        onChange={(e) => {
                          const codeVal = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
                          updateVariantIdentityAndSkus(vIdx, { code: codeVal });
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
                            accept="image/jpeg,image/png,image/webp,image/jpg,image/avif,image/heic,image/heif"
                            disabled={uploadingColorVariantIdx === vIdx}
                            onChange={(e) => {
                              const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
                              e.target.value = "";
                              void handleUploadColourPhotos(vIdx, selectedFiles);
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
                          const trimmed = val.trim();
                          onChange({
                            color_variants: colorVariants.map((v, i) => {
                              if (i !== vIdx) return v;
                              const prevUrl = (v.image_url || "").trim();
                              const baseGallery = (v.gallery_images || []).filter(
                                (u) => u && u !== prevUrl && u !== trimmed
                              );
                              return {
                                ...v,
                                image_url: val,
                                gallery_images: trimmed ? [trimmed, ...baseGallery] : baseGallery,
                              };
                            }),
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
                      <div style={{ marginTop: "4px" }}>
                        {galleryList.length > 1 && (
                          <div style={{ fontSize: "10px", color: "#866951", marginBottom: "5px" }}>
                            Drag photos to reorder · 1st photo is MAIN (or click any photo to make MAIN)
                          </div>
                        )}
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                        {galleryList.map((imgUrl, gIdx) => {
                          const isPrimary = imgUrl === variant.image_url;
                          const isDragging =
                            draggingVariantImg?.vIdx === vIdx && draggingVariantImg?.gIdx === gIdx;
                          const isDragOver =
                            dragOverVariantImg?.vIdx === vIdx &&
                            dragOverVariantImg?.gIdx === gIdx &&
                            draggingVariantImg?.gIdx !== gIdx;
                          return (
                            <div
                              key={`${imgUrl}-${gIdx}`}
                              draggable
                              onDragStart={(e) => {
                                setDraggingVariantImg({ vIdx, gIdx });
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", `${vIdx}:${gIdx}`);
                              }}
                              onDragOver={(e) => {
                                if (draggingVariantImg?.vIdx === vIdx && draggingVariantImg.gIdx !== gIdx) {
                                  e.preventDefault();
                                  e.dataTransfer.dropEffect = "move";
                                  if (dragOverVariantImg?.vIdx !== vIdx || dragOverVariantImg?.gIdx !== gIdx) {
                                    setDragOverVariantImg({ vIdx, gIdx });
                                  }
                                }
                              }}
                              onDragLeave={() => {
                                if (dragOverVariantImg?.vIdx === vIdx && dragOverVariantImg?.gIdx === gIdx) {
                                  setDragOverVariantImg(null);
                                }
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                const fromGIdx =
                                  draggingVariantImg?.vIdx === vIdx ? draggingVariantImg.gIdx : null;
                                setDraggingVariantImg(null);
                                setDragOverVariantImg(null);
                                if (fromGIdx === null || fromGIdx === gIdx) return;
                                const reordered = reorderStringList(galleryList, fromGIdx, gIdx);
                                onChange({
                                  color_variants: colorVariants.map((v, i) =>
                                    i === vIdx
                                      ? {
                                          ...v,
                                          image_url: reordered[0] || v.image_url,
                                          gallery_images: reordered,
                                        }
                                      : v
                                  ),
                                });
                              }}
                              onDragEnd={() => {
                                setDraggingVariantImg(null);
                                setDragOverVariantImg(null);
                              }}
                              style={{
                                position: "relative",
                                width: "54px",
                                height: "68px",
                                borderRadius: "6px",
                                overflow: "hidden",
                                border: isDragOver
                                  ? "2px dashed #261B13"
                                  : isPrimary
                                  ? "2px solid #866951"
                                  : "1px solid #CFBEAD",
                                backgroundColor: "#F2EBE3",
                                opacity: isDragging ? 0.45 : 1,
                                transform: isDragOver ? "scale(1.06)" : "none",
                                cursor: "grab",
                                transition: "transform 0.15s ease, opacity 0.15s ease, border 0.15s ease",
                              }}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={imgUrl}
                                alt={`${variant.name} ${gIdx + 1}`}
                                onClick={() => {
                                  const reorderedGallery = [
                                    imgUrl,
                                    ...galleryList.filter((u) => u !== imgUrl),
                                  ];
                                  onChange({
                                    color_variants: colorVariants.map((v, i) =>
                                      i === vIdx
                                        ? { ...v, image_url: imgUrl, gallery_images: reorderedGallery }
                                        : v
                                    ),
                                  });
                                }}
                                title="Drag to reorder · Click to set as primary photo for this colour"
                                style={{ width: "100%", height: "100%", objectFit: "cover", cursor: "grab" }}
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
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
                      </div>
                    )}
                  </div>

                  {/* Independent Per-Colour Sizes, Stock Counts & SKUs */}
                  <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "1px dashed #E8DED3" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                          {unitNounPlural}, Stock &amp; SKUs ({variantSizes.length})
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
                          Total: {variantTotalStock} pcs · {variantSkuCount} {variantSkuCount === 1 ? "SKU" : "SKUs"}
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "5px", flexWrap: "wrap" }}>
                        {filteredSizePresets.slice(0, 3).map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => handleApplyPresetToColour(vIdx, preset.sizes, preset.defaultStock)}
                            style={{
                              fontSize: "10px",
                              padding: "3px 7px",
                              borderRadius: "4px",
                              border: "1px solid #E8DED3",
                              backgroundColor: "#FAF7F2",
                              color: "#5A4535",
                              cursor: "pointer",
                              fontWeight: 600,
                            }}
                          >
                            {preset.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const merged = mergeDefaultSizesIntoVariant(
                              variant,
                              availableSizes,
                              sizeInventory,
                              primaryCategory,
                              styleSequence
                            );
                            const nextVariants = colorVariants.map((v, i) => (i === vIdx ? merged : v));
                            const unionSizes = deriveUnionSizes(availableSizes, nextVariants);
                            onChange({
                              available_sizes: unionSizes,
                              color_variants: nextVariants,
                              size_inventory: computeSizeInventory(unionSizes, sizeInventory, nextVariants),
                              stock_count: String(computeTotalStock(unionSizes, sizeInventory, nextVariants)),
                            });
                          }}
                          title="Add any missing product default sizes without removing this colour's existing sizes"
                          style={{
                            fontSize: "10px",
                            padding: "3px 7px",
                            borderRadius: "4px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FFFFFF",
                            color: "#866951",
                            cursor: "pointer",
                            fontWeight: 600,
                          }}
                        >
                          + Copy Defaults
                        </button>
                      </div>
                    </div>

                    {/* Add a custom size just for this colour */}
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center", marginBottom: "10px" }}>
                      <input
                        type="text"
                        value={perColorSizeInputs[vIdx] || ""}
                        onChange={(e) =>
                          setPerColorSizeInputs((prev) => ({ ...prev, [vIdx]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddSizeToColour(vIdx, perColorSizeInputs[vIdx] || "");
                          }
                        }}
                        placeholder={
                          isPerfume
                            ? `Add volume for ${variant.name || `edition #${vIdx + 1}`} (e.g. 50 ml)`
                            : `Add size for ${variant.name || `colour #${vIdx + 1}`} (e.g. M, XL, 42)`
                        }
                        style={{
                          flex: "1 1 200px",
                          minWidth: 0,
                          padding: "6px 10px",
                          borderRadius: "6px",
                          border: "1px solid #CFBEAD",
                          backgroundColor: "#FFFFFF",
                          fontSize: "12px",
                          color: "#261B13",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleAddSizeToColour(vIdx, perColorSizeInputs[vIdx] || "")}
                        style={{
                          padding: "6px 12px",
                          borderRadius: "6px",
                          backgroundColor: "#866951",
                          color: "#FFFFFF",
                          border: "none",
                          fontSize: "11.5px",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        + Add {unitNoun}
                      </button>
                    </div>

                    {variantSizes.length === 0 ? (
                      <div className="admin-form-grid-2" style={{ padding: "10px", borderRadius: "8px", backgroundColor: "#FAF7F2", border: "1px solid #E8DED3" }}>
                        <div>
                          <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            {variantNoun} Stock (pcs)
                          </label>
                          <input
                            type="number"
                            min="0"
                            aria-label={`${variant.name || `Colour ${vIdx + 1}`} stock`}
                            value={variant.stock ?? 0}
                            onChange={(e) => {
                              const num = Math.max(0, parseInt(e.target.value, 10) || 0);
                              const nextVariants = colorVariants.map((v, i) =>
                                i === vIdx ? { ...v, stock: num } : v
                              );
                              onChange({
                                color_variants: nextVariants,
                                stock_count: String(computeTotalStock(availableSizes, sizeInventory, nextVariants)),
                              });
                            }}
                            style={{
                              width: "100%",
                              padding: "6px 8px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "12.5px",
                              fontWeight: 700,
                              color: "#261B13",
                            }}
                          />
                        </div>
                        <div>
                          <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            {variantNoun} SKU
                          </label>
                          <input
                            type="text"
                            aria-label={`${variant.name || `Colour ${vIdx + 1}`} SKU`}
                            value={
                              variant.sku ??
                              formatVariantSku(primaryCategory, variant.name, "FS", styleSequence, effectiveCode)
                            }
                            onChange={(e) => {
                              const skuVal = e.target.value.toUpperCase();
                              onChange({
                                color_variants: colorVariants.map((v, i) =>
                                  i === vIdx ? { ...v, sku: skuVal } : v
                                ),
                              });
                            }}
                            style={{
                              width: "100%",
                              padding: "6px 8px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "12px",
                              fontFamily: "monospace",
                              color: "#261B13",
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                    <div className="admin-variant-sku-grid">
                      {variantSizes.map((szObj, szIdx) => {
                        const autoSku =
                          szObj.sku ??
                          formatVariantSku(primaryCategory, variant.name, szObj.size, styleSequence, effectiveCode);
                        const isOos = Number(szObj.stock) === 0;
                        return (
                          <div
                            key={`${szObj.size}-${szIdx}`}
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: "6px",
                              padding: "8px 10px",
                              borderRadius: "8px",
                              backgroundColor: isOos ? "#FEF2F2" : "#FAF7F2",
                              border: isOos ? "1px solid #FCA5A5" : "1px solid #E8DED3",
                              fontSize: "11.5px",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                              <span style={{ fontWeight: 700, color: "#261B13", fontSize: "12px" }}>
                                {szObj.size}
                              </span>
                              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                <span style={{ fontSize: "10px", color: "#866951", fontWeight: 600 }}>Qty</span>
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
                                    const unionSizes = deriveUnionSizes(availableSizes, nextVariants);
                                    onChange({
                                      available_sizes: unionSizes,
                                      color_variants: nextVariants,
                                      size_inventory: computeSizeInventory(unionSizes, sizeInventory, nextVariants),
                                      stock_count: String(computeTotalStock(unionSizes, sizeInventory, nextVariants)),
                                    });
                                  }}
                                  style={{
                                    width: "52px",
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
                                <button
                                  type="button"
                                  title={`Remove ${szObj.size} from ${variant.name || `Colour #${vIdx + 1}`}`}
                                  aria-label={`Remove ${szObj.size} from ${variant.name || `Colour ${vIdx + 1}`}`}
                                  onClick={() => {
                                    const nextVariants = colorVariants.map((v, i) => {
                                      if (i !== vIdx) return v;
                                      const nextSizes = (v.sizes || []).filter((_, si) => si !== szIdx);
                                      const colCode = formatColorSkuCode(v.name, v.code);
                                      return {
                                        ...v,
                                        ...(nextSizes.length === 0
                                          ? { sku: formatVariantSku(primaryCategory, v.name, "FS", styleSequence, colCode) }
                                          : {}),
                                        sizes: nextSizes,
                                        stock: nextSizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock) || 0), 0),
                                      };
                                    });
                                    const unionSizes = deriveUnionSizes(availableSizes, nextVariants);
                                    onChange({
                                      available_sizes: unionSizes,
                                      color_variants: nextVariants,
                                      size_inventory: computeSizeInventory(unionSizes, sizeInventory, nextVariants),
                                      stock_count: String(computeTotalStock(unionSizes, sizeInventory, nextVariants)),
                                    });
                                  }}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    color: "#B91C1C",
                                    cursor: "pointer",
                                    fontSize: "11px",
                                    padding: "2px 4px",
                                    lineHeight: 1,
                                    fontWeight: 700,
                                  }}
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                            <input
                              type="text"
                              aria-label={`${variant.name || `Colour ${vIdx + 1}`} ${szObj.size} SKU`}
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
                              placeholder="SKU (e.g. AVS-DRS-RED-M-0001)"
                              title="Variant SKU (AVS-CAT-COL-SIZE-0001)"
                              style={{
                                width: "100%",
                                padding: "4px 6px",
                                border: "1px solid #E8DED3",
                                borderRadius: "4px",
                                fontSize: "10.5px",
                                fontFamily: "monospace",
                                color: "#5A4535",
                                backgroundColor: "#FFFFFF",
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
