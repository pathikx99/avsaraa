"use client";

import React, { Suspense } from "react";
import Link from "next/link";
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
  badgeText,
  title,
  subtitle,
  breadcrumbLabel,
  noteLine,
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
        <section
          className="collection-hero-pattern"
          style={{
            backgroundColor: "#261B13",
            color: "#FAF7F2",
            padding: "54px 24px 44px 24px",
            textAlign: "center",
            position: "relative",
            borderBottom: "1px solid #3E2D22",
          }}
        >
          <nav
            aria-label="Breadcrumb"
            style={{
              fontSize: "12px",
              color: "#C4AB94",
              marginBottom: "16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}
          >
            <Link href="/" style={{ color: "#C4AB94", textDecoration: "none" }}>
              Home
            </Link>
            <span>/</span>
            <span style={{ color: "#FAF7F2", fontWeight: 600 }}>{breadcrumbLabel}</span>
          </nav>

          <span
            className="luxury-badge"
            style={{
              marginBottom: "12px",
              backgroundColor: "rgba(196, 171, 148, 0.15)",
              color: "#E2D7CC",
              border: "1px solid rgba(196, 171, 148, 0.3)",
            }}
          >
            {badgeText}
          </span>

          <h1
            style={{
              fontFamily: "var(--font-serif), Georgia, serif",
              fontSize: "clamp(34px, 5vw, 52px)",
              fontWeight: 500,
              lineHeight: 1.15,
              marginBottom: "14px",
              color: "#FAF7F2",
            }}
          >
            {title}
          </h1>

          <p
            style={{
              fontSize: "15px",
              color: "#D6C7B8",
              maxWidth: "620px",
              margin: "0 auto",
              lineHeight: 1.7,
            }}
          >
            {subtitle}
          </p>

          {noteLine && (
            <p
              style={{
                fontSize: "12px",
                color: "#ECC880",
                marginTop: "12px",
                letterSpacing: "0.04em",
              }}
            >
              {noteLine}
            </p>
          )}
        </section>

        <Suspense
          fallback={
            <div style={{ padding: "80px 24px", textAlign: "center", color: "#8E7D70", fontSize: "14px" }}>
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
