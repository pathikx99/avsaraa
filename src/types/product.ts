export type ProductCategory =
  | "Sarees"
  | "Dresses"
  | "Co-ord Set"
  | "Anarkali"
  | "Gown"
  | "Lehenga"
  | "Chaniya Choli"
  | "Short Kurti"
  | "Indo Western"
  | "2-Piece"
  | "3-Piece"
  | "Top Wear"
  | "Bottom Wear"
  | "Men's Wear"
  | "Perfumes"
  | "Jewelry"
  | "New Arrivals"
  | "Occasion Wear";

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  "Sarees",
  "Dresses",
  "Co-ord Set",
  "Anarkali",
  "Gown",
  "Lehenga",
  "Chaniya Choli",
  "Short Kurti",
  "Indo Western",
  "2-Piece",
  "3-Piece",
  "Top Wear",
  "Bottom Wear",
  "Men's Wear",
  "Perfumes",
  "Jewelry",
  "New Arrivals",
  "Occasion Wear",
];

export const WOMEN_CORE_CATEGORIES: ProductCategory[] = [
  "Sarees",
  "Dresses",
  "Co-ord Set",
  "Anarkali",
  "Gown",
  "Lehenga",
  "Chaniya Choli",
  "Short Kurti",
  "Indo Western",
  "2-Piece",
  "3-Piece",
  "Top Wear",
  "Bottom Wear",
];

export const WOMEN_APPAREL_CATEGORIES: ProductCategory[] = [
  ...WOMEN_CORE_CATEGORIES,
  "New Arrivals",
  "Occasion Wear",
];

export const JEWELRY_SUBCATEGORIES = [
  "Necklace",
  "Earrings",
  "Bracelet",
  "Set",
  "Jhumkas",
  "Ring",
] as const;
export type JewelrySubcategory = (typeof JEWELRY_SUBCATEGORIES)[number];

export const MENS_SUBCATEGORIES = [
  "Kurta",
  "Jodhpuri",
  "Kurta Set",
  "Indo-Western",
  "Pathani",
  "Short Kurta",
  "Top Wear",
  "Bottom Wear",
] as const;
export type MensSubcategory = (typeof MENS_SUBCATEGORIES)[number];

export type ProductSubcategory = JewelrySubcategory | MensSubcategory;

export const SUBCATEGORIES_BY_SECTION: Partial<Record<ProductCategory, readonly string[]>> = {
  Jewelry: JEWELRY_SUBCATEGORIES,
  "Men's Wear": MENS_SUBCATEGORIES,
};

export const SECONDARY_SECTION_CATEGORIES: ProductCategory[] = [
  "Men's Wear",
  "Perfumes",
  "Jewelry",
];

export const SECONDARY_SECTION_ROUTES: Record<string, string> = {
  "Men's Wear": "/mens",
  Perfumes: "/perfumes",
  Jewelry: "/jewelry",
};

export const OFFER_BADGE_OPTIONS = [
  "Best Seller",
  "Special Promo",
  "Festive Offer",
  "Sale",
  "Under ₹1,299",
  "Flash Deal",
  "Limited Deal",
] as const;

export const GST_RATE_OPTIONS = [0, 2.5, 3, 5, 9, 12, 18] as const;
export type GstRateOption = (typeof GST_RATE_OPTIONS)[number];

export const HSN_CODE_PRESETS: Array<{ code: string; label: string; defaultGst: GstRateOption }> = [
  { code: "5007", label: "5007 · Woven Silk Fabrics & Sarees", defaultGst: 5 },
  { code: "5208", label: "5208 · Woven Cotton Fabrics", defaultGst: 5 },
  { code: "5407", label: "5407 · Woven Synthetic / Organza Fabrics", defaultGst: 5 },
  { code: "6204", label: "6204 · Women's Dresses, Suits & Co-ord Sets", defaultGst: 5 },
  { code: "6205", label: "6205 · Men's Kurtas & Shirts", defaultGst: 5 },
  { code: "6211", label: "6211 · Ethnic & Occasion Garments", defaultGst: 5 },
  { code: "3303", label: "3303 · Perfumes, Attars & Eau de Parfum", defaultGst: 18 },
  { code: "7113", label: "7113 · Precious Silver & Heritage Jewelry", defaultGst: 3 },
  { code: "7117", label: "7117 · Imitation & Artisanal Fashion Jewelry", defaultGst: 3 },
];

