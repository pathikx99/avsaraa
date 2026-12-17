/**
 * Systematic, Sequential & Chronological Business ID Generators
 *
 * Order Number format: AVS-YYYYMMDD-00001 (IST date + 5-digit zero-padded sequence)
 * Product SKU format:  AVS-<CAT>-YYMM-0001 (Category code + YYMM + 4-digit zero-padded sequence)
 */

/** Matches both legacy style SKUs (AVS-SAR-2611-0001) and variant SKUs (AVS-SAR-DFL-FS-0001). */
export const PRODUCT_SKU_REGEX = /^AVS-[A-Z0-9]{3}-(?:\d{4}|[A-Z0-9]{3}-[A-Z0-9]{1,8})-\d{4,}$/i;

export const CATEGORY_SKU_CODES: Record<string, string> = {
  Sarees: "SAR",
  Dresses: "DRS",
  "Co-ord Set": "CRD",
  "Co-ords": "CRD",
  Anarkali: "ANR",
  Gown: "GWN",
  Lehenga: "LHG",
  Lehnga: "LHG",
  "Chaniya Choli": "CHC",
  "Short Kurti": "KRT",
  "Indo Western": "IND",
  "2-Piece": "2PC",
  "3-Piece": "3PC",
  "Top Wear": "TOP",
  "Bottom Wear": "BTM",
  "Men's Wear": "MEN",
  Perfumes: "PRF",
  Jewelry: "JWL",
  "New Arrivals": "NEW",
  "Occasion Wear": "OCC",
};

export const COLOR_SKU_CODES: Record<string, string> = {
  white: "WHT",
  "pure white": "WHT",
  "off white": "OFW",
  ivory: "IVR",
  cream: "CRM",
  ecru: "ECR",
  beige: "BGE",
  black: "BLK",
  "midnight black": "BLK",
  charcoal: "CHR",
  red: "RED",
  crimson: "CRM",
  "crimson red": "CRM",
  maroon: "MRN",
  wine: "WIN",
  burgundy: "BRG",
  blue: "BLU",
  royal: "RYL",
  "royal blue": "RYL",
  navy: "NVY",
  "navy blue": "NVY",
  indigo: "IND",
  peacock: "PCK",
  "peacock blue": "PCK",
  teal: "TEL",
  turquoise: "TRQ",
  green: "GRN",
  emerald: "EMR",
  "emerald green": "EMR",
  mint: "MNT",
  sage: "SGE",
  olive: "OLV",
  yellow: "YLW",
  marigold: "MGD",
  "marigold yellow": "MGD",
  haldi: "HLD",
  mustard: "MST",
  gold: "GLD",
  silver: "SLV",
  pink: "PNK",
  blush: "BLS",
  "blush pink": "BLS",
  rose: "RSE",
  magenta: "MGT",
  peach: "PCH",
  coral: "CRL",
  orange: "ORG",
  rust: "RST",
  purple: "PRP",
  lavender: "LAV",
  plum: "PLM",
  brown: "BRN",
  bronze: "BRZ",
  taupe: "TPE",
};

const COLOR_MODIFIER_PREFIXES = new Set([
  "pure",
  "soft",
  "deep",
  "dark",
  "light",
  "bright",
  "pastel",
  "muted",
  "antique",
  "classic",
  "rich",
  "warm",
  "cool",
]);

/**
 * Resolves a deterministic 3-letter uppercase colour code for SKU generation.
 */
