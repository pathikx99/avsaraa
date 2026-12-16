import type { Product, ProductCategory, ColorVariant, ProductType } from "../types/product.ts";
import {
  OCCASIONS_LIST,
  PRODUCT_CATEGORIES,
  SECONDARY_SECTION_CATEGORIES,
  SECONDARY_SECTION_ROUTES,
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
    if (typeof item === "string" && VALID_CATEGORY_SET.has(item.trim()) && !unique.includes(item.trim() as ProductCategory)) {
      unique.push(item.trim() as ProductCategory);
    }
  }
  return unique.length > 0 ? unique : product.category ? [product.category] : [];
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
  const target = targetCategory.trim().toLowerCase();
  if (!target || target === "all") return true;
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
