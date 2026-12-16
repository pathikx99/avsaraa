"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DetailedProduct, fetchRelatedProducts } from "@/lib/productDetailData";
import { useCart } from "@/context/CartContext";
import { useWishlist } from "@/context/WishlistContext";
import {
  formatINR,
  getActiveProductGalleryImages,
  getCategoryRouteHref,
  getProductCategories,
} from "@/lib/productUtils";
import { prepareImageForUpload, readUploadResponse } from "@/lib/clientImageUpload";
import { isValidGujaratPincode, isValidIndianPincode } from "@/lib/financials";
import { supabase } from "@/lib/supabaseClient";
import { BodyProfile } from "@/types/bodyProfile";
import { recommendSizeForProduct } from "@/lib/sizeRecommendation";
import BackInStockNotifier from "@/components/BackInStockNotifier";
import { ProductReview } from "@/types/review";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import {
  HeartIcon,
  ShoppingBagIcon,
  CheckIcon,
  StarIcon,
  DeliveryVanIcon,
  ReturnBoxIcon,
  ShieldCheckIcon,
  LoomWeaveIcon,
  NeedleThreadIcon,
  DressEnsembleIcon,
  CloseIcon,
  ClockIcon,
  SpinnerIcon,
  PlusIcon,
  RulerIcon,
  LocationPinIcon,
  ShareIcon,
  ExpandIcon,
} from "@/components/Icons";

interface ProductDetailClientProps {
  initialProduct: DetailedProduct;
}

