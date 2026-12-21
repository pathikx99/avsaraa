"use client";

import { useState, useEffect } from "react";
import { Product } from "@/types/product";
import { isWomenApparelProduct, productMatchesCategory } from "@/lib/productUtils";

// Module-level in-memory cache shared across all components
interface CatalogCache {
  products: Product[];
  timestamp: number;
}

let memoryCache: CatalogCache | null = null;
let inFlightPromise: Promise<Product[]> | null = null;
const CLIENT_CACHE_TTL_MS = 10 * 1000; // 10 seconds

async function requestCatalog(bypassCache: boolean): Promise<Product[]> {
  const res = await fetch(`/api/products${bypassCache ? "?fresh=true" : ""}`, {
    cache: bypassCache ? "no-store" : "default",
    headers: { Accept: "application/json" },
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const json = await res.json();
  if (!json.success || !Array.isArray(json.products)) {
    throw new Error("Invalid catalog response");
  }

  memoryCache = {
    products: json.products,
    timestamp: Date.now(),
  };
  return json.products;
}

export async function fetchCatalog(bypassCache = false): Promise<Product[]> {
  const now = Date.now();
  if (!bypassCache && memoryCache && now - memoryCache.timestamp < CLIENT_CACHE_TTL_MS) {
    return memoryCache.products;
  }

  if (bypassCache) {
    try {
      return await requestCatalog(true);
    } catch (err) {
      console.warn("Fresh catalog API fetch error:", err);
      if (memoryCache?.products?.length) {
        return memoryCache.products;
      }
      throw err;
    }
  }

  // Deduplicate in-flight requests (so Bestsellers + NewArrivals + ProductsSection don't make 3 requests)
  if (inFlightPromise) {
    return inFlightPromise;
  }

  const promise = requestCatalog(false)
    .catch((err) => {
      console.warn("Fast catalog API fetch error, falling back:", err);
      if (memoryCache?.products?.length) {
        return memoryCache.products;
      }
      throw err;
    })
    .finally(() => {
      if (inFlightPromise === promise) {
        inFlightPromise = null;
      }
    });

  inFlightPromise = promise;
  return promise;
}

export function clearClientCatalogCache() {
  memoryCache = null;
}

export function useProductsCatalog(options?: {
  category?: string;
  maxPrice?: number;
  sort?: "bestselling" | "newest" | "price-asc" | "price-desc";
  limit?: number;
  womenOnly?: boolean;
  skipCache?: boolean;
}) {
  const skipCache = Boolean(options?.skipCache);
  const [allProducts, setAllProducts] = useState<Product[]>(() =>
    skipCache ? [] : memoryCache?.products || []
  );
  const [loading, setLoading] = useState<boolean>(() => skipCache || !memoryCache);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    fetchCatalog(skipCache)
      .then((prods) => {
        if (!isMounted) return;
        setAllProducts(prods);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        setError(err instanceof Error ? err.message : "Failed to load products");
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [skipCache]);

  // Filter and sort in memory instantly
  let displayed = options?.womenOnly
    ? allProducts.filter((p) => isWomenApparelProduct(p))
    : [...allProducts];

  if (options?.category && options.category !== "ALL" && options.category !== "All") {
    if (
      options.category.toLowerCase() === "under ₹1,299" ||
      options.category.toLowerCase() === "under 1299"
    ) {
      displayed = displayed.filter((p) => p.price <= 1299);
    } else {
      displayed = displayed.filter((p) => productMatchesCategory(p, options.category!));
    }
  }

  if (options?.maxPrice !== undefined && options.maxPrice !== null) {
    displayed = displayed.filter((p) => p.price <= options.maxPrice!);
  }

  if (options?.sort === "bestselling") {
    displayed.sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0));
  } else if (options?.sort === "newest") {
    displayed.sort(
      (a, b) =>
        new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );
  } else if (options?.sort === "price-asc") {
    displayed.sort((a, b) => a.price - b.price);
  } else if (options?.sort === "price-desc") {
    displayed.sort((a, b) => b.price - a.price);
  }

  if (options?.limit && options.limit > 0) {
    displayed = displayed.slice(0, options.limit);
  }

  return {
    products: displayed,
    allProducts,
    loading,
    error,
    refresh: () => fetchCatalog(true).then(setAllProducts),
  };
}
