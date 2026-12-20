import { unstable_cache } from "next/cache";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { isWomenApparelProduct, productMatchesCategory } from "@/lib/productUtils";
import { Product } from "@/types/product";
import { sortProductsByShowcase, getShowcaseOrderedIdsFromDb } from "@/lib/showcaseOrderManager";
import {
  fetchPublishedCatalogWithClient,
  fetchPublishedCatalogPageWithClient,
  type CatalogPageParams,
  type CatalogPageResult,
} from "@/lib/catalogPagination";

export { fetchPublishedCatalogWithClient, type CatalogPageParams, type CatalogPageResult };

async function fetchPublishedCatalogRaw(): Promise<Product[]> {
  try {
    const supabaseAdmin = getAdminSupabaseClient();
    return await fetchPublishedCatalogWithClient(supabaseAdmin);
  } catch {
    return [];
  }
}

export async function getPublishedCatalogPage(
  params: CatalogPageParams = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  customClient?: any
): Promise<CatalogPageResult> {
  const supabaseAdmin = customClient || getAdminSupabaseClient();
  return fetchPublishedCatalogPageWithClient(supabaseAdmin, params);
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
  const newArrivals = all
    .filter((p) => productMatchesCategory(p, "New Arrivals"))
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
    .slice(0, 8);

  const orderedIds = await getShowcaseOrderedIdsFromDb();
  const bestsellers = sortProductsByShowcase([...all], orderedIds)
    .sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0))
    .slice(0, 8);

  return { newArrivals, bestsellers };
}
