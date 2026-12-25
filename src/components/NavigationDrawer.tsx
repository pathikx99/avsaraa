"use client";

import React, { useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import AvsaraaLogo from "./AvsaraaLogo";
import { UserIcon, ShoppingBagIcon, HeartIcon, DeliveryVanIcon, MailIcon, CloseIcon } from "./Icons";
import { useCart } from "@/context/CartContext";
import { useWishlist } from "@/context/WishlistContext";
import { useStoreSettings } from "@/context/StoreSettingsContext";
import { isSectionRouteEnabled } from "@/lib/storeSettings";
import { buildAuthHref } from "@/lib/authRedirect";
import { useAccessibleDialog } from "@/hooks/useAccessibleDialog";
import type { User } from "@supabase/supabase-js";

interface NavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  user?: User | null;
  onLogout?: () => void;
}

export default function NavigationDrawer({
  isOpen,
  onClose,
  user,
  onLogout,
}: NavigationDrawerProps) {
  const { totalItems, openCart } = useCart();
  const { totalWishlist } = useWishlist();
  const { sections } = useStoreSettings();
  const pathname = usePathname() || "/";
  const currentSearch = typeof window !== "undefined" ? window.location.search : "";
  const currentTarget = `${pathname}${currentSearch}`;
  const drawerLoginHref = buildAuthHref("/login", currentTarget);
  const drawerRegisterHref = buildAuthHref("/register", currentTarget);
  const panelRef = useRef<HTMLDivElement>(null);

  useAccessibleDialog(isOpen, onClose, panelRef);

  if (!isOpen) return null;

  const displayIdentity =
    user?.email && !user.email.endsWith("@phone.avsaraa.in")
      ? user.email
      : user?.phone || "Verified Member";

  const categories = [
    { label: "HOME", subtitle: "Bespoke Sanctuary & Highlights", href: "/" },
    { label: "WOMEN'S APPAREL", subtitle: "Full Handcrafted Women's Catalog", href: "/products" },
    { label: "UP TO ₹1,299 EDIT", subtitle: "Daily Wear Kurtas & Stoles", href: "/products?maxPrice=1299" },
    { label: "SAREES", subtitle: "Banarasi & Organza Weaves", href: "/products?category=Sarees" },
    { label: "DRESSES", subtitle: "Chanderi & Artisanal Silhouettes", href: "/products?category=Dresses" },
    { label: "CO-ORD SET", subtitle: "Tailored Matching Two-Piece Sets", href: "/products?category=Co-ord%20Set" },
    { label: "ANARKALI", subtitle: "Kalidar & Floor-Grazing Ensembles", href: "/products?category=Anarkali" },
    { label: "GOWN", subtitle: "Evening Couture & Festive Drapes", href: "/products?category=Gown" },
    { label: "LEHENGA", subtitle: "Bridal & Festive Flared Ensembles", href: "/products?category=Lehenga" },
    { label: "CHANIYA CHOLI", subtitle: "Navratri & Heritage Mirror-Work", href: "/products?category=Chaniya%20Choli" },
    { label: "SHORT KURTI", subtitle: "Artisanal Everyday & Festive Kurtis", href: "/products?category=Short%20Kurti" },
    { label: "INDO WESTERN", subtitle: "Contemporary Fusion Silhouettes", href: "/products?category=Indo%20Western" },
    { label: "2-PIECE", subtitle: "Curated Kurta & Bottom Sets", href: "/products?category=2-Piece" },
    { label: "3-PIECE", subtitle: "Complete Kurta, Bottom & Dupatta", href: "/products?category=3-Piece" },
    { label: "TOP WEAR", subtitle: "Handcrafted Tops & Tunics", href: "/products?category=Top%20Wear" },
    { label: "BOTTOM WEAR", subtitle: "Palazzos, Pants & Shararas", href: "/products?category=Bottom%20Wear" },
    { label: "OCCASION WEAR", subtitle: "Bridal Zari & Heavy Drapes", href: "/products?category=Occasion%20Wear" },
  ];

  const secondarySections = [
    {
      label: "MEN'S SECTION",
      subtitle: "Kurta · Jodhpuri · Kurta Set · Pathani · Indo-Western",
      href: "/mens",
    },
    { label: "PERFUMES", subtitle: "Artisanal Attars & Fine Fragrances", href: "/perfumes" },
    {
      label: "JEWELRY",
      subtitle: "Necklace · Earrings · Bracelet · Set · Jhumkas · Ring",
      href: "/jewelry",
    },
  ].filter((sec) => isSectionRouteEnabled(sec.href, sections));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mobile Navigation Menu"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        display: "flex",
      }}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: "rgba(26, 18, 12, 0.55)",
          backdropFilter: "blur(6px)",
          WebkitBackdropFilter: "blur(6px)",
          animation: "fadeIn 0.25s ease both",
        }}
      />

      {/* Drawer Panel */}
      <div
        ref={panelRef}
        style={{
          position: "relative",
          width: "350px",
          maxWidth: "88vw",
          height: "100%",
          backgroundColor: "#FAF7F2",
          borderRight: "1px solid rgba(197, 160, 89, 0.35)",
          display: "flex",
          flexDirection: "column",
          padding: "24px 22px calc(32px + env(safe-area-inset-bottom, 16px)) 22px",
          boxShadow: "14px 0 40px rgba(26, 18, 12, 0.25)",
          animation: "slideInLeft 0.35s cubic-bezier(0.16, 1, 0.3, 1) both",
          overflowY: "auto",
        }}
      >
        {/* Botanical watercolor art in bottom right */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            right: "-20px",
            bottom: "-10px",
            width: "220px",
            height: "220px",
            pointerEvents: "none",
            opacity: 0.45,
            zIndex: 0,
          }}
        >
          <Image
            src="/images/botanical_flowers.jpg"
            alt=""
            fill
            sizes="220px"
            style={{ objectFit: "contain", transform: "rotate(-15deg)", mixBlendMode: "multiply" }}
          />
        </div>

        {/* Top Header: Logo + Close Button */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingBottom: "18px",
            borderBottom: "1px solid #EAE0D5",
            marginBottom: "20px",
            position: "relative",
            zIndex: 1,
          }}
        >
          <AvsaraaLogo size="md" width={135} />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            style={{
              width: "36px",
              height: "36px",
              color: "#261B13",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              background: "#F2EBE3",
              borderRadius: "50%",
              border: "1px solid #E2D7CC",
            }}
          >
            <CloseIcon size={16} color="#261B13" />
          </button>
        </div>

        {/* Gilded Small Badge */}
        <div style={{ marginBottom: "16px", position: "relative", zIndex: 1 }}>
          <span
            className="luxury-badge"
            style={{
              fontSize: "9.5px",
              padding: "3px 10px",
              backgroundColor: "rgba(197, 160, 89, 0.12)",
              color: "#866951",
              border: "1px solid rgba(197, 160, 89, 0.35)",
            }}
          >
            ✦ EXPLORE COLLECTIONS ✦
          </span>
        </div>

        {/* 1. PRODUCT CATEGORIES */}
        <nav style={{ display: "flex", flexDirection: "column", position: "relative", zIndex: 1 }}>
          {categories.map((cat) => (
            <Link
              key={cat.label}
              href={cat.href}
              onClick={onClose}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "14px 8px",
                borderBottom: "1px solid #EFE6DC",
                borderRadius: "8px",
                transition: "background-color 0.2s ease",
              }}
            >
              <div>
                <span
                  style={{
                    display: "block",
                    fontSize: "13.5px",
                    fontFamily: "var(--font-serif), Georgia, serif",
                    letterSpacing: "0.12em",
                    color: "#261B13",
                    fontWeight: 600,
                  }}
                >
                  {cat.label}
                </span>
                <span style={{ fontSize: "11px", color: "#8E7D70" }}>
                  {cat.subtitle}
                </span>
              </div>
              <span style={{ color: "#C5A059", fontSize: "16px", fontWeight: 700 }}>›</span>
            </Link>
          ))}
        </nav>

        {/* 1B. OTHER SECTIONS (Secondary Verticals) */}
        <div style={{ marginTop: "18px", marginBottom: "8px", position: "relative", zIndex: 1 }}>
          <span
            className="luxury-badge"
            style={{
              fontSize: "9.5px",
              padding: "3px 10px",
              backgroundColor: "rgba(197, 160, 89, 0.12)",
              color: "#866951",
              border: "1px solid rgba(197, 160, 89, 0.35)",
            }}
          >
            ✦ OTHER SECTIONS ✦
          </span>
        </div>

        <nav aria-label="Other Sections" style={{ display: "flex", flexDirection: "column", position: "relative", zIndex: 1 }}>
          {secondarySections.map((sec) => (
            <Link
              key={sec.label}
              href={sec.href}
              onClick={onClose}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "12px 8px",
                borderBottom: "1px solid #EFE6DC",
                borderRadius: "8px",
                transition: "background-color 0.2s ease",
              }}
            >
              <div>
                <span
                  style={{
                    display: "block",
                    fontSize: "13px",
                    fontFamily: "var(--font-serif), Georgia, serif",
                    letterSpacing: "0.12em",
                    color: "#261B13",
                    fontWeight: 600,
                  }}
                >
                  {sec.label}
                </span>
                <span style={{ fontSize: "11px", color: "#8E7D70" }}>
                  {sec.subtitle}
                </span>
              </div>
              <span style={{ color: "#C5A059", fontSize: "16px", fontWeight: 700 }}>›</span>
            </Link>
          ))}
        </nav>

        {/* 2. USER ACTIONS: My Account, Wishlist, Bag */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: "16px",
            paddingTop: "8px",
            borderTop: "1px solid #EAE0D5",
            position: "relative",
            zIndex: 1,
          }}
        >
          {user && (
            <Link
              href="/account"
              onClick={onClose}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "12px 8px",
                fontSize: "13.5px",
                color: "#261B13",
                fontWeight: 500,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <UserIcon size={17} color="#866951" />
                <span>My Account</span>
              </div>
              <span style={{ color: "#AC9885", fontSize: "14px" }}>›</span>
            </Link>
          )}

          <Link
            href="/wishlist"
            onClick={onClose}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "12px 8px",
              fontSize: "13.5px",
              color: "#261B13",
              fontWeight: 500,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <HeartIcon size={17} color={totalWishlist > 0 ? "#B83A4B" : "#866951"} />
              <span>Wishlist</span>
            </div>
            {totalWishlist > 0 ? (
              <span
                style={{
                  backgroundColor: "#B83A4B",
                  color: "#FAF7F2",
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "2px 8px",
                  borderRadius: "10px",
                }}
              >
                {totalWishlist}
              </span>
            ) : (
              <span style={{ color: "#AC9885", fontSize: "14px" }}>›</span>
            )}
          </Link>


          <button
            type="button"
            onClick={() => {
              onClose();
              openCart();
            }}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "12px 8px",
              fontSize: "13.5px",
              color: "#261B13",
              fontWeight: 500,
              background: "none",
              cursor: "pointer",
              width: "100%",
              textAlign: "left",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <ShoppingBagIcon size={17} color="#866951" />
              <span>Shopping Bag ({totalItems})</span>
            </div>
            <span
              style={{
                backgroundColor: totalItems > 0 ? "#C5A059" : "#E2D7CC",
                color: totalItems > 0 ? "#1A120C" : "#543E2E",
                fontSize: "11px",
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: "10px",
              }}
            >
              {totalItems}
            </span>
          </button>
        </div>

        {/* 3. CLIENT SERVICES & BOUTIQUE LINKS */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "10px",
            marginTop: "16px",
            paddingTop: "14px",
            borderTop: "1px solid #EAE0D5",
            position: "relative",
            zIndex: 1,
          }}
        >
          <Link
            href="/track"
            onClick={onClose}
            style={{
              padding: "10px 12px",
              backgroundColor: "#FFFFFF",
              border: "1px solid #E2D7CC",
              borderRadius: "12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
              fontSize: "12px",
              fontWeight: 600,
              color: "#261B13",
              textDecoration: "none",
            }}
          >
            <DeliveryVanIcon size={14} color="#866951" />
            <span>Track Order</span>
          </Link>
          <Link
            href="/b2b"
            onClick={onClose}
            style={{
              padding: "10px 12px",
              backgroundColor: "#FFFFFF",
              border: "1px solid #E2D7CC",
              borderRadius: "12px",
              textAlign: "center",
              fontSize: "12px",
              fontWeight: 600,
              color: "#261B13",
              textDecoration: "none",
            }}
          >
            Bridal &amp; B2B
          </Link>
          <Link
            href="/about"
            onClick={onClose}
            style={{
              padding: "10px 12px",
              backgroundColor: "#FFFFFF",
              border: "1px solid #E2D7CC",
              borderRadius: "12px",
              textAlign: "center",
              fontSize: "12px",
              fontWeight: 600,
              color: "#261B13",
              textDecoration: "none",
            }}
          >
            Our Story
          </Link>
          <Link
            href="/returns"
            onClick={onClose}
            style={{
              padding: "10px 12px",
              backgroundColor: "#FFFFFF",
              border: "1px solid #E2D7CC",
              borderRadius: "12px",
              textAlign: "center",
              fontSize: "12px",
              fontWeight: 600,
              color: "#261B13",
              textDecoration: "none",
            }}
          >
            7-Day Exchange Policy
          </Link>
        </div>

        {/* 4. AUTH STATUS / BUTTONS */}
        <div style={{ marginTop: "20px", position: "relative", zIndex: 1 }}>
          {user ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div
                style={{
                  padding: "12px 14px",
                  backgroundColor: "#F2EBE3",
                  borderRadius: "12px",
                  border: "1px solid #E2D7CC",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                }}
              >
                <UserIcon size={16} color="#866951" />
                <div style={{ overflow: "hidden" }}>
                  <span style={{ display: "block", fontSize: "10px", color: "#866951", textTransform: "uppercase", fontWeight: 600 }}>
                    Signed in
                  </span>
                  <span style={{ display: "block", fontSize: "12.5px", color: "#261B13", fontWeight: 500, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                    {displayIdentity}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout?.();
                }}
                style={{
                  height: "38px",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#866951",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  borderRadius: "12px",
                  cursor: "pointer",
                }}
              >
                Sign Out
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", gap: "10px" }}>
              <Link
                href={drawerLoginHref}
                onClick={onClose}
                className="avsaraa-btn-primary"
                style={{
                  flex: 1,
                  height: "42px",
                  fontSize: "12px",
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  borderRadius: "21px",
                }}
              >
                Sign In
              </Link>
              <Link
                href={drawerRegisterHref}
                onClick={onClose}
                className="avsaraa-btn-outline"
                style={{
                  flex: 1,
                  height: "42px",
                  fontSize: "12px",
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  backgroundColor: "#FFFFFF",
                  borderRadius: "21px",
                }}
              >
                Register
              </Link>
            </div>
          )}
        </div>

        {/* 5. ATELIER CONCIERGE CALLOUT */}
        <div style={{ marginTop: "auto", paddingTop: "20px", position: "relative", zIndex: 1, display: "flex", flexDirection: "column", gap: "10px" }}>
          <Link
            href="/contact"
            onClick={onClose}
            className="btn-shine"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              padding: "12px",
              borderRadius: "14px",
              backgroundColor: "#261B13",
              color: "#FAF7F2",
              fontSize: "12.5px",
              fontWeight: 600,
              letterSpacing: "0.04em",
              textDecoration: "none",
              border: "1px solid rgba(197, 160, 89, 0.4)",
              boxShadow: "0 4px 16px rgba(0,0,0,0.15)",
            }}
          >
            <MailIcon size={15} color="#ECC880" />
            <span>Contact Atelier Concierge</span>
            <span>→</span>
          </Link>
          <p style={{ marginTop: "2px", textAlign: "center", fontSize: "11px", color: "#6A584B" }}>
            Avsaraa Handloom Atelier • Pan-India Express Delivery (Use FREESHIP in bag)
          </p>
        </div>
      </div>
    </div>
  );
}
