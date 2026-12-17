import type { Product, ProductCategory, ColorVariant, ProductType, ProductSizeChart } from "../types/product.ts";
import {
  OCCASIONS_LIST,
  PRODUCT_CATEGORIES,
  SECONDARY_SECTION_CATEGORIES,
  SECONDARY_SECTION_ROUTES,
  SUBCATEGORIES_BY_SECTION,
} from "../types/product.ts";

interface ExtractedMeta {
  occasion_tags?: string[];
  color_variants?: ColorVariant[];
  sales_count?: number;
  product_type?: ProductType;
}

/**
 * Parses embedded JSON metadata from a description string if present.
 * Format: <!--meta:{"occasion_tags":[...],"sales_count":...}-->
 */
export function extractMetaFromDescription(description?: string): ExtractedMeta {
  if (!description) return {};
  const match = description.match(/<!--meta:(.*?)-->/);
  if (!match || !match[1]) return {};
  try {
    return JSON.parse(match[1]);
  } catch {
    return {};
  }
}

/**
 * Known local image assets stored directly in /public/images/
 */
const LOCAL_IMAGE_FILES = new Set([
  "account_hero.jpg",
  "avsaraa_wordmark.png",
  "botanical_flowers.jpg",
  "desktop_hero_cinematic_1.jpg",
  "desktop_hero_cinematic_2.jpg",
  "desktop_hero_cinematic_3.jpg",
  "occasion_everyday.jpg",
  "occasion_festive.jpg",
  "occasion_haldi.jpg",
  "occasion_memorial.jpg",
  "occasion_party.jpg",
  "occasion_traditional.jpg",
  "occasion_wedding.jpg",
  "memorial_white_anarkali.jpg",
  "memorial_white_linen_dress.jpg",
  "saree_model_hero.jpg",
  "section_mens.jpg",
  "section_perfumes.jpg",
  "section_jewelry.jpg",
]);

/**
 * Dedicated product placeholder
 */
const PRODUCT_FALLBACK_IMAGE = "/images/botanical_flowers.jpg";

/**
 * Resolves product image URLs. Cloudflare, Supabase CDN, and external HTTPS URLs are returned directly.
 */
export function resolveProductImage(url?: string): string {
  const trimmed = typeof url === "string" ? url.trim() : "";
  if (!trimmed || trimmed === "/images/placeholder.jpg") return PRODUCT_FALLBACK_IMAGE;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;

  try {
    const filename = trimmed.split("/").pop()?.split("?")[0] || "";
    // Only resolve local app files if explicitly a local filename without path
    if (filename && LOCAL_IMAGE_FILES.has(filename)) {
      return `/images/${filename}`;
    }
  } catch {
    // fallback to original url
  }

  return trimmed;
}

/**
 * Returns clean user-facing description text without internal metadata comments.
 */
export function cleanDescription(description?: string): string {
  if (!description) return "";
  return description.replace(/<!--meta:.*?-->/g, "").trim();
}

const VALID_CATEGORY_SET = new Set<string>(PRODUCT_CATEGORIES);

const CATEGORY_ALIASES: Record<string, ProductCategory> = {
  saree: "Sarees",
  sarees: "Sarees",
  dress: "Dresses",
  dresses: "Dresses",
  "co-ords": "Co-ord Set",
  "co-ord": "Co-ord Set",
  "co ord": "Co-ord Set",
  "coord set": "Co-ord Set",
  "co-ord set": "Co-ord Set",
  "co ord set": "Co-ord Set",
  anarkali: "Anarkali",
  anarkalis: "Anarkali",
  gown: "Gown",
  gowns: "Gown",
  lehnga: "Lehenga",
  lehenga: "Lehenga",
  lehengas: "Lehenga",
  "chaniya choli": "Chaniya Choli",
  "short kurti": "Short Kurti",
  "indo western": "Indo Western",
  "indo-western": "Indo Western",
  "2-piece": "2-Piece",
  "2 piece": "2-Piece",
  "2 - piece": "2-Piece",
  "3-piece": "3-Piece",
  "3 piece": "3-Piece",
  "3 - piece": "3-Piece",
  "top wear": "Top Wear",
  topwear: "Top Wear",
  "bottom wear": "Bottom Wear",
  bottomwear: "Bottom Wear",
  "men's wear": "Men's Wear",
  "mens wear": "Men's Wear",
  mens: "Men's Wear",
  perfume: "Perfumes",
  perfumes: "Perfumes",
  jewelry: "Jewelry",
  jewellery: "Jewelry",
  "new arrivals": "New Arrivals",
  "occasion wear": "Occasion Wear",
};

/**
 * Canonicalizes a raw or legacy category string (e.g. "Co-ords" -> "Co-ord Set", "Lehnga" -> "Lehenga").
 */
export function canonicalizeCategoryName(raw?: string | null): ProductCategory | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (VALID_CATEGORY_SET.has(trimmed)) return trimmed as ProductCategory;
  return CATEGORY_ALIASES[trimmed.toLowerCase()] || null;
}

/**
 * Resolves all assigned categories for a product (primary category first, deduplicated).
 */
export function getProductCategories(
  product: Pick<Product, "category" | "categories" | "specifications">
): ProductCategory[] {
  const specCategories = Array.isArray((product.specifications as Record<string, unknown> | undefined)?.categories)
    ? ((product.specifications as Record<string, unknown>).categories as unknown[])
    : [];
  const rawList = [
    product.category,
    ...(Array.isArray(product.categories) ? product.categories : []),
    ...specCategories,
  ];
  const unique: ProductCategory[] = [];
  for (const item of rawList) {
    if (typeof item === "string") {
      const canonical = canonicalizeCategoryName(item);
      if (canonical && !unique.includes(canonical)) {
        unique.push(canonical);
      }
    }
  }
  if (unique.length > 0) return unique;
  const fallback = canonicalizeCategoryName(product.category);
  return fallback ? [fallback] : product.category ? [product.category] : [];
}

