"use client";

import React, { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import ProductsSection from "@/components/ProductsSection";
import { canonicalizeCategoryName, getCategoryRouteHref, getOccasionTitleBySlug } from "@/lib/productUtils";
import { SECONDARY_SECTION_ROUTES } from "@/types/product";

function ProductsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const occasion = searchParams?.get("occasion");
  const maxPrice = searchParams?.get("maxPrice");
  const category = searchParams?.get("category");

  const secondaryRedirectTarget = useMemoRouteRedirect(category);

  useEffect(() => {
    if (secondaryRedirectTarget) {
      router.replace(secondaryRedirectTarget);
    }
  }, [secondaryRedirectTarget, router]);

  let bannerTitle = "Women's Apparel Collection";

  const selectedCategoryLabels = (category || "")
    .split(",")
    .map((t) => {
      const trimmed = t.trim();
      if (!trimmed || trimmed.toLowerCase() === "all") return "";
      return canonicalizeCategoryName(trimmed) || trimmed;
    })
    .filter(Boolean);

  if ((maxPrice && Number(maxPrice) <= 1299) || category?.toLowerCase().includes("1299") || category?.toLowerCase().includes("under")) {
    bannerTitle = "The Up to ₹1,299 Edit";
  } else if (occasion) {
    bannerTitle = getOccasionTitleBySlug(occasion);
  } else if (selectedCategoryLabels.length > 1) {
    bannerTitle = selectedCategoryLabels.join(" · ");
  } else if (selectedCategoryLabels.length === 1) {
    bannerTitle = selectedCategoryLabels[0];
  }

  return (
    <div className="page-enter" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", backgroundColor: "#FAF7F2" }}>
      <Header />

      <main style={{ flex: 1 }}>
        {/* Visually hidden semantic H1 so products start immediately above the fold */}
        <h1
          style={{
            position: "absolute",
            width: "1px",
            height: "1px",
            padding: 0,
            margin: "-1px",
            overflow: "hidden",
            clip: "rect(0, 0, 0, 0)",
            whiteSpace: "nowrap",
            border: 0,
          }}
        >
          {bannerTitle}
        </h1>

        {/* The Catalog with Category Filters and Gated Add to Bag */}
        <ProductsSection sectionScope="women" showHeader={false} />
      </main>

      <Footer />
    </div>
  );
}

function useMemoRouteRedirect(category: string | null): string | null {
  if (!category) return null;
  const lower = category.trim().toLowerCase();
  if (/\bmen(?:'?s)?\b/i.test(lower)) return SECONDARY_SECTION_ROUTES["Men's Wear"];
  if (lower.includes("perfume") || lower.includes("attar") || lower.includes("fragrance")) {
    return SECONDARY_SECTION_ROUTES.Perfumes;
  }
  if (lower.includes("jewel")) return SECONDARY_SECTION_ROUTES.Jewelry;
  const direct = getCategoryRouteHref(category);
  return direct.startsWith("/products") ? null : direct;
}

export default function ProductsPage() {
  return (
    <Suspense
      fallback={
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#FAF7F2" }}>
          <p style={{ color: "#8E7D70", fontSize: "14px" }}>Loading Avsaraa Collection...</p>
        </div>
      }
    >
      <ProductsContent />
    </Suspense>
  );
}
