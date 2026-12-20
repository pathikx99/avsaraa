import { Product, ProductCategory, ColorVariant } from "@/types/product";
import { normalizeProduct, productMatchesCategory, resolveProductImage } from "@/lib/productUtils";
import { supabase } from "@/lib/supabaseClient";
import { fetchCatalog } from "@/lib/useProductsCatalog";
import { PRODUCT_SKU_REGEX } from "@/lib/idGenerator";

export interface DetailedProduct extends Product {
  mrp: number;
  discount_percent: number;
  gallery_images: string[];
  cluster_origin?: string;
  artisan_hours?: number;
  fall_pico_included?: boolean;
  blouse_customization_available?: boolean;
  highlights: {
    icon: string;
    title: string;
    description: string;
  }[];
  available_sizes: string[];
  stock_status: "in_stock" | "low_stock" | "out_of_stock";
  stock_count: number;
  dispatch_time: string;
  specifications: {
    fabric?: string;
    work?: string;
    pattern?: string;
    fit?: string;
    occasion?: string;
    set_includes?: string;
    product_length?: string;
    care_instructions?: string;
    ghera_flare?: string;
    waistband?: string;
    collar_style?: string;
    fragrance_family?: string;
    concentration?: string;
    top_notes?: string;
    heart_notes?: string;
    base_notes?: string;
    longevity?: string;
    volume?: string;
    surface_only?: boolean;
    base_metal?: string;
    plating?: string;
    stone_type?: string;
    closure_type?: string;
    pierced_hygiene?: boolean;
    custom_details?: Array<{ label: string; value: string }>;
    [key: string]: unknown;
  };
  wash_care_bullets: string[];
}

export const SEED_CATALOG_PRODUCTS: DetailedProduct[] = [];

/**
 * Enriches a standard Product record with all luxury e-commerce specifications.
 */
