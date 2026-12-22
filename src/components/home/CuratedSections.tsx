"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { RevealSection } from "@/components/RevealSection";
import { useStoreSettings } from "@/context/StoreSettingsContext";
import { isSectionRouteEnabled } from "@/lib/storeSettings";

interface CuratedSectionCard {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  href: string;
  image: string;
  cta: string;
}

const CURATED_SECTIONS: CuratedSectionCard[] = [
  {
    id: "mens-section",
    kicker: "TAILORED HERITAGE",
    title: "Men's Section",
    subtitle: "Raw silk kurtas, Nehru jackets & ceremonial sets",
    href: "/mens",
    image: "/images/section_mens.jpg",
    cta: "Explore Men's",
  },
  {
    id: "perfumes-section",
    kicker: "ATELIER SCENTS",
    title: "Perfumes",
    subtitle: "Artisanal botanical attars & fine Eau de Parfum",
    href: "/perfumes",
    image: "/images/section_perfumes.jpg",
    cta: "Explore Perfumes",
  },
  {
    id: "jewelry-section",
    kicker: "HEIRLOOM ADORNMENTS",
    title: "Jewelry",
    subtitle: "Handcrafted Kundan, Polki & bridal silver accents",
    href: "/jewelry",
    image: "/images/section_jewelry.jpg",
    cta: "Explore Jewelry",
  },
];

export default function CuratedSections() {
  const { sections } = useStoreSettings();
  const visibleSections = CURATED_SECTIONS.filter((item) => isSectionRouteEnabled(item.href, sections));

  if (visibleSections.length === 0) return null;

  return (
    <section
      id="curated-sections"
      aria-label="Beyond Drapes — Curated Sections"
      style={{
        backgroundColor: "#FAF7F2",
        padding: "76px 20px 86px 20px",
        position: "relative",
        borderBottom: "1px solid #E6DACF",
      }}
    >
      <div style={{ maxWidth: "1320px", margin: "0 auto" }}>
        <RevealSection>
          <div style={{ textAlign: "center", marginBottom: "44px" }}>
            <span
              className="luxury-badge"
              style={{
                marginBottom: "14px",
                backgroundColor: "rgba(196, 171, 148, 0.15)",
                color: "#6E5B4E",
                border: "1px solid rgba(197, 160, 89, 0.4)",
              }}
            >
              ✦ MORE FROM AVSARAA ATELIER ✦
            </span>
            <h2
              style={{
                fontFamily: "var(--font-serif), Georgia, serif",
                fontSize: "clamp(28px, 4.2vw, 44px)",
                fontWeight: 500,
                color: "#261B13",
                lineHeight: 1.15,
                marginBottom: "12px",
              }}
            >
              Beyond the Drape
            </h2>
            <div className="section-divider" style={{ margin: "0 auto 14px auto" }} />
            <p
              style={{
                fontSize: "14.5px",
                color: "#6E5B4E",
                maxWidth: "580px",
                margin: "0 auto",
                lineHeight: 1.7,
              }}
            >
              Complete every celebration with tailored menswear, signature Indian fragrances, and heirloom jewelry.
            </p>
          </div>
        </RevealSection>

        <RevealSection>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
              gap: "22px",
            }}
          >
            {visibleSections.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className="occasion-card-link luxury-hover-card"
                style={{
                  display: "block",
                  position: "relative",
                  borderRadius: "24px 24px 16px 16px",
                  overflow: "hidden",
                  textDecoration: "none",
                  backgroundColor: "#261B13",
                  aspectRatio: "4 / 5",
                  border: "1px solid rgba(197, 160, 89, 0.35)",
                  boxShadow: "0 8px 24px -10px rgba(38, 27, 19, 0.14)",
                }}
              >
                <Image
                  src={item.image}
                  alt={`${item.title} — ${item.subtitle}`}
                  fill
                  sizes="(min-width: 1024px) 33vw, 100vw"
                  style={{
                    objectFit: "cover",
                    objectPosition: "center 20%",
                    transition: "transform 0.65s cubic-bezier(0.16, 1, 0.3, 1)",
                  }}
                  className="occasion-card-image"
                />

                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background:
                      "linear-gradient(180deg, rgba(16, 10, 6, 0.05) 0%, rgba(16, 10, 6, 0.25) 42%, rgba(16, 10, 6, 0.78) 72%, rgba(16, 10, 6, 0.96) 100%)",
                    zIndex: 1,
                    pointerEvents: "none",
                  }}
                />

                <div
                  style={{
                    position: "absolute",
                    bottom: 0,
                    left: 0,
                    right: 0,
                    padding: "24px 20px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "flex-end",
                    zIndex: 2,
                  }}
                >
                  <span
                    style={{
                      fontSize: "10px",
                      letterSpacing: "0.15em",
                      textTransform: "uppercase",
                      color: "#ECC880",
                      fontWeight: 600,
                      marginBottom: "6px",
                    }}
                  >
                    ✦ {item.kicker}
                  </span>

                  <h3
                    style={{
                      fontFamily: "var(--font-serif), Georgia, serif",
                      fontSize: "clamp(22px, 2.4vw, 28px)",
                      fontWeight: 500,
                      color: "#FAF7F2",
                      lineHeight: 1.2,
                      marginBottom: "6px",
                      textShadow: "0 2px 8px rgba(0,0,0,0.4)",
                    }}
                  >
                    {item.title}
                  </h3>

                  <p
                    style={{
                      fontSize: "12.5px",
                      color: "#E2D7CC",
                      lineHeight: 1.45,
                      margin: "0 0 12px 0",
                    }}
                  >
                    {item.subtitle}
                  </p>

                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      fontSize: "11px",
                      fontWeight: 600,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      color: "#FAF7F2",
                    }}
                    className="occasion-card-cta"
                  >
                    <span>{item.cta}</span>
                    <span>→</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </RevealSection>
      </div>
    </section>
  );
}
