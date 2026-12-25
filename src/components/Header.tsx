"use client";

import React, { useState, useEffect, useRef, useMemo, Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import AvsaraaLogo from "./AvsaraaLogo";
import NavigationDrawer from "./NavigationDrawer";
import { supabase } from "@/lib/supabaseClient";
import {
  UserIcon,
  ShoppingBagIcon,
  HeartIcon,
  SearchIcon,
  CloseIcon,
  BackArrowIcon,
} from "./Icons";
import { useCart } from "@/context/CartContext";
import { useWishlist } from "@/context/WishlistContext";
import { useStoreSettings } from "@/context/StoreSettingsContext";
import { isSectionRouteEnabled } from "@/lib/storeSettings";
import { buildAuthHref } from "@/lib/authRedirect";
import { useScrolled } from "./RevealSection";
import { fetchCatalog } from "@/lib/useProductsCatalog";
import { formatINR, getProductCategories, getProductSubcategories, resolveProductImage } from "@/lib/productUtils";
import { WOMEN_CORE_CATEGORIES, type Product } from "@/types/product";
import type { User } from "@supabase/supabase-js";

const ANNOUNCEMENTS = [
  "APPLY CODE FREESHIP IN BAG FOR FREE SHIPPING",
  "100% PURE HANDLOOM SILK & WEAVES",
  "COMPLIMENTARY FALL & PICO STITCHING",
  "HANDCRAFTED IN INDIA · INSURED DELIVERY",
];

const QUICK_SEARCH_TERMS = [
  "Sarees",
  "Dresses",
  "Co-ord Set",
  "Anarkali",
  "Gown",
  "Lehenga",
  "Chaniya Choli",
  "Short Kurti",
  "Indo Western",
  "2-Piece",
  "3-Piece",
  "Top Wear",
  "Bottom Wear",
  "Men's Kurtas",
  "Perfumes",
  "Jewelry",
];

const SECONDARY_SECTION_LINKS = [
  { label: "Men's Section", subtitle: "Kurtas & Ceremonial Silks", href: "/mens" },
  { label: "Perfumes", subtitle: "Attars & Fine Fragrances", href: "/perfumes" },
  { label: "Jewelry", subtitle: "Kundan, Polki & Bridal Sets", href: "/jewelry" },
];

interface HeaderProps {
  showBackOnMobile?: boolean;
}

function HeaderInner({ showBackOnMobile = false }: HeaderProps) {
  const router = useRouter();
  const rawPathname = usePathname() || "/";
  const pathname = rawPathname === "/index" ? "/" : rawPathname;
  const searchParams = useSearchParams();
  const currentCategory = searchParams ? searchParams.get("category") : null;

  const searchQueryStr = searchParams?.toString();
  const loginHref = buildAuthHref(
    "/login",
    `${pathname}${searchQueryStr ? `?${searchQueryStr}` : ""}`
  );
  const { totalItems, openCart } = useCart();
  const { totalWishlist } = useWishlist();
  const { sections } = useStoreSettings();
  const visibleSecondaryLinks = useMemo(
    () => SECONDARY_SECTION_LINKS.filter((sec) => isSectionRouteEnabled(sec.href, sections)),
    [sections]
  );
  const visibleQuickSearchTerms = useMemo(
    () =>
      QUICK_SEARCH_TERMS.filter((term) => {
        if (term === "Men's Kurtas") return sections.mens;
        if (term === "Perfumes") return sections.perfumes;
        return true;
      }),
    [sections]
  );

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [productsMenuOpenPath, setProductsMenuOpenPath] = useState<string | null>(null);
  const isProductsMenuOpen = productsMenuOpenPath === pathname;
  const setIsProductsMenuOpen = (open: boolean) => setProductsMenuOpenPath(open ? pathname : null);
  const productsMenuRef = useRef<HTMLDivElement>(null);
  const [moreMenuOpenPath, setMoreMenuOpenPath] = useState<string | null>(null);
  const isMoreOpen = moreMenuOpenPath === pathname;
  const setIsMoreOpen = (open: boolean) => setMoreMenuOpenPath(open ? pathname : null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const [searchOpenPath, setSearchOpenPath] = useState<string | null>(null);
  const isSearchOpen = searchOpenPath === pathname;
  const setIsSearchOpen = (open: boolean) => setSearchOpenPath(open ? pathname : null);
  const [searchQuery, setSearchQuery] = useState("");
  const [catalogCache, setCatalogCache] = useState<Product[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const scrolled = useScrolled(35);

  const isHomeActive = pathname === "/" && !currentCategory;
  const isUnder1299Active =
    pathname === "/under-1299" ||
    searchParams.get("maxPrice") === "1299" ||
    currentCategory?.toLowerCase().includes("1299") ||
    currentCategory?.toLowerCase().includes("under");
  const isProductsActive =
    (pathname.startsWith("/products") || pathname.startsWith("/collection")) &&
    pathname === "/products" &&
    (!currentCategory || currentCategory === "ALL") &&
    !isUnder1299Active;
  const isSareesActive =
    (pathname.startsWith("/products") || pathname.startsWith("/collection")) &&
    currentCategory?.toLowerCase().includes("saree") &&
    !isUnder1299Active;
  const isDressesActive =
    (pathname.startsWith("/products") || pathname.startsWith("/collection")) &&
    currentCategory?.toLowerCase().includes("dress") &&
    !isUnder1299Active;
  const isStoryActive = pathname === "/about";
  const isMoreSectionActive =
    pathname.startsWith("/mens") ||
    pathname.startsWith("/perfumes") ||
    pathname.startsWith("/jewelry");

  useEffect(() => {
    if (!isMoreOpen && !isProductsMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpenPath(null);
      }
      if (productsMenuRef.current && !productsMenuRef.current.contains(e.target as Node)) {
        setProductsMenuOpenPath(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreMenuOpenPath(null);
        setProductsMenuOpenPath(null);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isMoreOpen, isProductsMenuOpen]);

  useEffect(() => {
    let isMounted = true;
    let lastFocusCheck = 0;

    const syncUser = () => {
      supabase.auth.getUser().then(({ data }) => {
        if (isMounted) setUser(data.user ?? null);
      });
    };
    const syncUserOnFocus = () => {
      const now = Date.now();
      if (now - lastFocusCheck < 30_000) return;
      lastFocusCheck = now;
      syncUser();
    };
    lastFocusCheck = Date.now();
    syncUser();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted || event === "INITIAL_SESSION") return;
      setUser(session?.user ?? null);
    });

    window.addEventListener("avsaraa-auth-changed", syncUser);
    window.addEventListener("focus", syncUserOnFocus);

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      window.removeEventListener("avsaraa-auth-changed", syncUser);
      window.removeEventListener("focus", syncUserOnFocus);
    };
  }, []);

  useEffect(() => {
    if (!isSearchOpen) return;

    if (catalogCache.length === 0) {
      fetchCatalog()
        .then((prods) => setCatalogCache(prods || []))
        .catch(() => {});
    }

    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpenPath(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSearchOpen, catalogCache.length]);

  const instantMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || catalogCache.length === 0) return [];
    return catalogCache
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku?.toLowerCase().includes(q) ||
          p.color_variants?.some((v) => v.name?.toLowerCase().includes(q)) ||
          getProductCategories(p).some((c) => c.toLowerCase().includes(q)) ||
          getProductSubcategories(p).some((s) => s.toLowerCase().includes(q)) ||
          p.fabric?.toLowerCase().includes(q) ||
          p.description?.toLowerCase().includes(q)
      )
      .slice(0, 4);
  }, [searchQuery, catalogCache]);

  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Fallback
    }
    await supabase.auth.signOut();
    setUser(null);
    router.push("/login");
    router.refresh();
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    router.push(`/products?search=${encodeURIComponent(searchQuery.trim())}`);
    setIsSearchOpen(false);
  };

  const handleQuickTagClick = (term: string) => {
    setSearchQuery(term);
    if (term === "Men's Kurtas") {
      router.push("/mens");
    } else if (term === "Perfumes") {
      router.push("/perfumes");
    } else if (term === "Jewelry") {
      router.push("/jewelry");
    } else if ((WOMEN_CORE_CATEGORIES as readonly string[]).includes(term)) {
      router.push(`/products?category=${encodeURIComponent(term)}`);
    } else {
      router.push(`/products?search=${encodeURIComponent(term)}`);
    }
    setIsSearchOpen(false);
  };

  const [announcementIdx, setAnnouncementIdx] = useState(0);

  const handlePrevAnnouncement = () => {
    setAnnouncementIdx((prev) => (prev === 0 ? ANNOUNCEMENTS.length - 1 : prev - 1));
  };

  const handleNextAnnouncement = () => {
    setAnnouncementIdx((prev) => (prev === ANNOUNCEMENTS.length - 1 ? 0 : prev + 1));
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setAnnouncementIdx((prev) => (prev === ANNOUNCEMENTS.length - 1 ? 0 : prev + 1));
    }, 5500);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      {/* 1. Dark Espresso Announcement Bar with Chevrons */}
      <div className="announcement-bar-espresso">
        <button
          type="button"
          onClick={handlePrevAnnouncement}
          aria-label="Previous announcement"
          className="announcement-chevron-btn"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        <div className="announcement-text-slider" aria-live="polite">
          <span style={{ color: "#ECC880", marginRight: "6px", fontSize: "9px" }} aria-hidden="true">✦</span>
          <span>{ANNOUNCEMENTS[announcementIdx]}</span>
          <span style={{ color: "#ECC880", marginLeft: "6px", fontSize: "9px" }} aria-hidden="true">✦</span>
        </div>

        <button
          type="button"
          onClick={handleNextAnnouncement}
          aria-label="Next announcement"
          className="announcement-chevron-btn"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>

      {/* 2. Main Navigation Bar */}
      <header className={`avsaraa-main-header ${scrolled ? "header-scrolled" : ""}`}>
        <div className="header-inner-grid">
          {/* Left: Mobile/Tablet Back/Hamburger & Desktop Navigation Links */}
          <div className="header-col-left" style={{ gap: "2px" }}>
            {showBackOnMobile && (
              <button
                type="button"
                onClick={() => router.back()}
                aria-label="Go back"
                className="header-drawer-btn header-icon-btn"
              >
                <BackArrowIcon size={18} color="#261B13" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="header-drawer-btn header-hamburger-btn"
            >
              <span className="hamburger-bar" />
              <span className="hamburger-bar" />
              <span className="hamburger-bar" />
            </button>

            {/* Desktop Only (>=1140px): Nav Links */}
            <nav className="header-desktop-nav desktop-nav-links" aria-label="Primary Navigation">
              <Link href="/" className={`luxury-nav-link ${isHomeActive ? "active" : ""}`}>
                Home
              </Link>
              <div
                ref={productsMenuRef}
                style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: "2px" }}
                onMouseEnter={() => setIsProductsMenuOpen(true)}
                onMouseLeave={() => setIsProductsMenuOpen(false)}
              >
                <Link
                  href="/products"
                  onClick={() => setProductsMenuOpenPath(null)}
                  className={`luxury-nav-link ${isProductsActive ? "active" : ""}`}
                >
                  Products
                </Link>
                <button
                  type="button"
                  onClick={() => setIsProductsMenuOpen(!isProductsMenuOpen)}
                  aria-haspopup="menu"
                  aria-expanded={isProductsMenuOpen}
                  aria-label="Toggle Women's Apparel categories menu"
                  className={`luxury-nav-link ${isProductsActive ? "active" : ""}`}
                  style={{
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    padding: "4px 2px",
                    fontFamily: "inherit",
                  }}
                >
                  <span style={{ fontSize: "9px", transition: "transform 0.2s ease", transform: isProductsMenuOpen ? "rotate(180deg)" : "none" }}>
                    ▾
                  </span>
                </button>
                {isProductsMenuOpen && (
                  <div
                    style={{
                      position: "absolute",
                      top: "100%",
                      left: 0,
                      paddingTop: "8px",
                      zIndex: 140,
                    }}
                  >
                    <div
                      role="menu"
                      aria-label="Women's Apparel Categories"
                      style={{
                        width: "340px",
                        backgroundColor: "#FAF7F2",
                        border: "1px solid rgba(197, 160, 89, 0.45)",
                        borderRadius: "14px",
                        boxShadow: "0 14px 36px rgba(26, 18, 12, 0.16)",
                        padding: "10px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "4px 8px 8px 8px",
                          borderBottom: "1px solid #EAE0D5",
                          marginBottom: "6px",
                        }}
                      >
                        <span style={{ fontSize: "9.5px", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#866951" }}>
                          ✦ Women&apos;s Categories (13)
                        </span>
                        <Link
                          href="/products"
                          onClick={() => setProductsMenuOpenPath(null)}
                          style={{ fontSize: "10.5px", fontWeight: 600, color: "#261B13", textDecoration: "underline" }}
                        >
                          View All →
                        </Link>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "2px" }}>
                        {WOMEN_CORE_CATEGORIES.map((cat) => (
                          <Link
                            key={cat}
                            href={`/products?category=${encodeURIComponent(cat)}`}
                            role="menuitem"
                            onClick={() => setProductsMenuOpenPath(null)}
                            style={{
                              padding: "7px 9px",
                              borderRadius: "8px",
                              textDecoration: "none",
                              fontSize: "12px",
                              fontWeight: 600,
                              color: "#261B13",
                              backgroundColor: currentCategory === cat ? "rgba(197, 160, 89, 0.16)" : "transparent",
                            }}
                          >
                            {cat}
                          </Link>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <Link href="/products?category=Sarees" className={`luxury-nav-link ${isSareesActive ? "active" : ""}`}>
                Sarees
              </Link>
              <Link href="/products?category=Dresses" className={`luxury-nav-link ${isDressesActive ? "active" : ""}`}>
                Dresses
              </Link>
              <Link href="/products?maxPrice=1299" className={`luxury-nav-link ${isUnder1299Active ? "active" : ""}`}>
                Under ₹1,299
              </Link>
              <Link href="/about" className={`luxury-nav-link ${isStoryActive ? "active" : ""}`}>
                Our Story
              </Link>
              <div
                ref={moreMenuRef}
                style={{ position: "relative", display: "inline-flex", alignItems: "center" }}
                onMouseEnter={() => setIsMoreOpen(true)}
                onMouseLeave={() => setIsMoreOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => setIsMoreOpen(true)}
                  aria-haspopup="menu"
                  aria-expanded={isMoreOpen}
                  className={`luxury-nav-link ${isMoreSectionActive ? "active" : ""}`}
                  style={{
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "4px 2px",
                    fontFamily: "inherit",
                  }}
                >
                  <span>More</span>
                  <span style={{ fontSize: "9px", transition: "transform 0.2s ease", transform: isMoreOpen ? "rotate(180deg)" : "none" }}>
                    ▾
                  </span>
                </button>
                {isMoreOpen && (
                  <div
                    role="menu"
                    aria-label="Other Sections"
                    style={{
                      position: "absolute",
                      top: "calc(100% + 8px)",
                      left: 0,
                      minWidth: "240px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid rgba(197, 160, 89, 0.45)",
                      borderRadius: "14px",
                      boxShadow: "0 14px 36px rgba(26, 18, 12, 0.16)",
                      padding: "8px",
                      zIndex: 140,
                    }}
                  >
                    <div
                      style={{
                        fontSize: "9.5px",
                        fontWeight: 700,
                        letterSpacing: "0.14em",
                        textTransform: "uppercase",
                        color: "#866951",
                        padding: "6px 10px 4px 10px",
                      }}
                    >
                      ✦ Other Sections
                    </div>
                    {visibleSecondaryLinks.map((sec) => (
                      <Link
                        key={sec.href}
                        href={sec.href}
                        role="menuitem"
                        onClick={() => setMoreMenuOpenPath(null)}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          padding: "9px 10px",
                          borderRadius: "10px",
                          textDecoration: "none",
                          backgroundColor: pathname.startsWith(sec.href) ? "rgba(197, 160, 89, 0.14)" : "transparent",
                        }}
                      >
                        <span style={{ fontSize: "12.5px", fontWeight: 600, color: "#261B13" }}>
                          {sec.label}
                        </span>
                        <span style={{ fontSize: "11px", color: "#6E5B4E" }}>
                          {sec.subtitle}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </nav>
          </div>

          {/* Center: Brand Logo Wordmark */}
          <div className="header-col-center">
            <Link
              href="/"
              className="logo-hover-glow header-logo-link"
              aria-label="Avsaraa Home"
            >
              <AvsaraaLogo variant="wordmark" size={scrolled ? "sm" : "md"} className="header-brand-logo" priority />
            </Link>
          </div>

          {/* Right: Search, Wishlist, Cart Bag, Account */}
          <div className="header-col-right">
            <button
              type="button"
              onClick={() => setIsSearchOpen(!isSearchOpen)}
              aria-label={isSearchOpen ? "Close search" : "Search collection"}
              aria-expanded={isSearchOpen}
              className="header-icon-btn"
            >
              <SearchIcon size={20} color="#261B13" />
            </button>

            <Link
              href="/wishlist"
              aria-label={`Saved pieces: ${totalWishlist}`}
              className="header-icon-btn"
              style={{ color: totalWishlist > 0 ? "#8A181A" : "#261B13" }}
            >
              <HeartIcon size={20} color={totalWishlist > 0 ? "#8A181A" : "#261B13"} />
              {totalWishlist > 0 && (
                <span className="header-wishlist-badge">
                  {totalWishlist}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={openCart}
              aria-label={`Shopping Bag with ${totalItems} items`}
              className="header-icon-btn"
            >
              <ShoppingBagIcon size={20} color="#261B13" />
              <span className="header-cart-badge">
                {totalItems > 99 ? "99+" : totalItems}
              </span>
            </button>

            {/* User Account / Sign In (Responsive for both mobile & desktop) */}
            <div style={{ marginLeft: "2px", display: "flex", alignItems: "center" }}>
              {user ? (
                <Link
                  href="/account"
                  aria-label="My Profile & Account"
                  title="My Profile & Account"
                  className="header-icon-btn"
                  style={{ position: "relative" }}
                >
                  <UserIcon size={19} color="#261B13" />
                  <span
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      top: "4px",
                      right: "4px",
                      width: "7px",
                      height: "7px",
                      borderRadius: "50%",
                      backgroundColor: "#1E5E3A",
                      border: "1.5px solid #FAF7F2",
                    }}
                  />
                </Link>
              ) : (
                <>
                  <Link href={loginHref} className="tablet-up-only header-signin-btn">
                    Sign In
                  </Link>
                  <Link
                    href={loginHref}
                    aria-label="Sign In"
                    title="Sign In"
                    className="phone-only header-icon-btn"
                  >
                    <UserIcon size={19} color="#6E5B4E" />
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>

        {/* 4. Luxury Quick Search Slide-Down Bar with Instant Results */}
        {isSearchOpen && (
          <div
            style={{
              paddingTop: "16px",
              paddingBottom: "10px",
              borderTop: "1px solid #EAE0D5",
              marginTop: "12px",
              animation: "fadeIn 0.25s ease both",
            }}
          >
            <form
              onSubmit={handleSearchSubmit}
              style={{
                maxWidth: "720px",
                margin: "0 auto",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: "#FFFFFF",
                border: "1px solid #C5A059",
                borderRadius: "28px",
                padding: "6px 18px",
                boxShadow: "0 10px 30px rgba(197, 160, 89, 0.15)",
              }}
            >
              <SearchIcon size={18} color="#C5A059" />
              <input
                ref={searchInputRef}
                id="header-search-input"
                name="search"
                aria-label="Search collection"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Sarees, Dresses, Men's Kurtas, Perfumes, Jewelry..."
                style={{
                  flex: 1,
                  height: "38px",
                  fontSize: "14px",
                  color: "#261B13",
                  backgroundColor: "transparent",
                  border: "none",
                  outline: "none",
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search query"
                  style={{ color: "#6A584B", padding: "4px" }}
                >
                  <CloseIcon size={14} color="#6A584B" />
                </button>
              )}
              <button
                type="submit"
                style={{
                  backgroundColor: "#261B13",
                  color: "#FAF7F2",
                  fontSize: "11px",
                  fontWeight: 600,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  padding: "8px 18px",
                  borderRadius: "20px",
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Search
              </button>
              <button
                type="button"
                onClick={() => setIsSearchOpen(false)}
                aria-label="Close search"
                style={{
                  color: "#6A584B",
                  padding: "4px",
                  cursor: "pointer",
                }}
              >
                <CloseIcon size={15} color="#6A584B" />
              </button>
            </form>

            {/* Instant Search Match Preview */}
            {instantMatches.length > 0 && (
              <div
                style={{
                  maxWidth: "720px",
                  margin: "12px auto 0 auto",
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                  gap: "10px",
                }}
              >
                {instantMatches.map((prod) => (
                  <Link
                    key={prod.id}
                    href={`/products/${prod.id}`}
                    onClick={() => setIsSearchOpen(false)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      padding: "8px",
                      borderRadius: "12px",
                      backgroundColor: "#FFFFFF",
                      border: "1px solid #E6DACF",
                      textDecoration: "none",
                    }}
                  >
                    <div
                      style={{
                        position: "relative",
                        width: "44px",
                        height: "54px",
                        borderRadius: "8px",
                        overflow: "hidden",
                        flexShrink: 0,
                        backgroundColor: "#F2EBE3",
                      }}
                    >
                      <Image
                        src={resolveProductImage(prod.image_url)}
                        alt={prod.name}
                        fill
                        sizes="44px"
                        style={{ objectFit: "cover" }}
                      />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: "12.5px",
                          fontWeight: 600,
                          color: "#261B13",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {prod.name}
                      </div>
                      <div style={{ fontSize: "11px", color: "#6A584B" }}>
                        {prod.category} · <strong style={{ color: "#261B13" }}>{formatINR(prod.price)}</strong>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {/* Quick Trend Chips */}
            <div
              style={{
                maxWidth: "720px",
                margin: "10px auto 0 auto",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <span style={{ fontSize: "11px", color: "#6A584B", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Trending:
              </span>
              {visibleQuickSearchTerms.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => handleQuickTagClick(term)}
                  style={{
                    fontSize: "11px",
                    color: "#543E2E",
                    backgroundColor: "#FAF7F2",
                    border: "1px solid #E6DACF",
                    borderRadius: "14px",
                    padding: "4px 10px",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                >
                  ✦ {term}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* 5. Mobile Navigation Drawer */}
      <NavigationDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        user={user}
        onLogout={handleSignOut}
      />
    </>
  );
}

export default function Header({ showBackOnMobile = false }: HeaderProps) {
  return (
    <Suspense fallback={<div style={{ height: "80px", backgroundColor: "#FAF7F2" }} />}>
      <HeaderInner showBackOnMobile={showBackOnMobile} />
    </Suspense>
  );
}
