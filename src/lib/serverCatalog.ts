import { unstable_cache } from "next/cache";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { computeProductRatingSummary, isWomenApparelProduct, normalizeProducts } from "@/lib/productUtils";
import { Product } from "@/types/product";
import { sortProductsByShowcase, getShowcaseOrderedIdsFromDb } from "@/lib/showcaseOrderManager";

async function fetchPublishedCatalogRaw(): Promise<Product[]> {
  try {
    const supabaseAdmin = getAdminSupabaseClient();
    const { data, error } = await supabaseAdmin
      .from("products")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000);

    if (error || !data || data.length === 0) {
      return [];
    }

    const publishedOnly = data.filter((p) => {
      const status = (p as { publish_status?: string | null }).publish_status;
      return !status || status === "published";
    });

    const normalized = normalizeProducts(publishedOnly);

    // Enrich with published ratings and total bought counts in parallel
    const ratingsByProduct = new Map<string, number[]>();
    const boughtByProduct = new Map<string, number>();

    try {
      const [reviewsRes, orderItemsRes] = await Promise.all([
        supabaseAdmin
          .from("product_reviews")
          .select("product_id, rating")
          .eq("status", "published")
          .limit(5000),
        supabaseAdmin
          .from("order_items")
          .select("product_id, quantity, orders!inner(order_status)")
          .neq("orders.order_status", "Cancelled")
          .limit(10000),
      ]);

      if (Array.isArray(reviewsRes.data)) {
        for (const r of reviewsRes.data as Array<{ product_id?: string; rating?: number }>) {
          if (!r.product_id) continue;
          const list = ratingsByProduct.get(r.product_id) || [];
          list.push(Number(r.rating) || 5);
          ratingsByProduct.set(r.product_id, list);
        }
      }

      if (Array.isArray(orderItemsRes.data)) {
        for (const item of orderItemsRes.data as Array<{ product_id?: string; quantity?: number }>) {
          if (!item.product_id) continue;
          const prev = boughtByProduct.get(item.product_id) || 0;
          boughtByProduct.set(item.product_id, prev + Math.max(1, Number(item.quantity) || 1));
        }
      }
    } catch {
      // Non-blocking social proof enrichment
    }

    return normalized.map((p) => {
      const summary = computeProductRatingSummary(ratingsByProduct.get(p.id) || []);
      const orderQty = boughtByProduct.get(p.id) || 0;
      const totalBought = Math.max(Number(p.sales_count) || 0, orderQty);
      return {
        ...p,
        rating_avg: summary.rating_avg,
        rating_count: summary.rating_count,
        total_bought: totalBought,
      };
    });
  } catch {
    return [];
  }
}

const getCachedPublishedCatalog = unstable_cache(fetchPublishedCatalogRaw, ["published-catalog"], {
  tags: ["products"],
  revalidate: 60,
});

/**
 * Fetches published catalog products cleanly with shared Next.js cache (`products` tag)
 * or bypasses cache when `fresh` is true.
 */
export async function getPublishedCatalog(fresh = false): Promise<Product[]> {
  if (fresh) {
    return fetchPublishedCatalogRaw();
  }
  return getCachedPublishedCatalog();
}

export async function getHomeShowcaseSlices(): Promise<{
  newArrivals: Product[];
  bestsellers: Product[];
}> {
  const all = (await getPublishedCatalog()).filter((p) => isWomenApparelProduct(p));
  const newArrivals = [...all]
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
    .slice(0, 8);

  const orderedIds = await getShowcaseOrderedIdsFromDb();
  const bestsellers = sortProductsByShowcase([...all], orderedIds)
    .sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0))
    .slice(0, 8);

  return { newArrivals, bestsellers };
}
