import type { ColorVariant } from "../types/product.ts";

export function slugifyColor(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

const SAFE_URL_REGEX = /^(\/(?!\/)|https?:\/\/)/i;

function sanitizeVariantUrl(url: unknown): string {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  return SAFE_URL_REGEX.test(trimmed) ? trimmed : "";
}

/**
 * Ensures that every color variant of a product has valid image references.
 * Preserves custom Cloudflare URLs or falls back to the product's base hero image.
 */
export function ensureColorwayImagesForProduct(
  baseHeroUrl: string,
  baseGalleryUrls: string[] = [],
  colorVariants: ColorVariant[] = []
): ColorVariant[] {
  if (!colorVariants || !Array.isArray(colorVariants) || colorVariants.length === 0) {
    return colorVariants;
  }

  const safeHero = sanitizeVariantUrl(baseHeroUrl) || "/images/botanical_flowers.jpg";
  const allBaseImages = Array.from(
    new Set([safeHero, ...(baseGalleryUrls || []).map(sanitizeVariantUrl)].filter(Boolean))
  );

  return colorVariants.map((variant) => {
    const customPrimary =
      sanitizeVariantUrl(variant.image_url) ||
      sanitizeVariantUrl(variant.primary_image);
    const primaryImg = customPrimary || safeHero;
    const cleanedGallery = Array.isArray(variant.gallery_images)
      ? Array.from(new Set(variant.gallery_images.map(sanitizeVariantUrl).filter(Boolean)))
      : [];

    let variantGallery: string[];
    if (customPrimary) {
      const matchesBaseFallback =
        cleanedGallery.length === allBaseImages.length &&
        cleanedGallery.every((u, idx) => u === allBaseImages[idx]);
      if (
        cleanedGallery.length === 0 ||
        (customPrimary !== safeHero && matchesBaseFallback && !cleanedGallery.includes(customPrimary))
      ) {
        variantGallery = [customPrimary];
      } else {
        variantGallery = Array.from(new Set([customPrimary, ...cleanedGallery]));
      }
    } else {
      variantGallery = cleanedGallery.length > 0 ? cleanedGallery : allBaseImages;
    }

    // Sanitize sizes array if present
    const cleanSizes = Array.isArray(variant.sizes)
      ? variant.sizes
          .map((s) => ({
            size: String(s.size || "").trim(),
            stock: Math.max(0, Number(s.stock) || 0),
            ...(s.sku ? { sku: String(s.sku).trim() } : {}),
            ...(s.price ? { price: Number(s.price) } : {}),
          }))
          .filter((s) => s.size.length > 0)
      : undefined;

    const variantStock = cleanSizes && cleanSizes.length > 0
      ? cleanSizes.reduce((sum, s) => sum + s.stock, 0)
      : variant.stock !== undefined
      ? Math.max(0, Number(variant.stock) || 0)
      : undefined;

    return {
      ...variant,
      ...(variant.code ? { code: String(variant.code).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) } : {}),
      primary_image: primaryImg,
      image_url: primaryImg,
      gallery_images: variantGallery,
      ...(cleanSizes ? { sizes: cleanSizes } : {}),
      ...(variantStock !== undefined ? { stock: variantStock } : {}),
    };
  });
}
