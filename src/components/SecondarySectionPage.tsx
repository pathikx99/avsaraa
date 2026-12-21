"use client";

import React, { Suspense } from "react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import ProductsSection from "@/components/ProductsSection";
import type { ProductCategory } from "@/types/product";

export interface SecondarySectionPageProps {
  category: Extract<ProductCategory, "Men's Wear" | "Perfumes" | "Jewelry">;
  sectionScope: "mens" | "perfumes" | "jewelry";
  badgeText: string;
  title: string;
  subtitle: string;
  breadcrumbLabel: string;
  noteLine?: string;
}

export default function SecondarySectionPage({
  category,
  sectionScope,
  title,
}: SecondarySectionPageProps) {
  return (
    <div
      className="page-enter"
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#FAF7F2",
      }}
    >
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
          {title}
        </h1>

        <Suspense
          fallback={
            <div style={{ minHeight: "520px", padding: "80px 24px", textAlign: "center", color: "#8E7D70", fontSize: "14px" }}>
              Loading {title}...
            </div>
          }
        >
          <ProductsSection initialCategory={category} sectionScope={sectionScope} showHeader={false} />
        </Suspense>
      </main>

      <Footer />
    </div>
  );
}