export function formatColorSkuCode(colorName?: string | null, explicitCode?: string | null): string {
  const cleanExplicit = String(explicitCode || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (cleanExplicit.length >= 3) {
    return cleanExplicit.slice(0, 3);
  }

  const raw = String(colorName || "").trim().toLowerCase();
  if (!raw) return "STD";

  if (COLOR_SKU_CODES[raw]) {
    return COLOR_SKU_CODES[raw];
  }

  const words = raw.split(/[\s\-_/]+/).filter(Boolean);
  const meaningfulWords = words.filter((w) => !COLOR_MODIFIER_PREFIXES.has(w));
  const targetWord = meaningfulWords[meaningfulWords.length - 1] || words[0] || "";

  if (COLOR_SKU_CODES[targetWord]) {
    return COLOR_SKU_CODES[targetWord];
  }

  const alnum = targetWord.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (alnum.length >= 3) {
    // Prefer 1st char + next 2 consonants for readable 3-letter codes, falling back to first 3 chars
    const consonants = alnum.slice(1).replace(/[AEIOU]/g, "");
    if (consonants.length >= 2) {
      return `${alnum[0]}${consonants.slice(0, 2)}`;
    }
    return alnum.slice(0, 3);
  }
  return (alnum || "STD").padEnd(3, "X").slice(0, 3);
}

/**
 * Normalizes a garment size label into a clean SKU size token (e.g. "Free Size" -> "FS", "38 (S)" -> "38").
 */
export function formatSizeSkuCode(size?: string | null): string {
  const raw = String(size || "").trim();
  if (!raw) return "FS";
  const lower = raw.toLowerCase();
  if (lower === "free size" || lower === "free" || lower === "one size") return "FS";

  const parenMatch = raw.match(/^([A-Za-z0-9]+)\s*\([^)]+\)$/);
  const base = parenMatch ? parenMatch[1] : raw;
  const cleaned = base.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return cleaned || "FS";
}

/**
 * Formats a variant SKU as: AVS-<CAT3>-<COL3>-<SIZE>-0001
 */
export function formatVariantSku(
  category: string,
  colorName: string,
  size: string,
  sequenceNumber: number,
  explicitColorCode?: string | null
): string {
  const catCode = CATEGORY_SKU_CODES[category] || "PRD";
  const colCode = formatColorSkuCode(colorName, explicitColorCode);
  const sizeCode = formatSizeSkuCode(size);
  const seqStr = String(Math.max(1, Math.floor(sequenceNumber))).padStart(4, "0");
  return `AVS-${catCode}-${colCode}-${sizeCode}-${seqStr}`;
}

interface SupabaseLikeQuery {
  rpc?: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  from: (table: string) => {
    select: (cols: string, opts?: { count?: "exact"; head?: boolean }) => {
      order?: (col: string, opts?: { ascending?: boolean }) => {
        limit?: (n: number) => PromiseLike<{ data: Array<Record<string, unknown>> | null; count?: number | null; error: unknown }>;
      };
      limit?: (n: number) => PromiseLike<{ data: Array<Record<string, unknown>> | null; error: unknown }>;
    };
  };
}