const SUBCATEGORY_ALIASES: Record<string, string> = {
  earings: "Earrings",
  earrings: "Earrings",
  jhumkhas: "Jhumkas",
  jhumkas: "Jhumkas",
  rings: "Ring",
  ring: "Ring",
  bracelets: "Bracelet",
  bracelet: "Bracelet",
  necklaces: "Necklace",
  necklace: "Necklace",
  set: "Set",
  "jewelry set": "Set",
  kurta: "Kurta",
  jodhpuri: "Jodhpuri",
  "kurta set": "Kurta Set",
  "indo - western": "Indo-Western",
  "indo-western": "Indo-Western",
  "indo western": "Indo-Western",
  pathani: "Pathani",
  "short kurta": "Short Kurta",
  "top wear": "Top Wear",
  "bottom wear": "Bottom Wear",
};

/**
 * Canonicalizes a sub-category label for Men's Wear or Jewelry.
 */
export function canonicalizeSubcategoryName(
  raw?: string | null,
  sectionCategory?: ProductCategory | string
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const allowed = sectionCategory ? SUBCATEGORIES_BY_SECTION[sectionCategory as ProductCategory] : undefined;
  if (allowed) {
    const direct = allowed.find((item) => item.toLowerCase() === lower);
    if (direct) return direct;
    const mapped = SUBCATEGORY_ALIASES[lower];
    if (mapped && allowed.includes(mapped)) return mapped;
    return null;
  }
  return SUBCATEGORY_ALIASES[lower] || trimmed;
}

/**
 * Resolves all assigned sub-categories for a product (scoped to Men's Wear or Jewelry).
 */
export function getProductSubcategories(
  product: Pick<Product, "category" | "categories" | "subcategories" | "specifications">
): string[] {
  const primaryCategory =
    getProductCategories(product)[0] ||
    canonicalizeCategoryName(product.category) ||
    product.category;
  if (primaryCategory !== "Men's Wear" && primaryCategory !== "Jewelry") {
    return [];
  }
  const specs = product.specifications as Record<string, unknown> | undefined;
  const specSubs = Array.isArray(specs?.subcategories) ? (specs.subcategories as unknown[]) : [];
  const specSingle = typeof specs?.subcategory === "string" ? [specs.subcategory] : [];
  const rawList = [
    ...(Array.isArray(product.subcategories) ? product.subcategories : []),
    ...specSingle,
    ...specSubs,
  ];
  const unique: string[] = [];
  for (const item of rawList) {
    if (typeof item === "string") {
      const canonical = canonicalizeSubcategoryName(item, primaryCategory);
      if (canonical && !unique.includes(canonical)) {
        unique.push(canonical);
      }
    }
  }
  return unique;
}

/**
 * Checks whether a product matches a target sub-category label.
 */
export function productMatchesSubcategory(
  product: Pick<Product, "category" | "categories" | "subcategories" | "specifications">,
  targetSubcategory?: string | null
): boolean {
  if (!targetSubcategory) return true;
  const trimmed = targetSubcategory.trim();
  if (!trimmed || trimmed.toLowerCase() === "all") return true;
  const primaryCategory =
    getProductCategories(product)[0] ||
    canonicalizeCategoryName(product.category) ||
    product.category;
  const target = (
    canonicalizeSubcategoryName(trimmed, primaryCategory) || trimmed
  ).toLowerCase();
  return getProductSubcategories(product).some((sub) => sub.toLowerCase() === target);
}

const SECONDARY_SECTION_SET = new Set<string>(SECONDARY_SECTION_CATEGORIES);

/**
 * Returns true if the product belongs to the main Women's Apparel catalog (/products).
 * Products whose primary category is a secondary section (Men's Wear, Perfumes, Jewelry)
 * are excluded so /products stays strictly scoped to Women's Apparel.
 */
export function isWomenApparelProduct(
  product: Pick<Product, "category" | "categories" | "specifications">
): boolean {
  const cats = getProductCategories(product);
  if (cats.length === 0) return true;
  if (SECONDARY_SECTION_SET.has(cats[0])) {
    return false;
  }
  return cats.some((c) => !SECONDARY_SECTION_SET.has(c));
}

/**
 * Returns the canonical collection route for a product's primary category.
 */
export function getCategoryRouteHref(category?: string | null): string {
  if (!category) return "/products";
  return SECONDARY_SECTION_ROUTES[category] || `/products?category=${encodeURIComponent(category)}`;
}

/**
 * Checks whether a product belongs to a target category (supporting multiple categories per SKU).
 */
export function productMatchesCategory(
  product: Pick<Product, "category" | "categories" | "specifications">,
  targetCategory?: string | null
): boolean {
  if (!targetCategory) return true;
  const trimmed = targetCategory.trim();
  if (!trimmed || trimmed.toLowerCase() === "all") return true;
  const target = (canonicalizeCategoryName(trimmed) || trimmed).toLowerCase();
  return getProductCategories(product).some((cat) => cat.toLowerCase() === target);
}

/**
 * Normalizes a product record, ensuring occasion_tags, categories, color_variants, sales_count,
 * and product_type are available whether they were retrieved from native columns
 * or extracted from description metadata.
 */
