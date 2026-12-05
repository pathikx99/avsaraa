"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import Image from "next/image";

const AUTOPLAY_INTERVAL_MS = 5500;

export const HERO_SLIDES = [
  {
    id: "new-arrivals",
    badge: "NEW COLLECTION",
    atelierTag: "Avsaraa Couture Atelier",
    mobileDisplayLine: "Every Moment,",
    mobileScriptWord: "Unforgettable",
    titleLine1: "Every",
    titleLine2: "Moment",
    titleLine3: "A Little More",
    titleScript: "You",
    subtitle: "TIMELESS PIECES FOR YOUR EVERY STORY.",
    desc: "Handcrafted pure silks and artisanal weaves, thoughtfully designed for defining celebrations.",
    ctaText: "SHOP NEW ARRIVALS",
    mobileCtaText: "Shop Collection",
    ctaLink: "/products?category=New%20Arrivals",
    secondaryText: "EXPLORE SAREES",
    mobileSecondaryText: "Sarees",
    secondaryLink: "/products?category=Sarees",
    mobileBanner: "/images/saree_model_hero.jpg",
    desktopBanner: "/images/desktop_hero_cinematic_1.jpg",
    alt: "Avsaraa New Collection - Handcrafted Saree in Natural Sunlight",
    pieceNo: "№ 108",
    craft: "Pure Katan Silk & Zari Weave",
  },
  {
    id: "banarasi-silks",
    badge: "HANDLOOM HERITAGE",
    atelierTag: "Varanasi Heritage Looms",
    mobileDisplayLine: "Woven Heritage,",
    mobileScriptWord: "Timeless Grace",
    titleLine1: "Woven",
    titleLine2: "With Pure",
    titleLine3: "Heritage &",
    titleScript: "Grace",
    subtitle: "AUTHENTIC VARANASI WEAVES CRAFTED FOR CELEBRATIONS.",
    desc: "Intricately interlocked gold and silver zari on pure mulberry silk, crafted on traditional pit looms.",
    ctaText: "EXPLORE SAREES",
    mobileCtaText: "Explore Sarees",
    ctaLink: "/products?category=Sarees",
    secondaryText: "VIEW ALL PRODUCTS",
    mobileSecondaryText: "All Weaves",
    secondaryLink: "/products",
    mobileBanner: "/images/occasion_traditional.jpg",
    desktopBanner: "/images/desktop_hero_cinematic_2.jpg",
    alt: "Handcrafted Banarasi Silk Sarees",
    pieceNo: "№ 247",
    craft: "Varanasi Pit Loom Katan Silk",
  },
  {
    id: "royal-dresses",
    badge: "FESTIVE COLLECTION",
    atelierTag: "Artisan Occasion Wear",
    mobileDisplayLine: "Artisan Silhouettes,",
    mobileScriptWord: "Radiant Evenings",
    titleLine1: "Artisan",
    titleLine2: "Occasion",
    titleLine3: "Silhouettes for",
    titleScript: "Celebrations",
    subtitle: "BESPOKE ETHNIC DRESSES & TIMELESS SILKS.",
    desc: "Royal anarkalis and Chanderi silhouettes with hand-stitched gota patti and heritage accents.",
    ctaText: "EXPLORE DRESSES",
    mobileCtaText: "Shop Festive",
    ctaLink: "/products?category=Dresses",
    secondaryText: "VIEW ALL PRODUCTS",
    mobileSecondaryText: "Lookbook",
    secondaryLink: "/products",
    mobileBanner: "/images/occasion_festive.jpg",
    desktopBanner: "/images/desktop_hero_cinematic_3.jpg",
    alt: "Royal Occasion Wear & Handcrafted Festive Dresses",
    pieceNo: "№ 312",
    craft: "Handwoven Chanderi & Gota Patti",
  },
];

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onStoreChange);
  return () => mq.removeEventListener("change", onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function subscribeTabHidden(onStoreChange: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("visibilitychange", onStoreChange);
  return () => document.removeEventListener("visibilitychange", onStoreChange);
}

function getTabHiddenSnapshot(): boolean {
  if (typeof document === "undefined") return false;
  return document.hidden;
}

function findNearestSlideIndex(track: HTMLElement): number {
  const children = track.children;
  if (!children.length) return 0;
  const scrollLeft = track.scrollLeft;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < children.length; i++) {
    const el = children[i] as HTMLElement;
    const dist = Math.abs(el.offsetLeft - scrollLeft);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export default function HeroBanner() {
  const [heroSlide, setHeroSlide] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [isHoverPaused, setIsHoverPaused] = useState(false);
  const [isTouchPaused, setIsTouchPaused] = useState(false);
  const [isDragPaused, setIsDragPaused] = useState(false);
  const [isFocusPaused, setIsFocusPaused] = useState(false);
  const [interactionTick, setInteractionTick] = useState(0);

  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false
  );
  const isTabHidden = useSyncExternalStore(
    subscribeTabHidden,
    getTabHiddenSnapshot,
    () => false
  );

  const sectionRef = useRef<HTMLElement>(null);
  const mobileTrackRef = useRef<HTMLDivElement>(null);
  const desktopTrackRef = useRef<HTMLDivElement>(null);

  const heroSlideRef = useRef(0);
  const settledSlideRef = useRef(0);
  const pendingTargetRef = useRef<number | null>(null);
  const scrollStartLeftRef = useRef<number | null>(null);
  const lastAnnouncedRef = useRef(0);
  const userInitiatedRef = useRef(false);

  const rafScrollRef = useRef<number | null>(null);
  const overflowRestoreRaf1Ref = useRef<number | null>(null);
  const overflowRestoreRaf2Ref = useRef<number | null>(null);
  const scrollSettleTimerRef = useRef<number | null>(null);
  const pendingClearTimerRef = useRef<number | null>(null);
  const touchResumeTimerRef = useRef<number | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    dragging: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    track: HTMLElement | null;
  }>({
    active: false,
    dragging: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startScrollLeft: 0,
    track: null,
  });
  const suppressNextClickRef = useRef(false);

  const getActiveTrack = useCallback((): HTMLElement | null => {
    const desktop = desktopTrackRef.current;
    if (desktop && desktop.clientWidth > 0) return desktop;
    const mobile = mobileTrackRef.current;
    if (mobile && mobile.clientWidth > 0) return mobile;
    return null;
  }, []);

  const clearOverflowRestoreRafs = useCallback(() => {
    if (overflowRestoreRaf1Ref.current !== null) {
      cancelAnimationFrame(overflowRestoreRaf1Ref.current);
      overflowRestoreRaf1Ref.current = null;
    }
    if (overflowRestoreRaf2Ref.current !== null) {
      cancelAnimationFrame(overflowRestoreRaf2Ref.current);
      overflowRestoreRaf2Ref.current = null;
    }
  }, []);

  const applyParking = useCallback(
    (
      track: HTMLElement | null,
      activeIdx: number | null,
      { lockOverflow = true }: { lockOverflow?: boolean } = {}
    ) => {
      if (!track || track.clientWidth <= 0) return;

      const anchorIdx = activeIdx ?? heroSlideRef.current;
      const anchorEl = track.children[anchorIdx] as HTMLElement | undefined;
      if (!anchorEl) return;

      const nextVal = activeIdx === null ? "" : String(activeIdx);
      const prevVal = track.style.getPropertyValue("--current");
      if (prevVal === nextVal) return;

      const prevLeft = anchorEl.offsetLeft;

      clearOverflowRestoreRafs();
      track.style.scrollSnapType = "none";
      track.style.scrollBehavior = "auto";
      if (lockOverflow) {
        track.style.overflowX = "hidden";
      } else {
        track.style.removeProperty("overflow-x");
      }

      if (activeIdx === null) {
        track.style.removeProperty("--current");
      } else {
        track.style.setProperty("--current", String(activeIdx));
      }

      const newLeft = anchorEl.offsetLeft;
      const delta = newLeft - prevLeft;
      if (delta !== 0) {
        track.scrollLeft += delta;
      }

      track.style.removeProperty("scroll-snap-type");
      track.style.removeProperty("scroll-behavior");

      if (lockOverflow) {
        overflowRestoreRaf1Ref.current = requestAnimationFrame(() => {
          overflowRestoreRaf1Ref.current = null;
          overflowRestoreRaf2Ref.current = requestAnimationFrame(() => {
            overflowRestoreRaf2Ref.current = null;
            track.style.removeProperty("overflow-x");
          });
        });
      }
    },
    [clearOverflowRestoreRafs]
  );

  const announceSlide = useCallback((idx: number) => {
    if (lastAnnouncedRef.current !== idx) {
      lastAnnouncedRef.current = idx;
      setAnnouncement(
        `Slide ${idx + 1} of ${HERO_SLIDES.length}: ${HERO_SLIDES[idx].badge}`
      );
    }
  }, []);

  const scrollToSlide = useCallback(
    (
      targetIdx: number,
      {
        mode = "direct",
        direction = 1,
        announce = true,
      }: { mode?: "step" | "direct"; direction?: 1 | -1; announce?: boolean } = {}
    ) => {
      const normalizedIdx =
        ((targetIdx % HERO_SLIDES.length) + HERO_SLIDES.length) %
        HERO_SLIDES.length;

      userInitiatedRef.current = announce;
      pendingTargetRef.current = normalizedIdx;
      heroSlideRef.current = normalizedIdx;
      setHeroSlide(normalizedIdx);
      if (announce) {
        setInteractionTick((t) => t + 1);
        announceSlide(normalizedIdx);
      }

      const track = getActiveTrack();
      if (track && track.clientWidth > 0) {
        const targetEl = track.children[normalizedIdx] as HTMLElement | undefined;
        if (targetEl) {
          if (mode === "step") {
            const currentScroll = track.scrollLeft;
            if (direction > 0 && targetEl.offsetLeft <= currentScroll + 4) {
              const prevSlideIdx =
                (normalizedIdx - 1 + HERO_SLIDES.length) % HERO_SLIDES.length;
              applyParking(track, prevSlideIdx, { lockOverflow: false });
            } else if (
              direction < 0 &&
              targetEl.offsetLeft >= currentScroll - 4
            ) {
              const nextSlideIdx = (normalizedIdx + 1) % HERO_SLIDES.length;
              applyParking(track, nextSlideIdx, { lockOverflow: false });
            }
          } else if (normalizedIdx !== settledSlideRef.current) {
            applyParking(track, null, { lockOverflow: false });
          }

          const targetLeft = targetEl.offsetLeft;
          scrollStartLeftRef.current =
            Math.abs(track.scrollLeft - targetLeft) > 2
              ? track.scrollLeft
              : null;

          const reduced =
            typeof window !== "undefined" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;

          track.scrollTo({
            left: targetLeft,
            behavior: reduced ? "auto" : "smooth",
          });
        }
      }

      if (pendingClearTimerRef.current !== null) {
        clearTimeout(pendingClearTimerRef.current);
      }
      pendingClearTimerRef.current = globalThis.setTimeout(() => {
        pendingTargetRef.current = null;
        scrollStartLeftRef.current = null;
      }, 700) as unknown as number;
    },
    [announceSlide, applyParking, getActiveTrack]
  );

  const stepSlide = useCallback(
    (delta: 1 | -1, announce = true) => {
      const baseIdx =
        pendingTargetRef.current !== null
          ? pendingTargetRef.current
          : heroSlideRef.current;
      scrollToSlide(baseIdx + delta, {
        mode: "step",
        direction: delta,
        announce,
      });
    },
    [scrollToSlide]
  );

  const handleSettle = useCallback(
    (track: HTMLElement | null) => {
      if (!track || track.clientWidth <= 0) return;

      const settledIdx = findNearestSlideIndex(track);

      if (
        pendingTargetRef.current !== null &&
        settledIdx !== pendingTargetRef.current &&
        scrollStartLeftRef.current !== null &&
        Math.abs(track.scrollLeft - scrollStartLeftRef.current) < 4
      ) {
        return;
      }

      if (pendingClearTimerRef.current !== null) {
        clearTimeout(pendingClearTimerRef.current);
        pendingClearTimerRef.current = null;
      }

      pendingTargetRef.current = null;
      scrollStartLeftRef.current = null;
      settledSlideRef.current = settledIdx;
      heroSlideRef.current = settledIdx;
      setHeroSlide((prev) => (prev === settledIdx ? prev : settledIdx));

      applyParking(track, settledIdx, { lockOverflow: true });

      if (userInitiatedRef.current) {
        announceSlide(settledIdx);
      }
      userInitiatedRef.current = false;
    },
    [announceSlide, applyParking]
  );

  const handleTrackScroll = useCallback(
    (track: HTMLElement | null) => {
      if (!track || track.clientWidth <= 0) return;

      if (rafScrollRef.current !== null) {
        cancelAnimationFrame(rafScrollRef.current);
      }
      rafScrollRef.current = requestAnimationFrame(() => {
        rafScrollRef.current = null;
        if (pendingTargetRef.current !== null) return;
        const idx = findNearestSlideIndex(track);
        if (heroSlideRef.current !== idx) {
          userInitiatedRef.current = true;
          heroSlideRef.current = idx;
          setHeroSlide(idx);
        }
      });

      if (typeof window !== "undefined" && !("onscrollend" in window)) {
        if (scrollSettleTimerRef.current !== null) {
          clearTimeout(scrollSettleTimerRef.current);
        }
        scrollSettleTimerRef.current = globalThis.setTimeout(() => {
          handleSettle(track);
        }, 160) as unknown as number;
      }
    },
    [handleSettle]
  );

  // Initialize tracks, sibling-count fallback, ResizeObserver & scrollend listeners
  useEffect(() => {
    if (typeof window === "undefined") return;
    const tracks = [mobileTrackRef.current, desktopTrackRef.current].filter(
      Boolean
    ) as HTMLElement[];
    if (!tracks.length) return;

    const needsChildrenCount =
      typeof CSS === "undefined" || !CSS.supports("order: sibling-count()");

    const syncTrackLayout = (track: HTMLElement) => {
      if (track.clientWidth <= 0) return;
      const idx = heroSlideRef.current;
      track.style.scrollSnapType = "none";
      track.style.scrollBehavior = "auto";
      track.style.setProperty("--current", String(idx));
      const el = track.children[idx] as HTMLElement | undefined;
      if (el) {
        track.scrollLeft = el.offsetLeft;
      }
      track.style.removeProperty("scroll-snap-type");
      track.style.removeProperty("scroll-behavior");
    };

    const cleanups: Array<() => void> = [];
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const track = entry.target as HTMLElement;
        if (track.clientWidth > 0 && pendingTargetRef.current === null) {
          syncTrackLayout(track);
        }
      }
    });

    for (const track of tracks) {
      if (needsChildrenCount) {
        track.style.setProperty("--children-count", String(HERO_SLIDES.length));
      }
      syncTrackLayout(track);
      ro.observe(track);

      const onScrollEnd = () => handleSettle(track);
      track.addEventListener("scrollend", onScrollEnd);
      cleanups.push(() => track.removeEventListener("scrollend", onScrollEnd));
    }

    return () => {
      ro.disconnect();
      for (const fn of cleanups) fn();
      if (rafScrollRef.current !== null)
        cancelAnimationFrame(rafScrollRef.current);
      clearOverflowRestoreRafs();
      if (scrollSettleTimerRef.current !== null)
        clearTimeout(scrollSettleTimerRef.current);
      if (pendingClearTimerRef.current !== null)
        clearTimeout(pendingClearTimerRef.current);
      if (touchResumeTimerRef.current !== null)
        clearTimeout(touchResumeTimerRef.current);
    };
  }, [clearOverflowRestoreRafs, handleSettle]);

  // Automatic slide advancement
  useEffect(() => {
    if (
      isHoverPaused ||
      isTouchPaused ||
      isDragPaused ||
      isFocusPaused ||
      isTabHidden ||
      prefersReducedMotion
    ) {
      return;
    }

    const timer = globalThis.setTimeout(() => {
      stepSlide(1, false);
    }, AUTOPLAY_INTERVAL_MS);

    return () => globalThis.clearTimeout(timer);
  }, [
    heroSlide,
    interactionTick,
    isHoverPaused,
    isTouchPaused,
    isDragPaused,
    isFocusPaused,
    isTabHidden,
    prefersReducedMotion,
    stepSlide,
  ]);

  const handleTouchStart = () => {
    if (touchResumeTimerRef.current !== null) {
      clearTimeout(touchResumeTimerRef.current);
      touchResumeTimerRef.current = null;
    }
    userInitiatedRef.current = true;
    setIsTouchPaused(true);
  };

  const handleTouchEnd = () => {
    if (touchResumeTimerRef.current !== null) {
      clearTimeout(touchResumeTimerRef.current);
    }
    setInteractionTick((t) => t + 1);
    touchResumeTimerRef.current = globalThis.setTimeout(() => {
      setIsTouchPaused(false);
      touchResumeTimerRef.current = null;
    }, 1800) as unknown as number;
  };

  const handleTrackKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      stepSlide(1, true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepSlide(-1, true);
    }
  };

  // Mouse click-and-drag support on desktop track
  const handleDesktopPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if ((e.target as Element | null)?.closest("a, button")) return;
    const track = desktopTrackRef.current;
    if (!track) return;

    dragStateRef.current = {
      active: true,
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: track.scrollLeft,
      track,
    };
  };

  const handleDesktopPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId || !drag.track) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (!drag.dragging) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        drag.active = false;
        return;
      }
      drag.dragging = true;
      setIsDragPaused(true);
      drag.track.classList.add("is-dragging");
      drag.track.style.scrollSnapType = "none";
      drag.track.style.scrollBehavior = "auto";
      try {
        drag.track.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    }

    e.preventDefault();
    drag.track.scrollLeft = drag.startScrollLeft - dx;
  };

  const finishDesktopDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const wasDragging = drag.dragging;
    const track = drag.track;
    const dx = e.clientX - drag.startX;

    drag.active = false;
    drag.dragging = false;
    drag.track = null;

    if (!wasDragging || !track) return;

    suppressNextClickRef.current = true;
    track.classList.remove("is-dragging");
    track.style.removeProperty("scroll-snap-type");
    track.style.removeProperty("scroll-behavior");
    setIsDragPaused(false);
    setInteractionTick((t) => t + 1);

    try {
      if (track.hasPointerCapture(e.pointerId)) {
        track.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    const threshold = Math.min(80, track.clientWidth * 0.12);
    if (dx < -threshold) {
      stepSlide(1, true);
    } else if (dx > threshold) {
      stepSlide(-1, true);
    } else {
      scrollToSlide(heroSlideRef.current, { mode: "direct", announce: false });
    }
  };

  const handleDesktopClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleFocusCapture = (e: React.FocusEvent<HTMLElement>) => {
    try {
      if (e.target instanceof HTMLElement && e.target.matches(":focus-visible")) {
        setIsFocusPaused(true);
      }
    } catch {
      // Ignore selector errors on older environments
    }
  };

  const handleBlurCapture = (e: React.FocusEvent<HTMLElement>) => {
    if (
      !e.relatedTarget ||
      !sectionRef.current?.contains(e.relatedTarget as Node)
    ) {
      setIsFocusPaused(false);
    }
  };

  return (
    <section
      ref={sectionRef}
      className="hero-viewport"
      aria-roledescription="carousel"
      aria-label="Haute Couture Showcase"
      onMouseEnter={() => setIsHoverPaused(true)}
      onMouseLeave={() => setIsHoverPaused(false)}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
    >
      {/* MOBILE PRESENTATION: Full-Bleed Atelier Lookbook Carousel */}
      <div className="mobile-only hero-mobile-editorial">
        <div className="hero-mobile-shell">
          {/* Hairline Inner Champagne Frame */}
          <div className="hero-mobile-inner-keyline" aria-hidden="true" />

          {/* Top Floating Atelier Edition Tag */}
          <div className="hero-mobile-top-hud">
            <div className="hero-mobile-edition-pill">
              <span className="hero-mobile-edition-index">
                0{heroSlide + 1} / 0{HERO_SLIDES.length}
              </span>
              <span className="hero-mobile-edition-sep" aria-hidden="true" />
              <span>{HERO_SLIDES[heroSlide].atelierTag}</span>
            </div>
          </div>

          {/* Native Snap-Scroll Editorial Track */}
          <div
            ref={mobileTrackRef}
            className="hero-mobile-track hero-track-loop"
            onScroll={() => handleTrackScroll(mobileTrackRef.current)}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            onKeyDown={handleTrackKeyDown}
            tabIndex={0}
            role="group"
            aria-label="Hero collection editions"
          >
            {HERO_SLIDES.map((slide, idx) => {
              const isActive = heroSlide === idx;
              const HeadlineTag = idx === 0 ? "h1" : "h2";
              return (
                <div
                  key={slide.id}
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${idx + 1} of ${HERO_SLIDES.length}: ${slide.badge}`}
                  className={`hero-mobile-slide ${isActive ? "is-active" : ""}`}
                >
                  <Image
                    src={slide.mobileBanner}
                    alt={slide.alt}
                    fill
                    loading="eager"
                    fetchPriority={idx === 0 ? "high" : undefined}
                    sizes="(max-width: 899px) 96vw, 1px"
                    className="hero-mobile-slide-img"
                    draggable={false}
                  />

                  <div className="hero-mobile-scrim" aria-hidden="true" />

                  <div className="hero-mobile-slide-content">
                    <div className="hero-mobile-craft-line">
                      <span className="hero-mobile-piece">{slide.pieceNo}</span>
                      <span aria-hidden="true" style={{ opacity: 0.55 }}>
                        ·
                      </span>
                      <span>{slide.craft}</span>
                    </div>

                    <HeadlineTag className="hero-mobile-headline">
                      <span className="hero-mobile-headline-serif">
                        {slide.mobileDisplayLine}
                      </span>
                      <span className="font-script hero-mobile-script">
                        {slide.mobileScriptWord}
                      </span>
                    </HeadlineTag>

                    <div className="hero-mobile-actions">
                      <Link
                        href={slide.ctaLink}
                        className="hero-mobile-cta-primary btn-shine"
                        id={idx === 0 ? "hero-mobile-cta" : undefined}
                      >
                        <span>{slide.mobileCtaText}</span>
                        <span aria-hidden="true">→</span>
                      </Link>

                      <Link
                        href={slide.secondaryLink}
                        className="hero-mobile-cta-secondary"
                      >
                        <span>{slide.mobileSecondaryText}</span>
                        <span aria-hidden="true">↗</span>
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Minimalist Lookbook Pagination & Prev/Next Bar */}
        <div className="hero-mobile-footer-rail">
          <button
            type="button"
            onClick={() => stepSlide(-1, true)}
            className="hero-mobile-arrow-btn"
            aria-label="Previous hero collection"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>

          <nav className="hero-mobile-markers" aria-label="Choose a hero collection">
            {HERO_SLIDES.map((slide, idx) => {
              const isActive = heroSlide === idx;
              return (
                <button
                  key={slide.id}
                  type="button"
                  onClick={() =>
                    scrollToSlide(idx, { mode: "direct", announce: true })
                  }
                  aria-label={`Edition ${idx + 1}: ${slide.badge}`}
                  aria-current={isActive ? "true" : undefined}
                  className={`hero-mobile-marker ${isActive ? "active" : ""}`}
                />
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => stepSlide(1, true)}
            className="hero-mobile-arrow-btn"
            aria-label="Next hero collection"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>

        {/* Subtle Silk Provenance Signature Ribbon */}
        <div className="hero-mobile-heritage-bar" aria-label="Brand assurances">
          <span className="hero-heritage-chip">✦ Silk Mark Certified</span>
          <span className="hero-heritage-chip">✦ Pure Indian Handlooms</span>
          <span className="hero-heritage-chip">✦ Free Fall &amp; Pico</span>
        </div>
      </div>

      {/* DESKTOP PRESENTATION: Full-Bleed Sliding Cinematic Editorial Carousel */}
      <div className="hero-cinematic-stage">
        <div
          ref={desktopTrackRef}
          className="hero-cinematic-track hero-track-loop"
          onScroll={() => handleTrackScroll(desktopTrackRef.current)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onPointerDown={handleDesktopPointerDown}
          onPointerMove={handleDesktopPointerMove}
          onPointerUp={finishDesktopDrag}
          onPointerCancel={finishDesktopDrag}
          onClickCapture={handleDesktopClickCapture}
          onKeyDown={handleTrackKeyDown}
          tabIndex={0}
          role="group"
          aria-label="Hero collection editions"
        >
          {HERO_SLIDES.map((slide, idx) => {
            const isActive = heroSlide === idx;
            const HeadlineTag = idx === 0 ? "h1" : "h2";
            return (
              <div
                key={slide.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${idx + 1} of ${HERO_SLIDES.length}: ${slide.badge}`}
                className={`hero-cinematic-slide ${isActive ? "is-active" : ""}`}
              >
                {/* 1. Full-Bleed Cinematic Background Image */}
                <div className="hero-cinematic-bg-wrapper">
                  <Image
                    src={slide.desktopBanner}
                    alt={slide.alt}
                    fill
                    loading="eager"
                    fetchPriority={idx === 0 ? "high" : undefined}
                    sizes="(max-width: 899px) 1px, 100vw"
                    className="hero-cinematic-img"
                    style={{
                      objectFit: "cover",
                      objectPosition: "right 25%",
                    }}
                    draggable={false}
                  />
                  {/* Seamless Soft Directional Ambient Gradient */}
                  <div className="hero-cinematic-overlay" />
                </div>

                {/* 2. Editorial Typography & Story Canvas */}
                <div className="hero-cinematic-content">
                  {/* Atelier Gilded Badge */}
                  <div style={{ marginBottom: "16px" }}>
                    <span className="hero-cinematic-badge">
                      ✦ {slide.badge} • COLLECTION 2026 ✦
                    </span>
                  </div>

                  {/* Editorial Grand Headline */}
                  <HeadlineTag className="hero-cinematic-title">
                    <div>{slide.titleLine1}</div>
                    <div>{slide.titleLine2}</div>
                    <div>{slide.titleLine3}</div>
                    <div className="font-script gold-foil-text hero-cinematic-script">
                      {slide.titleScript}
                    </div>
                  </HeadlineTag>

                  {/* Subtitle & Craft Narrative */}
                  <p className="hero-cinematic-subtitle">{slide.subtitle}</p>
                  <p className="hero-cinematic-desc">{slide.desc}</p>

                  {/* Haute Couture Action Buttons */}
                  <div className="hero-cinematic-actions">
                    <Link
                      href={slide.ctaLink}
                      className="hero-cta-btn-link btn-shine"
                    >
                      <span>{slide.ctaText}</span>
                      <span style={{ fontSize: "16px" }} aria-hidden="true">
                        →
                      </span>
                    </Link>

                    <Link
                      href={slide.secondaryLink}
                      className="hero-secondary-btn"
                    >
                      <span>{slide.secondaryText}</span>
                      <span aria-hidden="true">↗</span>
                    </Link>
                  </div>

                  {/* Artisan Guarantees Row */}
                  <div className="hero-cinematic-guarantees">
                    <div className="hero-guarantee-item">
                      <span className="hero-guarantee-star" aria-hidden="true">
                        ✦
                      </span>
                      <span>Silk Mark Certified</span>
                    </div>
                    <div className="hero-guarantee-item">
                      <span className="hero-guarantee-star" aria-hidden="true">
                        ✦
                      </span>
                      <span>Pure Varanasi &amp; Indian Looms</span>
                    </div>
                    <div className="hero-guarantee-item">
                      <span className="hero-guarantee-star" aria-hidden="true">
                        ✦
                      </span>
                      <span>Complimentary Fall &amp; Pico</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* 3. Bottom Desktop Provenance Card & Slide Switchers */}
        <div className="hero-cinematic-footer">
          <div className="hero-provenance-box">
            <span className="hero-provenance-kicker">
              EDITION 0{heroSlide + 1} / 0{HERO_SLIDES.length}
            </span>
            <div className="hero-provenance-meta">
              <span className="hero-provenance-piece">
                {HERO_SLIDES[heroSlide].pieceNo}
              </span>
              <span className="hero-provenance-divider" aria-hidden="true">
                •
              </span>
              <span className="hero-provenance-craft">
                {HERO_SLIDES[heroSlide].craft}
              </span>
            </div>
          </div>

          {/* Editorial Prev / Next Buttons */}
          <div className="hero-slide-controls">
            <button
              type="button"
              onClick={() => stepSlide(-1, true)}
              className="hero-arrow-btn"
              aria-label={`Previous edition: ${
                HERO_SLIDES[
                  heroSlide === 0 ? HERO_SLIDES.length - 1 : heroSlide - 1
                ].badge
              }`}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => stepSlide(1, true)}
              className="hero-arrow-btn"
              aria-label={`Next edition: ${
                HERO_SLIDES[(heroSlide + 1) % HERO_SLIDES.length].badge
              }`}
            >
              <span className="hero-next-preview-label">
                {HERO_SLIDES[(heroSlide + 1) % HERO_SLIDES.length].badge}
              </span>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </div>
        </div>

        {/* Desktop Progress Rail */}
        <nav className="hero-progress-rail" aria-label="Choose a hero edition">
          {HERO_SLIDES.map((slide, idx) => {
            const isActive = heroSlide === idx;
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() =>
                  scrollToSlide(idx, { mode: "direct", announce: true })
                }
                aria-current={isActive ? "true" : undefined}
                className={`hero-rail-segment ${isActive ? "active" : ""}`}
                aria-label={`Select edition ${idx + 1}: ${slide.badge}`}
              >
                <span className="hero-rail-number">0{idx + 1}</span>
                <span className="hero-rail-line" />
                <span className="hero-rail-label">{slide.badge}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