function getIstDateParts(date: Date = new Date()): {
  year: string;
  yy: string;
  month: string;
  day: string;
} {
  const istStr = date.toLocaleString("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  // en-CA produces "YYYY-MM-DD"
  const [year, month, day] = istStr.split("-");
  return {
    year: year || String(date.getFullYear()),
    yy: (year || String(date.getFullYear())).slice(-2),
    month: month || String(date.getMonth() + 1).padStart(2, "0"),
    day: day || String(date.getDate()).padStart(2, "0"),
  };
}

/**
 * Formats an order number deterministically: AVS-YYYYMMDD-00001
 */
export function formatOrderNumber(sequenceNumber: number, date: Date = new Date()): string {
  const { year, month, day } = getIstDateParts(date);
  const seqStr = String(Math.max(1, Math.floor(sequenceNumber))).padStart(5, "0");
  return `AVS-${year}${month}${day}-${seqStr}`;
}

/**
 * Formats a product SKU deterministically: AVS-<CAT>-YYMM-0001
 */
export function formatProductSku(
  category: string,
  sequenceNumber: number,
  date: Date = new Date()
): string {
  const { yy, month } = getIstDateParts(date);
  const catCode = CATEGORY_SKU_CODES[category] || "PRD";
  const seqStr = String(Math.max(1, Math.floor(sequenceNumber))).padStart(4, "0");
  return `AVS-${catCode}-${yy}${month}-${seqStr}`;
}

/**
 * Derives a clean GST Tax Invoice number from an order number (e.g. INV-2026-00001).
 */
export function formatInvoiceNumber(orderNumber?: string | null, createdAt?: string | null): string {
  const year = createdAt ? new Date(createdAt).getFullYear() : new Date().getFullYear();
  const safeOrder = String(orderNumber || "").trim();
  const seqMatch = safeOrder.match(/-(\d+)$/);
  if (seqMatch) {
    return `INV-${year}-${seqMatch[1]}`;
  }
  const alnum = safeOrder.replace(/[^A-Za-z0-9]/g, "");
  return `INV-${year}-${alnum.slice(-5) || "00001"}`;
}

/**
 * Extracts trailing numeric sequence from strings like "AVS-20261127-00001" or "AVS-SAR-2611-0001".
 */
export function extractTrailingSequence(code?: string | null): number {
  if (!code || typeof code !== "string") return 0;
  const match = code.trim().match(/-(\d+)$/);
  if (!match) return 0;
  const parsed = parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Generates the next sequential, chronological Order Number (AVS-YYYYMMDD-00001).
 * Uses atomic Postgres RPC `next_order_number()` when available, and safely falls back
 * to scanning existing `orders` counts + trailing sequences when migrating live schemas.
 */
export async function generateSequentialOrderNumber(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  date: Date = new Date()
): Promise<string> {
  const client = adminClient as SupabaseLikeQuery | null | undefined;
  try {
    if (client && typeof client.rpc === "function") {
      const { data, error } = await client.rpc("next_order_number");
      if (!error && typeof data === "string" && /^AVS-\d{8}-\d{5,}$/.test(data)) {
        return data;
      }
    }
  } catch {
    // RPC not installed yet; inspect table sequences directly
  }

  let nextSeq = 1;
  try {
    if (client) {
      const res = await client
        .from("orders")
        .select("order_number", { count: "exact" })
        .order?.("created_at", { ascending: false })
        .limit?.(50);

      const count = typeof res?.count === "number" ? res.count : 0;
      const rows = Array.isArray(res?.data) ? res.data : [];
      let maxSeq = 0;
      for (const row of rows) {
        const seq = extractTrailingSequence(row.order_number as string | undefined);
        if (seq > maxSeq) maxSeq = seq;
      }
      nextSeq = Math.max(maxSeq, count) + 1;
    }
  } catch {
    nextSeq = 1;
  }

  return formatOrderNumber(nextSeq, date);
}

/**
 * Generates sequential, chronological Product SKUs (AVS-<CAT>-YYMM-0001) for a batch of products.
 * Preserves any explicit admin-entered SKU, while auto-generating consecutive SKUs for empty entries.
 */
export async function generateSequentialProductSkus(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  categories: Array<{ category: string; explicitSku?: string | null }>,
  date: Date = new Date()
): Promise<string[]> {
  const results: string[] = [];
  const client = adminClient as SupabaseLikeQuery | null | undefined;

  // Determine starting fallback sequence once for batch consistency
  let fallbackNextSeq: number | null = null;
  const resolveNextSeq = async (): Promise<number> => {
    if (fallbackNextSeq !== null) {
      const current = fallbackNextSeq;
      fallbackNextSeq += 1;
      return current;
    }
    let nextSeq = 1;
    try {
      if (client) {
        const res = await client
          .from("products")
          .select("specifications", { count: "exact" })
          .order?.("created_at", { ascending: false })
          .limit?.(100);

        const count = typeof res?.count === "number" ? res.count : 0;
        const rows = Array.isArray(res?.data) ? res.data : [];
        let maxSeq = 0;
        for (const row of rows) {
          const specs = row.specifications as Record<string, unknown> | null | undefined;
          const sku = (row.sku as string | undefined) || (specs?.sku as string | undefined);
          const seq = extractTrailingSequence(sku);
          if (seq > maxSeq) maxSeq = seq;
        }
        nextSeq = Math.max(maxSeq, count) + 1;
      }
    } catch {
      nextSeq = 1;
    }
    fallbackNextSeq = nextSeq + 1;
    return nextSeq;
  };

  for (const item of categories) {
    const cleanExplicit = typeof item.explicitSku === "string" ? item.explicitSku.trim() : "";
    if (cleanExplicit) {
      results.push(cleanExplicit);
      continue;
    }

    let generated: string | null = null;
    try {
      if (client && typeof client.rpc === "function") {
        const { data, error } = await client.rpc("next_product_sku", { p_category: item.category });
        if (!error && typeof data === "string" && /^AVS-[A-Z0-9]{3}-\d{4}-\d{4,}$/.test(data)) {
          generated = data;
        }
      }
    } catch {
      // RPC not installed yet; use sequential table scan fallback
    }

    if (!generated) {
      const seq = await resolveNextSeq();
      generated = formatProductSku(item.category, seq, date);
    }

    results.push(generated);
  }

  return results;
}

/**
 * Resolves the next numeric style sequence across existing product SKUs and variant SKUs.
 */
export async function resolveNextStyleSequence(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any
): Promise<number> {
  const client = adminClient as SupabaseLikeQuery | null | undefined;
  let nextSeq = 1;
  try {
    if (client) {
      const res = await client
        .from("products")
        .select("sku, specifications, color_variants", { count: "exact" })
        .order?.("created_at", { ascending: false })
        .limit?.(200);

      const count = typeof res?.count === "number" ? res.count : 0;
      const rows = Array.isArray(res?.data) ? res.data : [];
      let maxSeq = 0;
      for (const row of rows) {
        const specs = row.specifications as Record<string, unknown> | null | undefined;
        const baseSeq = extractTrailingSequence(
          (row.sku as string | undefined) || (specs?.sku as string | undefined)
        );
        if (baseSeq > maxSeq) maxSeq = baseSeq;

        if (Array.isArray(row.color_variants)) {
          for (const cv of row.color_variants as Array<{ sku?: string; sizes?: Array<{ sku?: string }> }>) {
            const cSeq = extractTrailingSequence(cv?.sku);
            if (cSeq > maxSeq) maxSeq = cSeq;
            if (Array.isArray(cv?.sizes)) {
              for (const sz of cv.sizes) {
                const vSeq = extractTrailingSequence(sz?.sku);
                if (vSeq > maxSeq) maxSeq = vSeq;
              }
            }
          }
        }
      }
      nextSeq = Math.max(maxSeq, count) + 1;
    }
  } catch {
    nextSeq = 1;
  }
  return nextSeq;
}

export interface VariantSkuInput {
  name: string;
  hex: string;
  code?: string;
  sku?: string;
  image_url?: string;
  primary_image?: string;
  gallery_images?: string[];
  stock?: number;
  sizes?: Array<{
    size: string;
    stock: number;
    sku?: string;
    price?: number;
  }>;
}

export type PopulatedVariant<T extends VariantSkuInput> = Omit<T, "code" | "sku" | "sizes"> & {
  code: string;
  sku?: string;
  sizes?: Array<{
    size: string;
    stock: number;
    sku: string;
    price?: number;
  }>;
};

/**
 * Ensures every (colour, size) entry carries a deterministic AVS-<CAT3>-<COL3>-<SIZE>-0001 SKU
 * while preserving any explicitly entered SKU.
 */
export function populateVariantSkus<T extends VariantSkuInput>(
  category: string,
  colorVariants: T[],
  styleSequence: number,
  fallbackSizes: string[] = ["Free Size"]
): { colorVariants: Array<PopulatedVariant<T>>; primarySku: string } {
  const firstColor = colorVariants[0]?.name || "Default";
  const firstColorCode = colorVariants[0]?.code;
  const firstSize = colorVariants[0]?.sizes?.[0]?.size || fallbackSizes[0] || "FS";
  const fallbackPrimarySku = formatVariantSku(
    category,
    firstColor,
    firstSize,
    styleSequence,
    firstColorCode
  );

  if (!Array.isArray(colorVariants) || colorVariants.length === 0) {
    return {
      colorVariants: [] as Array<PopulatedVariant<T>>,
      primarySku: fallbackPrimarySku,
    };
  }

  let primarySku = "";
  const updated: Array<PopulatedVariant<T>> = colorVariants.map((variant) => {
    const colCode = formatColorSkuCode(variant.name, variant.code);
    const sizes = Array.isArray(variant.sizes)
      ? variant.sizes.map((s) => {
          const explicit = typeof s.sku === "string" ? s.sku.trim() : "";
          const sku =
            explicit ||
            formatVariantSku(category, variant.name, s.size, styleSequence, colCode);
          if (!primarySku) primarySku = sku;
          return { ...s, sku };
        })
      : undefined;

    const explicitColorSku = typeof variant.sku === "string" ? variant.sku.trim() : "";
    const colorSku =
      explicitColorSku ||
      sizes?.[0]?.sku ||
      formatVariantSku(category, variant.name, fallbackSizes[0] || "FS", styleSequence, colCode);
    if (!primarySku && colorSku) primarySku = colorSku;

    return {
      ...variant,
      code: colCode,
      sku: colorSku,
      ...(sizes ? { sizes } : {}),
    };
  });

  return {
    colorVariants: updated,
    primarySku: primarySku || fallbackPrimarySku,
  };
}