export function normalizeProduct(raw: Product): Product {
  const meta = extractMetaFromDescription(raw.description);
  const categories = getProductCategories(raw);
  const subcategories = getProductSubcategories(raw);

  const occasion_tags =
    Array.isArray(raw.occasion_tags) && raw.occasion_tags.length > 0
      ? raw.occasion_tags
      : meta.occasion_tags || [];

  const color_variants = (
    Array.isArray(raw.color_variants) && raw.color_variants.length > 0
      ? raw.color_variants
      : meta.color_variants || []
  ).map((v) => {
    const rawImg = typeof v.image_url === "string" ? v.image_url.trim() : "";
    const rawPrimary = typeof v.primary_image === "string" ? v.primary_image.trim() : "";
    const resolvedImg = rawImg ? resolveProductImage(rawImg) : undefined;
    const resolvedPrimary = rawPrimary ? resolveProductImage(rawPrimary) : resolvedImg;
    const resolvedGallery = Array.isArray(v.gallery_images)
      ? v.gallery_images
          .filter((img): img is string => typeof img === "string" && img.trim().length > 0)
          .map((img) => resolveProductImage(img.trim()))
      : undefined;

    return {
      ...v,
      image_url: resolvedImg || resolvedPrimary,
      primary_image: resolvedPrimary,
      gallery_images: resolvedGallery,
    };
  });

  const sales_count =
    typeof raw.sales_count === "number" && raw.sales_count > 0
      ? raw.sales_count
      : typeof meta.sales_count === "number"
      ? meta.sales_count
      : 0;

  const product_type = raw.product_type || meta.product_type || "standalone";

  return {
    ...raw,
    category: categories[0] || raw.category,
    categories,
    ...(subcategories.length > 0 ? { subcategories } : {}),
    image_url: resolveProductImage(raw.image_url),
    occasion_tags,
    color_variants,
    sales_count,
    product_type,
    sku:
      raw.sku ||
      (typeof (raw.specifications as Record<string, unknown> | undefined)?.sku === "string"
        ? String((raw.specifications as Record<string, unknown>).sku).trim()
        : undefined),
    hsn_code:
      raw.hsn_code ||
      (typeof (raw.specifications as Record<string, unknown> | undefined)?.hsn_code === "string"
        ? String((raw.specifications as Record<string, unknown>).hsn_code).trim()
        : undefined),
    gst_rate:
      typeof raw.gst_rate === "number"
        ? raw.gst_rate
        : typeof (raw.specifications as Record<string, unknown> | undefined)?.gst_rate === "number"
        ? Number((raw.specifications as Record<string, unknown>).gst_rate)
        : undefined,
    display_order:
      typeof raw.display_order === "number"
        ? raw.display_order
        : typeof (raw.specifications as Record<string, unknown> | undefined)?.display_order === "number"
        ? ((raw.specifications as Record<string, unknown>).display_order as number)
        : undefined,
    size_chart:
      sanitizeSizeChart(raw.size_chart) ||
      sanitizeSizeChart((raw.specifications as Record<string, unknown> | undefined)?.size_chart) ||
      undefined,
    description: cleanDescription(raw.description),
  };
}

/**
 * Resolves the primary display image URL for a colour variant.
 */
export function getColorVariantPrimaryImage(variant?: ColorVariant | null): string | undefined {
  if (!variant) return undefined;
  const raw =
    (typeof variant.primary_image === "string" && variant.primary_image.trim()) ||
    (typeof variant.image_url === "string" && variant.image_url.trim()) ||
    (Array.isArray(variant.gallery_images)
      ? variant.gallery_images.find((u) => typeof u === "string" && u.trim().length > 0)?.trim()
      : undefined);
  return raw ? resolveProductImage(raw) : undefined;
}

/**
 * Resolves the ordered gallery image list for a product and optional selected colour name.
 * Ensures a colour's primary image is shown first and ignores legacy fallback base galleries
 * when a colour has its own distinct image.
 */
export function getActiveProductGalleryImages(
  product: Pick<Product, "image_url" | "gallery_images" | "color_variants">,
  selectedColor?: string | null
): string[] {
  const basePrimary = resolveProductImage(product.image_url);
  const baseExtras = Array.isArray(product.gallery_images)
    ? product.gallery_images
        .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
        .map((u) => resolveProductImage(u.trim()))
    : [];
  const productGallery = Array.from(new Set([basePrimary, ...baseExtras].filter(Boolean)));

  const variants = Array.isArray(product.color_variants) ? product.color_variants : [];
  const normalizedSelected = typeof selectedColor === "string" ? selectedColor.trim().toLowerCase() : "";
  const selectedVariant = normalizedSelected
    ? variants.find((v) => (v.name || "").trim().toLowerCase() === normalizedSelected)
    : variants.length === 1
    ? variants[0]
    : undefined;

  if (!selectedVariant) {
    return productGallery;
  }

  const rawPrimary =
    (typeof selectedVariant.primary_image === "string" && selectedVariant.primary_image.trim()) ||
    (typeof selectedVariant.image_url === "string" && selectedVariant.image_url.trim()) ||
    "";
  const colorPrimary = rawPrimary ? resolveProductImage(rawPrimary) : "";

  const variantGallery = Array.isArray(selectedVariant.gallery_images)
    ? Array.from(
        new Set(
          selectedVariant.gallery_images
            .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
            .map((u) => resolveProductImage(u.trim()))
        )
      )
    : [];

  if (colorPrimary) {
    const matchesBaseGallery =
      (variantGallery.length === productGallery.length &&
        variantGallery.every((u, idx) => u === productGallery[idx])) ||
      (baseExtras.length > 0 &&
        variantGallery.length === baseExtras.length &&
        variantGallery.every((u, idx) => u === baseExtras[idx]));

    if (
      colorPrimary !== basePrimary &&
      (variantGallery.length === 0 || (matchesBaseGallery && !variantGallery.includes(colorPrimary)))
    ) {
      return [colorPrimary];
    }

    if (variantGallery.length > 0) {
      return Array.from(new Set([colorPrimary, ...variantGallery]));
    }

    return productGallery.length > 0
      ? Array.from(new Set([colorPrimary, ...productGallery]))
      : [colorPrimary];
  }

  if (variantGallery.length > 0) {
    return variantGallery;
  }

  return productGallery;
}

