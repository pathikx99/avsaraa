import { computeProductRatingSummary, normalizeProducts } from "./productUtils.ts";
import type { Product } from "../types/product.ts";

export interface CatalogPageParams {
  page?: number;
  pageSize?: number;
  category?: string | null;
  search?: string | null;
}

export interface CatalogPageResult {
  products: Product[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface SocialProofStatRow {
  product_id: string;
  rating_avg: number | string;
  rating_count: number | string;
  total_bought: number | string;
}

export async function fetchSocialProofStats(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  productIds?: string[]
): Promise<Map<string, { rating_avg: number; rating_count: number; total_bought: number }>> {
  const statsMap = new Map<string, { rating_avg: number; rating_count: number; total_bought: number }>();

  // Primary path: single indexed PostgreSQL aggregation RPC (zero 20-page row scans)
  try {
    const { data: rpcRows, error: rpcError } = await supabaseAdmin.rpc("get_product_social_proof_stats", {
      p_product_ids: productIds && productIds.length > 0 ? productIds : null,
    });
    if (!rpcError && Array.isArray(rpcRows)) {
      for (const row of rpcRows as SocialProofStatRow[]) {
        if (!row?.product_id) continue;
        statsMap.set(row.product_id, {
          rating_avg: Number(row.rating_avg || 0),
          rating_count: Number(row.rating_count || 0),
          total_bought: Number(row.total_bought || 0),
        });
      }
      return statsMap;
    }
  } catch {
    // Fall back cleanly if RPC is absent in mock/unit environments
  }

  // Fallback path (uncapped pagination, bounded only by actual table rows)
  const PAGE_SIZE = 1000;
  const fetchAllPages = async <TRow>(
    fetchPage: (from: number, to: number) => PromiseLike<{ data: TRow[] | null }>
  ): Promise<TRow[]> => {
    const collected: TRow[] = [];
    for (let page = 0; ; page++) {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data: rows } = await fetchPage(from, to);
      if (!Array.isArray(rows) || rows.length === 0) break;
      collected.push(...rows);
      if (rows.length < PAGE_SIZE) break;
    }
    return collected;
  };

  try {
    const [reviewRows, orderItemRows] = await Promise.all([
      fetchAllPages<{ product_id?: string; rating?: number }>((from, to) => {
        let q = supabaseAdmin
          .from("product_reviews")
          .select("product_id, rating")
          .eq("status", "published");
        if (productIds && productIds.length > 0) q = q.in("product_id", productIds);
        return q.range(from, to);
      }),
      fetchAllPages<{ product_id?: string; quantity?: number }>((from, to) => {
        let q = supabaseAdmin
          .from("order_items")
          .select("product_id, quantity, orders!inner(order_status)")
          .neq("orders.order_status", "Pending")
          .neq("orders.order_status", "Cancelled");
        if (productIds && productIds.length > 0) q = q.in("product_id", productIds);
        return q.range(from, to);
      }),
    ]);

    const ratingsByProduct = new Map<string, number[]>();
    const boughtByProduct = new Map<string, number>();

    for (const r of reviewRows) {
      if (!r.product_id) continue;
      const list = ratingsByProduct.get(r.product_id) || [];
      list.push(Number(r.rating) || 5);
      ratingsByProduct.set(r.product_id, list);
    }

    for (const item of orderItemRows) {
      if (!item.product_id) continue;
      const prev = boughtByProduct.get(item.product_id) || 0;
      boughtByProduct.set(item.product_id, prev + Math.max(1, Number(item.quantity) || 1));
    }

    const allIds = new Set([...ratingsByProduct.keys(), ...boughtByProduct.keys()]);
    for (const id of allIds) {
      const summary = computeProductRatingSummary(ratingsByProduct.get(id) || []);
      statsMap.set(id, {
        rating_avg: summary.rating_avg,
        rating_count: summary.rating_count,
        total_bought: boughtByProduct.get(id) || 0,
      });
    }
  } catch {
    // Non-blocking social proof enrichment
  }

  return statsMap;
}

export function enrichProductsWithStats(
  products: Product[],
  statsMap: Map<string, { rating_avg: number; rating_count: number; total_bought: number }>
): Product[] {
  return products.map((p) => {
    const stat = statsMap.get(p.id);
    const orderQty = stat?.total_bought || 0;
    const totalBought = Math.max(Number(p.sales_count) || 0, orderQty);
    return {
      ...p,
      rating_avg: stat?.rating_avg ?? 0,
      rating_count: stat?.rating_count ?? 0,
      total_bought: totalBought,
    };
  });
}

/**
 * Fetches ALL published products using stable database pagination without any 1,000-row cap,
 * and enriches ratings/sales counts via indexed SQL aggregation.
 */
export async function fetchPublishedCatalogWithClient(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any
): Promise<Product[]> {
  try {
    const PAGE_SIZE = 1000;
    const rawRows: Record<string, unknown>[] = [];

    for (let page = 0; ; page++) {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await supabaseAdmin
        .from("products")
        .select("*")
        .or("publish_status.is.null,publish_status.eq.published")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);

      if (error || !Array.isArray(data) || data.length === 0) {
        break;
      }
      rawRows.push(...data);
      if (data.length < PAGE_SIZE) {
        break;
      }
    }

    if (rawRows.length === 0) {
      return [];
    }

    const publishedOnly = rawRows.filter((p) => {
      const status = (p as { publish_status?: string | null }).publish_status;
      return !status || status === "published";
    });

    const normalized = normalizeProducts(publishedOnly as unknown as Product[]);
    const statsMap = await fetchSocialProofStats(supabaseAdmin);
    return enrichProductsWithStats(normalized, statsMap);
  } catch {
    return [];
  }
}

/**
 * Stable database-paginated catalog query for large catalogs (returns a single page + exact count).
 */
export async function fetchPublishedCatalogPageWithClient(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  params: CatalogPageParams = {}
): Promise<CatalogPageResult> {
  const page = Math.max(1, Math.floor(Number(params.page || 1)));
  const pageSize = Math.max(1, Math.min(100, Math.floor(Number(params.pageSize || 24))));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  try {
    let query = supabaseAdmin
      .from("products")
      .select("*", { count: "exact" })
      .or("publish_status.is.null,publish_status.eq.published");

    if (params.category && params.category.trim()) {
      query = query.eq("category", params.category.trim());
    }
    if (params.search && params.search.trim()) {
      const escaped = params.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`);
      query = query.ilike("name", `%${escaped}%`);
    }

    const { data, count, error } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);

    if (error || !Array.isArray(data)) {
      return { products: [], totalCount: 0, page, pageSize, totalPages: 0 };
    }

    const normalized = normalizeProducts(data as unknown as Product[]);
    const ids = normalized.map((p) => p.id).filter(Boolean);
    const statsMap = ids.length > 0 ? await fetchSocialProofStats(supabaseAdmin, ids) : new Map();
    const totalCount = Number(count ?? normalized.length);

    return {
      products: enrichProductsWithStats(normalized, statsMap),
      totalCount,
      page,
      pageSize,
      totalPages: Math.ceil(totalCount / pageSize),
    };
  } catch {
    return { products: [], totalCount: 0, page, pageSize, totalPages: 0 };
  }
}