export default function ProductDetailClient({ initialProduct }: ProductDetailClientProps) {
  const router = useRouter();
  const { addToCart, openCart } = useCart();
  const { isInWishlist, toggleWishlist } = useWishlist();

  const searchParams = useSearchParams();
  const urlColor = searchParams?.get("color");
  const colorVariantsList = initialProduct.color_variants || [];
  const matchedUrlColor =
    urlColor &&
    colorVariantsList.find((v) => v.name.toLowerCase() === urlColor.toLowerCase())?.name;
  const initialColor =
    matchedUrlColor ||
    (colorVariantsList.length === 1
      ? colorVariantsList[0].name
      : colorVariantsList.length === 0
      ? "Default"
      : "");

  const matchedUrlVariant = matchedUrlColor
    ? colorVariantsList.find((v) => v.name === matchedUrlColor)
    : colorVariantsList.length === 1
    ? colorVariantsList[0]
    : undefined;
  const initialSizesList =
    matchedUrlVariant?.sizes && matchedUrlVariant.sizes.length > 0
      ? matchedUrlVariant.sizes.map((s) => s.size).filter(Boolean)
      : matchedUrlVariant && Array.isArray(matchedUrlVariant.sizes) && matchedUrlVariant.sizes.length === 0 && typeof matchedUrlVariant.stock === "number"
      ? ["Free Size"]
      : initialProduct.available_sizes || [];
  const initialSize =
    initialSizesList.length === 1
      ? initialSizesList[0]
      : initialSizesList.length === 0
      ? "Free Size"
      : "";

  const product = initialProduct;
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [selectedColor, setSelectedColor] = useState<string>(initialColor);
  const [selectedSize, setSelectedSize] = useState<string>(initialSize);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [isAddedToCart, setIsAddedToCart] = useState(false);
  const [preOrderMode, setPreOrderMode] = useState(false);

  // Suggest Size for You state (Changes 9-11)
  const [showSizeSuggester, setShowSizeSuggester] = useState(false);
  const [savedBodyProfiles, setSavedBodyProfiles] = useState<BodyProfile[]>([]);
  const [selectedBodyProfileId, setSelectedBodyProfileId] = useState<string>("");
  const [quickBodyDraft, setQuickBodyDraft] = useState({
    height_cm: "",
    weight_kg: "",
    bust_chest_in: "",
    waist_in: "",
    fit_preference: "regular" as "snug" | "regular" | "relaxed",
  });

  // Modals & Overlays
  const [isSizeGuideOpen, setIsSizeGuideOpen] = useState(false);
  const isPerfumeProduct = initialProduct.category === "Perfumes";
  const isJewelryProduct = initialProduct.category === "Jewelry";
  const isPiercedJewelry =
    isJewelryProduct &&
    (Boolean(initialProduct.specifications?.pierced_hygiene) ||
      /earring|jhumka|stud|chandbali/i.test(initialProduct.name));
  const [sizeGuideTab, setSizeGuideTab] = useState<"standard" | "saree" | "mens" | "jewelry">(
    initialProduct.category === "Sarees"
      ? "saree"
      : initialProduct.category === "Men's Wear"
      ? "mens"
      : initialProduct.category === "Jewelry"
      ? "jewelry"
      : "standard"
  );
  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [zoomOffset, setZoomOffset] = useState({ x: 0, y: 0 });
  const [isDraggingZoom, setIsDraggingZoom] = useState(false);
  const zoomDragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const [isWriteReviewOpen, setIsWriteReviewOpen] = useState(false);
  const [viewingPhotoUrl, setViewingPhotoUrl] = useState<string | null>(null);

  // Size Guide unit toggle: true = inches, false = cm
  const [isUnitInches, setIsUnitInches] = useState(true);

  // PIN code checker state
  const [pinCode, setPinCode] = useState("");
  const [pinResult, setPinResult] = useState<{
    status: "idle" | "valid" | "invalid" | "unserviceable";
    deliveryDate?: string;
    city?: string;
    message?: string;
  }>({ status: "idle" });

  // Real-Time Express Delivery Countdown (5:00 PM IST Cutoff for Atelier Dispatch)
  const [expressCountdown, setExpressCountdown] = useState<{
    hours: string;
    minutes: string;
    seconds: string;
    isSameDay: boolean;
    targetDateFormatted: string;
    deliveryDateFormatted: string;
  } | null>(null);

  useEffect(() => {
    const calculateCountdown = () => {
      const now = new Date();
      // Calculate IST time (UTC + 5:30)
      const utcTime = now.getTime() + now.getTimezoneOffset() * 60000;
      const istNow = new Date(utcTime + 5.5 * 3600000);

      const istYear = istNow.getFullYear();
      const istMonth = istNow.getMonth();
      const istDate = istNow.getDate();

      // Today 5:00 PM IST (17:00:00)
      let targetIST = new Date(istYear, istMonth, istDate, 17, 0, 0);
      let isSameDay = true;

      // If already past 5 PM IST, count down to tomorrow 5 PM IST
      if (istNow.getTime() >= targetIST.getTime()) {
        targetIST = new Date(istYear, istMonth, istDate + 1, 17, 0, 0);
        isSameDay = false;
      }

      const diffMs = Math.max(0, targetIST.getTime() - istNow.getTime());
      const hours = Math.floor(diffMs / (1000 * 60 * 60));
      const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);

      // Estimated Delivery: 2 business days from dispatch
      const deliveryEst = new Date(targetIST);
      deliveryEst.setDate(deliveryEst.getDate() + (isSameDay ? 2 : 3));
      const options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
      const deliveryFormatted = deliveryEst.toLocaleDateString("en-IN", options);

      setExpressCountdown({
        hours: String(hours).padStart(2, "0"),
        minutes: String(minutes).padStart(2, "0"),
        seconds: String(seconds).padStart(2, "0"),
        isSameDay,
        targetDateFormatted: isSameDay ? "Today" : "Tomorrow",
        deliveryDateFormatted: deliveryFormatted,
      });
    };

    calculateCountdown();
    const timer = setInterval(calculateCountdown, 1000);
    return () => clearInterval(timer);
  }, []);

  // Recently Viewed Drapes persistence for floating bar
  useEffect(() => {
    if (!product || !product.id) return;
    try {
      const STORAGE_KEY = "avsaraa_recently_viewed";
      const raw = localStorage.getItem(STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const itemToSave = {
        id: product.id,
        name: product.name,
        price: product.price,
        mrp: product.mrp,
        image_url: product.image_url,
        category: product.category,
        fabric: product.fabric,
        viewed_at: Date.now(),
      };
      const filtered = Array.isArray(list) ? list.filter((x: { id: string }) => x && x.id !== product.id) : [];
      const updated = [itemToSave, ...filtered].slice(0, 8);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      window.dispatchEvent(new Event("avsaraa:recently-viewed-updated"));
    } catch {
      // LocalStorage access failsafe
    }
  }, [product]);

  const [shareFeedback, setShareFeedback] = useState(false);

  // Accordion state
  const [openAccordion, setOpenAccordion] = useState<string | null>("specifications");

  // Sticky purchase bar visibility
  const [showStickyBar, setShowStickyBar] = useState(false);
  const actionButtonsRef = useRef<HTMLDivElement>(null);

  // Related products
  const [relatedProducts, setRelatedProducts] = useState<DetailedProduct[]>([]);

  // Reviews state
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [newReviewForm, setNewReviewForm] = useState<{
    name: string;
    city: string;
    rating: number;
    title: string;
    comment: string;
    photos: string[];
  }>({
    name: "",
    city: "",
    rating: 5,
    title: "",
    comment: "",
    photos: [],
  });
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const reviewFileInputRef = useRef<HTMLInputElement>(null);

  // Touch swipe support for gallery
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  const isFavorited = isInWishlist(product.id);
  const currentPrice = product.price;
  const savingsAmount = product.mrp > currentPrice ? product.mrp - currentPrice : 0;

  // Load related products & reviews
  useEffect(() => {
    let isMounted = true;
    fetchRelatedProducts(product.id, product.category, 4).then((items) => {
      if (isMounted) setRelatedProducts(items);
    });

    fetch(`/api/reviews?productId=${encodeURIComponent(product.id)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) return;
        if (data.success && Array.isArray(data.reviews)) {
          setReviews(data.reviews);
        } else {
          setReviews([]);
        }
      })
      .catch(() => {
        if (isMounted) setReviews([]);
      })
      .finally(() => {
        if (isMounted) setReviewsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [product.id, product.category]);

  // Load saved customer body profiles for "Suggest Size for You" only when signed in
  useEffect(() => {
    let isMounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!isMounted || !data?.session) return;
        return fetch("/api/customer/profile")
          .then((res) => (res.ok ? res.json() : null))
          .then((profileData) => {
            if (!isMounted || !profileData?.body_profiles) return;
            const profiles = profileData.body_profiles as BodyProfile[];
            setSavedBodyProfiles(profiles);
            const def = profiles.find((p) => p.is_default) || profiles[0];
            if (def) setSelectedBodyProfileId(def.id);
          });
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, []);

  // Monitor scroll for mobile sticky bar
  useEffect(() => {
    const handleScroll = () => {
      if (actionButtonsRef.current) {
        const rect = actionButtonsRef.current.getBoundingClientRect();
        // Show sticky bar once main buttons scroll past top of viewport
        setShowStickyBar(rect.bottom < 50);
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const activeColorVariant = useMemo(() => {
    const normalizedSelected = selectedColor.trim().toLowerCase();
    return (
      (normalizedSelected
        ? product.color_variants?.find(
            (v) => (v.name || "").trim().toLowerCase() === normalizedSelected
          )
        : undefined) || product.color_variants?.[0]
    );
  }, [product.color_variants, selectedColor]);

  const activeVariantSku = useMemo(() => {
    if (activeColorVariant?.sizes && activeColorVariant.sizes.length > 0) {
      if (selectedSize) {
        const sizeMatch = activeColorVariant.sizes.find(
          (s) => s.size.toLowerCase().trim() === selectedSize.toLowerCase().trim()
        );
        if (sizeMatch?.sku) return sizeMatch.sku;
      }
      const fallbackVariantSize =
        activeColorVariant.sizes.find((s) => s.stock > 0 && s.sku) ||
        activeColorVariant.sizes.find((s) => s.sku);
      if (fallbackVariantSize?.sku) return fallbackVariantSize.sku;
    }
    if (activeColorVariant?.sku) {
      return activeColorVariant.sku;
    }
    return product.sku;
  }, [activeColorVariant, selectedSize, product.sku]);

  const allAvailableSizes = useMemo(() => {
    if (selectedColor && activeColorVariant) {
      if (Array.isArray(activeColorVariant.sizes) && activeColorVariant.sizes.length > 0) {
        return Array.from(new Set(activeColorVariant.sizes.map((s) => s.size)));
      }
      if (
        Array.isArray(activeColorVariant.sizes) &&
        activeColorVariant.sizes.length === 0 &&
        typeof activeColorVariant.stock === "number"
      ) {
        return ["Free Size"];
      }
    }
    const unionVariantSizes = (product.color_variants || []).flatMap((v) =>
      Array.isArray(v.sizes) ? v.sizes.map((s) => s.size) : []
    );
    const merged = [
      ...(Array.isArray(product.available_sizes) ? product.available_sizes : []),
      ...unionVariantSizes,
    ].filter(Boolean);
    return merged.length > 0 ? Array.from(new Set(merged)) : ["Free Size"];
  }, [selectedColor, activeColorVariant, product.color_variants, product.available_sizes]);

  const getSizeStock = useCallback(
    (sz: string): number => {
      // If colour is not selected yet on a multi-colourway item, show max stock available across colourways for that size
      if (!selectedColor && Array.isArray(product.color_variants) && product.color_variants.length > 1) {
        const variantStocks = product.color_variants.map((v) => {
          if (Array.isArray(v.sizes) && v.sizes.length > 0) {
            const match = v.sizes.find((s) => s.size.toLowerCase().trim() === sz.toLowerCase().trim());
            return match && typeof match.stock === "number" ? Math.max(0, match.stock) : 0;
          }
          if (typeof v.stock === "number") return Math.max(0, v.stock);
          return -1;
        }).filter((n) => n >= 0);
        if (variantStocks.length > 0) return Math.max(...variantStocks);
      }

      // 1. If active colorway has explicit sizes with stock
      if (activeColorVariant?.sizes && activeColorVariant.sizes.length > 0) {
        const match = activeColorVariant.sizes.find(
          (s) => s.size.toLowerCase().trim() === sz.toLowerCase().trim()
        );
        if (match && typeof match.stock === "number") {
          return Math.max(0, match.stock);
        }
        return 0;
      }

      // 2. If active colorway uses colour-level stock (no per-size breakdown)
      if (activeColorVariant && typeof activeColorVariant.stock === "number") {
        return Math.max(0, Number(activeColorVariant.stock) || 0);
      }

      // 3. If product has size_inventory (or specifications.size_inventory)
      const sizeInv =
        product.size_inventory ||
        ((product.specifications as Record<string, unknown> | undefined)?.size_inventory as Record<string, number> | undefined);
      if (sizeInv) {
        if (sizeInv[sz] !== undefined) {
          return Math.max(0, Number(sizeInv[sz]) || 0);
        }
        const matchKey = Object.keys(sizeInv).find(
          (k) => k.toLowerCase().trim() === sz.toLowerCase().trim()
        );
        if (matchKey && sizeInv[matchKey] !== undefined) {
          return Math.max(0, Number(sizeInv[matchKey]) || 0);
        }
      }

      // 4. Fallback to product stock_count
      return product.stock_count !== undefined ? Math.max(0, product.stock_count) : 10;
    },
    [
      activeColorVariant,
      product.color_variants,
      selectedColor,
      product.size_inventory,
      product.specifications,
      product.stock_count,
    ]
  );

  const currentVariantStock = useMemo(() => {
    if (!selectedSize) {
      // Check if at least one available size has stock
      const anyStock = allAvailableSizes.reduce((max, sz) => Math.max(max, getSizeStock(sz)), 0);
      return anyStock;
    }
    return getSizeStock(selectedSize);
  }, [getSizeStock, selectedSize, allAvailableSizes]);

  const activeBodyProfileForSuggestion = useMemo(() => {
    if (savedBodyProfiles.length > 0) {
      return savedBodyProfiles.find((p) => p.id === selectedBodyProfileId) || savedBodyProfiles[0];
    }
    return {
      profile_name: "You",
      gender: product.category === "Men's Wear" ? ("male" as const) : ("female" as const),
      height_cm: quickBodyDraft.height_cm ? Number(quickBodyDraft.height_cm) : null,
      weight_kg: quickBodyDraft.weight_kg ? Number(quickBodyDraft.weight_kg) : null,
      bust_chest_in: quickBodyDraft.bust_chest_in ? Number(quickBodyDraft.bust_chest_in) : null,
      waist_in: quickBodyDraft.waist_in ? Number(quickBodyDraft.waist_in) : null,
      fit_preference: quickBodyDraft.fit_preference,
    };
  }, [savedBodyProfiles, selectedBodyProfileId, quickBodyDraft, product.category]);

  const currentSizeRecommendation = useMemo(() => {
    const hasData =
      savedBodyProfiles.length > 0 ||
      Boolean(
        quickBodyDraft.bust_chest_in ||
          quickBodyDraft.waist_in ||
          quickBodyDraft.weight_kg ||
          quickBodyDraft.height_cm
      );
    if (!hasData) return null;
    return recommendSizeForProduct(activeBodyProfileForSuggestion, allAvailableSizes, product.category);
  }, [savedBodyProfiles.length, quickBodyDraft, activeBodyProfileForSuggestion, allAvailableSizes, product.category]);

  const isCurrentVariantOutOfStock = currentVariantStock === 0;
  const effectiveQuantity = isCurrentVariantOutOfStock
    ? 0
    : Math.min(quantity, Math.max(1, currentVariantStock));

  useEffect(() => {
    const anyModalOpen =
      isSizeGuideOpen || isZoomOpen || isWriteReviewOpen || Boolean(viewingPhotoUrl);
    if (!anyModalOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsSizeGuideOpen(false);
        setIsZoomOpen(false);
        setIsWriteReviewOpen(false);
        setViewingPhotoUrl(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isSizeGuideOpen, isZoomOpen, isWriteReviewOpen, viewingPhotoUrl]);

  const activeGalleryImages = useMemo(() => {
    return getActiveProductGalleryImages(product, selectedColor);
  }, [product, selectedColor]);

  const safeImageIndex = selectedImageIndex < activeGalleryImages.length ? selectedImageIndex : 0;
  const currentGalleryImg = activeGalleryImages[safeImageIndex] || product.image_url;

  // Update image when color changes and ensure valid size selection
  const handleColorChange = (variantName: string) => {
    setSelectedColor(variantName);
    setSelectionError(null);
    setSelectedImageIndex(0);

    const normalizedName = variantName.trim().toLowerCase();
    const targetVariant = product.color_variants?.find(
      (v) => (v.name || "").trim().toLowerCase() === normalizedName
    );
    if (targetVariant?.sizes && targetVariant.sizes.length > 0) {
      const curSizeStillInStock = selectedSize
        ? targetVariant.sizes.some(
            (s) => s.size.toLowerCase().trim() === selectedSize.toLowerCase().trim() && s.stock > 0
          )
        : false;
      const curSizeExists = selectedSize
        ? targetVariant.sizes.some(
            (s) => s.size.toLowerCase().trim() === selectedSize.toLowerCase().trim()
          )
        : false;
      if (!curSizeStillInStock) {
        const firstInStockSize = targetVariant.sizes.find((s) => s.stock > 0);
        if (firstInStockSize) {
          setSelectedSize(firstInStockSize.size);
        } else if (!curSizeExists && targetVariant.sizes[0]?.size) {
          setSelectedSize(targetVariant.sizes[0].size);
        }
      }
    } else if (
      targetVariant &&
      Array.isArray(targetVariant.sizes) &&
      targetVariant.sizes.length === 0 &&
      typeof targetVariant.stock === "number"
    ) {
      setSelectedSize("Free Size");
    }
  };

  // Gallery Navigation
  const handlePrevImage = () => {
    setSelectedImageIndex((prev) =>
      prev === 0 ? activeGalleryImages.length - 1 : prev - 1
    );
  };

  const handleNextImage = () => {
    setSelectedImageIndex((prev) =>
      prev === activeGalleryImages.length - 1 ? 0 : prev + 1
    );
  };

  // Touch Swipe Handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.touches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX === null) return;
    const diff = touchStartX - e.changedTouches[0].clientX;
    if (diff > 45) {
      handleNextImage(); // Swiped left -> next
    } else if (diff < -45) {
      handlePrevImage(); // Swiped right -> prev
    }
    setTouchStartX(null);
  };

  const selectionRef = useRef<HTMLDivElement>(null);

  const validateVariantSelection = (): boolean => {
    const needsColor = Boolean(product.color_variants && product.color_variants.length > 0);
    if ((needsColor && !selectedColor) || !selectedSize) {
      setSelectionError("Please select both a colour and size before adding this piece to your bag.");
      selectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return false;
    }
    setSelectionError(null);
    return true;
  };

  // Add to Cart (Change 12: require color & size, allow customer to keep browsing instead of forcing checkout)
  const handleAddToCart = () => {
    if (isCurrentVariantOutOfStock) return;
    if (!validateVariantSelection()) return;
    const cartProduct: DetailedProduct = {
      ...product,
      price: product.price,
      image_url: currentGalleryImg,
      name: `${product.name} · ${selectedSize}${selectedColor && selectedColor !== "Default" ? ` · ${selectedColor}` : ""}`,
    };

    const success = addToCart(cartProduct, effectiveQuantity, { openCartDrawer: false });
    if (success) {
      setIsAddedToCart(true);
      setTimeout(() => setIsAddedToCart(false), 3200);
    }
  };

  // Buy Now
  const handleBuyNow = () => {
    if (isCurrentVariantOutOfStock) return;
    if (!validateVariantSelection()) return;
    const cartProduct: DetailedProduct = {
      ...product,
      price: product.price,
      image_url: currentGalleryImg,
      name: `${product.name} · ${selectedSize}${selectedColor && selectedColor !== "Default" ? ` · ${selectedColor}` : ""}`,
    };

    const success = addToCart(cartProduct, effectiveQuantity, { openCartDrawer: false });
    if (success) {
      router.push("/checkout");
    }
  };

  // Pre-order handlers
  const handlePreOrderAddToCart = () => {
    if (!validateVariantSelection()) return;
    const cartProduct: DetailedProduct = {
      ...product,
      price: product.price,
      image_url: currentGalleryImg,
      name: `${product.name} · Pre-Order · ${selectedSize}${selectedColor && selectedColor !== "Default" ? ` · ${selectedColor}` : ""}`,
    };
    const success = addToCart(cartProduct, quantity, { openCartDrawer: false });
    if (success) {
      setIsAddedToCart(true);
      setPreOrderMode(false);
      setTimeout(() => setIsAddedToCart(false), 3200);
    }
  };

  const handlePreOrderBuyNow = () => {
    if (!validateVariantSelection()) return;
    const cartProduct: DetailedProduct = {
      ...product,
      price: product.price,
      image_url: currentGalleryImg,
      name: `${product.name} · Pre-Order · ${selectedSize}${selectedColor && selectedColor !== "Default" ? ` · ${selectedColor}` : ""}`,
    };
    const success = addToCart(cartProduct, quantity, { openCartDrawer: false });
    if (success) {
      router.push("/checkout");
    }
  };

  // PIN Code check logic (All-India Pan-India delivery)
  const checkPinValue = (pinString: string) => {
    const cleanPin = pinString.trim();
    if (!isValidIndianPincode(cleanPin)) {
      setPinResult({
        status: "invalid",
        message: "Please enter a valid 6-digit Indian PIN code (100000–999999).",
      });
      return;
    }

    const isLocalHub = cleanPin.startsWith("395");
    const isGujarat = isValidGujaratPincode(cleanPin);
    const isMumbai = cleanPin.startsWith("40");
    const isDelhi = cleanPin.startsWith("11");
    const isBengaluru = cleanPin.startsWith("56");
    const isHyderabad = cleanPin.startsWith("50");
    const isChennai = cleanPin.startsWith("60");
    const isKolkata = cleanPin.startsWith("70");
    const isMetro = isMumbai || isDelhi || isBengaluru || isHyderabad || isChennai || isKolkata;

    const date = new Date();
    date.setDate(date.getDate() + (isLocalHub ? 1 : isGujarat ? 2 : isMetro ? 3 : 5));
    const options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
    const formattedDate = date.toLocaleDateString("en-IN", options);

    const detectedCity = isLocalHub
      ? "Gujarat Express Hub (Next-day)"
      : cleanPin.startsWith("380")
      ? "Ahmedabad"
      : isGujarat
      ? "Gujarat Express"
      : isMumbai
      ? "Mumbai"
      : isDelhi
      ? "Delhi NCR"
      : isBengaluru
      ? "Bengaluru"
      : isHyderabad
      ? "Hyderabad"
      : isChennai
      ? "Chennai"
      : isKolkata
      ? "Kolkata"
      : "Pan-India Express";

    setPinResult({
      status: "valid",
      deliveryDate: formattedDate,
      city: detectedCity,
    });
  };

  const handleCheckPin = (e: React.FormEvent) => {
    e.preventDefault();
    checkPinValue(pinCode);
  };

  // Share product
  const handleShareProduct = () => {
    if (navigator.share) {
      navigator
        .share({
          title: `${product.name} | AVSARAA`,
          text: `Check out this gorgeous ${product.name} from AVSARAA:`,
          url: window.location.href,
        })
        .catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setShareFeedback(true);
      setTimeout(() => setShareFeedback(false), 2000);
    }
  };

  // Photo upload handlers for customer reviews
  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    inputEl.value = "";
    if (!file) return;

    if (newReviewForm.photos.length >= 3) {
      setUploadError("Maximum 3 photographs allowed per review.");
      return;
    }

    setUploadingPhoto(true);
    setUploadError(null);

    try {
      const preparedFile = await prepareImageForUpload(file);
      const fd = new FormData();
      fd.append("file", preparedFile);

      const res = await fetch("/api/reviews/upload", {
        method: "POST",
        body: fd,
      });

      const { data, errorMessage } = await readUploadResponse(res, "Failed to upload photo.");
      if (res.ok && data.success && typeof data.url === "string" && data.url) {
        const uploadedUrl = data.url;
        setNewReviewForm((prev) => ({
          ...prev,
          photos: [...prev.photos, uploadedUrl],
        }));
      } else {
        setUploadError(errorMessage || "Failed to upload photo.");
      }
    } catch (err) {
      console.error("Photo upload error:", err);
      setUploadError("Network error while uploading photo.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = (indexToRemove: number) => {
    setNewReviewForm((prev) => ({
      ...prev,
      photos: prev.photos.filter((_, idx) => idx !== indexToRemove),
    }));
  };

  // Review submission
  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReviewForm.name || !newReviewForm.comment) return;
    setReviewError(null);

    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: product.id,
          product_name: product.name,
          customer_name: newReviewForm.name,
          customer_city: newReviewForm.city || undefined,
          rating: newReviewForm.rating,
          title: newReviewForm.title || undefined,
          comment: newReviewForm.comment,
          photos: newReviewForm.photos,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success && data.review) {
        setReviews((prev) => [data.review, ...prev]);
        setReviewSubmitted(true);
        setTimeout(() => {
          setIsWriteReviewOpen(false);
          setReviewSubmitted(false);
          setReviewError(null);
          setNewReviewForm({ name: "", city: "", rating: 5, title: "", comment: "", photos: [] });
          setUploadError(null);
        }, 2200);
        return;
      }

      setReviewError(data?.error || "Unable to submit your review. Please try again.");
    } catch {
      setReviewError("Network error while submitting review. Please try again.");
    }
  };

  // Size measurement chart data
  const sizeMeasurements = [
    { size: "XS", bust: isUnitInches ? "32″" : "81 cm", waist: isUnitInches ? "26″" : "66 cm", hip: isUnitInches ? "36″" : "91 cm", length: isUnitInches ? "46″" : "117 cm" },
    { size: "S", bust: isUnitInches ? "34″" : "86 cm", waist: isUnitInches ? "28″" : "71 cm", hip: isUnitInches ? "38″" : "96 cm", length: isUnitInches ? "46″" : "117 cm" },
    { size: "M", bust: isUnitInches ? "36″" : "91 cm", waist: isUnitInches ? "30″" : "76 cm", hip: isUnitInches ? "40″" : "101 cm", length: isUnitInches ? "47″" : "119 cm" },
    { size: "L", bust: isUnitInches ? "38″" : "96 cm", waist: isUnitInches ? "32″" : "81 cm", hip: isUnitInches ? "42″" : "106 cm", length: isUnitInches ? "47″" : "119 cm" },
    { size: "XL", bust: isUnitInches ? "40″" : "101 cm", waist: isUnitInches ? "34″" : "86 cm", hip: isUnitInches ? "44″" : "111 cm", length: isUnitInches ? "48″" : "122 cm" },
    { size: "XXL", bust: isUnitInches ? "42″" : "106 cm", waist: isUnitInches ? "36″" : "91 cm", hip: isUnitInches ? "46″" : "116 cm", length: isUnitInches ? "48″" : "122 cm" },
    { size: "XXXL", bust: isUnitInches ? "44″" : "111 cm", waist: isUnitInches ? "38″" : "96 cm", hip: isUnitInches ? "48″" : "121 cm", length: isUnitInches ? "48″" : "122 cm" },
  ];

  return (
    <div className="product-page-wrapper" style={{ backgroundColor: "#FAF7F2", minHeight: "100vh" }}>
      <Header showBackOnMobile />

      {/* Main Container */}
      <main className="product-page-main" style={{ maxWidth: "1320px", margin: "0 auto", paddingBottom: "24px" }}>
        
        {/* Editorial Breadcrumbs */}
        <div
          style={{
            padding: "10px clamp(14px, 3vw, 28px)",
            fontSize: "11px",
            color: "#8E7D70",
            display: "flex",
            alignItems: "center",
            gap: "6px",
            overflowX: "auto",
            whiteSpace: "nowrap",
          }}
        >
          <Link href="/" style={{ color: "#8E7D70", textDecoration: "none" }}>Home</Link>
          <span>/</span>
          <Link href={getCategoryRouteHref(product.category)} style={{ color: "#8E7D70", textDecoration: "none" }}>
            {product.category}
          </Link>
          <span>/</span>
          <span style={{ color: "#261B13", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis" }}>
            {product.name}
          </span>
        </div>

        <div className="product-layout-grid" style={{ display: "flex", flexDirection: "column" }}>

          {/* =========================================================================
              2. PRODUCT IMAGE GALLERY (Clean Editorial Photo View)
             ========================================================================= */}
          <section className="product-gallery-section" style={{ position: "relative" }} aria-label="Product Gallery">
            {/* Main Image Frame with Swipe Support */}
            <div
              className="product-main-image-frame"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              style={{
                position: "relative",
                width: "100%",
                aspectRatio: "3 / 4",
                backgroundColor: "#F2EBE3",
                overflow: "hidden",
                cursor: "zoom-in",
              }}
              onClick={() => {
                setZoomScale(1);
                setZoomOffset({ x: 0, y: 0 });
                setIsZoomOpen(true);
              }}
            >
              <Image
                key={currentGalleryImg}
                src={currentGalleryImg}
                alt={`${product.name} - View ${selectedImageIndex + 1}`}
                fill
                priority
                sizes="(max-width: 768px) 94vw, 50vw"
                style={{
                  objectFit: "cover",
                  objectPosition: "center 20%",
                  transition: "transform 0.4s ease-out",
                }}
              />

              {/* Floating Wishlist Heart Button (Top Right) */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleWishlist(product);
                }}
                aria-label={isFavorited ? "Remove from Wishlist" : "Save to Wishlist"}
                style={{
                  position: "absolute",
                  top: "14px",
                  right: "14px",
                  width: "40px",
                  height: "40px",
                  borderRadius: "50%",
                  backgroundColor: isFavorited ? "#8A181A" : "rgba(255, 255, 255, 0.94)",
                  color: isFavorited ? "#FFFFFF" : "#261B13",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 4px 14px rgba(38,27,19,0.16)",
                  border: "none",
                  cursor: "pointer",
                  zIndex: 10,
                  transition: "transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)",
                }}
              >
                <HeartIcon size={19} fill={isFavorited ? "currentColor" : "none"} stroke="currentColor" />
              </button>

              {/* Left Navigation Arrow */}
              {activeGalleryImages.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrevImage();
                  }}
                  aria-label="Previous Image"
                  style={{
                    position: "absolute",
                    left: "12px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    width: "34px",
                    height: "34px",
                    borderRadius: "50%",
                    backgroundColor: "rgba(255, 255, 255, 0.92)",
                    backdropFilter: "blur(8px)",
                    color: "#261B13",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "none",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.14)",
                    cursor: "pointer",
                    zIndex: 10,
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
              )}

              {/* Right Navigation Arrow */}
              {activeGalleryImages.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleNextImage();
                  }}
                  aria-label="Next Image"
                  style={{
                    position: "absolute",
                    right: "12px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    width: "34px",
                    height: "34px",
                    borderRadius: "50%",
                    backgroundColor: "rgba(255, 255, 255, 0.92)",
                    backdropFilter: "blur(8px)",
                    color: "#261B13",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "none",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.14)",
                    cursor: "pointer",
                    zIndex: 10,
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              )}

              {/* Circular Expand / Zoom Icon Button (Bottom Right, matching minimalist photo aesthetic) */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomScale(1);
                  setZoomOffset({ x: 0, y: 0 });
                  setIsZoomOpen(true);
                }}
                aria-label="Full-screen image zoom"
                style={{
                  position: "absolute",
                  bottom: "14px",
                  right: "14px",
                  width: "40px",
                  height: "40px",
                  borderRadius: "50%",
                  backgroundColor: "rgba(255, 255, 255, 0.94)",
                  backdropFilter: "blur(8px)",
                  WebkitBackdropFilter: "blur(8px)",
                  color: "#261B13",
                  border: "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  boxShadow: "0 4px 14px rgba(38,27,19,0.16)",
                  zIndex: 10,
                }}
              >
                <ExpandIcon size={17} color="#261B13" />
              </button>
            </div>

            {/* Thumbnail Gallery Strip directly below photo */}
            <div
              className="product-thumbnail-row"
              style={{
                display: "flex",
                gap: "8px",
                padding: "10px 2px 4px 2px",
                overflowX: "auto",
                scrollbarWidth: "none",
                backgroundColor: "#FAF7F2",
              }}
            >
              {activeGalleryImages.map((img, idx) => (
                <button
                  key={`${img}-${idx}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedImageIndex(idx);
                  }}
                  aria-pressed={selectedImageIndex === idx}
                  aria-label={`View photo ${idx + 1}`}
                  style={{
                    position: "relative",
                    width: "66px",
                    height: "70px",
                    flexShrink: 0,
                    borderRadius: "10px",
                    overflow: "hidden",
                    border: selectedImageIndex === idx ? "2px solid #261B13" : "1px solid #E2D7CC",
                    backgroundColor: "#F2EBE3",
                    padding: 0,
                    cursor: "pointer",
                    boxShadow: selectedImageIndex === idx ? "0 4px 12px rgba(38,27,19,0.16)" : "none",
                    opacity: selectedImageIndex === idx ? 1 : 0.82,
                    transition: "all 0.2s ease",
                  }}
                >
                  <Image
                    src={img}
                    alt={`Thumbnail ${idx + 1}`}
                    fill
                    sizes="66px"
                    style={{ objectFit: "cover", objectPosition: "center 20%" }}
                  />
                </button>
              ))}
            </div>
          </section>

          {/* =========================================================================
              3. PRODUCT INFORMATION (Strictly NO reviews or ratings here)
             ========================================================================= */}
          <section
            className="product-info-section"
            style={{ padding: "0 18px 8px 18px" }}
            aria-label="Product Information"
          >
            {/* Category Crest & SKU + Relocated Modern Share Button */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                {getProductCategories(product).map((catLabel) => (
                  <span
                    key={catLabel}
                    style={{
                      fontSize: "10.5px",
                      fontWeight: 600,
                      letterSpacing: "0.13em",
                      textTransform: "uppercase",
                      color: "#866951",
                      padding: "4px 10px",
                      borderRadius: "999px",
                      backgroundColor: "#F2EBE3",
                    }}
                  >
                    {catLabel}
                  </span>
                ))}
                {activeVariantSku && (
                  <span
                    style={{
                      fontSize: "10.5px",
                      fontWeight: 600,
                      letterSpacing: "0.06em",
                      fontFamily: "monospace",
                      color: "#6E5B4E",
                    }}
                  >
                    SKU: {activeVariantSku}
                  </span>
                )}
                {(product.occasion_tags || [])
                  .filter((tag) =>
                    ["Special Promo", "Festive Offer", "Sale", "Under ₹1,299", "Flash Deal", "Limited Deal"].includes(tag)
                  )
                  .map((tag) => (
                    <span
                      key={tag}
                      style={{
                        fontSize: "10px",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                        color: "#8A181A",
                        backgroundColor: "rgba(138, 24, 26, 0.08)",
                        border: "1px solid rgba(138, 24, 26, 0.25)",
                        padding: "3px 9px",
                        borderRadius: "999px",
                      }}
                    >
                      {tag}
                    </span>
                  ))}
              </div>

              <button
                type="button"
                onClick={handleShareProduct}
                aria-label={shareFeedback ? "Product link copied" : "Share this product"}
                className={`product-share-pill ${shareFeedback ? "is-copied" : ""}`}
              >
                {shareFeedback ? (
                  <>
                    <CheckIcon size={13} color="#1E5E3A" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <ShareIcon size={13} color="#261B13" />
                    <span>Share</span>
                  </>
                )}
              </button>
            </div>

            {/* Product Name */}
            <h1
              style={{
                fontFamily: "var(--font-serif), Georgia, serif",
                fontSize: "clamp(24px, 5.5vw, 34px)",
                fontWeight: 500,
                color: "#261B13",
                lineHeight: 1.2,
                marginBottom: "12px",
              }}
            >
              {product.name}
            </h1>

            {/* Pricing Section (Selling Price, MRP with Strikethrough, Discount %, Savings amount) */}
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: "10px",
                flexWrap: "wrap",
                marginBottom: "6px",
              }}
            >
              <span
                style={{
                  fontSize: "26px",
                  fontWeight: 700,
                  color: "#261B13",
                  fontFamily: "var(--font-sans)",
                }}
              >
                {formatINR(currentPrice)}
              </span>

              {product.mrp && product.mrp > product.price && (
                <span
                  style={{
                    fontSize: "15px",
                    color: "#8E7D70",
                    textDecoration: "line-through",
                    fontWeight: 400,
                  }}
                >
                  {formatINR(product.mrp)}
                </span>
              )}

              {savingsAmount > 0 && (
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    color: "#1E5E3A",
                    backgroundColor: "rgba(30, 94, 58, 0.1)",
                    border: "1px solid rgba(30, 94, 58, 0.25)",
                    padding: "3px 8px",
                    borderRadius: "6px",
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  Save {formatINR(savingsAmount)} ({product.discount_percent}% OFF)
                </span>
              )}
            </div>

            <p style={{ fontSize: "12px", color: "#6E5B4E", marginBottom: "14px" }}>
              Inclusive of all taxes · Fall &amp; Pico Included · Insured Pan-India Delivery
            </p>

            {/* Short Product Description (2-3 lines) */}
            <p
              style={{
                fontSize: "14px",
                lineHeight: 1.68,
                color: "#4A3B30",
                marginBottom: "20px",
                paddingBottom: "18px",
                borderBottom: "1px solid #E6DACF",
              }}
            >
              {product.description}
            </p>

            {/* =========================================================================
                4. PRODUCT HIGHLIGHTS (Three Visual Highlights with Icons)
               ========================================================================= */}
            <div
              className="product-highlights-box"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: "10px",
                padding: "16px 12px",
                backgroundColor: "#F5EFE6",
                borderRadius: "14px",
                border: "1px solid #E6DACF",
                marginBottom: "24px",
              }}
            >
              <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center" }}>
                <div style={{ color: "#866951", marginBottom: "6px" }}>
                  <LoomWeaveIcon size={22} color="#866951" />
                </div>
                <span style={{ fontSize: "11.5px", fontWeight: 600, color: "#261B13", lineHeight: 1.25 }}>
                  {product.highlights[0]?.title || "Premium Fabric"}
                </span>
                <span style={{ fontSize: "9.5px", color: "#6E5B4E", marginTop: "2px" }}>
                  {product.highlights[0]?.description || "Pure Weave"}
                </span>
              </div>

              <div
                style={{
                  textAlign: "center",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  borderLeft: "1px solid #E2D5C7",
                  borderRight: "1px solid #E2D5C7",
                  padding: "0 4px",
                }}
              >
                <div style={{ color: "#866951", marginBottom: "6px" }}>
                  <NeedleThreadIcon size={22} color="#866951" />
                </div>
                <span style={{ fontSize: "11.5px", fontWeight: 600, color: "#261B13", lineHeight: 1.25 }}>
                  {product.highlights[1]?.title || "Beautiful Detailing"}
                </span>
                <span style={{ fontSize: "9.5px", color: "#6E5B4E", marginTop: "2px" }}>
                  {product.highlights[1]?.description || "Artisan Craft"}
                </span>
              </div>

              <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center" }}>
                <div style={{ color: "#866951", marginBottom: "6px" }}>
                  <DressEnsembleIcon size={22} color="#866951" />
                </div>
                <span style={{ fontSize: "11.5px", fontWeight: 600, color: "#261B13", lineHeight: 1.25 }}>
                  {product.highlights[2]?.title || "Comfortable Fit"}
                </span>
                <span style={{ fontSize: "9.5px", color: "#6E5B4E", marginTop: "2px" }}>
                  {product.highlights[2]?.description || "Sculpted Drape"}
                </span>
              </div>
            </div>

            {/* =========================================================================
                5. COLOUR SELECTION
               ========================================================================= */}
            <div ref={selectionRef} />
            {product.color_variants && product.color_variants.length > 0 && (
              <div style={{ marginBottom: "24px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                  <span style={{ fontSize: "13px", fontWeight: 600, color: "#261B13" }}>
                    {isPerfumeProduct ? "Edition:" : isJewelryProduct ? "Finish:" : "Colour:"}{" "}
                    <span style={{ fontWeight: selectedColor ? 500 : 600, color: selectedColor ? "#6E5B4E" : "#8A181A" }}>
                      {selectedColor || (isPerfumeProduct ? "Select edition" : isJewelryProduct ? "Select finish" : "Select a colour")}
                    </span>
                  </span>
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  {product.color_variants.map((variant) => {
                    const isSelected = selectedColor === variant.name;
                    return (
                      <button
                        key={variant.name}
                        type="button"
                        onClick={() => handleColorChange(variant.name)}
                        aria-label={`Select colour ${variant.name}`}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          padding: "6px 12px 6px 8px",
                          borderRadius: "24px",
                          border: isSelected ? "2px solid #261B13" : "1px solid #D8CABE",
                          backgroundColor: isSelected ? "#F3ECE1" : "#FFFFFF",
                          cursor: "pointer",
                          transition: "all 0.2s ease",
                        }}
                      >
                        <span
                          style={{
                            width: "20px",
                            height: "20px",
                            borderRadius: "50%",
                            backgroundColor: variant.hex,
                            border: "1px solid rgba(0,0,0,0.15)",
                            display: "inline-block",
                            boxShadow: isSelected ? "0 0 0 2px #FAF7F2, 0 0 0 3px #261B13" : "none",
                          }}
                        />
                        <span style={{ fontSize: "12px", fontWeight: isSelected ? 600 : 500, color: "#261B13" }}>
                          {variant.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* =========================================================================
                6. SIZE SELECTION, SUGGEST SIZE FOR YOU & MEASUREMENT GUIDE
               ========================================================================= */}
            <div style={{ marginBottom: "24px" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                  marginBottom: "10px",
                }}
              >
                <span style={{ fontSize: "13px", fontWeight: 600, color: "#261B13" }}>
                  {isPerfumeProduct ? "Select Volume:" : "Select Size:"}{" "}
                  <span style={{ fontWeight: selectedSize ? 500 : 600, color: selectedSize ? "#6E5B4E" : "#8A181A" }}>
                    {selectedSize || (isPerfumeProduct ? "Select volume" : "Select a size")}
                  </span>
                </span>

                {!isPerfumeProduct && (
                  <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                    {!isJewelryProduct && (
                      <button
                        type="button"
                        onClick={() => setShowSizeSuggester((prev) => !prev)}
                        aria-expanded={showSizeSuggester}
                        style={{
                          background: showSizeSuggester ? "#261B13" : "#F5EFE6",
                          border: "1px solid #C5A059",
                          color: showSizeSuggester ? "#FAF7F2" : "#261B13",
                          fontSize: "11.5px",
                          fontWeight: 600,
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "4px 10px",
                          borderRadius: "999px",
                        }}
                      >
                        <span>✦ Suggest Size for You</span>
                      </button>
                    )}

                    {/* Size Guide Link */}
                    <button
                      type="button"
                      onClick={() => setIsSizeGuideOpen(true)}
                      aria-label="Open Size Measurement Guide"
                      style={{
                        background: "none",
                        border: "none",
                        color: "#8A181A",
                        fontSize: "12.5px",
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "5px",
                        textDecoration: "underline",
                        padding: 0,
                      }}
                    >
                      <RulerIcon size={14} color="#8A181A" />
                      <span>{isJewelryProduct ? "Sizing & Fit Guide" : "Size Guide"}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Change 9: Interactive Suggest Size for You Panel */}
              {showSizeSuggester && (
                <div
                  className="product-info-tab-panel"
                  style={{
                    marginBottom: "12px",
                    padding: "14px",
                    borderRadius: "14px",
                    backgroundColor: "#FAF7F2",
                    border: "1px solid #DFD2C4",
                  }}
                >
                  {savedBodyProfiles.length > 0 ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 700, color: "#261B13" }}>
                          Select Body Profile
                        </span>
                        <Link href="/account" style={{ fontSize: "11px", color: "#866951", textDecoration: "underline" }}>
                          Manage Family Profiles →
                        </Link>
                      </div>

                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                        {savedBodyProfiles.map((bp) => {
                          const active = (selectedBodyProfileId || savedBodyProfiles[0]?.id) === bp.id;
                          return (
                            <button
                              key={bp.id}
                              type="button"
                              onClick={() => setSelectedBodyProfileId(bp.id)}
                              style={{
                                padding: "5px 12px",
                                borderRadius: "999px",
                                border: active ? "1.5px solid #261B13" : "1px solid #DFD2C4",
                                backgroundColor: active ? "#261B13" : "#FFFFFF",
                                color: active ? "#FAF7F2" : "#261B13",
                                fontSize: "11.5px",
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              {bp.profile_name}
                            </button>
                          );
                        })}
                      </div>

                      {currentSizeRecommendation && (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", padding: "10px 12px", borderRadius: "10px", backgroundColor: "#FFFFFF", border: "1px solid #E6DACF" }}>
                          <div style={{ fontSize: "12.5px", color: "#261B13", flex: 1 }}>
                            <strong>Suggested Size: {currentSizeRecommendation.matchedAvailableSize}</strong>
                            <div style={{ fontSize: "11.5px", color: "#6E5B4E", marginTop: "2px" }}>
                              {currentSizeRecommendation.summary}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSize(currentSizeRecommendation.matchedAvailableSize);
                              setSelectionError(null);
                            }}
                            style={{
                              padding: "7px 14px",
                              borderRadius: "8px",
                              backgroundColor: "#56351E",
                              color: "#FAF7F2",
                              border: "none",
                              fontSize: "11.5px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            Apply Size {currentSizeRecommendation.matchedAvailableSize}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 700, color: "#261B13" }}>
                          Quick Size Finder
                        </span>
                        <Link href="/account" style={{ fontSize: "11px", color: "#866951", textDecoration: "underline" }}>
                          Sign in to save profiles →
                        </Link>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: "8px" }}>
                        <input
                          type="number"
                          placeholder="Height (cm)"
                          aria-label="Height in cm"
                          value={quickBodyDraft.height_cm}
                          onChange={(e) => setQuickBodyDraft({ ...quickBodyDraft, height_cm: e.target.value })}
                          style={{ padding: "7px 9px", borderRadius: "8px", border: "1px solid #D8CABE", fontSize: "12px", backgroundColor: "#FFFFFF" }}
                        />
                        <input
                          type="number"
                          placeholder="Weight (kg)"
                          aria-label="Weight in kg"
                          value={quickBodyDraft.weight_kg}
                          onChange={(e) => setQuickBodyDraft({ ...quickBodyDraft, weight_kg: e.target.value })}
                          style={{ padding: "7px 9px", borderRadius: "8px", border: "1px solid #D8CABE", fontSize: "12px", backgroundColor: "#FFFFFF" }}
                        />
                        <input
                          type="number"
                          placeholder="Bust / Chest (in)"
                          aria-label="Bust or chest in inches"
                          value={quickBodyDraft.bust_chest_in}
                          onChange={(e) => setQuickBodyDraft({ ...quickBodyDraft, bust_chest_in: e.target.value })}
                          style={{ padding: "7px 9px", borderRadius: "8px", border: "1px solid #D8CABE", fontSize: "12px", backgroundColor: "#FFFFFF" }}
                        />
                        <input
                          type="number"
                          placeholder="Waist (in)"
                          aria-label="Waist in inches"
                          value={quickBodyDraft.waist_in}
                          onChange={(e) => setQuickBodyDraft({ ...quickBodyDraft, waist_in: e.target.value })}
                          style={{ padding: "7px 9px", borderRadius: "8px", border: "1px solid #D8CABE", fontSize: "12px", backgroundColor: "#FFFFFF" }}
                        />
                      </div>

                      {currentSizeRecommendation && (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", padding: "10px 12px", borderRadius: "10px", backgroundColor: "#FFFFFF", border: "1px solid #E6DACF" }}>
                          <span style={{ fontSize: "12px", color: "#261B13" }}>
                            ✦ {currentSizeRecommendation.summary}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSize(currentSizeRecommendation.matchedAvailableSize);
                              setSelectionError(null);
                            }}
                            style={{
                              padding: "6px 12px",
                              borderRadius: "8px",
                              backgroundColor: "#56351E",
                              color: "#FAF7F2",
                              border: "none",
                              fontSize: "11.5px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            Select {currentSizeRecommendation.matchedAvailableSize}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Size Buttons */}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {allAvailableSizes.map((sz, idx) => {
                  const isSelected = selectedSize === sz;
                  const sizeStock = getSizeStock(sz);
                  const isOutOfStock = sizeStock === 0;
                  return (
                    <button
                      key={`${sz}-${idx}`}
                      type="button"
                      onClick={() => {
                        setSelectedSize(sz);
                        setSelectionError(null);
                      }}
                      aria-label={`Select size ${sz}${isOutOfStock ? " - Out of stock" : ""}`}
                      style={{
                        minWidth: sz.length > 5 ? "auto" : "44px",
                        height: "44px",
                        padding: sz.length > 5 ? "0 14px" : "0 12px",
                        borderRadius: "8px",
                        border: isSelected
                          ? "2px solid #261B13"
                          : isOutOfStock
                          ? "1px dashed #D8CABE"
                          : "1px solid #D8CABE",
                        backgroundColor: isSelected
                          ? "#261B13"
                          : isOutOfStock
                          ? "#FAF7F2"
                          : "#FFFFFF",
                        color: isSelected
                          ? "#FAF7F2"
                          : isOutOfStock
                          ? "#9C8E82"
                          : "#261B13",
                        fontSize: "13px",
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        transition: "all 0.18s ease",
                        textDecoration: isOutOfStock && !isSelected ? "line-through" : "none",
                      }}
                    >
                      <span>{sz}</span>
                      {isOutOfStock && (
                        <span
                          style={{
                            fontSize: "9px",
                            padding: "1px 5px",
                            borderRadius: "3px",
                            backgroundColor: isSelected ? "#8A181A" : "#EFE8E1",
                            color: isSelected ? "#FFFFFF" : "#8A181A",
                            fontWeight: 700,
                            textTransform: "uppercase",
                          }}
                        >
                          Sold Out
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* =========================================================================
                8. QUANTITY & STOCK AVAILABILITY + SAME-DAY DISPATCH
               ========================================================================= */}
            <div
              style={{
                marginBottom: "20px",
                padding: "14px 16px",
                backgroundColor: "#FFFFFF",
                borderRadius: "14px",
                border: "1px solid #E6DACF",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: "10px",
                }}
              >
                {/* Quantity Selector */}
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <span style={{ fontSize: "12px", fontWeight: 600, color: "#261B13" }}>Quantity</span>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      border: "1.5px solid #D8CABE",
                      borderRadius: "8px",
                      overflow: "hidden",
                      backgroundColor: "#FAF7F2",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      disabled={quantity <= 1}
                      aria-label="Decrease quantity"
                      style={{
                        width: "36px",
                        height: "36px",
                        border: "none",
                        backgroundColor: "transparent",
                        color: quantity <= 1 ? "#C0B2A4" : "#261B13",
                        fontSize: "18px",
                        fontWeight: 700,
                        cursor: quantity <= 1 ? "not-allowed" : "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        transition: "color 0.15s ease",
                      }}
                    >
                      -
                    </button>
                    <span
                      style={{
                        width: "36px",
                        textAlign: "center",
                        fontSize: "14px",
                        fontWeight: 700,
                        color: isCurrentVariantOutOfStock ? "#8A181A" : "#261B13",
                      }}
                    >
                      {effectiveQuantity}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setQuantity((q) => {
                          const maxStock = Math.min(currentVariantStock, 10);
                          return Math.min(maxStock, q + 1);
                        })
                      }
                      disabled={isCurrentVariantOutOfStock || effectiveQuantity >= currentVariantStock}
                      aria-label="Increase quantity"
                      style={{
                        width: "36px",
                        height: "36px",
                        border: "none",
                        backgroundColor: "transparent",
                        color:
                          isCurrentVariantOutOfStock || quantity >= currentVariantStock
                            ? "#C0B2A4"
                            : "#261B13",
                        fontSize: "18px",
                        fontWeight: 700,
                        cursor:
                          isCurrentVariantOutOfStock || quantity >= currentVariantStock
                            ? "not-allowed"
                            : "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        transition: "color 0.15s ease",
                      }}
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Stock Status Indicator */}
                <div style={{ textAlign: "right" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "6px" }}>
                    <span
                      style={{
                        width: "8px",
                        height: "8px",
                        borderRadius: "50%",
                        backgroundColor: isCurrentVariantOutOfStock ? "#8A181A" : currentVariantStock <= 5 ? "#B37A2C" : "#1E5E3A",
                        display: "inline-block",
                        boxShadow: isCurrentVariantOutOfStock
                          ? "0 0 0 2px rgba(138, 24, 26, 0.2)"
                          : currentVariantStock <= 5
                          ? "0 0 0 2px rgba(179, 122, 44, 0.2)"
                          : "0 0 0 2px rgba(30, 94, 58, 0.2)",
                      }}
                    />
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        color: isCurrentVariantOutOfStock ? "#8A181A" : currentVariantStock <= 5 ? "#B37A2C" : "#1E5E3A",
                      }}
                    >
                      {isCurrentVariantOutOfStock
                        ? "Out of Stock"
                        : currentVariantStock <= 5
                        ? "Limited Stock"
                        : "In Stock"}
                    </span>
                  </div>
                  <div style={{ fontSize: "10.5px", color: isCurrentVariantOutOfStock ? "#8A181A" : "#8E7D70", marginTop: "2px" }}>
                    {isCurrentVariantOutOfStock
                      ? `Sold out in ${selectedSize}${selectedColor && selectedColor !== "Default" && selectedColor !== "Royal Edition" ? ` · ${selectedColor}` : ""}`
                      : currentVariantStock <= 5
                      ? `Only ${currentVariantStock} piece${currentVariantStock > 1 ? "s" : ""} left in this size & shade!`
                      : `${currentVariantStock} pieces ready to dispatch`}
                  </div>
                </div>
              </div>

              {/* Live same-day / next-day dispatch clock ticker */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "11.5px",
                  color: "#5A4535",
                  paddingTop: "8px",
                  borderTop: "1px dashed #E6DACF",
                }}
              >
                <ClockIcon size={14} color="#866951" />
                {expressCountdown ? (
                  <span>
                    Order within{" "}
                    <strong>
                      {Number(expressCountdown.hours)} hrs {Number(expressCountdown.minutes)} mins
                    </strong>{" "}
                    for {expressCountdown.isSameDay ? "same-day" : "next-day"} dispatch from Atelier
                  </span>
                ) : (
                  <span>{product.dispatch_time || "Dispatched within 24–48 hours from Avsaraa Atelier"}</span>
                )}
              </div>
            </div>

            {/* Back-in-Stock Notifier (Out of Stock) */}
            {isCurrentVariantOutOfStock && (
              <BackInStockNotifier
                productId={product.id}
                productName={product.name}
                stockCount={currentVariantStock}
                selectedSize={selectedSize}
                selectedColor={selectedColor}
              />
            )}

            {/* Saree Finishing & Blouse Fabric Information (Category Specific) */}
            {product.fall_pico_included && (
              <div
                style={{
                  marginBottom: "20px",
                  padding: "14px 16px",
                  backgroundColor: "#F7F2EE",
                  border: "1px solid #E6DACF",
                  borderRadius: "14px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <CheckIcon size={16} color="#1E5E3A" />
                  <div>
                    <span style={{ fontSize: "12px", fontWeight: 700, color: "#1E5E3A", letterSpacing: "0.04em", textTransform: "uppercase", display: "block" }}>
                      Complimentary Fall &amp; Pico Pre-Stitched
                    </span>
                    <span style={{ fontSize: "11.5px", color: "#6E5B4E", marginTop: "2px", display: "block" }}>
                      Includes 0.8m unstitched matching blouse fabric (₹0)
                    </span>
                  </div>
                </div>
              </div>
            )}

            {selectionError && (
              <div
                role="alert"
                style={{
                  marginBottom: "12px",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  backgroundColor: "rgba(138, 24, 26, 0.08)",
                  border: "1px solid rgba(138, 24, 26, 0.3)",
                  color: "#8A181A",
                  fontSize: "12.5px",
                  fontWeight: 600,
                }}
              >
                {selectionError}
              </div>
            )}

            {isAddedToCart && (
              <div
                style={{
                  marginBottom: "12px",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  backgroundColor: "#F4F8F5",
                  border: "1px solid #C4D9CC",
                  color: "#1E5E3A",
                  fontSize: "12.5px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <span>✓ Added to your shopping bag! Continue browsing or view bag anytime.</span>
                <button
                  type="button"
                  onClick={openCart}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    color: "#261B13",
                    fontSize: "12px",
                    fontWeight: 700,
                    textDecoration: "underline",
                    cursor: "pointer",
                  }}
                >
                  Open Shopping Bag →
                </button>
              </div>
            )}

            {/* =========================================================================
                9. ADD TO CART & BUY NOW (Primary Chocolate-Brown Styling)
               ========================================================================= */}
            <div
              ref={actionButtonsRef}
              className="product-action-buttons-row"
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "12px",
                marginBottom: "14px",
              }}
            >
              {/* Pre-order mode toggle shown when out of stock but pre-order enabled */}
              {isCurrentVariantOutOfStock && product.pre_order && !preOrderMode && (
                <div style={{ gridColumn: "1 / -1", marginBottom: "8px" }}>
                  <button
                    type="button"
                    onClick={() => setPreOrderMode(true)}
                    style={{
                      width: "100%",
                      height: "44px",
                      borderRadius: "8px",
                      backgroundColor: "#F3ECE1",
                      border: "1.5px dashed #8A181A",
                      color: "#8A181A",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px",
                      transition: "all 0.2s ease",
                    }}
                  >
                    <span style={{ fontSize: "16px" }}>⏳</span>
                    <span>This is a Pre-Order item · Pay deposit to reserve</span>
                  </button>
                </div>
              )}

              {!preOrderMode ? (
                <>
                  {/* ADD TO BAG BUTTON */}
                  <button
                    type="button"
                    onClick={handleAddToCart}
                    disabled={isCurrentVariantOutOfStock}
                    aria-label={isCurrentVariantOutOfStock ? "Out of Stock" : "Add to Bag"}
                    className="btn-shine"
                    style={{
                      height: "52px",
                      borderRadius: "8px",
                      backgroundColor: isCurrentVariantOutOfStock ? "#F7F2EE" : isAddedToCart ? "#1E5E3A" : "#FFFFFF",
                      color: isCurrentVariantOutOfStock ? "#866951" : isAddedToCart ? "#FFFFFF" : "#261B13",
                      border: isCurrentVariantOutOfStock ? "1px solid #CFBEAD" : isAddedToCart ? "1px solid #1E5E3A" : "1.5px solid #261B13",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      cursor: isCurrentVariantOutOfStock ? "not-allowed" : "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "8px",
                      transition: "all 0.25s ease",
                      boxShadow: "0 4px 12px rgba(38,27,19,0.06)",
                    }}
                  >
                    <ShoppingBagIcon size={16} color={isCurrentVariantOutOfStock ? "#866951" : isAddedToCart ? "#FFFFFF" : "#261B13"} />
                    <span>{isCurrentVariantOutOfStock ? "OUT OF STOCK" : isAddedToCart ? "ADDED TO BAG ✓" : "ADD TO BAG"}</span>
                  </button>

                  {/* BUY NOW BUTTON */}
                  <button
                    type="button"
                    onClick={handleBuyNow}
                    disabled={isCurrentVariantOutOfStock}
                    aria-label={isCurrentVariantOutOfStock ? "Out of Stock" : "Buy Now"}
                    className="btn-shine"
                    style={{
                      height: "52px",
                      borderRadius: "8px",
                      backgroundColor: isCurrentVariantOutOfStock ? "#E6DACF" : "#261B13",
                      color: isCurrentVariantOutOfStock ? "#866951" : "#FAF7F2",
                      border: isCurrentVariantOutOfStock ? "1px solid #CFBEAD" : "1px solid rgba(197, 160, 89, 0.4)",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      cursor: isCurrentVariantOutOfStock ? "not-allowed" : "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px",
                      boxShadow: isCurrentVariantOutOfStock ? "none" : "0 6px 18px rgba(38,27,19,0.22)",
                    }}
                  >
                    <span>{isCurrentVariantOutOfStock ? "SOLD OUT" : "BUY NOW"}</span>
                    <span>→</span>
                  </button>
                </>
              ) : (
                <>
                  {/* PRE-ORDER ADD TO CART */}
                  <button
                    type="button"
                    onClick={handlePreOrderAddToCart}
                    disabled={isAddedToCart}
                    aria-label="Pre-Order Add to Cart"
                    className="btn-shine"
                    style={{
                      height: "52px",
                      borderRadius: "8px",
                      backgroundColor: isAddedToCart ? "#1E5E3A" : "#8A181A",
                      color: "#FAF7F2",
                      border: isAddedToCart ? "1px solid #1E5E3A" : "1.5px solid #8A181A",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      cursor: isAddedToCart ? "not-allowed" : "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "8px",
                      transition: "all 0.25s ease",
                      boxShadow: "0 4px 12px rgba(38,27,19,0.06)",
                    }}
                  >
                    <ShoppingBagIcon size={16} color="#FAF7F2" />
                    <span>{isAddedToCart ? "RESERVED ✓" : "PRE-ORDER CART"}</span>
                  </button>

                  {/* PRE-ORDER BUY NOW */}
                  <button
                    type="button"
                    onClick={handlePreOrderBuyNow}
                    aria-label="Pre-Order Buy Now"
                    className="btn-shine"
                    style={{
                      height: "52px",
                      borderRadius: "8px",
                      backgroundColor: "#261B13",
                      color: "#FAF7F2",
                      border: "1px solid rgba(197, 160, 89, 0.4)",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px",
                      boxShadow: "0 6px 18px rgba(38,27,19,0.22)",
                    }}
                  >
                    <span>PRE-ORDER NOW</span>
                    <span>→</span>
                  </button>
                </>
              )}
            </div>

            {/* =========================================================================
                10. CONCISE DELIVERY & TRUST ASSURANCES (Non-redundant 3-card strip)
               ========================================================================= */}
            <div
              className="product-benefits-grid"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: "10px",
                marginBottom: "24px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: "6px",
                  padding: "12px 10px",
                  backgroundColor: "#FFFFFF",
                  borderRadius: "10px",
                  border: "1px solid #E6DACF",
                }}
              >
                <DeliveryVanIcon size={20} color="#866951" />
                <div>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "#261B13", letterSpacing: "0.04em" }}>EXPRESS DELIVERY</div>
                  <div style={{ fontSize: "10.5px", color: "#6A584B", marginTop: "2px", lineHeight: 1.3 }}>
                    Code FREESHIP in bag
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: "6px",
                  padding: "12px 10px",
                  backgroundColor: "#FFFFFF",
                  borderRadius: "10px",
                  border: "1px solid #E6DACF",
                }}
              >
                <ReturnBoxIcon size={20} color="#866951" />
                <div>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "#261B13", letterSpacing: "0.04em" }}>7-DAY EASY EXCHANGE</div>
                  <div style={{ fontSize: "10.5px", color: "#6A584B", marginTop: "2px", lineHeight: 1.3 }}>
                    Exchange only · No returns
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  gap: "6px",
                  padding: "12px 10px",
                  backgroundColor: "#FFFFFF",
                  borderRadius: "10px",
                  border: "1px solid #E6DACF",
                }}
              >
                <ShieldCheckIcon size={20} color="#866951" />
                <div>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "#261B13", letterSpacing: "0.04em" }}>100% AUTHENTIC</div>
                  <div style={{ fontSize: "10.5px", color: "#6A584B", marginTop: "2px", lineHeight: 1.3 }}>
                    Insured checkout
                  </div>
                </div>
              </div>
            </div>

            {/* =========================================================================
                10B. REAL-TIME EXPRESS DELIVERY COUNTDOWN (Avsaraa Atelier Same-Day Cutoff)
               ========================================================================= */}
            {expressCountdown && (
              <div
                className="product-express-countdown-card"
                style={{
                  backgroundColor: "#FCFAF7",
                  borderRadius: "14px",
                  border: "1px solid #E6DACF",
                  padding: "16px 18px",
                  marginBottom: "16px",
                  boxShadow: "0 2px 10px rgba(38, 27, 19, 0.03)",
                  position: "relative",
                  overflow: "hidden",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span
                      style={{
                        display: "inline-block",
                        width: "8px",
                        height: "8px",
                        borderRadius: "50%",
                        backgroundColor: "#2E7D32",
                        boxShadow: "0 0 0 3px rgba(46, 125, 50, 0.2)",
                      }}
                    />
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <DeliveryVanIcon size={16} color="#866951" />
                      <span style={{ fontSize: "12px", fontWeight: 700, color: "#261B13", letterSpacing: "0.06em", textTransform: "uppercase" }}>
                        Express Dispatch from Atelier
                      </span>
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "5px",
                      backgroundColor: "#F3ECE1",
                      padding: "3px 10px",
                      borderRadius: "20px",
                      border: "1px solid #D8CABE",
                    }}
                  >
                    <ClockIcon size={12} color="#866951" />
                    <span style={{ fontSize: "11px", fontWeight: 600, color: "#866951" }}>
                      {expressCountdown.isSameDay ? "Same-Day Cutoff: 5:00 PM IST" : "Priority Morning Dispatch"}
                    </span>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
                  <div style={{ maxWidth: "260px" }}>
                    <p style={{ fontSize: "12.5px", color: "#261B13", margin: "0 0 3px 0", lineHeight: "1.4" }}>
                      Order before the timer ends for guaranteed dispatch on{" "}
                      <strong style={{ color: "#866951" }}>{expressCountdown.targetDateFormatted}</strong>:
                    </p>
                    <p style={{ fontSize: "11px", color: "#6E5B4E", margin: 0 }}>
                      Estimated delivery: <strong style={{ color: "#261B13" }}>{expressCountdown.deliveryDateFormatted}</strong>
                    </p>
                  </div>

                  {/* Digital Clock Digits */}
                  <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ backgroundColor: "#261B13", color: "#FAF7F2", padding: "4px 7px", borderRadius: "6px", fontFamily: "monospace", fontSize: "15px", fontWeight: 700, minWidth: "32px" }}>
                        {expressCountdown.hours}
                      </div>
                      <span style={{ fontSize: "9px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.05em" }}>hrs</span>
                    </div>
                    <span style={{ fontSize: "15px", fontWeight: 700, color: "#866951", marginBottom: "12px" }}>:</span>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ backgroundColor: "#261B13", color: "#FAF7F2", padding: "4px 7px", borderRadius: "6px", fontFamily: "monospace", fontSize: "15px", fontWeight: 700, minWidth: "32px" }}>
                        {expressCountdown.minutes}
                      </div>
                      <span style={{ fontSize: "9px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.05em" }}>mins</span>
                    </div>
                    <span style={{ fontSize: "15px", fontWeight: 700, color: "#866951", marginBottom: "12px" }}>:</span>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ backgroundColor: "#866951", color: "#FAF7F2", padding: "4px 7px", borderRadius: "6px", fontFamily: "monospace", fontSize: "15px", fontWeight: 700, minWidth: "32px" }}>
                        {expressCountdown.seconds}
                      </div>
                      <span style={{ fontSize: "9px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.05em" }}>secs</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* =========================================================================
                11. CHECK DELIVERY AVAILABILITY (PIN Code Checker)
               ========================================================================= */}
            <div
              className="product-pincode-card"
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: "14px",
                border: "1px solid #E6DACF",
                padding: "16px 18px",
                marginBottom: "28px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                <LocationPinIcon size={16} color="#866951" />
                <h3 style={{ fontSize: "14px", fontWeight: 600, color: "#261B13", margin: 0 }}>
                  Check Delivery Availability
                </h3>
              </div>
              <p style={{ fontSize: "12px", color: "#6E5B4E", marginBottom: "12px" }}>
                Enter your 6-digit PIN code to check estimated delivery date &amp; service.
              </p>

              <form onSubmit={handleCheckPin} style={{ display: "flex", gap: "8px" }}>
                <input
                  id="pincode-check-input"
                  name="pincode"
                  type="text"
                  maxLength={6}
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="Enter 6-digit PIN Code"
                  aria-label="Enter PIN Code"
                  style={{
                    flex: 1,
                    height: "44px",
                    padding: "0 14px",
                    borderRadius: "6px",
                    border: "1px solid #D8CABE",
                    backgroundColor: "#FAF7F2",
                    fontSize: "13px",
                    color: "#261B13",
                    letterSpacing: "0.06em",
                    outline: "none",
                  }}
                />
                <button
                  type="submit"
                  style={{
                    padding: "0 18px",
                    height: "44px",
                    borderRadius: "6px",
                    backgroundColor: "#261B13",
                    color: "#FAF7F2",
                    border: "none",
                    fontSize: "12px",
                    fontWeight: 600,
                    letterSpacing: "0.08em",
                    cursor: "pointer",
                  }}
                >
                  CHECK
                </button>
              </form>

              {/* Quick Select Major Cities */}
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "10px" }}>
                {[
                  { city: "Ahmedabad", pin: "380001" },
                  { city: "Mumbai", pin: "400001" },
                  { city: "Delhi", pin: "110001" },
                  { city: "Bengaluru", pin: "560001" },
                ].map((item) => (
                  <button
                    key={item.pin}
                    type="button"
                    onClick={() => {
                      setPinCode(item.pin);
                      checkPinValue(item.pin);
                    }}
                    style={{
                      padding: "4px 9px",
                      borderRadius: "12px",
                      backgroundColor: "#F3ECE1",
                      border: "1px solid #D8CABE",
                      color: "#6E5B4E",
                      fontSize: "10.5px",
                      fontWeight: 500,
                      whiteSpace: "nowrap",
                      cursor: "pointer",
                    }}
                  >
                    {item.city} ({item.pin})
                  </button>
                ))}
              </div>

              {pinResult.status === "valid" && (
                <div
                  style={{
                    marginTop: "14px",
                    padding: "12px",
                    backgroundColor: "rgba(30, 94, 58, 0.08)",
                    border: "1px solid rgba(30, 94, 58, 0.25)",
                    borderRadius: "8px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", color: "#1E5E3A", fontSize: "13px", fontWeight: 600 }}>
                    <CheckIcon size={14} color="#1E5E3A" />
                    <span>Delivery by {pinResult.deliveryDate} ({pinResult.city})</span>
                  </div>
                  <div style={{ fontSize: "11.5px", color: "#3B5244", marginTop: "4px", lineHeight: 1.4 }}>
                    ✦ Cash on Delivery (COD) available<br />
                    ✦ Insured Pan-India Delivery · Use promo code FREESHIP in bag for free shipping
                  </div>
                </div>
              )}

              {pinResult.status === "unserviceable" && (
                <div
                  style={{
                    marginTop: "12px",
                    padding: "10px 12px",
                    backgroundColor: "rgba(184, 80, 66, 0.08)",
                    border: "1px solid rgba(184, 80, 66, 0.25)",
                    borderRadius: "8px",
                    color: "#8A181A",
                    fontSize: "12px",
                    lineHeight: 1.4,
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: "2px" }}>Delivery Serviceability Notice</div>
                  {pinResult.message || "Please enter a valid 6-digit Indian PIN code to check delivery serviceability."}
                </div>
              )}

              {pinResult.status === "invalid" && (
                <div style={{ marginTop: "10px", fontSize: "12px", color: "#8A181A" }}>
                  {pinResult.message || "Please enter a valid 6-digit Indian PIN code."}
                </div>
              )}
            </div>

            {/* =========================================================================
                12, 13, 14. HORIZONTAL SIDE-BY-SIDE TABS (Product Details, Fabric & Care, Shipping & Exchange)
               ========================================================================= */}
            <div className="product-accordions-group" style={{ marginBottom: "32px" }}>
              {/* Horizontal 3-button row — stays strictly side-by-side even on mobile */}
              <div className="product-info-tabs-row" role="tablist" aria-label="Product Information Tabs">
                {[
                  {
                    id: "specifications",
                    label: isPerfumeProduct ? "Scent & Notes" : isJewelryProduct ? "Craft & Metal" : "Product Details",
                    icon: (active: boolean) => (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={active ? "#FAF7F2" : "#261B13"} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                        <path d="M12 6a2 2 0 1 0-2-2" />
                        <path d="M12 6v2l8 5.5a1.5 1.5 0 0 1-.85 2.75H4.85A1.5 1.5 0 0 1 4 13.5L12 8z" />
                      </svg>
                    ),
                  },
                  {
                    id: "care",
                    label: isPerfumeProduct ? "Storage & Care" : isJewelryProduct ? "Jewelry Care" : "Fabric & Care",
                    icon: (active: boolean) => (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={active ? "#FAF7F2" : "#261B13"} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                        <polygon points="12 3 21 8 12 13 3 8 12 3" />
                        <polyline points="3 12 12 17 21 12" />
                        <polyline points="3 16 12 21 21 16" />
                      </svg>
                    ),
                  },
                  {
                    id: "exchange",
                    label: "Shipping & Exchange",
                    icon: (active: boolean) => (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={active ? "#FAF7F2" : "#261B13"} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                        <line x1="12" y1="22.08" x2="12" y2="12" />
                      </svg>
                    ),
                  },
                ].map((tab) => {
                  const isActive = openAccordion === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setOpenAccordion(isActive ? null : tab.id)}
                      className="product-info-tab-btn"
                      style={{
                        backgroundColor: isActive ? "#56351E" : "#FAF5EE",
                        color: isActive ? "#FAF7F2" : "#261B13",
                        border: isActive ? "1.5px solid #56351E" : "1px solid #DFD2C4",
                        boxShadow: isActive ? "0 6px 16px rgba(86, 53, 30, 0.22)" : "none",
                      }}
                    >
                      {tab.icon(isActive)}
                      <span
                        style={{
                          fontSize: "clamp(10.5px, 1.05vw, 12.5px)",
                          fontWeight: isActive ? 600 : 500,
                          lineHeight: 1.2,
                        }}
                      >
                        {tab.label}
                      </span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          style={{
                            position: "absolute",
                            bottom: "-7px",
                            left: "50%",
                            transform: "translateX(-50%)",
                            width: 0,
                            height: 0,
                            borderLeft: "7px solid transparent",
                            borderRight: "7px solid transparent",
                            borderTop: "7px solid #56351E",
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Active Tab Panel below the full horizontal button row with fall-down animation */}
              {openAccordion && (
                <div
                  key={openAccordion}
                  role="tabpanel"
                  className="product-info-tab-panel"
                  style={{
                    marginTop: "14px",
                    backgroundColor: "#FAF7F2",
                    border: "1px solid #E2D5C7",
                    borderRadius: "16px",
                    padding: "18px 18px",
                    boxShadow: "0 4px 18px rgba(38, 27, 19, 0.04)",
                  }}
                >
                  {openAccordion === "specifications" && (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr",
                        gap: "12px",
                        fontSize: "13px",
                      }}
                    >
                      {(isPerfumeProduct
                        ? [
                            { label: "Fragrance Family", value: product.specifications.fragrance_family || product.specifications.pattern },
                            { label: "Concentration", value: product.specifications.concentration || product.specifications.fabric },
                            { label: "Top Notes", value: product.specifications.top_notes || "Saffron, Bergamot" },
                            { label: "Heart Notes", value: product.specifications.heart_notes || "Rose, Jasmine" },
                            { label: "Base Notes", value: product.specifications.base_notes || "Sandalwood, Aged Oud" },
                            { label: "Longevity", value: product.specifications.longevity || product.specifications.fit },
                            { label: "Occasion", value: product.specifications.occasion },
                            { label: "Box Includes", value: product.specifications.set_includes },
                            { label: "Storage & Care", value: product.specifications.care_instructions },
                          ]
                        : isJewelryProduct
                        ? [
                            { label: "Base Metal", value: product.specifications.base_metal || product.specifications.fabric },
                            { label: "Plating / Finish", value: product.specifications.plating || product.specifications.work },
                            { label: "Stone / Craft", value: product.specifications.stone_type || product.specifications.pattern },
                            { label: "Closure / Fit", value: product.specifications.closure_type || product.specifications.fit },
                            { label: "Occasion", value: product.specifications.occasion },
                            { label: "Set Includes", value: product.specifications.set_includes },
                            { label: "Dimensions", value: product.specifications.product_length },
                            { label: "Care Instructions", value: product.specifications.care_instructions },
                          ]
                        : [
                            { label: "Fabric", value: product.specifications.fabric },
                            { label: "Work / Embroidery", value: product.specifications.work },
                            { label: "Pattern", value: product.specifications.pattern },
                            { label: "Fit", value: product.specifications.fit },
                            { label: "Occasion", value: product.specifications.occasion },
                            { label: "Set Includes", value: product.specifications.set_includes },
                            { label: "Product Length", value: product.specifications.product_length },
                            { label: "Care Instructions", value: product.specifications.care_instructions },
                          ]
                      ).map((row, rIdx, arr) => (
                        <div
                          key={row.label}
                          style={{
                            display: "grid",
                            gridTemplateColumns: "minmax(96px, 34%) 1fr",
                            gap: "10px",
                            borderBottom: rIdx < arr.length - 1 ? "1px solid #EAE0D5" : "none",
                            paddingBottom: rIdx < arr.length - 1 ? "8px" : 0,
                          }}
                        >
                          <span style={{ color: "#866951", fontWeight: 500 }}>{row.label}</span>
                          <span style={{ color: "#261B13", fontWeight: 500 }}>{String(row.value || "—")}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {openAccordion === "care" && (
                    <div>
                      <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", color: "#4A3B30", lineHeight: 1.75 }}>
                        {product.wash_care_bullets.map((bullet, i) => (
                          <li key={i} style={{ marginBottom: "6px" }}>
                            {bullet}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {openAccordion === "exchange" && (
                    <div style={{ fontSize: "13px", color: "#4A3B30", lineHeight: 1.65 }}>
                      <p style={{ fontWeight: 600, color: "#56351E", marginBottom: "8px" }}>
                        {isPerfumeProduct
                          ? "Fine Fragrances · Surface Transit & Hygiene Guarantee"
                          : isPiercedJewelry
                          ? "Heritage Pierced Jewelry · Hygiene & Transit Care"
                          : "At AVSARAA, we want you to love every piece you wear!"}
                      </p>
                      {isPerfumeProduct ? (
                        <ul style={{ margin: 0, paddingLeft: "18px", marginBottom: "14px" }}>
                          <li><strong>Surface-Only Domestic Dispatch:</strong> Perfumes ship via insured ground courier across India in cushioned leak-proof packaging (apply <strong>FREESHIP</strong> in bag for free shipping).</li>
                          <li><strong>Sealed Hygiene Policy:</strong> Unsealed fragrances cannot be exchanged or returned once the tamper-evident seal is broken.</li>
                          <li><strong>48-Hour Transit Breakage Replacement:</strong> If your bottle arrives damaged or leaking, share an unboxing video within 48 hours of delivery for an immediate free replacement.</li>
                        </ul>
                      ) : isPiercedJewelry ? (
                        <ul style={{ margin: 0, paddingLeft: "18px", marginBottom: "14px" }}>
                          <li>Insured Pan-India Express Shipping via Shiprocket in velvet keepsake boxes (apply <strong>FREESHIP</strong> in bag for free shipping).</li>
                          <li><strong>Pierced Jewelry Hygiene Rule:</strong> Earrings &amp; pierced ornaments are non-exchangeable once the hygiene seal is opened.</li>
                          <li><strong>Damaged Arrival Protection:</strong> Report transit damage within 48 hours with an unboxing video for a prompt replacement.</li>
                        </ul>
                      ) : (
                        <>
                          <ul style={{ margin: 0, paddingLeft: "18px", marginBottom: "14px" }}>
                            <li>Insured Pan-India Express Shipping via Shiprocket (apply code <strong>FREESHIP</strong> in your bag for free shipping).</li>
                            <li><strong>7-Day Exchange Only · No Returns:</strong> Request an automated colour or size exchange within 7 days of delivery via My Orders (refunds/returns are not offered after delivery).</li>
                            <li>
                              If the replacement product has a lower price, the difference is credited as store credit to your AVSARAA account.
                            </li>
                            <li>
                              If the replacement product has a higher price, you simply pay the difference.
                            </li>
                          </ul>

                          <p style={{ fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>Exchange Eligibility:</p>
                          <ul style={{ margin: 0, paddingLeft: "18px", color: "#6E5B4E" }}>
                            <li>Product must be unused, unwashed, and in original condition with tags intact.</li>
                            <li>Exchange request must be raised within 7 days of delivery via My Orders.</li>
                          </ul>
                        </>
                      )}

                      <div style={{ marginTop: "14px", paddingTop: "10px", borderTop: "1px dashed #E6DACF", display: "flex", gap: "16px", flexWrap: "wrap", fontSize: "12px" }}>
                        <Link href="/returns" target="_blank" rel="noopener noreferrer" style={{ color: "#866951", fontWeight: 600, textDecoration: "underline" }}>
                          View Exchange Policy →
                        </Link>
                        <Link href="/shipping" target="_blank" rel="noopener noreferrer" style={{ color: "#866951", fontWeight: 600, textDecoration: "underline" }}>
                          View Shipping Policy →
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* =========================================================================
                15. YOU MAY ALSO LIKE (Recommended Products)
               ========================================================================= */}
            {relatedProducts.length > 0 && (
              <section className="product-related-section" style={{ marginBottom: "40px" }} aria-label="You May Also Like">
                <div style={{ marginBottom: "16px" }}>
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 600,
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      color: "#866951",
                    }}
                  >
                    ✦ COMPLETE THE LOOK ✦
                  </span>
                  <h2
                    style={{
                      fontFamily: "var(--font-serif), Georgia, serif",
                      fontSize: "22px",
                      fontWeight: 500,
                      color: "#261B13",
                      marginTop: "2px",
                    }}
                  >
                    You May Also Like
                  </h2>
                </div>

                {relatedProducts[0] && (
                  <div
                    style={{
                      marginBottom: "16px",
                      padding: "14px 16px",
                      borderRadius: "14px",
                      border: "1px solid #DFD2C4",
                      backgroundColor: "#FFFFFF",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "12px",
                    }}
                  >
                    <div style={{ minWidth: "200px", flex: 1 }}>
                      <div style={{ fontSize: "10.5px", fontWeight: 700, color: "#866951", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                        ✦ Shop The Look · 2-Piece Ensemble
                      </div>
                      <div style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13", marginTop: "3px" }}>
                        {product.name} + {relatedProducts[0].name}
                      </div>
                      <div style={{ fontSize: "12px", color: "#5A4535", marginTop: "2px" }}>
                        Combined Price: <strong>₹{(Number(product.price) + Number(relatedProducts[0].price)).toLocaleString("en-IN")}</strong> · Earn{" "}
                        {Math.floor((Number(product.price) + Number(relatedProducts[0].price)) / 100)} Reward Points
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isCurrentVariantOutOfStock}
                      onClick={() => {
                        if (!validateVariantSelection()) return;
                        const currentCartItem: DetailedProduct = {
                          ...product,
                          price: product.price,
                          image_url: currentGalleryImg,
                          name: `${product.name} · ${selectedSize}${selectedColor && selectedColor !== "Default" ? ` · ${selectedColor}` : ""}`,
                        };
                        const rel = relatedProducts[0];
                        const relColor = rel.color_variants?.[0]?.name || "Default";
                        const relSize =
                          rel.color_variants?.[0]?.sizes?.find((s) => s.stock > 0)?.size ||
                          rel.available_sizes?.[0] ||
                          "Free Size";
                        const companionCartItem: DetailedProduct = {
                          ...rel,
                          name: `${rel.name} · ${relSize}${relColor && relColor !== "Default" ? ` · ${relColor}` : ""}`,
                        };
                        addToCart(currentCartItem, 1, { openCartDrawer: false });
                        addToCart(companionCartItem, 1, { openCartDrawer: true });
                      }}
                      style={{
                        padding: "10px 18px",
                        borderRadius: "999px",
                        border: "none",
                        backgroundColor: isCurrentVariantOutOfStock ? "#CFBEAD" : "#261B13",
                        color: "#FAF7F2",
                        fontSize: "12px",
                        fontWeight: 700,
                        cursor: isCurrentVariantOutOfStock ? "not-allowed" : "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      + Add 2-Piece Look to Bag
                    </button>
                  </div>
                )}

                <div
                  className="related-products-row"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(2, 1fr)",
                    gap: "14px",
                  }}
                >
                  {relatedProducts.map((rel) => (
                    <Link
                      key={rel.id}
                      href={`/products/${rel.id}`}
                      style={{
                        textDecoration: "none",
                        backgroundColor: "#FFFFFF",
                        borderRadius: "14px",
                        overflow: "hidden",
                        border: "1px solid #E8DED3",
                        display: "flex",
                        flexDirection: "column",
                        position: "relative",
                      }}
                    >
                      <div style={{ position: "relative", width: "100%", aspectRatio: "3 / 4", backgroundColor: "#F2EBE3" }}>
                        <Image
                          src={rel.image_url}
                          alt={rel.name}
                          fill
                          sizes="50vw"
                          style={{ objectFit: "cover", objectPosition: "center 20%" }}
                        />
                      </div>
                      <div style={{ padding: "12px", display: "flex", flexDirection: "column", flex: 1 }}>
                        <h4
                          style={{
                            fontFamily: "var(--font-serif), Georgia, serif",
                            fontSize: "14px",
                            fontWeight: 500,
                            color: "#261B13",
                            lineHeight: 1.3,
                            marginBottom: "6px",
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {rel.name}
                        </h4>
                        <div style={{ marginTop: "auto", display: "flex", alignItems: "baseline", gap: "6px" }}>
                          <span style={{ fontSize: "14px", fontWeight: 600, color: "#261B13" }}>
                            {formatINR(rel.price)}
                          </span>
                          {rel.mrp > rel.price && (
                            <span style={{ fontSize: "11px", color: "#8E7D70", textDecoration: "line-through" }}>
                              {formatINR(rel.mrp)}
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* =========================================================================
                16. CUSTOMER REVIEWS (Separate Section Near the Bottom of the Page)
               ========================================================================= */}
            <section
              id="customer-reviews"
              className="product-reviews-section"
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: "16px",
                border: "1px solid #E6DACF",
                padding: "24px 18px",
                marginBottom: "0px",
              }}
              aria-label="Customer Reviews"
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
                <div>
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 600,
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      color: "#866951",
                    }}
                  >
                    ✦ CUSTOMER REVIEWS ✦
                  </span>
                  <h2
                    style={{
                      fontFamily: "var(--font-serif), Georgia, serif",
                      fontSize: "22px",
                      fontWeight: 500,
                      color: "#261B13",
                      marginTop: "2px",
                    }}
                  >
                    Customer Reviews
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setIsWriteReviewOpen(true)}
                  aria-label="Write a Review"
                  style={{
                    padding: "8px 14px",
                    borderRadius: "6px",
                    backgroundColor: "#261B13",
                    color: "#FAF7F2",
                    fontSize: "11px",
                    fontWeight: 600,
                    letterSpacing: "0.06em",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  Write Review
                </button>
              </div>

              {/* Overall Rating Header */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "16px",
                  padding: "16px",
                  backgroundColor: "#FAF7F2",
                  borderRadius: "12px",
                  border: "1px solid #EADED2",
                  marginBottom: "20px",
                }}
              >
                {(() => {
                  const totalRev = reviews.length;
                  const avgScore =
                    totalRev > 0
                      ? (reviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / totalRev).toFixed(1)
                      : "0.0";
                  const pct = (stars: number) =>
                    totalRev > 0
                      ? Math.round((reviews.filter((r) => Math.round(Number(r.rating)) === stars).length / totalRev) * 100)
                      : 0;
                  const fivePct = pct(5);
                  const fourPct = pct(4);
                  const threePct = pct(3);

                  return (
                    <>
                      <div style={{ textAlign: "center", paddingRight: "16px", borderRight: "1px solid #E2D5C7" }}>
                        <div style={{ fontSize: "36px", fontWeight: 700, color: "#261B13", lineHeight: 1 }}>
                          {avgScore}
                        </div>
                        <div style={{ display: "flex", gap: "2px", justifyContent: "center", marginTop: "4px" }}>
                          {[1, 2, 3, 4, 5].map((s) => (
                            <StarIcon key={s} size={13} color="#C5A059" filled />
                          ))}
                        </div>
                        <div style={{ fontSize: "10.5px", color: "#8E7D70", marginTop: "4px" }}>
                          {reviewsLoading ? "Loading reviews..." : `${totalRev} Verified Reviews`}
                        </div>
                      </div>

                      {/* Rating Distribution Breakdown */}
                      <div style={{ flex: 1, fontSize: "11.5px", color: "#6E5B4E" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                          <span style={{ width: "35px" }}>5 Star</span>
                          <div style={{ flex: 1, height: "6px", backgroundColor: "#E6DACF", borderRadius: "3px", overflow: "hidden" }}>
                            <div style={{ width: `${fivePct}%`, height: "100%", backgroundColor: "#C5A059" }} />
                          </div>
                          <span style={{ width: "30px", textAlign: "right" }}>{fivePct}%</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                          <span style={{ width: "35px" }}>4 Star</span>
                          <div style={{ flex: 1, height: "6px", backgroundColor: "#E6DACF", borderRadius: "3px", overflow: "hidden" }}>
                            <div style={{ width: `${fourPct}%`, height: "100%", backgroundColor: "#C5A059" }} />
                          </div>
                          <span style={{ width: "30px", textAlign: "right" }}>{fourPct}%</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ width: "35px" }}>3 Star</span>
                          <div style={{ flex: 1, height: "6px", backgroundColor: "#E6DACF", borderRadius: "3px", overflow: "hidden" }}>
                            <div style={{ width: `${threePct}%`, height: "100%", backgroundColor: "#C5A059" }} />
                          </div>
                          <span style={{ width: "30px", textAlign: "right" }}>{threePct}%</span>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Customer Uploaded Photographs Strip (Requirement 16) */}
              {reviews.some((r) => r.photos && r.photos.length > 0) && (
              <div style={{ marginBottom: "20px" }}>
                <span style={{ fontSize: "12px", fontWeight: 600, color: "#261B13", display: "block", marginBottom: "8px" }}>
                  Customer Photographs ({reviews.flatMap((r) => r.photos || []).length})
                </span>
                <div style={{ display: "flex", gap: "10px", overflowX: "auto", paddingBottom: "4px" }}>
                  {reviews
                    .flatMap((r) => r.photos || [])
                    .map((photoUrl, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setViewingPhotoUrl(photoUrl)}
                        aria-label={`View customer photograph ${idx + 1}`}
                        style={{
                          position: "relative",
                          width: "72px",
                          height: "90px",
                          borderRadius: "8px",
                          overflow: "hidden",
                          flexShrink: 0,
                          backgroundColor: "#F2EBE3",
                          border: "1px solid #D8CABE",
                          cursor: "pointer",
                          padding: 0,
                        }}
                      >
                        <Image src={photoUrl} alt="Customer photo" fill sizes="72px" style={{ objectFit: "cover" }} />
                      </button>
                    ))}
                </div>
              </div>
              )}

              {/* Review Cards List */}
              {!reviewsLoading && reviews.length === 0 ? (
                <div
                  style={{
                    padding: "20px",
                    borderRadius: "12px",
                    backgroundColor: "#FAF7F2",
                    border: "1px dashed #D8CABE",
                    textAlign: "center",
                    fontSize: "13px",
                    color: "#6E5B4E",
                  }}
                >
                  No customer reviews yet.
                </div>
              ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    style={{
                      padding: "16px",
                      borderRadius: "12px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid #E6DACF",
                    }}
                  >
                    {/* Reviewer Header */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "13px", fontWeight: 600, color: "#261B13" }}>
                          {rev.customer_name}
                        </span>
                        {rev.verified_purchase && (
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: 600,
                              color: "#1E5E3A",
                              backgroundColor: "rgba(30,94,58,0.1)",
                              padding: "2px 6px",
                              borderRadius: "4px",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "3px",
                            }}
                          >
                            <CheckIcon size={10} color="#1E5E3A" />
                            Verified Purchase
                          </span>
                        )}
                      </div>
                      <span style={{ fontSize: "11px", color: "#8E7D70" }}>{rev.customer_city}</span>
                    </div>

                    {/* Stars */}
                    <div style={{ display: "flex", gap: "2px", marginBottom: "6px" }}>
                      {[...Array(rev.rating)].map((_, i) => (
                        <StarIcon key={i} size={12} color="#C5A059" filled />
                      ))}
                    </div>

                    {/* Review Title & Comment */}
                    {rev.title && (
                      <h4 style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                        {rev.title}
                      </h4>
                    )}
                    <p style={{ fontSize: "12.5px", color: "#4A3B30", lineHeight: 1.6, margin: 0 }}>
                      {rev.comment}
                    </p>

                    {/* Review Photos if attached */}
                    {rev.photos && rev.photos.length > 0 && (
                      <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
                        {rev.photos.map((pUrl, pIdx) => (
                          <div
                            key={pIdx}
                            onClick={() => setViewingPhotoUrl(pUrl)}
                            style={{
                              position: "relative",
                              width: "54px",
                              height: "68px",
                              borderRadius: "6px",
                              overflow: "hidden",
                              border: "1px solid #D8CABE",
                              cursor: "pointer",
                            }}
                          >
                            <Image
                              src={pUrl}
                              alt="Review attachment"
                              fill
                              sizes="54px"
                              style={{ objectFit: "cover" }}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              )}
            </section>
          </section>
        </div>
      </main>

      {/* =========================================================================
          MOBILE STICKY PURCHASE BAR (Requirement 9)
         ========================================================================= */}
      <div
        className={`product-mobile-sticky-bar ${showStickyBar ? "visible" : ""}`}
        style={{
          position: "fixed",
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 50,
          backgroundColor: "rgba(255, 255, 255, 0.98)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          borderTop: "1px solid #E6DACF",
          padding: "10px 16px calc(10px + env(safe-area-inset-bottom, 10px)) 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          boxShadow: "0 -6px 20px rgba(38,27,19,0.12)",
          transform: showStickyBar ? "translateY(0)" : "translateY(100%)",
          transition: "transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
          <div
            className="sticky-bar-thumb"
            style={{
              position: "relative",
              width: "42px",
              height: "52px",
              borderRadius: "6px",
              overflow: "hidden",
              backgroundColor: "#F2EBE3",
              flexShrink: 0,
            }}
          >
            <Image key={currentGalleryImg} src={currentGalleryImg} alt={product.name} fill sizes="42px" style={{ objectFit: "cover" }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: "12.5px",
                fontWeight: 600,
                color: "#261B13",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {product.name}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "2px" }}>
              <span style={{ fontSize: "14px", fontWeight: 700, color: "#261B13" }}>
                {formatINR(currentPrice)}
              </span>
              <span
                className="sticky-bar-size-badge"
                style={{
                  fontSize: "10px",
                  backgroundColor: "#F3ECE1",
                  color: "#6E5B4E",
                  padding: "2px 6px",
                  borderRadius: "4px",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  maxWidth: "96px",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {selectedSize
                  ? selectedSize.startsWith("Free Size")
                    ? "Free Size"
                    : selectedSize
                  : "Select Size"}
              </span>
            </div>
          </div>
        </div>

        <div className="sticky-bar-actions" style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
          {/* Sticky Bar Quantity Stepper */}
          <div
            className="sticky-bar-stepper"
            style={{
              display: "inline-flex",
              alignItems: "center",
              border: "1px solid #CFBEAD",
              borderRadius: "10px",
              backgroundColor: "#FAF7F2",
              height: "44px",
              overflow: "hidden",
            }}
          >
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              disabled={quantity <= 1}
              aria-label="Decrease quantity"
              style={{
                width: "30px",
                height: "100%",
                border: "none",
                background: "none",
                color: quantity <= 1 ? "#C0B2A4" : "#261B13",
                fontSize: "16px",
                fontWeight: 700,
                cursor: quantity <= 1 ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              -
            </button>
            <span
              style={{
                minWidth: "22px",
                textAlign: "center",
                fontSize: "13px",
                fontWeight: 700,
                color: isCurrentVariantOutOfStock ? "#8A181A" : "#261B13",
              }}
            >
              {effectiveQuantity}
            </span>
            <button
              type="button"
              onClick={() =>
                setQuantity((q) => {
                  const maxStock = Math.min(currentVariantStock, 10);
                  return Math.min(maxStock, q + 1);
                })
              }
              disabled={isCurrentVariantOutOfStock || effectiveQuantity >= currentVariantStock}
              aria-label="Increase quantity"
              style={{
                width: "30px",
                height: "100%",
                border: "none",
                background: "none",
                color:
                  isCurrentVariantOutOfStock || effectiveQuantity >= currentVariantStock
                    ? "#C0B2A4"
                    : "#261B13",
                fontSize: "16px",
                fontWeight: 700,
                cursor:
                  isCurrentVariantOutOfStock || quantity >= currentVariantStock
                    ? "not-allowed"
                    : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              +
            </button>
          </div>

          <button
            type="button"
            onClick={handleAddToCart}
            disabled={isCurrentVariantOutOfStock}
            aria-label="Add to Bag Sticky"
            className="btn-shine sticky-bar-btn"
            style={{
              height: "44px",
              padding: "0 12px",
              borderRadius: "10px",
              backgroundColor: isCurrentVariantOutOfStock ? "#F7F2EE" : isAddedToCart ? "#1E5E3A" : "#FFFFFF",
              color: isCurrentVariantOutOfStock ? "#866951" : isAddedToCart ? "#FAF7F2" : "#261B13",
              border: isCurrentVariantOutOfStock ? "1px solid #CFBEAD" : "1px solid #CFBEAD",
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              cursor: isCurrentVariantOutOfStock ? "not-allowed" : "pointer",
              whiteSpace: "nowrap",
              transition: "all 0.2s ease",
            }}
          >
            {isCurrentVariantOutOfStock ? "SOLD OUT" : isAddedToCart ? "ADDED ✓" : "ADD TO BAG"}
          </button>
          <button
            type="button"
            onClick={handleBuyNow}
            disabled={isCurrentVariantOutOfStock}
            aria-label="Buy Now Sticky"
            className="btn-shine sticky-bar-btn"
            style={{
              height: "44px",
              padding: "0 14px",
              borderRadius: "10px",
              backgroundColor: isCurrentVariantOutOfStock ? "#E6DACF" : "#261B13",
              color: isCurrentVariantOutOfStock ? "#866951" : "#FAF7F2",
              border: isCurrentVariantOutOfStock ? "1px solid #CFBEAD" : "1px solid rgba(197, 160, 89, 0.45)",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              cursor: isCurrentVariantOutOfStock ? "not-allowed" : "pointer",
              whiteSpace: "nowrap",
              boxShadow: "0 2px 10px rgba(38,27,19,0.18)",
            }}
          >
            BUY NOW
          </button>
        </div>
      </div>

      {/* =========================================================================
          SIZE GUIDE & HOW TO MEASURE POPUP MODAL (Requirement 6)
         ========================================================================= */}
      {isSizeGuideOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            backgroundColor: "rgba(38, 27, 19, 0.7)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
          }}
          onClick={() => setIsSizeGuideOpen(false)}
        >
          <div
            style={{
              backgroundColor: "#FAF7F2",
              width: "100%",
              maxWidth: "600px",
              maxHeight: "90dvh",
              overflowY: "auto",
              overscrollBehavior: "contain",
              borderTopLeftRadius: "24px",
              borderTopRightRadius: "24px",
              padding: "20px 20px 36px 20px",
              boxShadow: "0 -10px 40px rgba(0,0,0,0.25)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Grab handle indicator */}
            <div style={{ width: "36px", height: "4px", backgroundColor: "#D8CABE", borderRadius: "2px", margin: "0 auto 16px auto" }} />

            {/* Modal Header */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: "#866951" }}>
                  ✦ SIZE & FIT GUIDE ✦
                </span>
                <h3 style={{ fontFamily: "var(--font-serif), Georgia, serif", fontSize: "22px", fontWeight: 500, color: "#261B13", margin: "2px 0 0 0" }}>
                  Size &amp; Measurement Guide
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSizeGuideOpen(false)}
                aria-label="Close size guide"
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "50%",
                  border: "none",
                  backgroundColor: "#EADED2",
                  color: "#261B13",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <CloseIcon size={16} />
              </button>
            </div>

            {/* Category Tab Selector inside Guide */}
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "16px" }}>
              {[
                { id: "standard", label: "Kurtas & Dresses" },
                { id: "saree", label: "Sarees" },
                { id: "mens", label: "Men's Kurtas" },
                { id: "jewelry", label: "Jewelry Fit" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSizeGuideTab(tab.id as "standard" | "saree" | "mens" | "jewelry")}
                  style={{
                    flex: "1 1 110px",
                    padding: "8px",
                    borderRadius: "8px",
                    border: sizeGuideTab === tab.id ? "1.5px solid #261B13" : "1px solid #D8CABE",
                    backgroundColor: sizeGuideTab === tab.id ? "#261B13" : "#FFFFFF",
                    color: sizeGuideTab === tab.id ? "#FAF7F2" : "#261B13",
                    fontSize: "11.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {sizeGuideTab === "standard" ? (
              <>
                {/* Measurement Unit Toggle (Inches vs Centimeters) */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
                  <span style={{ fontSize: "12px", color: "#6E5B4E" }}>Garment body measurements</span>
                  <div
                    style={{
                      display: "inline-flex",
                      backgroundColor: "#EADED2",
                      borderRadius: "20px",
                      padding: "2px",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setIsUnitInches(true)}
                      style={{
                        padding: "4px 12px",
                        borderRadius: "16px",
                        border: "none",
                        backgroundColor: isUnitInches ? "#261B13" : "transparent",
                        color: isUnitInches ? "#FAF7F2" : "#6E5B4E",
                        fontSize: "11.5px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Inches (in)
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsUnitInches(false)}
                      style={{
                        padding: "4px 12px",
                        borderRadius: "16px",
                        border: "none",
                        backgroundColor: !isUnitInches ? "#261B13" : "transparent",
                        color: !isUnitInches ? "#FAF7F2" : "#6E5B4E",
                        fontSize: "11.5px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      CM (cm)
                    </button>
                  </div>
                </div>

                {/* Measurement Chart Table */}
                <div style={{ overflowX: "auto", marginBottom: "24px", borderRadius: "10px", border: "1px solid #E6DACF" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "center", fontSize: "12.5px" }}>
                    <thead>
                      <tr style={{ backgroundColor: "#261B13", color: "#FAF7F2" }}>
                        <th style={{ padding: "10px 8px", fontWeight: 600 }}>Size</th>
                        <th style={{ padding: "10px 8px", fontWeight: 600 }}>Bust</th>
                        <th style={{ padding: "10px 8px", fontWeight: 600 }}>Waist</th>
                        <th style={{ padding: "10px 8px", fontWeight: 600 }}>Hip</th>
                        <th style={{ padding: "10px 8px", fontWeight: 600 }}>Length</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sizeMeasurements.map((m, idx) => (
                        <tr
                          key={m.size}
                          style={{
                            backgroundColor: idx % 2 === 0 ? "#FFFFFF" : "#FAF7F2",
                            borderBottom: "1px solid #EEDFCE",
                          }}
                        >
                          <td style={{ padding: "10px 8px", fontWeight: 700, color: "#261B13" }}>{m.size}</td>
                          <td style={{ padding: "10px 8px", color: "#4A3B30" }}>{m.bust}</td>
                          <td style={{ padding: "10px 8px", color: "#4A3B30" }}>{m.waist}</td>
                          <td style={{ padding: "10px 8px", color: "#4A3B30" }}>{m.hip}</td>
                          <td style={{ padding: "10px 8px", color: "#4A3B30" }}>{m.length}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : sizeGuideTab === "mens" ? (
              <div style={{ overflowX: "auto", marginBottom: "24px", borderRadius: "10px", border: "1px solid #E6DACF" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "center", fontSize: "12.5px" }}>
                  <thead>
                    <tr style={{ backgroundColor: "#261B13", color: "#FAF7F2" }}>
                      <th style={{ padding: "10px 8px", fontWeight: 600 }}>Size</th>
                      <th style={{ padding: "10px 8px", fontWeight: 600 }}>Chest</th>
                      <th style={{ padding: "10px 8px", fontWeight: 600 }}>Shoulder</th>
                      <th style={{ padding: "10px 8px", fontWeight: 600 }}>Kurta Length</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { size: "38 (S)", chest: "38″", shoulder: "17″", len: "40″" },
                      { size: "40 (M)", chest: "40″", shoulder: "17.75″", len: "41″" },
                      { size: "42 (L)", chest: "42″", shoulder: "18.5″", len: "42″" },
                      { size: "44 (XL)", chest: "44″", shoulder: "19.25″", len: "43″" },
                      { size: "46 (XXL)", chest: "46″", shoulder: "20″", len: "44″" },
                    ].map((row, idx) => (
                      <tr key={row.size} style={{ backgroundColor: idx % 2 === 0 ? "#FFFFFF" : "#FAF7F2", borderBottom: "1px solid #EEDFCE" }}>
                        <td style={{ padding: "10px 8px", fontWeight: 700, color: "#261B13" }}>{row.size}</td>
                        <td style={{ padding: "10px 8px", color: "#4A3B30" }}>{row.chest}</td>
                        <td style={{ padding: "10px 8px", color: "#4A3B30" }}>{row.shoulder}</td>
                        <td style={{ padding: "10px 8px", color: "#4A3B30" }}>{row.len}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : sizeGuideTab === "jewelry" ? (
              <div
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: "12px",
                  border: "1px solid #E6DACF",
                  padding: "16px",
                  marginBottom: "20px",
                  fontSize: "13px",
                  color: "#4A3B30",
                  lineHeight: 1.7,
                }}
              >
                <h4 style={{ margin: "0 0 8px 0", color: "#261B13", fontSize: "15px" }}>Bangle &amp; Necklace Fit Guide</h4>
                <div>✦ <strong>Bangle Size 2.4:</strong> 2.25 in inner diameter (57.2 mm)</div>
                <div>✦ <strong>Bangle Size 2.6:</strong> 2.37 in inner diameter (60.3 mm)</div>
                <div>✦ <strong>Bangle Size 2.8:</strong> 2.50 in inner diameter (63.5 mm)</div>
                <div>✦ <strong>Chokers &amp; Sets:</strong> Adjustable silk dori cord fits all necklines comfortably</div>
              </div>
            ) : (
              <div
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: "12px",
                  border: "1px solid #E6DACF",
                  padding: "16px",
                  marginBottom: "20px",
                  fontSize: "13px",
                  color: "#4A3B30",
                  lineHeight: 1.6,
                }}
              >
                <h4 style={{ margin: "0 0 8px 0", color: "#261B13", fontSize: "15px" }}>Saree Dimensions &amp; Fit</h4>
                <div>✦ <strong>Saree Length:</strong> 5.5 Meters standard graceful drape</div>
                <div>✦ <strong>Saree Width:</strong> 44–45 Inches (fits all heights comfortably)</div>
                <div>✦ <strong>Blouse Piece:</strong> 0.8 Meters unstitched matching running fabric</div>
                <div>✦ <strong>Finishing:</strong> Fall and Pico pre-stitched with care</div>
              </div>
            )}

            {/* "How to Measure Yourself for the Perfect Fit" Guide Section */}
            <div
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: "14px",
                border: "1px solid #E6DACF",
                padding: "16px",
                marginBottom: "16px",
              }}
            >
              <h4
                style={{
                  fontFamily: "var(--font-serif), Georgia, serif",
                  fontSize: "17px",
                  fontWeight: 600,
                  color: "#261B13",
                  margin: "0 0 6px 0",
                }}
              >
                How to Measure Yourself for the Perfect Fit
              </h4>
              <p style={{ fontSize: "12px", color: "#6E5B4E", margin: "0 0 12px 0", lineHeight: 1.45 }}>
                Not sure about your size? Follow our tailored measurement guide to find your ideal fit.
              </p>

              {/* Atelier Visual Measurement Guide Card */}
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  borderRadius: "10px",
                  overflow: "hidden",
                  backgroundColor: "#261B13",
                  color: "#FAF7F2",
                  padding: "18px 16px",
                  border: "1px solid #C4AB94",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px", borderBottom: "1px solid rgba(196, 171, 148, 0.3)", paddingBottom: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "16px" }}>📏</span>
                    <span style={{ fontSize: "12.5px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "#E0CDBC" }}>
                      Bespoke Fitting Standard
                    </span>
                  </div>
                  <span style={{ fontSize: "11px", color: "#C4AB94", fontStyle: "italic" }}>
                    Artisan Master Craftsmen
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "11.5px", lineHeight: 1.45 }}>
                  <div style={{ backgroundColor: "rgba(255,255,255,0.06)", padding: "10px 12px", borderRadius: "6px" }}>
                    <div style={{ fontWeight: 600, color: "#E0CDBC", marginBottom: "3px" }}>1. Bust & Torso</div>
                    <div style={{ color: "rgba(255,255,255,0.8)" }}>Keep tape comfortably snug across fullest bust line.</div>
                  </div>
                  <div style={{ backgroundColor: "rgba(255,255,255,0.06)", padding: "10px 12px", borderRadius: "6px" }}>
                    <div style={{ fontWeight: 600, color: "#E0CDBC", marginBottom: "3px" }}>2. Natural Waist</div>
                    <div style={{ color: "rgba(255,255,255,0.8)" }}>Measure 1 inch above navel where blouse waistband rests.</div>
                  </div>
                  <div style={{ backgroundColor: "rgba(255,255,255,0.06)", padding: "10px 12px", borderRadius: "6px" }}>
                    <div style={{ fontWeight: 600, color: "#E0CDBC", marginBottom: "3px" }}>3. Petticoat / Hip</div>
                    <div style={{ color: "rgba(255,255,255,0.8)" }}>Stand feet together; measure around widest hips.</div>
                  </div>
                  <div style={{ backgroundColor: "rgba(255,255,255,0.06)", padding: "10px 12px", borderRadius: "6px" }}>
                    <div style={{ fontWeight: 600, color: "#E0CDBC", marginBottom: "3px" }}>4. Blouse Length</div>
                    <div style={{ color: "rgba(255,255,255,0.8)" }}>Shoulder apex down to back hem (standard 14–15 in).</div>
                  </div>
                </div>
              </div>

              {/* Quick Measure Guidelines */}
              <div style={{ marginTop: "14px", display: "flex", flexDirection: "column", gap: "8px", fontSize: "11.5px", color: "#4A3B30" }}>
                <div><strong>1. Bust:</strong> Measure across the fullest part of your bust with tape parallel to floor.</div>
                <div><strong>2. Waist:</strong> Measure around your natural waistline, about an inch above the navel.</div>
                <div><strong>3. Hip:</strong> Stand with feet together and measure around the fullest part of your hips.</div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsSizeGuideOpen(false)}
              style={{
                width: "100%",
                height: "46px",
                borderRadius: "8px",
                backgroundColor: "#261B13",
                color: "#FAF7F2",
                border: "none",
                fontSize: "12.5px",
                fontWeight: 600,
                letterSpacing: "0.08em",
                cursor: "pointer",
              }}
            >
              GOT IT, SELECT MY SIZE
            </button>
          </div>
        </div>
      )}

      {/* =========================================================================
          FULL-SCREEN IMAGE ZOOM MODAL (Requirement 2 with scale toggle)
         ========================================================================= */}
      {isZoomOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Product image zoom lightbox"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 110,
            backgroundColor: "rgba(0,0,0,0.95)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
          }}
          onClick={() => setIsZoomOpen(false)}
        >
          {/* Top Controls */}
          <div
            style={{
              position: "absolute",
              top: "16px",
              left: "16px",
              right: "16px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              zIndex: 120,
            }}
          >
            <span style={{ color: "#FAF7F2", fontSize: "13px", fontWeight: 600 }}>
              {safeImageIndex + 1} / {activeGalleryImages.length}
              {zoomScale > 1 && " · Drag to pan"}
            </span>

            {/* Scale toggle controls */}
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomScale((s) => {
                    const next = s >= 2.5 ? 1 : s + 0.75;
                    if (next === 1) setZoomOffset({ x: 0, y: 0 });
                    return next;
                  });
                }}
                style={{
                  padding: "6px 12px",
                  borderRadius: "16px",
                  backgroundColor: "rgba(255,255,255,0.2)",
                  color: "#FFFFFF",
                  border: "none",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {zoomScale.toFixed(1)}x Zoom
              </button>

              <button
                type="button"
                onClick={() => setIsZoomOpen(false)}
                aria-label="Close Zoom"
                style={{
                  width: "40px",
                  height: "40px",
                  borderRadius: "50%",
                  backgroundColor: "rgba(255,255,255,0.2)",
                  color: "#FFFFFF",
                  border: "none",
                  fontSize: "18px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <CloseIcon size={18} color="#FFFFFF" />
              </button>
            </div>
          </div>

          <div
            style={{
              position: "relative",
              width: "92dvw",
              height: "82dvh",
              maxHeight: "900px",
              overflow: "hidden",
              cursor: zoomScale > 1 ? (isDraggingZoom ? "grabbing" : "grab") : "zoom-in",
              touchAction: "none",
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (zoomScale === 1) {
                setZoomScale(1.75);
              }
            }}
            onPointerDown={(e) => {
              if (zoomScale <= 1) return;
              setIsDraggingZoom(true);
              zoomDragStartRef.current = {
                x: e.clientX,
                y: e.clientY,
                origX: zoomOffset.x,
                origY: zoomOffset.y,
              };
            }}
            onPointerMove={(e) => {
              if (!isDraggingZoom || !zoomDragStartRef.current) return;
              const dx = e.clientX - zoomDragStartRef.current.x;
              const dy = e.clientY - zoomDragStartRef.current.y;
              setZoomOffset({
                x: Math.max(-280, Math.min(280, zoomDragStartRef.current.origX + dx)),
                y: Math.max(-280, Math.min(280, zoomDragStartRef.current.origY + dy)),
              });
            }}
            onPointerUp={() => {
              setIsDraggingZoom(false);
              zoomDragStartRef.current = null;
            }}
            onPointerCancel={() => {
              setIsDraggingZoom(false);
              zoomDragStartRef.current = null;
            }}
          >
            <Image
              key={currentGalleryImg}
              src={currentGalleryImg}
              alt={product.name}
              fill
              sizes="100vw"
              draggable={false}
              style={{
                objectFit: "contain",
                transform: `translate(${zoomOffset.x}px, ${zoomOffset.y}px) scale(${zoomScale})`,
                transition: isDraggingZoom ? "none" : "transform 0.25s ease",
              }}
            />
          </div>
        </div>
      )}

      {/* =========================================================================
          PATRON REVIEW PHOTO VIEWER MODAL
         ========================================================================= */}
      {viewingPhotoUrl && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 120,
            backgroundColor: "rgba(0,0,0,0.92)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
          onClick={() => setViewingPhotoUrl(null)}
        >
          <div
            style={{
              position: "relative",
              width: "90vw",
              maxWidth: "500px",
              height: "70vh",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setViewingPhotoUrl(null)}
              aria-label="Close photo"
              style={{
                position: "absolute",
                top: "-44px",
                right: "0",
                width: "36px",
                height: "36px",
                borderRadius: "50%",
                backgroundColor: "rgba(255,255,255,0.2)",
                color: "#FFFFFF",
                border: "none",
                cursor: "pointer",
              }}
            >
              ✕
            </button>
            <Image
              src={viewingPhotoUrl}
              alt="Customer review photo"
              fill
              sizes="90vw"
              style={{ objectFit: "contain" }}
            />
          </div>
        </div>
      )}

      {/* =========================================================================
          WRITE A REVIEW MODAL (Requirement 16)
         ========================================================================= */}
      {isWriteReviewOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            backgroundColor: "rgba(38, 27, 19, 0.7)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
          onClick={() => setIsWriteReviewOpen(false)}
        >
          <div
            style={{
              backgroundColor: "#FAF7F2",
              width: "100%",
              maxWidth: "520px",
              borderRadius: "18px",
              padding: "24px",
              boxShadow: "0 20px 50px rgba(0,0,0,0.3)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h3 style={{ fontFamily: "var(--font-serif), Georgia, serif", fontSize: "20px", fontWeight: 600, color: "#261B13", margin: 0 }}>
                Write a Review
              </h3>
              <button
                type="button"
                onClick={() => setIsWriteReviewOpen(false)}
                style={{ background: "none", border: "none", color: "#261B13", cursor: "pointer" }}
              >
                <CloseIcon size={18} />
              </button>
            </div>

            {reviewSubmitted ? (
              <div style={{ textAlign: "center", padding: "30px 0" }}>
                <div style={{ fontSize: "36px", marginBottom: "8px" }}>✦</div>
                <div style={{ fontSize: "16px", fontWeight: 600, color: "#1E5E3A" }}>Thank you!</div>
                <div style={{ fontSize: "13px", color: "#6E5B4E", marginTop: "4px" }}>
                  Your review has been received and submitted.
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitReview} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {/* Rating Stars */}
                <div>
                  <label style={{ fontSize: "12px", fontWeight: 600, color: "#261B13", display: "block", marginBottom: "4px" }}>
                    Overall Rating
                  </label>
                  <div style={{ display: "flex", gap: "6px" }}>
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setNewReviewForm({ ...newReviewForm, rating: s })}
                        style={{ background: "none", border: "none", cursor: "pointer", padding: "2px" }}
                      >
                        <StarIcon size={24} color={s <= newReviewForm.rating ? "#C5A059" : "#D0C3B5"} filled />
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: 600, color: "#261B13", display: "block", marginBottom: "4px" }}>
                    Your Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newReviewForm.name}
                    onChange={(e) => setNewReviewForm({ ...newReviewForm, name: e.target.value })}
                    placeholder="e.g. Priya Sharma"
                    style={{
                      width: "100%",
                      height: "40px",
                      padding: "0 12px",
                      borderRadius: "6px",
                      border: "1px solid #D8CABE",
                      backgroundColor: "#FFFFFF",
                      fontSize: "13px",
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: 600, color: "#261B13", display: "block", marginBottom: "4px" }}>
                    City
                  </label>
                  <input
                    type="text"
                    value={newReviewForm.city}
                    onChange={(e) => setNewReviewForm({ ...newReviewForm, city: e.target.value })}
                    placeholder="e.g. Bangalore"
                    style={{
                      width: "100%",
                      height: "40px",
                      padding: "0 12px",
                      borderRadius: "6px",
                      border: "1px solid #D8CABE",
                      backgroundColor: "#FFFFFF",
                      fontSize: "13px",
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: 600, color: "#261B13", display: "block", marginBottom: "4px" }}>
                    Review Headline
                  </label>
                  <input
                    type="text"
                    value={newReviewForm.title}
                    onChange={(e) => setNewReviewForm({ ...newReviewForm, title: e.target.value })}
                    placeholder={
                      isPerfumeProduct
                        ? "e.g. Rich saffron opening & lasting sandalwood trail"
                        : isJewelryProduct
                        ? "e.g. Intricate kundan craft & feather-light comfort"
                        : "e.g. Breathtaking drape & gold finish"
                    }
                    style={{
                      width: "100%",
                      height: "40px",
                      padding: "0 12px",
                      borderRadius: "6px",
                      border: "1px solid #D8CABE",
                      backgroundColor: "#FFFFFF",
                      fontSize: "13px",
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: 600, color: "#261B13", display: "block", marginBottom: "4px" }}>
                    Detailed Comments
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={newReviewForm.comment}
                    onChange={(e) => setNewReviewForm({ ...newReviewForm, comment: e.target.value })}
                    placeholder={
                      isPerfumeProduct
                        ? "Describe the scent notes, longevity, projection, and bottle presentation..."
                        : isJewelryProduct
                        ? "Describe the plating finish, stone detail, weight, and festive styling..."
                        : "Describe the fabric quality, stitching, drape, and overall celebration experience..."
                    }
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "6px",
                      border: "1px solid #D8CABE",
                      backgroundColor: "#FFFFFF",
                      fontSize: "13px",
                      resize: "none",
                    }}
                  />
                </div>

                {/* Customer Photo Upload Section */}
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "4px" }}>
                    <label style={{ fontSize: "12px", fontWeight: 600, color: "#261B13" }}>
                      Upload Customer Photos (Optional)
                    </label>
                    <span style={{ fontSize: "11px", color: "#8E7D70" }}>
                      {newReviewForm.photos.length}/3 photos
                    </span>
                  </div>
                  <p style={{ fontSize: "11px", color: "#6E5B4E", margin: "0 0 8px" }}>
                    {isPerfumeProduct
                      ? "Share photos of the flacon and packaging to help fellow fragrance lovers."
                      : isJewelryProduct
                      ? "Share photos wearing or styling this piece to help fellow shoppers see the finish and scale."
                      : "Share photos of yourself wearing this outfit to help other customers see the drape, fabric texture, and fit."}
                  </p>

                  <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                    {/* Render Uploaded Photo Thumbnails */}
                    {newReviewForm.photos.map((pUrl, pIdx) => (
                      <div
                        key={pIdx}
                        style={{
                          position: "relative",
                          width: "60px",
                          height: "75px",
                          borderRadius: "8px",
                          overflow: "hidden",
                          border: "1px solid #D8CABE",
                          backgroundColor: "#F2EBE3",
                        }}
                      >
                        <Image
                          src={pUrl}
                          alt={`Uploaded review photo ${pIdx + 1}`}
                          fill
                          sizes="60px"
                          style={{ objectFit: "cover" }}
                        />
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(pIdx)}
                          title="Remove photo"
                          style={{
                            position: "absolute",
                            top: "3px",
                            right: "3px",
                            width: "18px",
                            height: "18px",
                            borderRadius: "50%",
                            backgroundColor: "rgba(38, 27, 19, 0.85)",
                            color: "#FAF7F2",
                            border: "none",
                            fontSize: "10px",
                            fontWeight: 700,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            padding: 0,
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    ))}

                    {/* Upload Trigger Button */}
                    {newReviewForm.photos.length < 3 && (
                      <button
                        type="button"
                        onClick={() => reviewFileInputRef.current?.click()}
                        disabled={uploadingPhoto}
                        style={{
                          width: "60px",
                          height: "75px",
                          borderRadius: "8px",
                          border: "1.5px dashed #C5A059",
                          backgroundColor: "rgba(197, 160, 89, 0.08)",
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "4px",
                          cursor: uploadingPhoto ? "not-allowed" : "pointer",
                          color: "#866951",
                          fontSize: "10px",
                          fontWeight: 500,
                          transition: "all 0.15s ease",
                        }}
                      >
                        {uploadingPhoto ? (
                          <SpinnerIcon size={16} color="#866951" />
                        ) : (
                          <>
                            <PlusIcon size={16} color="#866951" />
                            <span>Add Photo</span>
                          </>
                        )}
                      </button>
                    )}

                    <input
                      ref={reviewFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/jpg"
                      style={{ display: "none" }}
                      onChange={handlePhotoSelected}
                    />
                  </div>

                  {uploadError && (
                    <div style={{ color: "#8A1818", fontSize: "11px", marginTop: "4px" }}>
                      {uploadError}
                    </div>
                  )}
                </div>

                {reviewError && (
                  <div
                    role="alert"
                    style={{
                      color: "#8A1818",
                      backgroundColor: "rgba(184, 80, 66, 0.08)",
                      border: "1px solid rgba(184, 80, 66, 0.25)",
                      borderRadius: "6px",
                      padding: "8px 10px",
                      fontSize: "12px",
                    }}
                  >
                    {reviewError}
                  </div>
                )}

                <button
                  type="submit"
                  style={{
                    height: "46px",
                    borderRadius: "8px",
                    backgroundColor: "#261B13",
                    color: "#FAF7F2",
                    border: "none",
                    fontSize: "12px",
                    fontWeight: 600,
                    letterSpacing: "0.08em",
                    cursor: "pointer",
                    marginTop: "6px",
                  }}
                >
                  SUBMIT VERIFIED REVIEW
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          17. FOOTER
         ========================================================================= */}
      <Footer />
    </div>
  );
}