/**
 * Normalizes an array of products.
 */
export function normalizeProducts(products: Product[]): Product[] {
  return products.map(normalizeProduct);
}

/**
 * Formats a numeric price into INR currency string with symbol (e.g., ₹1,299 or ₹24,999)
 */
export function formatINR(price: number): string {
  const rounded = Math.round(price);
  return `₹${rounded.toLocaleString("en-IN")}`;
}

/**
 * Slug-to-tag mapping for URL matching
 */
const SLUG_TO_OCCASION: Record<string, string[]> = {
  everyday: ["everyday essentials", "daily wear", "everyday"],
  festive: ["festive edit", "festive"],
  wedding: ["wedding", "wedding guest"],
  "wedding-guest": ["wedding", "wedding guest"],
  "haldi-mehendi": ["haldi & mehendi", "haldi", "mehendi"],
  memorial: ["memorial ceremony", "memorial ceremony dresses", "memorial", "white dress", "white dresses"],
  party: ["party & special occasions", "party", "cocktail"],
};

const OCCASION_SLUG_ALIASES: Record<string, string> = {
  "wedding-guest": "wedding",
};

/**
 * Normalizes legacy occasion query slugs (e.g. "wedding-guest" -> "wedding")
 */
export function normalizeOccasionSlug(slug?: string | null): string | null {
  if (!slug) return null;
  const lower = slug.toLowerCase();
  return OCCASION_SLUG_ALIASES[lower] || slug;
}

/**
 * Checks if a product matches a given occasion slug
 */
export function productMatchesOccasion(product: Product, slug: string): boolean {
  if (!slug) return true;
  const targetKeywords = SLUG_TO_OCCASION[slug.toLowerCase()] || [slug.toLowerCase()];
  const tags = (product.occasion_tags || []).map((t) => t.toLowerCase());

  return targetKeywords.some((keyword) =>
    tags.some((tag) => tag.includes(keyword) || keyword.includes(tag))
  );
}

/**
 * Retrieves the display title for an occasion slug
 */
export function getOccasionTitleBySlug(slug: string): string {
  const normalized = normalizeOccasionSlug(slug)?.toLowerCase() || slug.toLowerCase();
  const found = OCCASIONS_LIST.find((o) => o.slug.toLowerCase() === normalized);
  return found ? found.title : slug;
}

export interface ProductDetailRow {
  label: string;
  value: string;
}

