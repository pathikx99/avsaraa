"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { OFFER_BADGE_OPTIONS, Product } from "@/types/product";
import {
  formatBoughtCount,
  formatINR,
  getColorVariantPrimaryImage,
  isColorVariantInStock,
  resolveProductImage,
  resolveVariantUnitPrice,
} from "@/lib/productUtils";
import { HeartIcon, EyeIcon } from "@/components/Icons";
import { useWishlist } from "@/context/WishlistContext";

interface ProductCardProps {
  product: Product;
  initialColor?: string | null;
  badge?: string;
  onSelect?: (product: Product) => void;
  onQuickView?: (product: Product, preferredColor?: string | null) => void;
  aspectRatio?: "portrait" | "standard";
  priority?: boolean;
}

const DEFAULT_IMAGE = "/images/saree_model_hero.jpg";

export default function ProductCard({
  product,
  initialColor = null,
  badge,
  onSelect,
  onQuickView,
  aspectRatio = "portrait",
  priority = false,
}: ProductCardProps) {
  const { isInWishlist, toggleWishlist } = useWishlist();
  const [selectedColor, setSelectedColor] = useState<string | null>(initialColor || null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const activeColorVariant = selectedColor
    ? product.color_variants?.find(
        (v) => (v.name || "").trim().toLowerCase() === selectedColor.trim().toLowerCase()
      )
    : null;
  const activeImage =
    getColorVariantPrimaryImage(activeColorVariant) ||
    product.image_url;
  const resolvedSrc = resolveProductImage(activeImage) || DEFAULT_IMAGE;
  const imgSrc = failedSrc === resolvedSrc ? DEFAULT_IMAGE : resolvedSrc;
  const imgLoaded = loadedSrc === imgSrc;

  const isFavorited = isInWishlist(product.id);
  const colorParam = selectedColor ? `?color=${encodeURIComponent(selectedColor)}` : "";
  const productHref = `/products/${product.id}${colorParam}`;

  const effectivePrice = activeColorVariant
    ? resolveVariantUnitPrice(product, activeColorVariant.name)
    : product.price;
  const discountPercent =
    product.mrp && product.mrp > effectivePrice
      ? Math.round(((product.mrp - effectivePrice) / product.mrp) * 100)
      : product.discount_percent || 0;

  const isOutOfStock = !isColorVariantInStock(product, selectedColor);
  const offerBadge = (product.occasion_tags || []).find((tag) =>
    (OFFER_BADGE_OPTIONS as readonly string[]).includes(tag)
  );
  const ratingAvg = typeof product.rating_avg === "number" ? product.rating_avg : 0;
  const ratingCount = typeof product.rating_count === "number" ? product.rating_count : 0;
  const totalBought = Math.max(Number(product.total_bought) || 0, Number(product.sales_count) || 0);
  const boughtLabel = formatBoughtCount(totalBought);

  return (
    <article
      className="luxury-hover-card product-card-container product-card-shimmer"
      style={{
        backgroundColor: "#FFFFFF",
        borderRadius: "16px",
        overflow: "hidden",
        border: "1px solid rgba(230, 218, 207, 0.85)",
        boxShadow: "0 4px 20px -4px rgba(38, 27, 19, 0.06), 0 1px 3px rgba(38, 27, 19, 0.02)",
        display: "flex",
        flexDirection: "column",
        position: "relative",
        height: "100%",
        transition:
          "transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.35s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.3s ease",
      }}
    >
      {/* Product Image Frame */}
      <div
        className={`luxury-image-zoom-container product-card-image ${aspectRatio === "portrait" ? "portrait" : "standard"}`}
        style={{
          position: "relative",
          width: "100%",
          backgroundColor: "#F2EBE3",
          overflow: "hidden",
        }}
      >
        <Link
          href={productHref}
          onClick={(e) => {
            if (onSelect) {
              e.preventDefault();
              onSelect(product);
            }
          }}
          aria-label={`View ${product.name}`}
          style={{ position: "absolute", inset: 0, display: "block", zIndex: 1 }}
        >
          {!imgLoaded && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "linear-gradient(90deg, #F2EBE3 0%, #EADFD5 50%, #F2EBE3 100%)",
                backgroundSize: "200% 100%",
                animation: "shimmer 2s infinite ease-in-out",
              }}
            />
          )}

          <Image
            key={imgSrc}
            src={imgSrc}
            alt={selectedColor ? `${product.name} (${selectedColor})` : product.name}
            fill
            priority={priority}
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
            style={{
              objectFit: "cover",
              objectPosition: "center 20%",
              opacity: 1,
              transition: "transform 0.65s cubic-bezier(0.16, 1, 0.3, 1)",
            }}
            onLoad={() => setLoadedSrc(imgSrc)}
            onError={() => {
              setFailedSrc(resolvedSrc);
              setLoadedSrc(DEFAULT_IMAGE);
            }}
          />

          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(180deg, rgba(38, 27, 19, 0.08) 0%, transparent 25%, transparent 75%, rgba(38, 27, 19, 0.14) 100%)",
              pointerEvents: "none",
            }}
          />
        </Link>

        {/* Top-Left Badge */}
        {(badge || product.category || isOutOfStock) && (
          <div
            className="product-card-badge"
            style={{
              position: "absolute",
              top: "10px",
              left: "10px",
              backgroundColor: isOutOfStock ? "rgba(138, 24, 26, 0.92)" : "rgba(26, 18, 12, 0.88)",
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              color: isOutOfStock ? "#FAF7F2" : "#ECC880",
              padding: "4px 9px",
              borderRadius: "10px",
              fontSize: "9.5px",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              fontWeight: 600,
              zIndex: 2,
              border: isOutOfStock
                ? "1px solid rgba(255, 255, 255, 0.3)"
                : "1px solid rgba(197, 160, 89, 0.4)",
              boxShadow: "0 2px 8px rgba(0,0,0,0.18)",
              display: "flex",
              alignItems: "center",
              gap: "4px",
              pointerEvents: "none",
            }}
          >
            <span style={{ fontSize: "8px" }}>✦</span>
            <span>{isOutOfStock ? "Sold Out" : badge || offerBadge || product.category}</span>
          </div>
        )}

        {/* Wishlist Heart Toggle Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            toggleWishlist(product);
          }}
          aria-label={isFavorited ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
          aria-pressed={isFavorited}
          style={{
            position: "absolute",
            top: "10px",
            right: "10px",
            width: "34px",
            height: "34px",
            borderRadius: "50%",
            backgroundColor: isFavorited ? "#8A181A" : "rgba(255, 255, 255, 0.92)",
            color: isFavorited ? "#FFFFFF" : "#261B13",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: isFavorited
              ? "0 4px 12px rgba(138, 24, 26, 0.35)"
              : "0 4px 14px rgba(38, 27, 19, 0.12)",
            border: isFavorited ? "1px solid #8A181A" : "1px solid rgba(197, 160, 89, 0.35)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            cursor: "pointer",
            transition: "all 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)",
            transform: isFavorited ? "scale(1.05)" : "scale(1)",
            zIndex: 3,
          }}
        >
          <HeartIcon size={17} fill={isFavorited ? "currentColor" : "none"} stroke="currentColor" />
        </button>

        {/* Bottom-Left Myntra-Style Rating Pill */}
        {ratingCount > 0 && ratingAvg > 0 && (
          <div
            aria-label={`Rated ${ratingAvg.toFixed(1)} out of 5 from ${ratingCount} ratings`}
            style={{
              position: "absolute",
              bottom: "10px",
              left: "10px",
              maxWidth: onQuickView ? "calc(100% - 64px)" : "calc(100% - 20px)",
              backgroundColor: "rgba(250, 247, 242, 0.94)",
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              border: "1px solid rgba(197, 160, 89, 0.45)",
              borderRadius: "8px",
              padding: "3px 8px",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              fontSize: "11px",
              fontWeight: 700,
              color: "#261B13",
              boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
              zIndex: 2,
              pointerEvents: "none",
              whiteSpace: "nowrap",
              overflow: "hidden",
            }}
          >
            <span>{ratingAvg.toFixed(1)}</span>
            <span style={{ color: "#1E5E3A", fontSize: "11px", lineHeight: 1 }}>★</span>
            <span style={{ color: "#CFBEAD", fontWeight: 400 }}>|</span>
            <span style={{ fontWeight: 600, color: "#5A4535", fontSize: "10.5px" }}>
              {ratingCount >= 1000
                ? `${(ratingCount / 1000).toFixed(1).replace(/\.0$/, "")}k`
                : ratingCount}
            </span>
          </div>
        )}

        {/* Quick View Trigger (Desktop pill + Touch-friendly Mobile icon) */}
        {onQuickView && (
          <button
            type="button"
            className="product-card-quickview-btn"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onQuickView(product, selectedColor);
            }}
            aria-label={`Quick view ${product.name}`}
            style={{
              position: "absolute",
              bottom: "10px",
              right: "10px",
              backgroundColor: "rgba(250, 247, 242, 0.94)",
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              color: "#261B13",
              padding: "6px 11px",
              borderRadius: "18px",
              fontSize: "10.5px",
              fontWeight: 600,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              border: "1px solid rgba(197, 160, 89, 0.55)",
              cursor: "pointer",
              boxShadow: "0 4px 14px rgba(0,0,0,0.12)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "5px",
              zIndex: 3,
            }}
          >
            <EyeIcon size={14} color="#261B13" />
            <span className="desktop-only">Quick View</span>
          </button>
        )}
      </div>

      {/* Product Information */}
      <div
        className="product-card-body"
        style={{
          padding: "13px 14px 14px 14px",
          display: "flex",
          flexDirection: "column",
          flex: 1,
        }}
      >
        {/* Color Swatch Dots */}
        {product.color_variants && product.color_variants.length > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              marginBottom: "6px",
              flexWrap: "wrap",
            }}
          >
            {product.color_variants.map((v, vIdx) => {
              const isSelected = selectedColor === v.name;
              return (
                <button
                  key={`${v.name}-${vIdx}`}
                  type="button"
                  title={v.name}
                  aria-label={`Preview ${product.name} in ${v.name}`}
                  aria-pressed={isSelected}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (initialColor) {
                      setSelectedColor(v.name);
                    } else {
                      setSelectedColor(isSelected ? null : v.name);
                    }
                  }}
                  className="product-swatch-btn"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: "24px",
                    minHeight: "24px",
                    padding: 0,
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      display: "block",
                      width: "14px",
                      height: "14px",
                      borderRadius: "50%",
                      backgroundColor: v.hex,
                      border: isSelected ? "2px solid #261B13" : "1px solid #C8B8A6",
                      boxShadow: isSelected ? "0 0 0 2px #FAF7F2, 0 0 0 3px #261B13" : "0 1px 3px rgba(0,0,0,0.1)",
                      transform: isSelected ? "scale(1.1)" : "scale(1)",
                      transition: "transform 0.15s ease",
                    }}
                  />
                </button>
              );
            })}
            <span style={{ fontSize: "10.5px", color: "#6A584B", marginLeft: "2px", fontWeight: selectedColor ? 600 : 400 }}>
              {selectedColor || `${product.color_variants.length} ${product.color_variants.length === 1 ? "shade" : "shades"}`}
            </span>
          </div>
        )}

        {/* Title Link */}
        <h3
          className="product-card-title"
          style={{
            fontFamily: "var(--font-serif), Georgia, serif",
            fontSize: "15.5px",
            fontWeight: 600,
            color: "#261B13",
            lineHeight: 1.3,
            marginBottom: "4px",
          }}
        >
          <Link
            href={productHref}
            onClick={(e) => {
              if (onSelect) {
                e.preventDefault();
                onSelect(product);
              }
            }}
            style={{
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              minHeight: "40px",
              color: "inherit",
              textDecoration: "none",
            }}
          >
            {product.name}
          </Link>
        </h3>

        {/* Subtle Fabric/Weave Tag */}
        {product.fabric && (
          <div
            style={{
              fontSize: "11px",
              color: "#6A584B",
              marginBottom: boughtLabel ? "4px" : "8px",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {product.fabric}
          </div>
        )}

        {/* Social Proof: Total Bought */}
        {boughtLabel && (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              fontSize: "11px",
              fontWeight: 600,
              color: "#1E5E3A",
              marginBottom: "8px",
            }}
          >
            <span aria-hidden="true" style={{ fontSize: "9px" }}>●</span>
            <span>{boughtLabel} bought</span>
          </div>
        )}

        {/* Pricing & Action Row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            marginTop: "auto",
            paddingTop: "8px",
            borderTop: "1px solid #F2EBE3",
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: "5px", flexWrap: "wrap", minWidth: 0 }}>
            <span
              className="product-card-price"
              style={{
                fontSize: "16px",
                fontWeight: 700,
                color: "#261B13",
                fontFamily: "var(--font-sans)",
                lineHeight: 1.2,
              }}
            >
              {formatINR(effectivePrice)}
            </span>
            {discountPercent > 0 && product.mrp && product.mrp > effectivePrice && (
              <>
                <span
                  style={{
                    fontSize: "11.5px",
                    color: "#6A584B",
                    textDecoration: "line-through",
                  }}
                >
                  {formatINR(product.mrp)}
                </span>
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    color: "#1E5E3A",
                  }}
                >
                  {discountPercent}% OFF
                </span>
              </>
            )}
            {effectivePrice <= 1299 && discountPercent === 0 && (
              <span
                style={{
                  fontSize: "9.5px",
                  fontWeight: 700,
                  color: "#1E5E3A",
                  backgroundColor: "rgba(30, 94, 58, 0.08)",
                  padding: "2px 6px",
                  borderRadius: "4px",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  whiteSpace: "nowrap",
                }}
              >
                Value Edit
              </span>
            )}
          </div>

          <Link
            href={productHref}
            onClick={(e) => {
              if (onSelect) {
                e.preventDefault();
                onSelect(product);
              }
            }}
            aria-label={`View options for ${product.name}`}
            className="product-card-quick-add-btn btn-shine"
            style={{
              padding: "7px 12px",
              borderRadius: "8px",
              backgroundColor: "#261B13",
              color: "#FAF7F2",
              border: "1px solid rgba(197, 160, 89, 0.4)",
              fontSize: "10.5px",
              fontWeight: 600,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              textDecoration: "none",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "4px",
              transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
              boxShadow: "0 2px 8px rgba(38,27,19,0.14)",
              flexShrink: 0,
            }}
          >
            <span>View</span>
            <span style={{ fontSize: "11px" }}>→</span>
          </Link>
        </div>
      </div>
    </article>
  );
}
