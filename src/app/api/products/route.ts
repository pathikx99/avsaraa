import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { productMatchesCategory, productMatchesOccasion } from "@/lib/productUtils";
import { getPublishedCatalog } from "@/lib/serverCatalog";
import { Product } from "@/types/product";
import { sortProductsByShowcase, getShowcaseOrderedIdsFromDb } from "@/lib/showcaseOrderManager";

export function invalidateProductsCache() {
  try {
    revalidateTag("products", { expire: 0 });
    revalidatePath("/");
    revalidatePath("/products");
    revalidatePath("/mens");
    revalidatePath("/perfumes");
    revalidatePath("/jewelry");
    revalidatePath("/products/[id]", "page");
  } catch {
    // Safe no-op when invoked outside Next.js request context (e.g. unit tests)
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category");
    const maxPrice = searchParams.get("maxPrice") ? Number(searchParams.get("maxPrice")) : null;
    const sort = searchParams.get("sort"); // "bestselling" | "newest" | "price-asc" | "price-desc"
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : null;
    const occasion = searchParams.get("occasion");
    const fresh = searchParams.get("fresh") === "true";

    const allProducts: Product[] = await getPublishedCatalog(fresh);

    // Apply Filters in memory (ultra-fast < 1ms)
    let filtered = [...allProducts];

    if (category && category !== "ALL" && category !== "All") {
      if (category.toLowerCase() === "under ₹1,299" || category.toLowerCase() === "under 1299") {
        filtered = filtered.filter((p) => p.price <= 1299);
      } else {
        filtered = filtered.filter((p) => productMatchesCategory(p, category));
      }
    }

    if (maxPrice !== null && !isNaN(maxPrice)) {
      filtered = filtered.filter((p) => p.price <= maxPrice);
    }

    if (occasion) {
      filtered = filtered.filter((p) => productMatchesOccasion(p, occasion));
    }

    // Apply Sorting
    if (sort === "bestselling") {
      filtered.sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0));
    } else if (sort === "newest") {
      filtered.sort(
        (a, b) =>
          new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      );
    } else if (sort === "price-asc") {
      filtered.sort((a, b) => a.price - b.price);
    } else if (sort === "price-desc") {
      filtered.sort((a, b) => b.price - a.price);
    } else {
      // Default / Featured: Showcase Ordering curated by Super Admin
      const orderedIds = await getShowcaseOrderedIdsFromDb();
      filtered = sortProductsByShowcase(filtered, orderedIds);
    }

    // Apply Limit
    if (limit && limit > 0) {
      filtered = filtered.slice(0, limit);
    }

    // Strip internal admin metadata (e.g. user_id) from public catalog payload
    const publicProducts = filtered.map((prod) => {
      const sanitized = { ...(prod as unknown as Record<string, unknown>) };
      delete sanitized.user_id;
      return sanitized;
    });

    return NextResponse.json(
      {
        success: true,
        count: publicProducts.length,
        total: allProducts.length,
        products: publicProducts,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": fresh
            ? "no-store, must-revalidate"
            : "public, s-maxage=30, stale-while-revalidate=60",
        },
      }
    );
  } catch (err: unknown) {
    if ((err as { digest?: string })?.digest?.startsWith("NEXT_")) {
      throw err;
    }
    console.error("Products API exception:", err);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while fetching products." },
      { status: 500 }
    );
  }
}
