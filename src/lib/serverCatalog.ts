import { unstable_cache } from "next/cache";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { isWomenApparelProduct, normalizeProducts } from "@/lib/productUtils";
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

    return normalizeProducts(publishedOnly);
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