function cleanSpecString(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

/**
 * Breaks free-text or multi-line product description into structured table rows.
 * Supports "Label: Value" lines, pipe/bullet-separated pairs, and multi-sentence prose.
 */
export function parseDescriptionToDetailRows(description?: string | null): ProductDetailRow[] {
  const raw = typeof description === "string" ? description.trim() : "";
  if (!raw) return [];

  const rows: ProductDetailRow[] = [];
  let plainIndex = 0;

  const rawLines = raw
    .split(/\r?\n+/)
    .flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      // Split inline pipe/bullet separators only when multiple Key: Value segments appear on one line
      if ((trimmed.includes(" | ") || trimmed.includes(" • ")) && (trimmed.match(/:/g) || []).length > 1) {
        return trimmed.split(/\s*[|•]\s*/).map((s) => s.trim()).filter(Boolean);
      }
      return [trimmed];
    });

  for (const rawLine of rawLines) {
    const cleanedLine = rawLine
      .replace(/^[-*•✦▪]+\s*/, "")
      .replace(/^\d+[.)]\s*/, "")
      .trim();
    if (!cleanedLine) continue;

    const kvMatch = cleanedLine.match(/^([A-Za-z][A-Za-z0-9 &/()'+-]{1,38}):\s+(.+)$/);
    if (kvMatch) {
      const label = kvMatch[1].trim();
      const value = kvMatch[2].trim();
      if (label && value) {
        rows.push({ label, value });
        continue;
      }
    }

    // Break multi-sentence prose paragraphs into individual table rows
    const sentences = cleanedLine
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
      .map((s) => s.trim())
      .filter(Boolean);

    const chunks = sentences.length > 1 ? sentences : [cleanedLine];
    for (const chunk of chunks) {
      const chunkKv = chunk.match(/^([A-Za-z][A-Za-z0-9 &/()'+-]{1,38}):\s+(.+)$/);
      if (chunkKv) {
        rows.push({ label: chunkKv[1].trim(), value: chunkKv[2].trim() });
      } else {
        plainIndex += 1;
        rows.push({
          label: plainIndex === 1 ? "Overview" : `Detail ${plainIndex}`,
          value: chunk,
        });
      }
    }
  }

  return rows;
}

/**
 * Serializes structured detail rows into a clean summary string for SEO/search/feed compatibility.
 */
export function serializeDetailRowsToSummary(rows: ProductDetailRow[]): string {
  return rows
    .map((r) => ({ label: r.label.trim(), value: r.value.trim() }))
    .filter((r) => r.label.length > 0 && r.value.length > 0)
    .map((r) => `${r.label}: ${r.value}`)
    .join("\n");
}

/**
 * Resolves the user-visible Product Detail Table rows from explicitly filled
 * product fields, specifications, and (if present) parsed description lines.
 * Empty fields are omitted, and an empty array is returned when nothing is filled.
 */
export function getProductDetailRows(
  product: Pick<Product, "category" | "fabric" | "weave" | "specifications" | "description">
): ProductDetailRow[] {
  const specs =
    product.specifications && typeof product.specifications === "object"
      ? (product.specifications as Record<string, unknown>)
      : {};

  const isPerfume = product.category === "Perfumes";
  const isJewelry = product.category === "Jewelry";

  const candidateRows: ProductDetailRow[] = isPerfume
    ? [
        {
          label: "Fragrance Family",
          value: cleanSpecString(specs.fragrance_family) || cleanSpecString(specs.pattern),
        },
        {
          label: "Concentration",
          value: cleanSpecString(specs.concentration) || cleanSpecString(specs.fabric),
        },
        { label: "Top Notes", value: cleanSpecString(specs.top_notes) },
        { label: "Heart Notes", value: cleanSpecString(specs.heart_notes) },
        { label: "Base Notes", value: cleanSpecString(specs.base_notes) },
        {
          label: "Longevity",
          value: cleanSpecString(specs.longevity) || cleanSpecString(specs.fit),
        },
        { label: "Occasion", value: cleanSpecString(specs.occasion) },
        { label: "Box Includes", value: cleanSpecString(specs.set_includes) },
        { label: "Shelf Life / Volume", value: cleanSpecString(specs.product_length) },
        { label: "Storage & Care", value: cleanSpecString(specs.care_instructions) },
      ]
    : isJewelry
    ? [
        {
          label: "Base Metal",
          value: cleanSpecString(specs.base_metal) || cleanSpecString(specs.fabric),
        },
        {
          label: "Plating / Finish",
          value: cleanSpecString(specs.plating) || cleanSpecString(specs.work),
        },
        {
          label: "Stone / Craft",
          value: cleanSpecString(specs.stone_type) || cleanSpecString(specs.pattern),
        },
        {
          label: "Closure / Fit",
          value: cleanSpecString(specs.closure_type) || cleanSpecString(specs.fit),
        },
        { label: "Occasion", value: cleanSpecString(specs.occasion) },
        { label: "Set Includes", value: cleanSpecString(specs.set_includes) },
        { label: "Dimensions", value: cleanSpecString(specs.product_length) },
        { label: "Care Instructions", value: cleanSpecString(specs.care_instructions) },
      ]
    : [
        {
          label: "Fabric",
          value: cleanSpecString(product.fabric) || cleanSpecString(specs.fabric),
        },
        {
          label: "Work / Embroidery",
          value: cleanSpecString(product.weave) || cleanSpecString(specs.work),
        },
        { label: "Pattern", value: cleanSpecString(specs.pattern) },
        { label: "Fit", value: cleanSpecString(specs.fit) },
        { label: "Occasion", value: cleanSpecString(specs.occasion) },
        { label: "Set Includes", value: cleanSpecString(specs.set_includes) },
        { label: "Product Length", value: cleanSpecString(specs.product_length) },
        { label: "Care Instructions", value: cleanSpecString(specs.care_instructions) },
        { label: "Collar Style", value: cleanSpecString(specs.collar_style) },
        { label: "Flare / Ghera", value: cleanSpecString(specs.ghera_flare) },
        { label: "Waistband", value: cleanSpecString(specs.waistband) },
      ];

  const customRows: ProductDetailRow[] = Array.isArray(specs.custom_details)
    ? (specs.custom_details as Array<{ label?: unknown; value?: unknown }>)
        .map((row) => ({
          label: cleanSpecString(row?.label),
          value: cleanSpecString(row?.value),
        }))
        .filter((row) => row.label.length > 0 && row.value.length > 0)
    : [];

  const structuredRows = [...candidateRows, ...customRows].filter((row) => row.value.length > 0);
  const descRows = parseDescriptionToDetailRows(product.description);
  if (descRows.length === 0) {
    return structuredRows;
  }

  const seenLabels = new Set(structuredRows.map((r) => r.label.toLowerCase()));
  const seenValues = new Set(structuredRows.map((r) => r.value.toLowerCase()));
  const merged = [...structuredRows];
  for (const row of descRows) {
    const normLabel = row.label.toLowerCase();
    const normVal = row.value.toLowerCase();
    if (seenLabels.has(normLabel) || seenValues.has(normVal)) {
      continue;
    }
    seenLabels.add(normLabel);
    seenValues.add(normVal);
    merged.push(row);
  }
  return merged;
}

function sanitizeSizeChart(raw: unknown): ProductSizeChart | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as {
    unit?: unknown;
    columns?: unknown;
    rows?: unknown;
    note?: unknown;
  };
  if (!Array.isArray(candidate.columns) || !Array.isArray(candidate.rows)) return null;
  const columns = candidate.columns.map((c) => (typeof c === "string" ? c.trim() : "")).filter(Boolean);
  if (columns.length === 0) return null;
  const rows = candidate.rows
    .filter((r): r is unknown[] => Array.isArray(r))
    .map((r) => columns.map((_, idx) => (typeof r[idx] === "string" ? r[idx].trim() : r[idx] !== undefined && r[idx] !== null ? String(r[idx]).trim() : "")))
    .filter((r) => r.some((cell) => cell.length > 0));
  if (rows.length === 0) return null;
  const unit: "in" | "cm" | "none" =
    candidate.unit === "in" || candidate.unit === "cm" || candidate.unit === "none"
      ? candidate.unit
      : "in";
  const note = typeof candidate.note === "string" && candidate.note.trim() ? candidate.note.trim() : undefined;
  return { unit, columns, rows, ...(note ? { note } : {}) };
}

function filterChartRowsToAvailableSizes(
  columns: string[],
  allRows: string[][],
  availableSizes?: string[]
): string[][] {
  if (!Array.isArray(availableSizes) || availableSizes.length === 0) {
    return allRows;
  }
  const normalizedAvailable = availableSizes.map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (normalizedAvailable.length === 0) return allRows;

  // Match either exact size label ("38 (S)", "S") or parenthetical short token ("38 (S)" -> "s")
  const matched = allRows.filter((row) => {
    const rowSize = (row[0] || "").trim().toLowerCase();
    return normalizedAvailable.some((avail) => {
      if (avail === rowSize) return true;
      const parenMatch = rowSize.match(/\(([^)]+)\)/);
      if (parenMatch && parenMatch[1].trim() === avail) return true;
      const availParen = avail.match(/\(([^)]+)\)/);
      if (availParen && availParen[1].trim() === rowSize) return true;
      return false;
    });
  });

  if (matched.length > 0) {
    // Also append any custom sizes that aren't in the default template? No, keep matched template rows cleanly
    // unless none of the product's sizes matched (e.g. only "Free Size")
    return matched;
  }

  if (normalizedAvailable.length === 1 && normalizedAvailable[0].includes("free")) {
    return [[availableSizes[0], ...columns.slice(1).map(() => "Free / Comfort Fit")]];
  }

  return allRows;
}

/**
 * Returns the single category-appropriate default size chart for a product.
 */
export function getDefaultSizeChartForCategory(
  category?: string | null,
  availableSizes?: string[]
): ProductSizeChart {
  const cat = canonicalizeCategoryName(category) || (category || "").trim();

  if (cat === "Sarees") {
    return {
      unit: "none",
      columns: ["Component", "Measurement", "Fit & Drape Notes"],
      rows: [
        ["Saree Length", "5.5 Meters", "Standard full-length 6-yard drape"],
        ["Saree Width", "44–45 Inches", "Fits all heights comfortably"],
        ["Blouse Piece", "0.8 Meters", "Unstitched matching running fabric"],
        ["Finishing", "Fall & Pico Included", "Pre-finished and ready to drape"],
      ],
    };
  }

  if (cat === "Men's Wear") {
    const columns = ["Size", "Chest", "Shoulder", "Kurta Length"];
    const baseRows = [
      ["38 (S)", "38", "17", "40"],
      ["40 (M)", "40", "17.75", "41"],
      ["42 (L)", "42", "18.5", "42"],
      ["44 (XL)", "44", "19.25", "43"],
      ["46 (XXL)", "46", "20", "44"],
    ];
    return {
      unit: "in",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  if (cat === "Jewelry") {
    const columns = ["Size", "Inner Diameter / Dimension", "Fit Note"];
    const baseRows = [
      ["Free Size", "Adjustable", "Fits comfortably with adjustable dori / clasp"],
      ["Adjustable", "Flexible", "Adjustable link or cord fit"],
      ["2.4", "2.25 in (57.2 mm)", "Standard Small bangle"],
      ["2.6", "2.37 in (60.3 mm)", "Standard Medium bangle"],
      ["2.8", "2.50 in (63.5 mm)", "Standard Large bangle"],
      ["12", "16.5 mm", "Indian Ring Size 12"],
      ["14", "17.2 mm", "Indian Ring Size 14"],
      ["16", "17.8 mm", "Indian Ring Size 16"],
      ["18", "18.5 mm", "Indian Ring Size 18"],
    ];
    return {
      unit: "none",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  if (cat === "Perfumes") {
    const columns = ["Volume", "Approx. Sprays", "Ideal For"];
    const baseRows = [
      ["12 ml Attar", "Roll-on Oil", "Concentrated pulse-point wear"],
      ["15 ml", "~225 sprays", "Discovery & clutch carry"],
      ["30 ml", "~450 sprays", "Travel & everyday ritual"],
      ["50 ml", "~750 sprays", "Signature daily flacon"],
      ["100 ml", "~1,500 sprays", "Collector keepsake edition"],
    ];
    return {
      unit: "none",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  if (cat === "Short Kurti") {
    const columns = ["Size", "Bust", "Waist", "Hip", "Kurti Length"];
    const baseRows = [
      ["XS", "32", "26", "36", "26"],
      ["S", "34", "28", "38", "27"],
      ["M", "36", "30", "40", "28"],
      ["L", "38", "32", "42", "28"],
      ["XL", "40", "34", "44", "29"],
      ["XXL", "42", "36", "46", "29"],
      ["XXXL", "44", "38", "48", "30"],
    ];
    return {
      unit: "in",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  if (cat === "Lehenga" || cat === "Chaniya Choli") {
    const columns = ["Size", "Bust", "Waist", "Blouse Length", "Lehenga Length"];
    const baseRows = [
      ["XS", "32", "26", "14", "41"],
      ["S", "34", "28", "14.5", "41"],
      ["M", "36", "30", "15", "42"],
      ["L", "38", "32", "15.5", "42"],
      ["XL", "40", "34", "16", "43"],
      ["XXL", "42", "36", "16", "43"],
      ["XXXL", "44", "38", "16.5", "43"],
    ];
    return {
      unit: "in",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  if (cat === "Anarkali" || cat === "Gown") {
    const columns = ["Size", "Bust", "Waist", "Hip", "Length"];
    const baseRows = [
      ["XS", "32", "26", "36", "52"],
      ["S", "34", "28", "38", "53"],
      ["M", "36", "30", "40", "54"],
      ["L", "38", "32", "42", "54"],
      ["XL", "40", "34", "44", "55"],
      ["XXL", "42", "36", "46", "55"],
      ["XXXL", "44", "38", "48", "56"],
    ];
    return {
      unit: "in",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  if (cat === "Top Wear") {
    const columns = ["Size", "Bust", "Waist", "Hip", "Top Length"];
    const baseRows = [
      ["XS", "32", "26", "36", "24"],
      ["S", "34", "28", "38", "25"],
      ["M", "36", "30", "40", "25"],
      ["L", "38", "32", "42", "26"],
      ["XL", "40", "34", "44", "26"],
      ["XXL", "42", "36", "46", "27"],
      ["XXXL", "44", "38", "48", "27"],
    ];
    return {
      unit: "in",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  if (cat === "Bottom Wear") {
    const columns = ["Size", "Waist", "Hip", "Inseam", "Outseam Length"];
    const baseRows = [
      ["XS", "26", "36", "27", "38"],
      ["S", "28", "38", "27.5", "38.5"],
      ["M", "30", "40", "28", "39"],
      ["L", "32", "42", "28", "39.5"],
      ["XL", "34", "44", "28.5", "40"],
      ["XXL", "36", "46", "28.5", "40.5"],
      ["XXXL", "38", "48", "29", "41"],
    ];
    return {
      unit: "in",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  if (cat === "Indo Western") {
    const columns = ["Size", "Bust", "Waist", "Hip", "Length"];
    const baseRows = [
      ["XS", "32", "26", "36", "44"],
      ["S", "34", "28", "38", "44"],
      ["M", "36", "30", "40", "45"],
      ["L", "38", "32", "42", "45"],
      ["XL", "40", "34", "44", "46"],
      ["XXL", "42", "36", "46", "46"],
      ["XXXL", "44", "38", "48", "46"],
    ];
    return {
      unit: "in",
      columns,
      rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
    };
  }

  // Dresses, Co-ord Set, 2-Piece, 3-Piece, New Arrivals, Occasion Wear
  const columns = ["Size", "Bust", "Waist", "Hip", "Length"];
  const baseRows = [
    ["XS", "32", "26", "36", "46"],
    ["S", "34", "28", "38", "46"],
    ["M", "36", "30", "40", "47"],
    ["L", "38", "32", "42", "47"],
    ["XL", "40", "34", "44", "48"],
    ["XXL", "42", "36", "46", "48"],
    ["XXXL", "44", "38", "48", "48"],
  ];
  return {
    unit: "in",
    columns,
    rows: filterChartRowsToAvailableSizes(columns, baseRows, availableSizes),
  };
}

/**
 * Resolves the single size chart for a specific product:
 * uses the admin-customized per-product chart when present, otherwise
 * falls back to that product's category chart (never showing unrelated categories).
 */
export function resolveProductSizeChart(
  product: Pick<Product, "category" | "available_sizes" | "specifications" | "size_chart">
): { chart: ProductSizeChart; isCustom: boolean } {
  const custom =
    sanitizeSizeChart(product.size_chart) ||
    sanitizeSizeChart((product.specifications as Record<string, unknown> | undefined)?.size_chart);
  if (custom) {
    return { chart: custom, isCustom: true };
  }
  return {
    chart: getDefaultSizeChartForCategory(product.category, product.available_sizes),
    isCustom: false,
  };
}

/**
 * Converts and formats a single measurement cell between inches and centimeters
 * when the chart uses numeric inch/cm units; leaves non-numeric text unchanged.
 */
export function formatSizeChartCellValue(
  rawValue: string,
  sourceUnit: "in" | "cm" | "none" = "in",
  targetUnit: "in" | "cm" = "in"
): string {
  const trimmed = (rawValue || "").trim();
  if (!trimmed || sourceUnit === "none") return trimmed;

  const numericOnly = trimmed.replace(/[″"'\s]/g, "").replace(/cm$/i, "");
  const isPureNumber = /^\d+(\.\d+)?$/.test(numericOnly);
  if (!isPureNumber) return trimmed;

  const num = Number(numericOnly);
  if (!Number.isFinite(num)) return trimmed;

  if (sourceUnit === targetUnit) {
    return targetUnit === "in" ? `${numericOnly}″` : `${numericOnly} cm`;
  }
  if (sourceUnit === "in" && targetUnit === "cm") {
    return `${Math.round(num * 2.54)} cm`;
  }
  // cm -> in
  const inches = Math.round((num / 2.54) * 10) / 10;
  return `${Number.isInteger(inches) ? inches : inches.toFixed(1)}″`;
}

/**
 * Formats total bought counts cleanly in Myntra-style social proof (e.g. "120", "1.2k+").
 */
export function formatBoughtCount(count?: number | null): string {
  const num = typeof count === "number" && Number.isFinite(count) ? Math.floor(count) : 0;
  if (num <= 0) return "";
  if (num >= 1000) {
    const formatted = (num / 1000).toFixed(1).replace(/\.0$/, "");
    return `${formatted}k+`;
  }
  return String(num);
}

/**
 * Computes rounded 1-decimal rating average and review count from a list of numeric ratings.
 */
export function computeProductRatingSummary(ratings: number[]): {
  rating_avg: number;
  rating_count: number;
} {
  const valid = ratings.filter((r) => Number.isFinite(r) && r >= 1 && r <= 5);
  if (valid.length === 0) {
    return { rating_avg: 0, rating_count: 0 };
  }
  const sum = valid.reduce((acc, r) => acc + r, 0);
  return {
    rating_avg: Math.round((sum / valid.length) * 10) / 10,
    rating_count: valid.length,
  };
}

/**
 * Resolves the effective unit price for a selected colour/size variant,
 * falling back to the base product price when no variant override exists.
 */
export function resolveVariantUnitPrice(
  product: Pick<Product, "price" | "color_variants">,
  colorName?: string | null,
  sizeName?: string | null
): number {
  const basePrice = Number(product.price) || 0;
  const cleanColor = (colorName || "").trim().toLowerCase();
  const cleanSize = (sizeName || "").trim().toLowerCase();
  const variants = Array.isArray(product.color_variants) ? product.color_variants : [];
  if (variants.length === 0) return basePrice;

  const matchedVariant = cleanColor
    ? variants.find((v) => String(v.name || "").trim().toLowerCase() === cleanColor)
    : variants.length === 1
    ? variants[0]
    : undefined;

  if (matchedVariant && Array.isArray(matchedVariant.sizes) && cleanSize) {
    const matchedSize = matchedVariant.sizes.find(
      (s) => String(s.size || "").trim().toLowerCase() === cleanSize
    );
    if (matchedSize && typeof matchedSize.price === "number" && matchedSize.price > 0) {
      return matchedSize.price;
    }
  }
  return basePrice;
}

/**
 * Resolves the available stock for a selected colour/size variant,
 * falling back to size_inventory and then aggregate stock_count.
 */
export function resolveVariantStock(
  product: Pick<Product, "stock_count" | "size_inventory" | "color_variants" | "specifications">,
  colorName?: string | null,
  sizeName?: string | null
): number | null {
  const cleanColor = (colorName || "").trim().toLowerCase();
  const cleanSize = (sizeName || "").trim().toLowerCase();
  const variants = Array.isArray(product.color_variants) ? product.color_variants : [];

  if (variants.length > 0 && cleanColor) {
    const matchedVariant = variants.find(
      (v) => String(v.name || "").trim().toLowerCase() === cleanColor
    );
    if (matchedVariant) {
      if (Array.isArray(matchedVariant.sizes) && matchedVariant.sizes.length > 0) {
        if (cleanSize) {
          const matchedSize = matchedVariant.sizes.find(
            (s) => String(s.size || "").trim().toLowerCase() === cleanSize
          );
          if (matchedSize && typeof matchedSize.stock === "number") {
            return Math.max(0, matchedSize.stock);
          }
          return 0;
        }
        return matchedVariant.sizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock) || 0), 0);
      }
      if (typeof matchedVariant.stock === "number") {
        return Math.max(0, matchedVariant.stock);
      }
    }
  }

  const sizeInv =
    product.size_inventory ||
    ((product.specifications as Record<string, unknown> | undefined)?.size_inventory as
      | Record<string, number>
      | undefined);
  if (sizeInv && cleanSize) {
    const matchKey = Object.keys(sizeInv).find((k) => k.trim().toLowerCase() === cleanSize);
    if (matchKey && sizeInv[matchKey] !== undefined) {
      return Math.max(0, Number(sizeInv[matchKey]) || 0);
    }
  }

  return typeof product.stock_count === "number" ? Math.max(0, product.stock_count) : null;
}

/**
 * Purely moves an item in a string array from `fromIndex` to `toIndex`.
 */
export function reorderStringList(list: string[], fromIndex: number, toIndex: number): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export interface ColorExpandedProduct {
  product: Product;
  colorVariantName: string | null;
  key: string;
}

/**
 * Expands products with multiple `color_variants` into separate display entries
 * so every colour variant appears as its own card in catalog listings:
 * - First pass emits each product's primary/first colour card in catalog order.
 * - Second pass interleaves (round-robin) all additional colour variants after the primary cards.
 */
export function expandProductsByColor(products: Product[]): ColorExpandedProduct[] {
  const expanded: ColorExpandedProduct[] = [];
  const remainingPerProduct: Array<{ product: Product; variants: Array<{ name: string; idx: number }> }> = [];

  for (const product of products) {
    const variants = Array.isArray(product.color_variants)
      ? product.color_variants.filter((v) => v && typeof v.name === "string" && v.name.trim().length > 0)
      : [];
    if (variants.length === 0) {
      expanded.push({
        product,
        colorVariantName: null,
        key: product.id,
      });
      continue;
    }

    expanded.push({
      product,
      colorVariantName: variants[0].name,
      key: `${product.id}::${variants[0].name}::0`,
    });

    if (variants.length > 1) {
      remainingPerProduct.push({
        product,
        variants: variants.slice(1).map((v, offset) => ({ name: v.name, idx: offset + 1 })),
      });
    }
  }

  const maxExtra = remainingPerProduct.reduce((max, entry) => Math.max(max, entry.variants.length), 0);
  for (let round = 0; round < maxExtra; round++) {
    for (const entry of remainingPerProduct) {
      const item = entry.variants[round];
      if (item) {
        expanded.push({
          product: entry.product,
          colorVariantName: item.name,
          key: `${entry.product.id}::${item.name}::${item.idx}`,
        });
      }
    }
  }

  return expanded;
}

/**
 * Returns true if the given product (or specific colour variant) has available stock.
 */
export function isColorVariantInStock(
  product: Pick<Product, "color_variants" | "stock_count">,
  colorVariantName?: string | null
): boolean {
  if (colorVariantName && Array.isArray(product.color_variants) && product.color_variants.length > 0) {
    const normalized = colorVariantName.trim().toLowerCase();
    const matched = product.color_variants.find(
      (v) => (v.name || "").trim().toLowerCase() === normalized
    );
    if (matched) {
      if (Array.isArray(matched.sizes) && matched.sizes.length > 0) {
        return matched.sizes.some((s) => (Number(s.stock) || 0) > 0);
      }
      if (typeof matched.stock === "number") {
        return matched.stock > 0;
      }
    }
  }
  return product.stock_count === undefined || product.stock_count > 0;
}

export type CatalogSortOption = "featured" | "bestsellers" | "newest" | "price-asc" | "price-desc";

/**
 * Sorts expanded colour cards for explicit sort modes while preserving
 * two-pass showcase grouping under `"featured"`.
 */
export function sortColorExpandedProducts(
  cards: ColorExpandedProduct[],
  sortBy: CatalogSortOption
): ColorExpandedProduct[] {
  if (sortBy === "featured") return cards;
  const sorted = [...cards];
  if (sortBy === "price-asc") {
    sorted.sort(
      (a, b) =>
        resolveVariantUnitPrice(a.product, a.colorVariantName) -
        resolveVariantUnitPrice(b.product, b.colorVariantName)
    );
  } else if (sortBy === "price-desc") {
    sorted.sort(
      (a, b) =>
        resolveVariantUnitPrice(b.product, b.colorVariantName) -
        resolveVariantUnitPrice(a.product, a.colorVariantName)
    );
  } else if (sortBy === "bestsellers") {
    sorted.sort((a, b) => (b.product.sales_count || 0) - (a.product.sales_count || 0));
  } else if (sortBy === "newest") {
    sorted.sort(
      (a, b) =>
        new Date(b.product.created_at || 0).getTime() -
        new Date(a.product.created_at || 0).getTime()
    );
  }
  return sorted;
}