export function enrichProductToDetailed(rawProduct: Product): DetailedProduct {
  const product = normalizeProduct(rawProduct);
  const isSaree = product.category === "Sarees" || product.name.toLowerCase().includes("saree");
  const isLehenga =
    product.category === "Lehenga" ||
    product.category === "Chaniya Choli" ||
    product.name.toLowerCase().includes("lehenga") ||
    product.name.toLowerCase().includes("lehnga") ||
    product.name.toLowerCase().includes("chaniya choli");
  const isAnarkali =
    product.category === "Anarkali" ||
    product.name.toLowerCase().includes("anarkali");
  const isGown =
    product.category === "Gown" ||
    product.name.toLowerCase().includes("gown");
  const isShortKurti =
    product.category === "Short Kurti" ||
    product.name.toLowerCase().includes("short kurti") ||
    product.name.toLowerCase().includes("kurti");
  const isIndoWestern =
    product.category === "Indo Western" ||
    product.name.toLowerCase().includes("indo western") ||
    product.name.toLowerCase().includes("indo-western");
  const isTwoPiece = product.category === "2-Piece";
  const isThreePiece = product.category === "3-Piece";
  const isTopWear = product.category === "Top Wear";
  const isBottomWear = product.category === "Bottom Wear";
  const isMen = product.category === "Men's Wear" || product.name.toLowerCase().includes("kurta pyjama");
  const isPerfume = product.category === "Perfumes";
  const isJewelry = product.category === "Jewelry";
  const isCoord =
    product.category === "Co-ord Set" ||
    product.name.toLowerCase().includes("co-ord") ||
    product.name.toLowerCase().includes("coord") ||
    product.name.toLowerCase().includes("suit set");
  const isUnder1299 = product.price <= 1299;

  // Calculate MRP & Discount (honors explicit database values, falls back to standard markup)
  const fallbackMarkup = isUnder1299 ? 1.35 : isSaree ? 1.25 : 1.3;
  const calculatedMrp = Math.round(product.price * fallbackMarkup);
  const mrp = product.mrp && product.mrp > product.price ? product.mrp : calculatedMrp;
  const discount_percent =
    product.discount_percent !== undefined && product.discount_percent > 0
      ? product.discount_percent
      : Math.max(0, Math.round(((mrp - product.price) / mrp) * 100));

  // Gallery images with resolveProductImage
  const primaryImg = resolveProductImage(product.image_url);
  const gallery_images: string[] =
    product.gallery_images && product.gallery_images.length > 0
      ? product.gallery_images.map((img) => resolveProductImage(img))
      : [primaryImg];

  // Deduplicate gallery
  const uniqueGallery = Array.from(new Set(gallery_images));

  // Default highlights adapted to category
  const defaultHighlights = isPerfume
    ? [
        { icon: "loom", title: "Small-Batch Atelier Blend", description: "Fine Botanicals & Oils" },
        { icon: "needle", title: "Lasting Sillage", description: "8–12 Hour Skin Projection" },
        { icon: "dress", title: "IFRA-Compliant", description: "Crafted for Celebrations" },
      ]
    : isJewelry
    ? [
        { icon: "loom", title: "Artisanal Heritage Craft", description: "Hand-Set Festive Detail" },
        { icon: "needle", title: "Skin-Safe Finish", description: "Lead & Nickel Free" },
        { icon: "dress", title: "Keepsake Packaging", description: "Velvet Jewellery Box Included" },
      ]
    : isSaree
    ? [
        { icon: "loom", title: "Pure Handloom Weave", description: "100% Certified Pure Silk" },
        { icon: "needle", title: "Artisanal Zari Work", description: "Intricate Antique Gold Weft" },
        { icon: "dress", title: "Regal 6-Yard Drape", description: "Sculpted Royal Silhouette" },
      ]
    : isLehenga
    ? [
        { icon: "loom", title: "Ceremonial Weave", description: "Rich Artisanal Silk & Net" },
        { icon: "needle", title: "Handcrafted Embellishments", description: "Zari, Sequins & Resham" },
        { icon: "dress", title: "Flared Bridal Ghera", description: "Sculpted Lehenga Silhouette" },
      ]
    : isAnarkali
    ? [
        { icon: "loom", title: "Flowing Kalidar Craft", description: "Breathable Chanderi & Silk" },
        { icon: "needle", title: "Artisanal Yoke Work", description: "Handcrafted Zari & Gotta" },
        { icon: "dress", title: "Graceful Twirl Ghera", description: "Floor-Grazing Flare" },
      ]
    : isGown
    ? [
        { icon: "loom", title: "Lustrous Couture Drape", description: "Fluid Silk & Georgette" },
        { icon: "needle", title: "Fine Handwork", description: "Sequins, Zardozi & Threadwork" },
        { icon: "dress", title: "Evening Silhouette", description: "Tailored Bodice & Flow" },
      ]
    : isTwoPiece
    ? [
        { icon: "loom", title: "Artisanal Natural Fabric", description: "Breathable Handloom Weave" },
        { icon: "needle", title: "Coordinated Detailing", description: "Top & Bottom Ensemble" },
        { icon: "dress", title: "Effortless 2-Piece Fit", description: "Ready-to-Wear Styling" },
      ]
    : isThreePiece
    ? [
        { icon: "loom", title: "Curated Handloom Set", description: "Kurta, Bottom & Dupatta" },
        { icon: "needle", title: "Artisanal Trims", description: "Handcrafted Borders & Lace" },
        { icon: "dress", title: "Complete 3-Piece Edit", description: "Balanced Festive Drape" },
      ]
    : isTopWear
    ? [
        { icon: "loom", title: "Breathable Weave", description: "Soft Everyday Luxury" },
        { icon: "needle", title: "Tailored Detailing", description: "Hand-Finished Neckline" },
        { icon: "dress", title: "Versatile Silhouette", description: "Pairs Effortlessly with Bottoms" },
      ]
    : isBottomWear
    ? [
        { icon: "loom", title: "Structured Natural Fabric", description: "Comfortable All-Day Fall" },
        { icon: "needle", title: "Precision Tailoring", description: "Clean Hem & Pocket Detail" },
        { icon: "dress", title: "Comfort Waistband", description: "Elastic Back with Drawstring" },
      ]
    : isIndoWestern
    ? [
        { icon: "loom", title: "Contemporary Drape", description: "Tailored Fusion Fabric" },
        { icon: "needle", title: "Modern Detailing", description: "Artisan Craft Accents" },
        { icon: "dress", title: "Sculpted Silhouette", description: "Effortless Statement Fit" },
      ]
    : isShortKurti
    ? [
        { icon: "loom", title: "Breathable Natural Fabric", description: "Soft All-Day Comfort" },
        { icon: "needle", title: "Artisanal Detailing", description: "Handcrafted Neckline & Trim" },
        { icon: "dress", title: "Versatile Tunic Fit", description: "Pairs with Denim & Trousers" },
      ]
    : isMen
    ? [
        { icon: "loom", title: "Raw Silk & Linen", description: "Breathable Natural Loom" },
        { icon: "needle", title: "Mandarin Collar", description: "Hand-Finished Placket" },
        { icon: "dress", title: "Tailored Royal Cut", description: "Deep Concealed Pockets" },
      ]
    : isCoord
    ? [
        { icon: "loom", title: "Artisan Handblock", description: "100% Breathable Cotton" },
        { icon: "needle", title: "Coordinated Cut", description: "Versatile 3-Piece Ensemble" },
        { icon: "dress", title: "Comfort Waistband", description: "Elastic Back with Drawstring" },
      ]
    : isUnder1299
    ? [
        { icon: "loom", title: "100% Breathable Fabric", description: "Gentle on Sensitive Skin" },
        { icon: "needle", title: "Handblock Print", description: "Colorfast Natural Dyes" },
        { icon: "dress", title: "All-Day Comfort", description: "Tailored Relaxed Fit" },
      ]
    : [
        { icon: "loom", title: "Premium Chanderi", description: "Lustrous Weightless Feel" },
        { icon: "needle", title: "Artisan Detailing", description: "Handcrafted Zari Accents" },
        { icon: "dress", title: "Flattering Silhouette", description: "4.5m Flared Kalidar Ghera" },
      ];

  const highlights =
    Array.isArray(product.highlights) && product.highlights.length > 0
      ? product.highlights.map((h) => {
          if (typeof h === "string") {
            const trimmed = h.trim();
            if (trimmed.startsWith("{")) {
              try {
                const parsed = JSON.parse(trimmed) as { icon?: string; title?: string; description?: string };
                if (parsed && typeof parsed.title === "string") {
                  return {
                    icon: parsed.icon || "loom",
                    title: parsed.title,
                    description: parsed.description || "",
                  };
                }
              } catch {
                // fallback to plain string title
              }
            }
            return { icon: "loom", title: h, description: "" };
          }
          return {
            icon: h.icon || "loom",
            title: h.title,
            description: h.description || "",
          };
        })
      : defaultHighlights;

  const available_sizes =
    product.available_sizes && product.available_sizes.length > 0
      ? product.available_sizes
      : isPerfume
      ? ["30 ml", "50 ml", "100 ml"]
      : isJewelry
      ? ["Free Size"]
      : isSaree
      ? ["Free Size (5.5m + 0.8m Blouse)"]
      : isMen
      ? ["38 (S)", "40 (M)", "42 (L)", "44 (XL)", "46 (XXL)"]
      : ["XS", "S", "M", "L", "XL", "XXL", "XXXL"];

  // Only preserve explicitly entered specifications and root attributes (fabric, weave).
  // Unfilled detail boxes remain empty so the detail table hides automatically when blank.
  const rawCustomSpecs = (product.specifications && typeof product.specifications === "object")
    ? (product.specifications as Record<string, unknown>)
    : {};
  const specifications: DetailedProduct["specifications"] = {
    ...rawCustomSpecs,
    ...(product.fabric ? { fabric: product.fabric } : {}),
    ...(product.weave ? { work: product.weave } : {}),
  };

  const wash_care_bullets = isPerfume
    ? [
        "Store upright in a cool, dry place away from direct sunlight and heat.",
        "Apply to pulse points (wrists, neck, behind ears) from 15 cm away; avoid rubbing.",
        "Never spray directly onto delicate zari silk sarees or light-coloured embroidery.",
        "Flammable liquid — keep away from open flames and high temperatures.",
      ]
    : isJewelry
    ? [
        "Put jewelry on last—after applying perfumes, lotions, and hairspray.",
        "Keep away from water, sweat, and harsh household chemicals.",
        "Gently wipe with a soft, dry microfibre cloth after every wear.",
        "Store individually in an airtight zip pouch inside your AVSARAA velvet box.",
      ]
    : isSaree
    ? [
        "Dry clean strictly recommended to preserve genuine zari thread shine.",
        "Never spray perfumes or alcohol-based fragrances directly onto zari.",
        "Store wrapped in breathable pure cotton or muslin cloth in a dry wardrobe.",
        "Air out the drape once every six months in indirect shade.",
      ]
    : [
        "Gentle hand wash or gentle cold machine wash using mild liquid detergent.",
        "Wash dark colors separately for the first two washes.",
        "Do not wring, soak, or dry in direct harsh sunlight.",
        "Warm iron on reverse side to maintain fabric texture.",
      ];

  const defaultClusterOrigin = isPerfume
    ? "Kannauj Botanical Distillery & Fragrance Atelier"
    : isJewelry
    ? "Jaipur Kundan & Heritage Karigar Guild"
    : isSaree
    ? "Artisan Zari Guild & Varanasi Weaving Cluster"
    : isMen
    ? "Gujarat Raw Silk Studio, India"
    : isCoord
    ? "Bagru & Sanganer Handblock Cluster"
    : "Avsaraa Handloom Collective";

  const cluster_origin =
    product.cluster_origin ||
    (typeof product.specifications?.cluster_origin === "string" ? product.specifications.cluster_origin : undefined) ||
    defaultClusterOrigin;

  const artisan_hours = isPerfume ? 36 : isJewelry ? 42 : isSaree ? 128 : isCoord ? 48 : isMen ? 56 : 64;

  const color_variants: ColorVariant[] =
    product.color_variants && product.color_variants.length > 0
      ? product.color_variants
      : [
          { name: "Original Edition", hex: "#261B13", image_url: primaryImg, primary_image: primaryImg },
        ];

  return {
    ...product,
    image_url: primaryImg,
    mrp,
    discount_percent,
    gallery_images: uniqueGallery,
    cluster_origin,
    artisan_hours,
    fall_pico_included: isSaree,
    blouse_customization_available: false,
    highlights,
    available_sizes,
    stock_status: (product.stock_count !== undefined && product.stock_count <= 0) ? "out_of_stock" : "in_stock",
    stock_count: product.stock_count !== undefined ? product.stock_count : 5,
    size_inventory: product.size_inventory || (product.specifications?.size_inventory as Record<string, number> | undefined),
    dispatch_time: "Dispatched within 24–48 hours from Avsaraa Atelier",
    specifications,
    wash_care_bullets,
    color_variants,
    sku: product.sku || (typeof product.specifications?.sku === "string" ? product.specifications.sku : undefined),
    hsn_code: product.hsn_code || (typeof product.specifications?.hsn_code === "string" ? product.specifications.hsn_code : undefined),
  };
}