export type OccasionType =
  | "Everyday Essentials"
  | "Festive Edit"
  | "Wedding"
  | "Haldi & Mehendi"
  | "Memorial Ceremony"
  | "Party & Special Occasions";

export type ProductType = "standalone" | "top" | "bottom" | "set";

export interface ColorVariantSize {
  size: string;
  stock: number;
  sku?: string;
  price?: number;
}

export interface ColorVariant {
  name: string;
  hex: string;
  code?: string;
  sku?: string;
  image_url?: string;
  primary_image?: string;
  gallery_images?: string[];
  stock?: number;
  sizes?: ColorVariantSize[];
}

export interface ProductHighlight {
  icon?: string;
  title: string;
  description?: string;
}

export interface ProductSizeChart {
  unit?: "in" | "cm" | "none";
  columns: string[];
  rows: string[][];
  note?: string;
}

export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  categories?: ProductCategory[];
  subcategories?: string[];
  price: number;
  image_url: string;
  description?: string;
  user_id?: string | null;
  created_at?: string;
  // Enhanced fields for homepage v2 & catalog
  occasion_tags?: string[];
  color_variants?: ColorVariant[];
  sales_count?: number;
  rating_avg?: number;
  rating_count?: number;
  total_bought?: number;
  product_type?: ProductType;
  gallery_images?: string[];
  available_sizes?: string[];
  size_inventory?: Record<string, number>;
  specifications?: Record<string, unknown>;
  stock_count?: number;
  display_order?: number;
  mrp?: number;
  discount_percent?: number;
  fabric?: string;
  weave?: string;
  highlights?: Array<string | ProductHighlight>;
  sku?: string;
  hsn_code?: string;
  gst_rate?: number;
  weight_grams?: number;
  cluster_origin?: string;
  status?: "published" | "draft" | "archived";
  slug?: string;
  // Feature extensions
  back_in_stock_notify?: boolean;
  pre_order?: boolean;
  pre_order_available_at?: string;
  pre_order_deposit_percent?: number;
  size_guide_url?: string;
  fit_notes?: string;
  size_chart?: ProductSizeChart;
  publish_status?: "draft" | "scheduled" | "published" | "archived";
  scheduled_publish_at?: string;
  low_stock_threshold?: number;
  shipping_weight_grams?: number;
  international_shippable?: boolean;
  country_of_origin?: string;
  stock_status?: "in_stock" | "low_stock" | "out_of_stock";
}

export interface OccasionCategory {
  id: string;
  title: string;
  subtitle: string;
  slug: string;
  image: string;
}

export const OCCASIONS_LIST: OccasionCategory[] = [
  {
    id: "everyday",
    title: "Everyday Essentials",
    subtitle: "Breathable Kurtas & Pure Cottons",
    slug: "everyday",
    image: "/images/occasion_everyday.jpg",
  },
  {
    id: "festive",
    title: "Festive Edit",
    subtitle: "Zari Silks & Handcrafted Ensembles",
    slug: "festive",
    image: "/images/occasion_festive.jpg",
  },
  {
    id: "wedding",
    title: "Wedding",
    subtitle: "Romantic Organzas & Embroidered Drapes",
    slug: "wedding",
    image: "/images/occasion_wedding.jpg",
  },
  {
    id: "haldi-mehendi",
    title: "Haldi & Mehendi",
    subtitle: "Marigold Yellows & Mirror-Work Sets",
    slug: "haldi-mehendi",
    image: "/images/occasion_haldi.jpg",
  },
  {
    id: "memorial",
    title: "Memorial Ceremony",
    subtitle: "White Dresses & Serene Ivory Silhouettes",
    slug: "memorial",
    image: "/images/occasion_memorial.jpg",
  },
  {
    id: "party",
    title: "Party & Special Occasions",
    subtitle: "Cocktail Drapes & Midnight Couture",
    slug: "party",
    image: "/images/occasion_party.jpg",
  },
];
