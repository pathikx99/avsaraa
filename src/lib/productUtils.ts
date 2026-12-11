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
  if (!url || url === "/images/placeholder.jpg") return PRODUCT_FALLBACK_IMAGE;
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (url.startsWith("/")) return url;

  try {
    const filename = url.split("/").pop()?.split("?")[0] || "";
    // Only resolve local app files if explicitly a local filename without path
    if (filename && LOCAL_IMAGE_FILES.has(filename)) {
      return `/images/${filename}`;
    }
  } catch {
    // fallback to original url
  }

  return url;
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
  ).map((v) => ({
    ...v,
    image_url: v.image_url ? resolveProductImage(v.image_url) : undefined,
    primary_image: v.primary_image ? resolveProductImage(v.primary_image) : v.image_url ? resolveProductImage(v.image_url) : undefined,
    gallery_images: Array.isArray(v.gallery_images)
      ? v.gallery_images.map((img) => resolveProductImage(img))
      : undefined,
  }));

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