/**
 * Fetches a product by ID or human-friendly URL slug from cache / Supabase, or falls back to seed catalog.
 */
export async function fetchProductById(id: string): Promise<DetailedProduct | null> {
  const normalizedKey = (id || "").trim().toLowerCase();
  if (!normalizedKey) return null;

  // 1. Check in-memory catalog cache first on client (instant 0ms response!)
  if (typeof window !== "undefined") {
    try {
      const catalog = await fetchCatalog();
      const cachedMatch = catalog.find((p) =>
        p.id === id ||
        p.slug === id ||
        (p.sku && p.sku.toLowerCase() === normalizedKey) ||
        p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") === normalizedKey
      );
      if (cachedMatch) {
        return enrichProductToDetailed(cachedMatch);
      }
    } catch {
      // fallback to remote lookup
    }
  }

  // 2. Query Supabase (primary source of truth if not in memory)
  try {
    const isPublishedProduct = (p: Partial<Product> | null | undefined) =>
      Boolean(p) && (!p?.publish_status || p.publish_status === "published");

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const isSkuCode = PRODUCT_SKU_REGEX.test(id.trim());
    if (isUuid) {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (data && !error && isPublishedProduct(data as Product)) {
        return enrichProductToDetailed(data as Product);
      }
    } else if (isSkuCode) {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .eq("specifications->>sku", id.trim().toUpperCase())
        .maybeSingle();

      if (data && !error && isPublishedProduct(data as Product)) {
        return enrichProductToDetailed(data as Product);
      }
    } else {
      const escapedSlug = id.replace(/-/g, " ").replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .ilike("name", `%${escapedSlug}%`)
        .or("publish_status.is.null,publish_status.eq.published")
        .limit(1)
        .maybeSingle();

      if (data && !error && isPublishedProduct(data as Product)) {
        return enrichProductToDetailed(data as Product);
      }
    }
  } catch (err) {
    console.warn("fetchProductById Supabase lookup notice:", err);
  }

  return null;
}

/**
 * Fetches related recommended products ("You May Also Like").
 */
export async function fetchRelatedProducts(
  currentId: string,
  category: ProductCategory,
  limit: number = 4
): Promise<DetailedProduct[]> {
  if (typeof window !== "undefined") {
    try {
      const catalog = await fetchCatalog();
      const related = catalog
        .filter((p) => p.id !== currentId && (!p.publish_status || p.publish_status === "published") && productMatchesCategory(p, category))
        .slice(0, limit);
      if (related.length > 0) {
        return related.map(enrichProductToDetailed);
      }
    } catch {
      // ignore
    }
  }

  try {
    const { data } = await supabase
      .from("products")
      .select("*")
      .neq("id", currentId)
      .or("publish_status.is.null,publish_status.eq.published")
      .limit(limit * 2);

    if (data && data.length > 0) {
      const categoryMatched = (data as Product[]).filter((p) => productMatchesCategory(p, category));
      const selected = (categoryMatched.length > 0 ? categoryMatched : (data as Product[])).slice(0, limit);
      return selected.map((p) => enrichProductToDetailed(p));
    }
  } catch (err) {
    console.warn("fetchRelatedProducts notice:", err);
  }

  return [];
}

