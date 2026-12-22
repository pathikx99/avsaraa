"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import AvsaraaLogo from "@/components/AvsaraaLogo";
import SectionVisibilityCard from "@/components/admin/SectionVisibilityCard";
import { supabase } from "@/lib/supabaseClient";
import type { User } from "@supabase/supabase-js";
import {
  UserIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  PlusIcon,
  EditIcon,
  TrashIcon,
  SearchIcon,
  CloseIcon,
  EyeIcon,
  SpinnerIcon,
  CheckIcon,
  MailIcon,
  CameraIcon,
  StarIcon,
  DeliveryVanIcon,
  TagIcon,
  DiamondCrownIcon,
  RefreshIcon,
} from "@/components/Icons";
import { AdminUser, CustomerProfile, ContactInquiry, NewsletterSubscriber, ProductReview } from "@/types/admin";
import {
  Product,
  ProductCategory,
  ProductSizeChart,
  PRODUCT_CATEGORIES,
  WOMEN_APPAREL_CATEGORIES,
  SECONDARY_SECTION_CATEGORIES,
  SUBCATEGORIES_BY_SECTION,
  OCCASIONS_LIST,
  OFFER_BADGE_OPTIONS,
  GST_RATE_OPTIONS,
  HSN_CODE_PRESETS,
} from "@/types/product";
import { Order } from "@/types/order";
import type { WaitlistRow, WaitlistSummaryItem } from "@/components/admin/AdminWaitlistModal";
import type { AdminTabKey } from "@/components/admin/AdminCommandPalette";
import type { AdminColorVariant } from "@/components/admin/VariantBuilderSection";
import SizeChartEditorSection from "@/components/admin/SizeChartEditorSection";
import ReviewAdminModal from "@/components/admin/ReviewAdminModal";
import { isSuperAdminUser } from "@/lib/adminConstants";
import { extractTrailingSequence, formatColorSkuCode, formatVariantSku } from "@/lib/idGenerator";
import { prepareImageForUpload, readUploadResponse } from "@/lib/clientImageUpload";
import {
  getProductCategories,
  getProductDetailRows,
  getProductSubcategories,
  normalizeProduct,
  parseDescriptionToDetailRows,
  productMatchesCategory,
  reorderStringList,
  serializeDetailRowsToSummary,
} from "@/lib/productUtils";

const AdminTabLoader = () => (
  <div
    style={{
      backgroundColor: "#FFFFFF",
      border: "1px solid #E8DED3",
      borderRadius: "14px",
      padding: "48px 24px",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "10px",
      color: "#866951",
      fontSize: "13.5px",
    }}
  >
    <SpinnerIcon size={18} color="#866951" />
    <span>Loading section...</span>
  </div>
);

const OrdersAdminTab = dynamic(() => import("@/components/admin/OrdersAdminTab"), { ssr: false, loading: AdminTabLoader });
const CouponsAdminTab = dynamic(() => import("@/components/admin/CouponsAdminTab"), { ssr: false, loading: AdminTabLoader });
const AnalyticsAdminTab = dynamic(() => import("@/components/admin/AnalyticsAdminTab"), { ssr: false, loading: AdminTabLoader });
const ProductsAdminTab = dynamic(() => import("@/components/admin/ProductsAdminTab"), { ssr: false, loading: AdminTabLoader });
const CustomersAdminTab = dynamic(() => import("@/components/admin/CustomersAdminTab"), { ssr: false, loading: AdminTabLoader });
const AuditLogsAdminTab = dynamic(() => import("@/components/admin/AuditLogsAdminTab"), { ssr: false, loading: AdminTabLoader });
const AdminWaitlistModal = dynamic(() => import("@/components/admin/AdminWaitlistModal"), { ssr: false });
const AdminCommandPalette = dynamic(() => import("@/components/admin/AdminCommandPalette"), { ssr: false });
const VariantBuilderSection = dynamic(() => import("@/components/admin/VariantBuilderSection"), { ssr: false });

// Single Super Admin Default
const DEFAULT_SUPER_ADMIN: AdminUser = {
  id: "adm-001",
  full_name: "Avsaraa Admin",
  email: "",
  role: "Super Admin",
  department: "Executive Leadership",
  phone_number: "",
  status: "Active",
  permissions: [
    "all:super_admin",
    "products:manage",
    "customers:manage",
    "inquiries:manage",
    "database:governance",
    "system:admin",
  ],
  notes: "Master Super Administrator account.",
  last_active: new Date().toISOString(),
  created_at: new Date().toISOString(),
};

export default function AdminDashboardPage() {
  // Navigation tabs - Orders & Fulfillment, Customer Accounts, etc.
  const [activeTab, setActiveTab] = useState<AdminTabKey>("analytics");

  // Authentication & Security State
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [authGatePassword, setAuthGatePassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authGateError, setAuthGateError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [showSessionExpiredModal, setShowSessionExpiredModal] = useState(false);
  const [sessionReauthPassword, setSessionReauthPassword] = useState("");
  const [showSessionReauthPassword, setShowSessionReauthPassword] = useState(false);
  const [sessionReauthError, setSessionReauthError] = useState<string | null>(null);
  const [isReauthing, setIsReauthing] = useState(false);

  // Platform Data
  const [superAdmin, setSuperAdmin] = useState<AdminUser>(DEFAULT_SUPER_ADMIN);
  const [customerProfiles, setCustomerProfiles] = useState<CustomerProfile[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [inquiries, setInquiries] = useState<ContactInquiry[]>([]);
  const [subscribers, setSubscribers] = useState<NewsletterSubscriber[]>([]);
  const [adminOrders, setAdminOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: "success" | "error" | "info" } | null>(null);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [inquiryStatusFilter, setInquiryStatusFilter] = useState<string>("ALL");
  const [reviewFilter, setReviewFilter] = useState<"ALL" | "WITH_MEDIA" | "5_STAR" | "FLAGGED">("ALL");

  // Reviews Modals & Actions
  const [isDeletingReviewId, setIsDeletingReviewId] = useState<string | null>(null);
  const [previewMediaModal, setPreviewMediaModal] = useState<{ url: string; title?: string } | null>(null);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [editingReview, setEditingReview] = useState<ProductReview | null>(null);

  // Modals state for Products
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null);
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);

  // Modals state for Customers & CRM
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerProfile | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<CustomerProfile | null>(null);
  const [viewingCustomer, setViewingCustomer] = useState<CustomerProfile | null>(null);
  const [customerSegmentFilter, setCustomerSegmentFilter] = useState<string>("ALL");
  const [customerDetailSubTab, setCustomerDetailSubTab] = useState<"orders" | "addresses" | "inquiries" | "notes">("orders");
  const [crmNoteDraft, setCrmNoteDraft] = useState("");
  const [isSavingCrmNote, setIsSavingCrmNote] = useState(false);
  const [isConvertingGuest, setIsConvertingGuest] = useState(false);

  // Modals state for Super Admin & Inquiries
  const [showEditSuperAdminModal, setShowEditSuperAdminModal] = useState(false);
  const [viewingInquiry, setViewingInquiry] = useState<ContactInquiry | null>(null);
  const [deletingInquiry, setDeletingInquiry] = useState<ContactInquiry | null>(null);
  const [sendingAckId, setSendingAckId] = useState<string | null>(null);

  // Bulk Product Ingestion & Image Upload States
  const [showBulkImportModal, setShowBulkImportModal] = useState(false);
  const [showCatalogFeedsModal, setShowCatalogFeedsModal] = useState(false);
  const [showCatalogToolsMenu, setShowCatalogToolsMenu] = useState(false);
  const [showCustomerToolsMenu, setShowCustomerToolsMenu] = useState(false);
  const [productModalStep, setProductModalStep] = useState<"basics" | "pricing" | "variants" | "details">("basics");
  const shortcutHint = React.useSyncExternalStore(
    () => () => {},
    () =>
      typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
        ? "⌘K"
        : "Ctrl+K",
    () => "Ctrl+K"
  );
  const [showProductUrlInput, setShowProductUrlInput] = useState(false);
  const [bulkCsvFile, setBulkCsvFile] = useState<File | null>(null);
  const [bulkParsedProducts, setBulkParsedProducts] = useState<Array<Record<string, unknown>>>([]);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkImportError, setBulkImportError] = useState<string | null>(null);
  const [isUploadingProductPhoto, setIsUploadingProductPhoto] = useState(false);
  const [productPhotoUploadNotice, setProductPhotoUploadNotice] = useState<string | null>(null);
  const [isUploadingGallery, setIsUploadingGallery] = useState(false);
  const [galleryUploadNotice, setGalleryUploadNotice] = useState<string | null>(null);
  const [draggingGallerySource, setDraggingGallerySource] = useState<number | "main" | null>(null);
  const [dragOverGalleryTarget, setDragOverGalleryTarget] = useState<number | "main" | null>(null);

  // Bulk Product Selection & Inline Quick-Edit State
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [isBulkMutating, setIsBulkMutating] = useState(false);
  const [inlineEditProductId, setInlineEditProductId] = useState<string | null>(null);
  const [inlineStockInput, setInlineStockInput] = useState("");
  const [inlinePriceInput, setInlinePriceInput] = useState("");
  const [inlinePublishInput, setInlinePublishInput] = useState<"published" | "draft" | "scheduled" | "archived">("published");
  const [isSavingInline, setIsSavingInline] = useState(false);

  // Waitlist Alerts Modal State
  const [showWaitlistModal, setShowWaitlistModal] = useState(false);
  const [waitlistLoading, setWaitlistLoading] = useState(false);
  const [waitlistSummary, setWaitlistSummary] = useState<WaitlistSummaryItem[]>([]);
  const [waitlistRows, setWaitlistRows] = useState<WaitlistRow[]>([]);
  const [notifyingWaitlistId, setNotifyingWaitlistId] = useState<string | null>(null);

  // Abandoned Cart & Post-Delivery Nudge State
  const [isTriggeringAbandonedCarts, setIsTriggeringAbandonedCarts] = useState(false);
  const [isTriggeringPostDeliveryNudge, setIsTriggeringPostDeliveryNudge] = useState(false);

  // Global Quick-Search Command Palette (Ctrl+K / Cmd+K)
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");

  // Form states
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Product Form state (with Multi-Category, Promotional, Stock, Sizes, Colourways & Tax capabilities)
  const [productForm, setProductForm] = useState<{
    name: string;
    category: ProductCategory;
    categories: ProductCategory[];
    subcategories: string[];
    price: string;
    mrp: string;
    discount_percent: string;
    stock_count: string;
    sales_count: string;
    publish_status: "published" | "draft" | "scheduled" | "archived";
    promo_tag: string;
    occasion_tags: string[];
    image_url: string;
    gallery_images: string[];
    available_sizes: string[];
    size_inventory: Record<string, number>;
    size_chart: ProductSizeChart | null;
    color_variants: AdminColorVariant[];
    description: string;
    fabric: string;
    weave: string;
    sku: string;
    hsn_code: string;
    gst_rate: string;
    cluster_origin: string;
    extra_specs: {
      pattern: string;
      fit: string;
      occasion: string;
      set_includes: string;
      product_length: string;
      care_instructions: string;
      custom_details: Array<{ label: string; value: string }>;
      fragrance_family: string;
      concentration: string;
      top_notes: string;
      heart_notes: string;
      base_notes: string;
      longevity: string;
      surface_only: boolean;
      base_metal: string;
      plating: string;
      stone_type: string;
      closure_type: string;
      pierced_hygiene: boolean;
    };
  }>({
    name: "",
    category: "Sarees",
    categories: ["Sarees"],
    subcategories: [],
    price: "",
    mrp: "",
    discount_percent: "0",
    stock_count: "10",
    sales_count: "0",
    promo_tag: "",
    occasion_tags: [],
    image_url: "",
    gallery_images: [],
    available_sizes: ["Free Size"],
    size_inventory: { "Free Size": 10 },
    size_chart: null,
    color_variants: [],
    description: "",
    fabric: "",
    weave: "",
    sku: "",
    hsn_code: "",
    gst_rate: "5",
    cluster_origin: "",
    publish_status: "published",
    extra_specs: {
      pattern: "",
      fit: "",
      occasion: "",
      set_includes: "",
      product_length: "",
      care_instructions: "",
      custom_details: [],
      fragrance_family: "",
      concentration: "",
      top_notes: "",
      heart_notes: "",
      base_notes: "",
      longevity: "",
      surface_only: false,
      base_metal: "",
      plating: "",
      stone_type: "",
      closure_type: "",
      pierced_hygiene: false,
    },
  });

  const [uploadingColorVariantIdx, setUploadingColorVariantIdx] = useState<number | null>(null);
  const [showDescriptionImport, setShowDescriptionImport] = useState(false);
  const [legacyDescriptionDraft, setLegacyDescriptionDraft] = useState("");

  // Customer Form state (with Concierge Notes)
  const [customerForm, setCustomerForm] = useState<{
    full_name: string;
    email: string;
    phone_number: string;
    status: string;
    membership_tier: string;
    reward_points: string;
    concierge_notes: string;
  }>({
    full_name: "",
    email: "",
    phone_number: "",
    status: "Active",
    membership_tier: "Standard",
    reward_points: "100",
    concierge_notes: "",
  });

  // Super Admin Edit Form state
  const [superAdminForm, setSuperAdminForm] = useState<{
    full_name: string;
    email: string;
    phone_number: string;
    notes: string;
  }>({
    full_name: DEFAULT_SUPER_ADMIN.full_name,
    email: DEFAULT_SUPER_ADMIN.email,
    phone_number: DEFAULT_SUPER_ADMIN.phone_number || "",
    notes: DEFAULT_SUPER_ADMIN.notes || "",
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      } else if (e.key === "Escape") {
        setShowCommandPalette(false);
        setShowWaitlistModal(false);
        setShowCatalogToolsMenu(false);
        setShowCustomerToolsMenu(false);
        setViewingCustomer(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const showToast = useCallback((text: string, type: "success" | "error" | "info" = "success") => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  }, []);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
    } catch {
      // ignore
    }
    return headers;
  }, []);

  const getUploadAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {};
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
    } catch {
      // ignore
    }
    return headers;
  }, []);

  const handleSessionExpired = useCallback(() => {
    setSessionReauthError(null);
    setShowSessionExpiredModal(true);
  }, []);

  // Drag-and-Drop Catalog Showcase Ordering State
  const [draggedProductIndex, setDraggedProductIndex] = useState<number | null>(null);
  const [dragOverProductIndex, setDragOverProductIndex] = useState<number | null>(null);
  const [isReorderingShowcase, setIsReorderingShowcase] = useState(false);

  const saveShowcaseOrder = async (orderedList: Product[]) => {
    setIsReorderingShowcase(true);
    try {
      const headers = await getAuthHeaders();
      const orderedIds = orderedList.map((p) => p.id);
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ orderedIds, action: "reorder" }),
      });
      const data = await res.json();
      if (data.success) {
        showToast("Product order saved!");
      } else {
        showToast(`Error: ${data.error || "Failed to save order"}`, "error");
      }
    } catch {
      showToast("Failed to save showcase ordering.", "error");
    } finally {
      setIsReorderingShowcase(false);
    }
  };

  const handleProductDragStart = (e: React.DragEvent, index: number) => {
    setDraggedProductIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(index));
  };

  const handleProductDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverProductIndex !== index) {
      setDragOverProductIndex(index);
    }
  };

  const handleProductDragEnd = () => {
    setDraggedProductIndex(null);
    setDragOverProductIndex(null);
  };

  const handleProductDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedProductIndex === null || draggedProductIndex === targetIndex) {
      setDraggedProductIndex(null);
      setDragOverProductIndex(null);
      return;
    }

    const reordered = [...products];
    const [moved] = reordered.splice(draggedProductIndex, 1);
    reordered.splice(targetIndex, 0, moved);

    setProducts(reordered);
    setDraggedProductIndex(null);
    setDragOverProductIndex(null);
    void saveShowcaseOrder(reordered);
  };

  const handleNudgeProductOrder = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= products.length) return;

    const reordered = [...products];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    setProducts(reordered);
    void saveShowcaseOrder(reordered);
  };

  // Fetch all administrative data with auth headers
  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const headers = await getAuthHeaders();

      const [usersRes, productsRes, inqRes, reviewsRes, ordersRes] = await Promise.all([
        fetch("/api/admin/users", { headers }),
        fetch("/api/admin/products", { headers }),
        fetch("/api/admin/inquiries", { headers }),
        fetch("/api/admin/reviews", { headers }),
        fetch("/api/admin/orders", { headers }),
      ]);

      const [usersJson, productsJson, inqJson, reviewsJson, ordersJson] = await Promise.all([
        usersRes.ok ? usersRes.json().catch(() => null) : Promise.resolve(null),
        productsRes.ok ? productsRes.json().catch(() => null) : Promise.resolve(null),
        inqRes.ok ? inqRes.json().catch(() => null) : Promise.resolve(null),
        reviewsRes.ok ? reviewsRes.json().catch(() => null) : Promise.resolve(null),
        ordersRes.ok ? ordersRes.json().catch(() => null) : Promise.resolve(null),
      ]);

      if (usersJson?.success) {
        if (usersJson.adminUsers && usersJson.adminUsers.length > 0) {
          setSuperAdmin(usersJson.adminUsers[0]);
        }
        if (usersJson.customerProfiles) {
          setCustomerProfiles(usersJson.customerProfiles);
        }
      }

      if (productsJson?.success && productsJson.products) {
        setProducts(productsJson.products);
      }

      if (inqJson?.success) {
        setInquiries(inqJson.inquiries || []);
        setSubscribers(inqJson.subscribers || []);
      }

      if (reviewsJson?.success && reviewsJson.reviews) {
        setReviews(reviewsJson.reviews);
      }

      if (ordersJson?.success && ordersJson.orders) {
        setAdminOrders(ordersJson.orders);
      }
    } catch (err) {
      console.warn("API load error:", err);
    } finally {
      setIsLoading(false);
    }
  }, [getAuthHeaders]);

  // Live Dashboard Refresh Handler
  const [isRefreshing, setIsRefreshing] = useState(false);
  const handleRefreshData = async () => {
    setIsRefreshing(true);
    try {
      await fetchData();
      showToast("Data refreshed!", "success");
    } catch {
      showToast("Failed to refresh dashboard data", "error");
    } finally {
      setIsRefreshing(false);
    }
  };

  // Initial authentication check & data mount
  useEffect(() => {
    let active = true;

    const checkSecurityAndLoad = async () => {
      try {
        // 1. Primary check: verify standalone HttpOnly JWT session ('admin-auth' cookie)
        const authRes = await fetch("/api/admin/auth", {
          credentials: "include",
          cache: "no-store",
        });
        if (authRes.ok) {
          const authJson = await authRes.json();
          if (authJson.authenticated && authJson.admin) {
            if (!active) return;
            const mockAdminUser: User = {
              id: "admin-master",
              email: authJson.admin.email || "",
              app_metadata: { role: "super_admin" },
              user_metadata: { role: "super_admin", full_name: authJson.admin.full_name || "Super Admin" },
              aud: "authenticated",
              created_at: new Date().toISOString(),
            } as User;
            setSessionUser(mockAdminUser);
            setIsAuthorizedAdmin(true);
            void fetchData();
            return;
          }
        }

        // 2. Fallback check: Supabase Auth session
        const { data: authData } = await supabase.auth.getUser();
        if (!active) return;

        const user = authData?.user ?? null;
        setSessionUser(user);

        if (user && isSuperAdminUser(user)) {
          setIsAuthorizedAdmin(true);
          void fetchData();
          return;
        }

        setIsAuthorizedAdmin(false);
      } catch (err) {
        console.warn("Initial admin auth verification error:", err);
        if (active) {
          setIsAuthorizedAdmin(false);
        }
      } finally {
        if (active) {
          setAuthChecking(false);
          setIsLoading(false);
        }
      }
    };

    void checkSecurityAndLoad();

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!active || event === "INITIAL_SESSION") return;
      const user = session?.user ?? null;
      if (user) {
        setSessionUser(user);
        const isSuperAdmin = isSuperAdminUser(user);
        if (isSuperAdmin) {
          setIsAuthorizedAdmin(true);
          void fetchData();
          return;
        }
      }
      // Preserve an active standalone HttpOnly admin-auth session when Supabase customer auth changes
      try {
        const authRes = await fetch("/api/admin/auth", { credentials: "include" });
        if (!active) return;
        if (authRes.ok) {
          const authJson = await authRes.json().catch(() => null);
          if (authJson?.authenticated && authJson?.admin) {
            setIsAuthorizedAdmin(true);
            return;
          }
        }
      } catch {
        // ignore
      }
      if (!user) {
        setSessionUser(null);
        setIsAuthorizedAdmin(false);
      } else {
        setIsAuthorizedAdmin(false);
      }
    });

    return () => {
      active = false;
      authListener?.subscription.unsubscribe();
    };
  }, [fetchData, getAuthHeaders]);

  // Dismiss open modals/menus with Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showCatalogToolsMenu) setShowCatalogToolsMenu(false);
      if (showCustomerToolsMenu) setShowCustomerToolsMenu(false);
      if (showSessionExpiredModal) {
        setShowSessionExpiredModal(false);
      } else if (previewMediaModal) {
        setPreviewMediaModal(null);
      } else if (deletingProduct) {
        setDeletingProduct(null);
      } else if (deletingCustomer) {
        setDeletingCustomer(null);
      } else if (deletingInquiry) {
        setDeletingInquiry(null);
      } else if (viewingProduct) {
        setViewingProduct(null);
      } else if (viewingCustomer) {
        setViewingCustomer(null);
      } else if (viewingInquiry) {
        setViewingInquiry(null);
      } else if (showAddProductModal || editingProduct) {
        setShowAddProductModal(false);
        setEditingProduct(null);
      } else if (showAddCustomerModal || editingCustomer) {
        setShowAddCustomerModal(false);
        setEditingCustomer(null);
      } else if (showEditSuperAdminModal) {
        setShowEditSuperAdminModal(false);
      } else if (showBulkImportModal) {
        setShowBulkImportModal(false);
      } else if (showCatalogFeedsModal) {
        setShowCatalogFeedsModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    showCatalogToolsMenu,
    showCustomerToolsMenu,
    showSessionExpiredModal,
    previewMediaModal,
    deletingProduct,
    deletingCustomer,
    deletingInquiry,
    viewingProduct,
    viewingCustomer,
    viewingInquiry,
    showAddProductModal,
    editingProduct,
    showAddCustomerModal,
    editingCustomer,
    showEditSuperAdminModal,
    showBulkImportModal,
    showCatalogFeedsModal,
  ]);

  const authenticateWithMasterPassword = async (password: string) => {
    const syncRes = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ password }),
    });
    const syncJson = await syncRes.json().catch(() => ({}));
    if (!syncRes.ok || !syncJson.success) {
      throw new Error(syncJson.error || "Invalid master password. Access denied.");
    }
    return syncJson;
  };

  // Admin Login Handler for the Security Gate (Login on /admin route with master password)
  const handleAdminGateLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authGatePassword) {
      setAuthGateError("Please enter the master password.");
      return;
    }

    setIsLoggingIn(true);
    setAuthGateError(null);

    try {
      const syncJson = await authenticateWithMasterPassword(authGatePassword);

      // Successful verification: HttpOnly admin-auth cookie is set
      const mockAdminUser: User = {
        id: "admin-master",
        email: (syncJson?.admin?.email as string | undefined) || "",
        app_metadata: { role: "super_admin" },
        user_metadata: { role: "super_admin", full_name: "Super Admin" },
        aud: "authenticated",
        created_at: new Date().toISOString(),
      } as User;

      setSessionUser(mockAdminUser);
      setIsAuthorizedAdmin(true);
      showToast("Signed in to Admin!");
      void fetchData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Authentication failed.";
      setAuthGateError(message);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAdminReauth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionReauthPassword) {
      setSessionReauthError("Please enter your admin password.");
      return;
    }

    setIsReauthing(true);
    setSessionReauthError(null);

    try {
      await authenticateWithMasterPassword(sessionReauthPassword);
      setShowSessionExpiredModal(false);
      setSessionReauthPassword("");
      setSessionReauthError(null);
      showToast("Admin session renewed! You can retry your upload or save now.");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Authentication failed.";
      setSessionReauthError(message);
    } finally {
      setIsReauthing(false);
    }
  };

  const handleAdminSignOut = async () => {
    try {
      await fetch("/api/admin/auth", { method: "DELETE" });
    } catch {
      // ignore
    }
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    setSessionUser(null);
    setIsAuthorizedAdmin(false);
    setAuthGatePassword("");
    showToast("Signed out.", "info");
  };

  // ---------------------------------------------------------------------------
  // Super Admin Profile Management
  // ---------------------------------------------------------------------------
  const openEditSuperAdminModal = () => {
    setSuperAdminForm({
      full_name: superAdmin.full_name,
      email: superAdmin.email,
      phone_number: superAdmin.phone_number || "",
      notes: superAdmin.notes || "",
    });
    setShowEditSuperAdminModal(true);
  };

  const handleUpdateSuperAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/users", {
        method: "PUT",
        headers,
        body: JSON.stringify({
          target: "admin",
          id: superAdmin.id,
          full_name: superAdminForm.full_name,
          email: superAdminForm.email,
          phone_number: superAdminForm.phone_number,
          notes: superAdminForm.notes,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update Super Admin profile.");
      }

      setSuperAdmin({
        ...superAdmin,
        full_name: superAdminForm.full_name,
        email: superAdminForm.email,
        phone_number: superAdminForm.phone_number,
        notes: superAdminForm.notes,
      });

      setShowEditSuperAdminModal(false);
      showToast("Admin details updated.");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Update failed.";
      showToast(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Product CRUD
  // ---------------------------------------------------------------------------
  const nextStyleSequence = useMemo(() => {
    if (editingProduct) {
      const existingSeq = extractTrailingSequence(
        editingProduct.sku || (typeof editingProduct.specifications?.sku === "string" ? editingProduct.specifications.sku : "")
      );
      if (existingSeq > 0) return existingSeq;
    }
    let maxSeq = 0;
    for (const p of products) {
      const seq = extractTrailingSequence(
        p.sku || (typeof p.specifications?.sku === "string" ? p.specifications.sku : "")
      );
      if (seq > maxSeq) maxSeq = seq;
      for (const cv of p.color_variants || []) {
        const cSeq = extractTrailingSequence(cv.sku);
        if (cSeq > maxSeq) maxSeq = cSeq;
        for (const sz of cv.sizes || []) {
          const sSeq = extractTrailingSequence(sz.sku);
          if (sSeq > maxSeq) maxSeq = sSeq;
        }
      }
    }
    return Math.max(maxSeq, products.length) + 1;
  }, [products, editingProduct]);

  const PROMO_TAG_LIST: readonly string[] = OFFER_BADGE_OPTIONS;

  const openAddProductModal = () => {
    setEditingProduct(null);
    setProductForm({
      name: "",
      category: "Sarees",
      categories: ["Sarees"],
      subcategories: [],
      price: "",
      mrp: "",
      discount_percent: "0",
      stock_count: "10",
      sales_count: "0",
      publish_status: "published",
      promo_tag: "",
      occasion_tags: [],
      image_url: "",
      gallery_images: [],
      available_sizes: ["Free Size"],
      size_inventory: { "Free Size": 10 },
      size_chart: null,
      color_variants: [],
      description: "",
      fabric: "",
      weave: "",
      sku: "",
      hsn_code: "5007",
      gst_rate: "5",
      cluster_origin: "",
      extra_specs: {
        pattern: "",
        fit: "",
        occasion: "",
        set_includes: "",
        product_length: "",
        care_instructions: "",
        custom_details: [],
        fragrance_family: "",
        concentration: "",
        top_notes: "",
        heart_notes: "",
        base_notes: "",
        longevity: "",
        surface_only: false,
        base_metal: "",
        plating: "",
        stone_type: "",
        closure_type: "",
        pierced_hygiene: false,
      },
    });
    setProductPhotoUploadNotice(null);
    setGalleryUploadNotice(null);
    setShowProductUrlInput(false);
    setShowDescriptionImport(false);
    setLegacyDescriptionDraft("");
    setProductModalStep("basics");
    setShowAddProductModal(true);
  };

  const openEditProductModal = (product: Product) => {
    setEditingProduct(product);
    const promoTag = (product.occasion_tags || []).find((t) => PROMO_TAG_LIST.includes(t)) || "";
    const nonPromoOccasions = (product.occasion_tags || []).filter((t) => !PROMO_TAG_LIST.includes(t));
    const resolvedCategories = getProductCategories(product);
    const resolvedSubcategories = getProductSubcategories(product);

    const sizes = Array.isArray(product.available_sizes) && product.available_sizes.length > 0
      ? product.available_sizes
      : resolvedCategories[0] === "Sarees"
      ? ["Free Size"]
      : ["S", "M", "L", "XL"];

    const existingSizeInv: Record<string, number> =
      product.size_inventory ||
      (product.specifications?.size_inventory as Record<string, number> | undefined) ||
      {};

    const sizeInv: Record<string, number> = {};
    sizes.forEach((sz) => {
      sizeInv[sz] = existingSizeInv[sz] !== undefined ? existingSizeInv[sz] : 10;
    });

    const editSeq =
      extractTrailingSequence(product.sku || (typeof product.specifications?.sku === "string" ? product.specifications.sku : "")) ||
      nextStyleSequence;

    const colors: AdminColorVariant[] = Array.isArray(product.color_variants)
      ? product.color_variants.map((v) => {
          const colCode = formatColorSkuCode(v.name, v.code);
          return {
            name: v.name || "",
            hex: v.hex || "#8B0000",
            code: colCode,
            sku: v.sku || (Array.isArray(v.sizes) && v.sizes[0]?.sku) || formatVariantSku(resolvedCategories[0] || product.category, v.name, "FS", editSeq, colCode),
            image_url: v.image_url || v.primary_image || "",
            gallery_images: Array.isArray(v.gallery_images) ? v.gallery_images : [],
            stock:
              v.stock !== undefined
                ? v.stock
                : (!Array.isArray(v.sizes) || v.sizes.length === 0) &&
                  Array.isArray(product.color_variants) &&
                  product.color_variants.length === 1 &&
                  typeof product.stock_count === "number"
                ? product.stock_count
                : undefined,
            sizes: Array.isArray(v.sizes)
              ? v.sizes.map((s) => ({
                  size: s.size || "",
                  stock: s.stock !== undefined ? s.stock : 5,
                  sku: s.sku || formatVariantSku(resolvedCategories[0] || product.category, v.name, s.size || "FS", editSeq, colCode),
                }))
              : [],
          };
        })
      : [];

    const existingGst =
      typeof product.gst_rate === "number"
        ? product.gst_rate
        : typeof product.specifications?.gst_rate === "number"
        ? Number(product.specifications.gst_rate)
        : 5;

    setProductForm({
      name: product.name,
      category: resolvedCategories[0] || product.category,
      categories: resolvedCategories.length > 0 ? resolvedCategories : [product.category],
      subcategories: resolvedSubcategories,
      price: String(product.price),
      mrp: product.mrp ? String(product.mrp) : "",
      discount_percent: product.discount_percent !== undefined ? String(product.discount_percent) : "0",
      stock_count: product.stock_count !== undefined ? String(product.stock_count) : "10",
      sales_count: product.sales_count !== undefined ? String(product.sales_count) : "0",
      publish_status: (product.publish_status as "published" | "draft" | "scheduled" | "archived") || "published",
      promo_tag: promoTag,
      occasion_tags: nonPromoOccasions,
      image_url: product.image_url,
      gallery_images: Array.isArray(product.gallery_images) ? product.gallery_images : [],
      available_sizes: sizes,
      size_inventory: sizeInv,
      size_chart:
        product.size_chart ||
        (product.specifications?.size_chart && typeof product.specifications.size_chart === "object"
          ? (product.specifications.size_chart as ProductSizeChart)
          : null),
      color_variants: colors,
      description: product.description || "",
      fabric: product.fabric || (typeof product.specifications?.fabric === "string" ? product.specifications.fabric : ""),
      weave: product.weave || (typeof product.specifications?.work === "string" ? product.specifications.work : ""),
      sku: product.sku || (typeof product.specifications?.sku === "string" ? product.specifications.sku : ""),
      hsn_code: product.hsn_code || (typeof product.specifications?.hsn_code === "string" ? product.specifications.hsn_code : ""),
      gst_rate: String(existingGst),
      cluster_origin: product.cluster_origin || (typeof product.specifications?.cluster_origin === "string" ? product.specifications.cluster_origin : ""),
      extra_specs: (() => {
        const baseCustomDetails = Array.isArray(product.specifications?.custom_details)
          ? (product.specifications.custom_details as Array<{ label?: unknown; value?: unknown }>)
              .map((row) => ({
                label: typeof row?.label === "string" ? row.label : "",
                value: typeof row?.value === "string" ? row.value : "",
              }))
              .filter((row) => row.label.trim() || row.value.trim())
          : [];
        const existingRows = getProductDetailRows({
          category: resolvedCategories[0] || product.category,
          fabric: product.fabric,
          weave: product.weave,
          specifications: product.specifications,
        });
        const seenLabels = new Set(existingRows.map((r) => r.label.trim().toLowerCase()));
        const seenValues = new Set(existingRows.map((r) => r.value.trim().toLowerCase()));
        const parsedFromDesc = parseDescriptionToDetailRows(product.description).filter((row) => {
          const l = row.label.trim().toLowerCase();
          const v = row.value.trim().toLowerCase();
          if (seenLabels.has(l) || seenValues.has(v)) return false;
          seenLabels.add(l);
          seenValues.add(v);
          return true;
        });

        return {
          pattern: typeof product.specifications?.pattern === "string" ? product.specifications.pattern : "",
          fit: typeof product.specifications?.fit === "string" ? product.specifications.fit : "",
          occasion: typeof product.specifications?.occasion === "string" ? product.specifications.occasion : "",
          set_includes: typeof product.specifications?.set_includes === "string" ? product.specifications.set_includes : "",
          product_length: typeof product.specifications?.product_length === "string" ? product.specifications.product_length : "",
          care_instructions: typeof product.specifications?.care_instructions === "string" ? product.specifications.care_instructions : "",
          custom_details: [...baseCustomDetails, ...parsedFromDesc],
          fragrance_family: typeof product.specifications?.fragrance_family === "string" ? product.specifications.fragrance_family : "",
          concentration: typeof product.specifications?.concentration === "string" ? product.specifications.concentration : "",
          top_notes: typeof product.specifications?.top_notes === "string" ? product.specifications.top_notes : "",
          heart_notes: typeof product.specifications?.heart_notes === "string" ? product.specifications.heart_notes : "",
          base_notes: typeof product.specifications?.base_notes === "string" ? product.specifications.base_notes : "",
          longevity: typeof product.specifications?.longevity === "string" ? product.specifications.longevity : "",
          surface_only: Boolean(product.specifications?.surface_only),
          base_metal: typeof product.specifications?.base_metal === "string" ? product.specifications.base_metal : "",
          plating: typeof product.specifications?.plating === "string" ? product.specifications.plating : "",
          stone_type: typeof product.specifications?.stone_type === "string" ? product.specifications.stone_type : "",
          closure_type: typeof product.specifications?.closure_type === "string" ? product.specifications.closure_type : "",
          pierced_hygiene: Boolean(product.specifications?.pierced_hygiene),
        };
      })(),
    });
    setProductPhotoUploadNotice(null);
    setGalleryUploadNotice(null);
    setShowProductUrlInput(false);
    setShowDescriptionImport(false);
    setLegacyDescriptionDraft("");
    setProductModalStep("basics");
  };

  const openCloneProductModal = (product: Product) => {
    openEditProductModal(product);
    setEditingProduct(null);
    setProductForm((prev) => ({
      ...prev,
      name: `${prev.name} (Copy)`,
      sku: "",
      color_variants: prev.color_variants.map((cv) => ({
        ...cv,
        sku: "",
        sizes: cv.sizes?.map((s) => ({ ...s, sku: "" })),
      })),
    }));
    setShowAddProductModal(true);
    showToast(`Copied "${product.name}" into new product form.`);
  };

  const buildProductMutationPayload = (includeId?: string) => {
    const primaryCat = productForm.categories[0] || productForm.category;
    const numPrice = Number(productForm.price);
    const numMrp = productForm.mrp ? Number(productForm.mrp) : undefined;
    const numDiscount = Number(productForm.discount_percent) || 0;
    const numStock = Number(productForm.stock_count) || 0;
    const occasionTags = Array.from(
      new Set([
        ...(productForm.occasion_tags || []),
        ...(productForm.promo_tag && productForm.promo_tag !== "None" ? [productForm.promo_tag] : []),
      ])
    );

    const cleanColors = (productForm.color_variants || [])
      .filter((c) => c.name.trim().length > 0)
      .map((c) => {
        const colCode = formatColorSkuCode(c.name, c.code);
        const cleanSizes = (c.sizes || [])
          .filter((s) => s.size.trim().length > 0)
          .map((s) => ({
            size: s.size.trim(),
            stock: Math.max(0, Number(s.stock) || 0),
            sku:
              (s.sku && s.sku.trim()) ||
              formatVariantSku(primaryCat, c.name, s.size, nextStyleSequence, colCode),
          }));
        const colorStock = cleanSizes.length > 0
          ? cleanSizes.reduce((sum, s) => sum + s.stock, 0)
          : c.stock !== undefined
          ? Math.max(0, Number(c.stock) || 0)
          : 0;
        const colorSku =
          cleanSizes[0]?.sku ||
          (c.sku && c.sku.trim()) ||
          formatVariantSku(primaryCat, c.name, "FS", nextStyleSequence, colCode);
        const primaryColorImage = c.image_url.trim();
        const rawColorGallery = Array.isArray(c.gallery_images)
          ? c.gallery_images.map((u) => u.trim()).filter(Boolean)
          : [];
        const orderedColorGallery = primaryColorImage
          ? Array.from(new Set([primaryColorImage, ...rawColorGallery]))
          : rawColorGallery;
        return {
          name: c.name.trim(),
          hex: c.hex.trim() || "#8B0000",
          code: colCode,
          sku: colorSku,
          image_url: primaryColorImage,
          primary_image: primaryColorImage,
          gallery_images: orderedColorGallery,
          sizes: cleanSizes,
          stock: colorStock,
        };
      });

    const hasVariantSizes = cleanColors.some((c) => Array.isArray(c.sizes) && c.sizes.length > 0);
    const derivedAvailableSizes = hasVariantSizes
      ? Array.from(
          new Set(
            cleanColors.flatMap((c) => (c.sizes || []).map((s) => s.size).filter(Boolean))
          )
        )
      : cleanColors.length > 0
      ? ["Free Size"]
      : productForm.available_sizes;
    const derivedSizeInventory: Record<string, number> =
      cleanColors.length > 0 ? {} : { ...productForm.size_inventory };
    if (hasVariantSizes) {
      for (const sz of derivedAvailableSizes) {
        derivedSizeInventory[sz] = 0;
      }
      for (const c of cleanColors) {
        for (const s of c.sizes || []) {
          derivedSizeInventory[s.size] = (derivedSizeInventory[s.size] || 0) + s.stock;
        }
      }
    }
    const derivedStockCount =
      cleanColors.length > 0
        ? cleanColors.reduce((sum, c) => sum + (c.stock || 0), 0)
        : numStock;

    const nextFabric = primaryCat === "Perfumes" || primaryCat === "Jewelry" ? "" : productForm.fabric?.trim() || "";
    const nextWeave = primaryCat === "Perfumes" || primaryCat === "Jewelry" ? "" : productForm.weave?.trim() || "";
    const nextSpecs: Record<string, unknown> = {
      ...(editingProduct?.specifications && typeof editingProduct.specifications === "object"
        ? editingProduct.specifications
        : {}),
      pattern: productForm.extra_specs.pattern.trim(),
      fit: productForm.extra_specs.fit.trim(),
      occasion: productForm.extra_specs.occasion.trim(),
      set_includes: productForm.extra_specs.set_includes.trim(),
      product_length: productForm.extra_specs.product_length.trim(),
      care_instructions: productForm.extra_specs.care_instructions.trim(),
      custom_details: (productForm.extra_specs.custom_details || [])
        .map((row) => ({ label: row.label.trim(), value: row.value.trim() }))
        .filter((row) => row.label.length > 0 && row.value.length > 0),
      size_chart: productForm.size_chart
        ? {
            unit: productForm.size_chart.unit || "in",
            columns: productForm.size_chart.columns.map((c) => c.trim()).filter(Boolean),
            rows: productForm.size_chart.rows
              .map((r) => r.map((cell) => (cell || "").trim()))
              .filter((r) => r.some((cell) => cell.length > 0)),
            ...(productForm.size_chart.note?.trim() ? { note: productForm.size_chart.note.trim() } : {}),
          }
        : null,
      ...(primaryCat === "Perfumes"
        ? {
            fragrance_family: productForm.extra_specs.fragrance_family.trim(),
            concentration: productForm.extra_specs.concentration.trim(),
            top_notes: productForm.extra_specs.top_notes.trim(),
            heart_notes: productForm.extra_specs.heart_notes.trim(),
            base_notes: productForm.extra_specs.base_notes.trim(),
            longevity: productForm.extra_specs.longevity.trim(),
            surface_only: productForm.extra_specs.surface_only,
          }
        : {}),
      ...(primaryCat === "Jewelry"
        ? {
            base_metal: productForm.extra_specs.base_metal.trim(),
            plating: productForm.extra_specs.plating.trim(),
            stone_type: productForm.extra_specs.stone_type.trim(),
            closure_type: productForm.extra_specs.closure_type.trim(),
            pierced_hygiene: productForm.extra_specs.pierced_hygiene,
          }
        : {}),
      ...(primaryCat === "Men's Wear" || primaryCat === "Jewelry"
        ? {
            subcategory: productForm.subcategories[0] || "",
            subcategories: productForm.subcategories,
          }
        : {
            subcategory: "",
            subcategories: [],
          }),
    };
    const configuredRows = getProductDetailRows({
      category: primaryCat,
      fabric: nextFabric,
      weave: nextWeave,
      specifications: nextSpecs,
    });
    const generatedDescription = serializeDetailRowsToSummary(configuredRows);

    return {
      ...(includeId ? { id: includeId } : {}),
      name: productForm.name,
      category: primaryCat,
      categories: productForm.categories.length > 0 ? productForm.categories : [primaryCat],
      price: numPrice,
      mrp: numMrp,
      discount_percent: numDiscount,
      stock_count: derivedStockCount,
      sales_count: Math.max(0, parseInt(String(productForm.sales_count || "0"), 10) || 0),
      publish_status: productForm.publish_status || "published",
      occasion_tags: occasionTags,
      image_url: productForm.image_url,
      gallery_images: productForm.gallery_images,
      available_sizes: derivedAvailableSizes,
      size_inventory: derivedSizeInventory,
      color_variants: cleanColors,
      description: generatedDescription,
      fabric: nextFabric,
      weave: nextWeave,
      sku: productForm.sku?.trim() || undefined,
      hsn_code: productForm.hsn_code?.trim() || undefined,
      gst_rate: productForm.gst_rate !== "" ? Number(productForm.gst_rate) : 5,
      cluster_origin: productForm.cluster_origin?.trim() || undefined,
      specifications: nextSpecs,
    };
  };

  const validateProductForm = (): boolean => {
    if (!productForm.name.trim()) {
      setProductModalStep("basics");
      showToast("Please enter a Product Name.", "error");
      return false;
    }
    if (!productForm.image_url.trim()) {
      setProductModalStep("basics");
      setShowProductUrlInput(true);
      showToast("Please upload or paste a Main Product Photo.", "error");
      return false;
    }
    const numPrice = Number(productForm.price);
    if (!productForm.price || Number.isNaN(numPrice) || numPrice <= 0) {
      setProductModalStep("pricing");
      showToast("Please enter a valid Sale Price.", "error");
      return false;
    }
    if (productForm.color_variants.some((v) => !v.name.trim())) {
      setProductModalStep("variants");
      showToast("Please enter a name for each colour variant or remove blank ones.", "error");
      return false;
    }
    return true;
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateProductForm()) return;
    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const payload = buildProductMutationPayload();

      const res = await fetch("/api/admin/products", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        handleSessionExpired();
        throw new Error(json.error || "Admin session expired. Please sign in again.");
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to create product");
      }

      const created: Product = normalizeProduct(
        json.data || {
          id: crypto.randomUUID(),
          ...payload,
          created_at: new Date().toISOString(),
        }
      );

      setProducts([created, ...products]);
      setShowAddProductModal(false);
      showToast(`Product "${created.name}" created successfully.`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Creation failed";
      showToast(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    if (!validateProductForm()) return;
    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const payload = buildProductMutationPayload(editingProduct.id);

      const res = await fetch("/api/admin/products", {
        method: "PUT",
        headers,
        credentials: "include",
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        handleSessionExpired();
        throw new Error(json.error || "Admin session expired. Please sign in again.");
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update product");
      }

      const updated: Product = normalizeProduct(
        json.data || {
          ...editingProduct,
          ...payload,
        }
      );

      setProducts(products.map((p) => (p.id === updated.id ? updated : p)));
      setEditingProduct(null);
      const bisCount = Number(json.backInStockNotifications?.notifiedCount || 0);
      if (bisCount > 0) {
        showToast(
          `Product "${updated.name}" updated · Notified ${bisCount} waiting customer${bisCount > 1 ? "s" : ""} via Email/WhatsApp!`
        );
      } else {
        showToast(`Product "${updated.name}" updated successfully.`);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Update failed";
      showToast(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!deletingProduct) return;
    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/products?id=${deletingProduct.id}`, {
        method: "DELETE",
        headers,
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to delete product");
      }

      setProducts(products.filter((p) => p.id !== deletingProduct.id));
      showToast(`Product "${deletingProduct.name}" removed from catalog.`);
      setDeletingProduct(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Delete failed";
      showToast(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Upload Product Photo (Auto-renamed & organized to Cloudflare)
  const handleUploadProductPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    inputEl.value = "";
    if (!file) return;

    setIsUploadingProductPhoto(true);
    setProductPhotoUploadNotice(null);
    try {
      const preparedFile = await prepareImageForUpload(file);
      const formData = new FormData();
      formData.append("file", preparedFile);
      formData.append("folder", "products");
      if (productForm.name) formData.append("product_name", productForm.name);
      if (productForm.category) formData.append("category", productForm.category);
      formData.append("role", "hero");

      const uploadHeaders = await getUploadAuthHeaders();
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        headers: uploadHeaders,
        credentials: "include",
        body: formData,
      });

      const { data, errorMessage } = await readUploadResponse(res, "Failed to upload photo");
      if (res.status === 401) {
        handleSessionExpired();
        throw new Error(
          (typeof data.error === "string" && data.error) ||
            "Admin session expired. Please sign in again."
        );
      }
      if (!res.ok || !data.success || typeof data.url !== "string" || !data.url) {
        throw new Error(errorMessage || "Failed to upload photo");
      }

      setProductForm((prev) => ({ ...prev, image_url: String(data.url) }));
      const sizeKb = Math.round(Number(data.sizeBytes || preparedFile.size) / 1024);
      setProductPhotoUploadNotice(
        `✓ Organized to Cloudflare: ${sizeKb} KB WebP (${String(data.path || "compressed")}).`
      );
      showToast(`Main photo uploaded (${sizeKb} KB WebP)!`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Upload error";
      showToast(msg, "error");
    } finally {
      setIsUploadingProductPhoto(false);
    }
  };

  // Upload Multiple Gallery Photos (Auto-renamed & organized to Cloudflare)
  const handleUploadGalleryPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const files = inputEl.files ? Array.from(inputEl.files) : [];
    inputEl.value = "";
    if (files.length === 0) return;

    setIsUploadingGallery(true);
    setGalleryUploadNotice(null);
    const newUrls: string[] = [];
    let uploadCount = 0;
    let lastErrorMessage: string | null = null;

    try {
      const uploadHeaders = await getUploadAuthHeaders();
      for (let i = 0; i < files.length; i++) {
        const preparedFile = await prepareImageForUpload(files[i]);
        const formData = new FormData();
        formData.append("file", preparedFile);
        formData.append("folder", "products");
        if (productForm.name) formData.append("product_name", productForm.name);
        if (productForm.category) formData.append("category", productForm.category);
        const roleIndex = (productForm.gallery_images?.length || 0) + i + 1;
        formData.append("role", `gallery-${roleIndex}`);

        const res = await fetch("/api/admin/upload", {
          method: "POST",
          headers: uploadHeaders,
          credentials: "include",
          body: formData,
        });

        const { data, errorMessage } = await readUploadResponse(
          res,
          "Failed to upload gallery images"
        );
        if (res.status === 401) {
          handleSessionExpired();
          throw new Error(
            (typeof data.error === "string" && data.error) ||
              "Admin session expired. Please sign in again."
          );
        }
        if (res.ok && data.success && typeof data.url === "string" && data.url) {
          newUrls.push(data.url);
          uploadCount++;
        } else if (errorMessage) {
          lastErrorMessage = errorMessage;
        }
      }

      if (newUrls.length > 0) {
        setProductForm((prev) => ({
          ...prev,
          gallery_images: [...(prev.gallery_images || []), ...newUrls],
        }));
        setGalleryUploadNotice(`✓ Added ${uploadCount} gallery image(s) organized in Cloudflare.`);
        showToast(`${uploadCount} extra photo(s) uploaded!`);
      } else {
        throw new Error(lastErrorMessage || "Failed to upload gallery images");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gallery upload error";
      showToast(msg, "error");
    } finally {
      setIsUploadingGallery(false);
    }
  };

  const handleRemoveGalleryImage = (indexToRemove: number) => {
    setProductForm((prev) => ({
      ...prev,
      gallery_images: (prev.gallery_images || []).filter((_, i) => i !== indexToRemove),
    }));
  };

  const handleDropProductImage = (target: number | "main") => {
    const source = draggingGallerySource;
    setDraggingGallerySource(null);
    setDragOverGalleryTarget(null);
    if (source === null || source === target) return;

    setProductForm((prev) => {
      const currentGallery = [...(prev.gallery_images || [])];
      if (typeof source === "number" && typeof target === "number") {
        return {
          ...prev,
          gallery_images: reorderStringList(currentGallery, source, target),
        };
      }
      if (typeof source === "number" && target === "main") {
        const promoted = currentGallery[source];
        if (!promoted) return prev;
        const remaining = currentGallery.filter((u, i) => i !== source && u !== promoted);
        const prevMain = prev.image_url?.trim();
        const nextGallery = prevMain && prevMain !== promoted
          ? Array.from(new Set([prevMain, ...remaining]))
          : remaining;
        return {
          ...prev,
          image_url: promoted,
          gallery_images: nextGallery,
        };
      }
      if (source === "main" && typeof target === "number") {
        const currentMain = prev.image_url?.trim();
        const targetUrl = currentGallery[target];
        if (!currentMain || !targetUrl) return prev;
        const nextGallery = [...currentGallery];
        nextGallery[target] = currentMain;
        return {
          ...prev,
          image_url: targetUrl,
          gallery_images: Array.from(new Set(nextGallery.filter((u) => u !== targetUrl))),
        };
      }
      return prev;
    });
  };

  const handlePromoteGalleryToMain = (idx: number) => {
    setProductForm((prev) => {
      const currentGallery = [...(prev.gallery_images || [])];
      const promoted = currentGallery[idx];
      if (!promoted) return prev;
      const remaining = currentGallery.filter((u, i) => i !== idx && u !== promoted);
      const prevMain = prev.image_url?.trim();
      const nextGallery = prevMain && prevMain !== promoted
        ? Array.from(new Set([prevMain, ...remaining]))
        : remaining;
      return {
        ...prev,
        image_url: promoted,
        gallery_images: nextGallery,
      };
    });
  };

  // CSV Parsing and Bulk Ingestion
  const parseCsvText = (text: string) => {
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];

    const parseLine = (line: string): string[] => {
      const result: string[] = [];
      let cur = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (c === "," && !inQuotes) {
          result.push(cur.trim());
          cur = "";
        } else {
          cur += c;
        }
      }
      result.push(cur.trim());
      return result;
    };

    const headers = parseLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ""));
    const items: Record<string, unknown>[] = [];

    for (let i = 1; i < lines.length; i++) {
      const values = parseLine(lines[i]);
      if (values.length === 0 || values.every((v) => !v)) continue;

      const row: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        row[h] = values[idx] || "";
      });

      if (row.name && row.price) {
        items.push({
          name: row.name,
          category: row.category || "Sarees",
          price: Number(row.price),
          mrp: row.mrp ? Number(row.mrp) : Number(row.price),
          stock_count: row.stock_count ? Number(row.stock_count) : 10,
          fabric: row.fabric || undefined,
          weave: row.weave || undefined,
          available_sizes: row.available_sizes
            ? String(row.available_sizes).split(",").map((s) => s.trim()).filter(Boolean)
            : ["Free Size"],
          image_url: row.image_url || "/images/products/hero-default.webp",
          description: row.description || undefined,
        });
      }
    }
    return items;
  };

  const handleCsvFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setBulkCsvFile(file);
    setBulkImportError(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const text = String(evt.target?.result || "");
        const parsed = parseCsvText(text);
        if (parsed.length === 0) {
          setBulkImportError("No valid product rows found in the CSV. Please ensure headers match the template.");
          setBulkParsedProducts([]);
        } else {
          setBulkParsedProducts(parsed);
        }
      } catch {
        setBulkImportError("Failed to parse CSV file format.");
      }
    };
    reader.readAsText(file);
  };

  const handleExecuteBulkImport = async () => {
    if (bulkParsedProducts.length === 0) return;

    setBulkImporting(true);
    setBulkImportError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/products", {
        method: "POST",
        headers,
        body: JSON.stringify({ bulk: bulkParsedProducts }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Bulk import failed");
      }

      showToast(`Successfully imported ${json.count || bulkParsedProducts.length} products!`);
      setShowBulkImportModal(false);
      setBulkCsvFile(null);
      setBulkParsedProducts([]);
      
      const prodRes = await fetch("/api/admin/products", { headers });
      if (prodRes.ok) {
        const prodData = await prodRes.json();
        if (prodData.success && prodData.products) {
          setProducts(prodData.products);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Import failed";
      setBulkImportError(msg);
      showToast(msg, "error");
    } finally {
      setBulkImporting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Customer Profile & CRM Operations
  // ---------------------------------------------------------------------------
  const openAddCustomerModal = () => {
    setCustomerForm({
      full_name: "",
      email: "",
      phone_number: "",
      status: "Active",
      membership_tier: "Standard",
      reward_points: "100",
      concierge_notes: "",
    });
    setShowAddCustomerModal(true);
  };

  const openEditCustomerModal = (customer: CustomerProfile) => {
    setEditingCustomer(customer);
    setCustomerForm({
      full_name: customer.full_name,
      email: customer.email || "",
      phone_number: customer.phone_number || "",
      status: customer.status || "Active",
      membership_tier: customer.membership_tier,
      reward_points: String(customer.reward_points || 0),
      concierge_notes: customer.concierge_notes || "",
    });
  };

  const openViewCustomerModal = (customer: CustomerProfile) => {
    setViewingCustomer(customer);
    setCrmNoteDraft(customer.concierge_notes || "");
    setCustomerDetailSubTab("orders");
  };

  const handleSaveCrmNote = async () => {
    if (!viewingCustomer) return;
    setIsSavingCrmNote(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/users", {
        method: "PUT",
        headers,
        body: JSON.stringify({
          target: "customer",
          id: viewingCustomer.id,
          concierge_notes: crmNoteDraft,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save concierge notes");
      }
      const updatedNotes = crmNoteDraft;
      setCustomerProfiles((prev) =>
        prev.map((c) =>
          c.id === viewingCustomer.id ? { ...c, concierge_notes: updatedNotes } : c
        )
      );
      setViewingCustomer((prev) => (prev ? { ...prev, concierge_notes: updatedNotes } : null));
      showToast("Customer notes saved.");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to save notes";
      showToast(message, "error");
    } finally {
      setIsSavingCrmNote(false);
    }
  };

  const handleConvertGuestToPatron = async () => {
    if (!viewingCustomer) return;
    setIsConvertingGuest(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/users", {
        method: "PUT",
        headers,
        body: JSON.stringify({
          target: "customer",
          id: viewingCustomer.id,
          full_name: viewingCustomer.full_name,
          email: viewingCustomer.email,
          phone_number: viewingCustomer.phone_number,
          status: "Active",
          membership_tier: viewingCustomer.membership_tier || "Standard",
          reward_points: 100,
          concierge_notes: crmNoteDraft || viewingCustomer.concierge_notes,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to convert guest to permanent patron");
      }
      const newProfile: CustomerProfile = json.data;
      setCustomerProfiles((prev) =>
        prev.map((c) =>
          c.id === viewingCustomer.id ? { ...c, ...newProfile, is_guest: false } : c
        )
      );
      setViewingCustomer((prev) => (prev ? { ...prev, ...newProfile, is_guest: false } : null));
      showToast("Guest converted to registered customer.");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to convert guest";
      showToast(message, "error");
    } finally {
      setIsConvertingGuest(false);
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers,
        body: JSON.stringify({
          target: "customer",
          ...customerForm,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to create customer");
      }

      const created: CustomerProfile = json.data || {
        id: crypto.randomUUID(),
        ...customerForm,
        reward_points: Number(customerForm.reward_points),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      setCustomerProfiles([created, ...customerProfiles]);
      setShowAddCustomerModal(false);
      showToast(`Customer account for "${created.full_name}" created.`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to create customer";
      showToast(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/users", {
        method: "PUT",
        headers,
        body: JSON.stringify({
          target: "customer",
          id: editingCustomer.id,
          ...customerForm,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update customer");
      }

      const updated: CustomerProfile = json.data || {
        ...editingCustomer,
        ...customerForm,
        reward_points: Number(customerForm.reward_points),
      };

      setCustomerProfiles(customerProfiles.map((c) => (c.id === updated.id ? updated : c)));
      setEditingCustomer(null);
      showToast(`Customer account for "${updated.full_name}" updated.`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to update customer";
      showToast(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteCustomer = async () => {
    if (!deletingCustomer) return;
    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/users?target=customer&id=${deletingCustomer.id}`, {
        method: "DELETE",
        headers,
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to delete customer");
      }

      setCustomerProfiles(customerProfiles.filter((c) => c.id !== deletingCustomer.id));
      showToast(`Customer "${deletingCustomer.full_name}" profile deleted.`);
      setDeletingCustomer(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to delete customer";
      showToast(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Inquiries & Newsletter Management
  // ---------------------------------------------------------------------------
  const handleUpdateInquiryStatus = async (id: string, newStatus: ContactInquiry["status"]) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/inquiries", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ id, status: newStatus }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setInquiries(inquiries.map((inq) => (inq.id === id ? { ...inq, status: newStatus } : inq)));
        if (viewingInquiry && viewingInquiry.id === id) {
          setViewingInquiry({ ...viewingInquiry, status: newStatus });
        }
        showToast(`Inquiry status updated to ${newStatus}.`);
      } else {
        throw new Error(json.error || "Failed to update inquiry status");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Update failed";
      showToast(message, "error");
    }
  };

  const handleSendInquiryAcknowledgement = async (inq: ContactInquiry) => {
    try {
      setSendingAckId(inq.id);
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/inquiries", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "acknowledge", id: inq.id }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        showToast(`Reply email sent to ${inq.email} from support@avsaraa.in`, "success");
      } else {
        showToast(json.error || "Failed to send reply email", "error");
      }
    } catch {
      showToast("Error sending reply email", "error");
    } finally {
      setSendingAckId(null);
    }
  };

  const handleDeleteInquiry = async () => {
    if (!deletingInquiry) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/inquiries?id=${deletingInquiry.id}&target=inquiry`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setInquiries(inquiries.filter((inq) => inq.id !== deletingInquiry.id));
        setDeletingInquiry(null);
        showToast("Inquiry deleted.");
      } else {
        throw new Error(json.error || "Failed to delete inquiry");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Deletion failed";
      showToast(message, "error");
    }
  };

  const handleDeleteSubscriber = async (id: string) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/inquiries?id=${id}&target=subscriber`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setSubscribers(subscribers.filter((s) => s.id !== id));
        showToast("Subscriber removed from list.");
      } else {
        throw new Error(json.error || "Failed to remove subscriber");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Removal failed";
      showToast(message, "error");
    }
  };

  // ---------------------------------------------------------------------------
  // Customer Review Management Handlers
  // ---------------------------------------------------------------------------
  const handleDeleteReview = async (reviewId: string) => {
    if (
      !window.confirm(
        "Are you sure you want to permanently delete this customer review? All patron photos will be removed."
      )
    ) {
      return;
    }

    setIsDeletingReviewId(reviewId);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/reviews?id=${reviewId}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setReviews((prev) => prev.filter((r) => r.id !== reviewId));
        showToast("Customer review deleted permanently.", "success");
      } else {
        throw new Error(json.error || "Failed to delete review");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Deletion failed";
      showToast(msg, "error");
    } finally {
      setIsDeletingReviewId(null);
    }
  };

  const handleToggleReviewStatus = async (review: ProductReview) => {
    const nextStatus = review.status === "published" ? "hidden" : "published";
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/reviews", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          id: review.id,
          status: nextStatus,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setReviews((prev) =>
          prev.map((r) => (r.id === review.id ? { ...r, status: nextStatus } : r))
        );
        showToast(`Review marked as ${nextStatus}.`, "success");
      } else {
        throw new Error(json.error || "Failed to update review status");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Status update failed";
      showToast(msg, "error");
    }
  };

  // Inline Quick Edit & Bulk Product Actions
  const startInlineProductEdit = (product: Product) => {
    setInlineEditProductId(product.id);
    setInlineStockInput(String(product.stock_count ?? 0));
    setInlinePriceInput(String(product.price ?? 0));
    setInlinePublishInput((product.publish_status as "published" | "draft" | "scheduled" | "archived") || "published");
  };

  const handleInlineProductSave = async (product: Product) => {
    const parsedPrice = Number(inlinePriceInput);
    const parsedStock = Number(inlineStockInput);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      showToast("Please enter a valid non-negative price.", "error");
      return;
    }
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      showToast("Please enter a valid non-negative stock count.", "error");
      return;
    }

    setIsSavingInline(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          quickUpdate: {
            id: product.id,
            price: parsedPrice,
            stock_count: Math.floor(parsedStock),
            publish_status: inlinePublishInput,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Quick update failed");
      }
      const updated = normalizeProduct(json.data || { ...product, price: parsedPrice, stock_count: Math.floor(parsedStock), publish_status: inlinePublishInput });
      setProducts((prev) => prev.map((p) => (p.id === product.id ? updated : p)));
      setInlineEditProductId(null);
      showToast(`Quick-saved "${updated.name}".`);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Quick update failed", "error");
    } finally {
      setIsSavingInline(false);
    }
  };

  const handleBulkProductAction = async (action: "delete" | "publish_status", value?: string) => {
    if (selectedProductIds.length === 0) return;
    if (action === "delete" && !window.confirm(`Delete ${selectedProductIds.length} selected product(s)? This cannot be undone.`)) {
      return;
    }
    setIsBulkMutating(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          bulkAction: action,
          ids: selectedProductIds,
          ...(value ? { value } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Bulk action failed");
      }
      if (action === "delete") {
        const deletedSet = new Set(selectedProductIds);
        setProducts((prev) => prev.filter((p) => !deletedSet.has(p.id)));
        showToast(`Deleted ${selectedProductIds.length} product(s).`);
      } else if (action === "publish_status" && value) {
        const updatedSet = new Set(selectedProductIds);
        setProducts((prev) =>
          prev.map((p) =>
            updatedSet.has(p.id)
              ? { ...p, publish_status: value as Product["publish_status"] }
              : p
          )
        );
        showToast(`Updated ${selectedProductIds.length} product(s) to "${value}".`);
      }
      setSelectedProductIds([]);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Bulk action failed", "error");
    } finally {
      setIsBulkMutating(false);
    }
  };

  // Back-in-Stock Waitlist Actions
  const loadWaitlist = async () => {
    setShowWaitlistModal(true);
    setWaitlistLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/waitlist", { headers });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load waitlist");
      }
      setWaitlistRows(Array.isArray(json.waitlist) ? json.waitlist : []);
      setWaitlistSummary(Array.isArray(json.summaryByProduct) ? json.summaryByProduct : []);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to load waitlist", "error");
    } finally {
      setWaitlistLoading(false);
    }
  };

  const handleNotifyWaitlist = async (productId?: string) => {
    setNotifyingWaitlistId(productId || "__ALL__");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/waitlist", {
        method: "POST",
        headers,
        body: JSON.stringify(productId ? { productId } : { notifyAllInStock: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to send waitlist alerts");
      }
      showToast(
        `Waitlist alerts dispatched: ${json.notifiedCount || 0} notified (${json.emailSentCount || 0} email, ${json.whatsappSentCount || 0} WhatsApp).`
      );
      await loadWaitlist();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to notify waitlist", "error");
    } finally {
      setNotifyingWaitlistId(null);
    }
  };

  const handleRunAbandonedCartRecovery = async () => {
    setIsTriggeringAbandonedCarts(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/cron/abandoned-carts", {
        method: "POST",
        headers,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Abandoned cart recovery failed");
      }
      showToast(
        `Abandoned Cart Recovery: checked ${json.checked || 0} carts, sent ${json.remindersSent || 0} reminder(s) (${json.emailSent || 0} email, ${json.whatsappSent || 0} WhatsApp).`
      );
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Abandoned cart recovery failed", "error");
    } finally {
      setIsTriggeringAbandonedCarts(false);
    }
  };

  const handleRunPostDeliveryNudge = async () => {
    setIsTriggeringPostDeliveryNudge(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/cron/post-delivery-nudge", {
        method: "POST",
        headers,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Post-delivery nudge failed");
      }
      showToast(
        `Post-Delivery Nudge: checked ${json.checked || 0} delivered orders, sent ${json.nudgedCount || 0} nudge(s) (${json.emailSent || 0} email, ${json.whatsappSent || 0} WhatsApp).`
      );
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Post-delivery nudge failed", "error");
    } finally {
      setIsTriggeringPostDeliveryNudge(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Filtered Lists
  // ---------------------------------------------------------------------------
  const filteredReviews = useMemo(() => {
    return reviews.filter((r) => {
      const query = searchQuery.toLowerCase().trim();
      const matchSearch =
        !query ||
        r.customer_name.toLowerCase().includes(query) ||
        (r.title && r.title.toLowerCase().includes(query)) ||
        (r.comment || "").toLowerCase().includes(query) ||
        (r.product_name && r.product_name.toLowerCase().includes(query)) ||
        (r.customer_city && r.customer_city.toLowerCase().includes(query));

      let matchFilter = true;
      if (reviewFilter === "WITH_MEDIA") {
        matchFilter = Boolean(r.photos && r.photos.length > 0);
      } else if (reviewFilter === "5_STAR") {
        matchFilter = r.rating === 5;
      } else if (reviewFilter === "FLAGGED") {
        matchFilter = r.status === "flagged" || r.status === "hidden";
      }

      return matchSearch && matchFilter;
    });
  }, [reviews, searchQuery, reviewFilter]);
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.description && p.description.toLowerCase().includes(q)) ||
        (p.occasion_tags && p.occasion_tags.some((t) => t.toLowerCase().includes(q)));

      let matchCategory = true;
      if (categoryFilter === "PROMO") {
        matchCategory = Boolean(
          (p.mrp && p.mrp > p.price) ||
          (p.discount_percent && p.discount_percent > 0) ||
          (p.occasion_tags && p.occasion_tags.some((t) => t.toLowerCase().includes("promo") || t.toLowerCase().includes("sale")))
        );
      } else if (categoryFilter === "PUBLISHED") {
        matchCategory = !p.publish_status || p.publish_status === "published";
      } else if (categoryFilter === "DRAFTS") {
        matchCategory = Boolean(
          p.publish_status === "draft" || p.publish_status === "scheduled" || p.publish_status === "archived"
        );
      } else if (categoryFilter === "UNDER_1299") {
        matchCategory = p.price <= 1299;
      } else if (categoryFilter === "LOW_STOCK") {
        matchCategory = Boolean(p.stock_count !== undefined && p.stock_count > 0 && p.stock_count <= 3);
      } else if (categoryFilter === "OUT_OF_STOCK") {
        matchCategory = p.stock_count === 0;
      } else if (categoryFilter !== "ALL") {
        matchCategory = productMatchesCategory(p, categoryFilter);
      }
      return matchSearch && matchCategory;
    });
  }, [products, searchQuery, categoryFilter]);

  const filteredCustomers = useMemo(() => {
    return customerProfiles.filter((c) => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        c.full_name.toLowerCase().includes(q) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.phone_number && c.phone_number.includes(q)) ||
        (c.primary_city && c.primary_city.toLowerCase().includes(q));

      const matchSegment =
        customerSegmentFilter === "ALL" ||
        (customerSegmentFilter === "GUEST" && c.is_guest) ||
        (customerSegmentFilter === "REGISTERED" && !c.is_guest) ||
        c.rfm_segment === customerSegmentFilter ||
        c.membership_tier === customerSegmentFilter;

      return matchSearch && matchSegment;
    });
  }, [customerProfiles, searchQuery, customerSegmentFilter]);

  const handleExportCustomersCsv = () => {
    const csvSafe = (val: unknown): string => {
      const str = String(val ?? "");
      const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const header = [
      "Customer Name",
      "Email",
      "Phone",
      "Account Type",
      "Membership Tier",
      "Status",
      "City",
      "Total Orders",
      "Total Spend (INR)",
      "Reward Points",
      "Joined Date",
    ];
    const lines = [
      header.map(csvSafe).join(","),
      ...filteredCustomers.map((c) =>
        [
          c.full_name,
          c.email || "",
          c.phone_number || "",
          c.is_guest ? "Guest Buyer" : "Registered",
          c.membership_tier || "Standard",
          c.status || "Active",
          c.primary_city || "",
          c.order_count || 0,
          c.total_spend || 0,
          c.reward_points || 0,
          c.created_at ? new Date(c.created_at).toISOString().slice(0, 10) : "",
        ]
          .map(csvSafe)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `avsaraa-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredCustomers.length} customer record(s) to CSV.`);
  };

  const crmMetrics = useMemo(() => {
    const totalCustomers = customerProfiles.length;
    const totalSpend = customerProfiles.reduce((acc, c) => acc + (c.total_spend || 0), 0);
    const vipCount = customerProfiles.filter(
      (c) =>
        c.rfm_segment === "VIP Atelier" ||
        c.membership_tier === "VIP" ||
        c.membership_tier === "Atelier Circle"
    ).length;
    const repeatBuyers = customerProfiles.filter((c) => (c.order_count || 0) > 1).length;
    const guestCount = customerProfiles.filter((c) => c.is_guest).length;
    return {
      totalCustomers,
      totalSpend,
      vipCount,
      repeatBuyers,
      guestCount,
    };
  }, [customerProfiles]);

  const filteredInquiries = useMemo(() => {
    return inquiries.filter((inq) => {
      const matchSearch =
        inq.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        inq.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
        inq.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
        inq.message.toLowerCase().includes(searchQuery.toLowerCase());
      const matchStatus = inquiryStatusFilter === "ALL" || inq.status === inquiryStatusFilter;
      return matchSearch && matchStatus;
    });
  }, [inquiries, searchQuery, inquiryStatusFilter]);

  // Executive KPI Aggregations
  const orderStats = useMemo(() => {
    const totalOrders = adminOrders.length;
    const paidOrders = adminOrders.filter((o) => o.payment_status === "Paid");
    const totalRevenue = paidOrders.reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);
    const avgOrderValue = paidOrders.length > 0 ? Math.round(totalRevenue / paidOrders.length) : 0;
    const awaitingDispatchCount = adminOrders.filter(
      (o) => o.order_status === "Confirmed" || o.order_status === "Processing"
    ).length;
    const exchangeRequestedCount = adminOrders.filter((o) => o.order_status === "Exchange Requested").length;
    const inTransitCount = adminOrders.filter((o) => o.order_status === "Dispatched" || o.order_status === "Out for Delivery").length;
    const deliveredCount = adminOrders.filter((o) => o.order_status === "Delivered").length;
    return {
      totalOrders,
      paidOrdersCount: paidOrders.length,
      totalRevenue,
      avgOrderValue,
      awaitingDispatchCount,
      exchangeRequestedCount,
      inTransitCount,
      deliveredCount,
    };
  }, [adminOrders]);

  const inventoryStats = useMemo(() => {
    const totalProducts = products.length;
    const lowStockCount = products.filter((p) => p.stock_count !== undefined && p.stock_count > 0 && p.stock_count <= 3).length;
    const outOfStockCount = products.filter((p) => p.stock_count === 0).length;
    const totalStockSum = products.reduce((acc, p) => acc + (Number(p.stock_count) || 0), 0);
    return {
      totalProducts,
      lowStockCount,
      outOfStockCount,
      totalStockSum,
    };
  }, [products]);

  const inquiryStats = useMemo(() => {
    const unreadCount = inquiries.filter((i) => i.status === "Unread").length;
    return {
      unreadCount,
      total: inquiries.length,
    };
  }, [inquiries]);

  // ---------------------------------------------------------------------------
  // AUTH CHECKING: CLEAN MINIMAL SPINNER WHILE VERIFYING SECURITY CREDENTIALS
  // ---------------------------------------------------------------------------
  if (authChecking) {
    return (
      <div
        style={{
          minHeight: "100vh",
          backgroundColor: "#F7F2EE",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          gap: "18px",
        }}
      >
        <AvsaraaLogo size="md" width={140} />
        <div style={{ display: "flex", alignItems: "center", gap: "10px", color: "#866951", fontSize: "13.5px" }}>
          <SpinnerIcon size={18} color="#866951" />
          <span>Checking admin login...</span>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // SECURITY GATE: RENDER IF USER IS NOT AN AUTHORIZED SUPER ADMINISTRATOR
  // ---------------------------------------------------------------------------
  if (!isAuthorizedAdmin) {
    return (
      <main
        style={{
          minHeight: "100vh",
          backgroundColor: "#F7F2EE",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
        }}
      >
        <div
          style={{
            maxWidth: "420px",
            width: "100%",
            backgroundColor: "#FFFFFF",
            borderRadius: "20px",
            border: "1px solid #E8DED3",
            padding: "clamp(22px, 5vw, 36px) clamp(18px, 4vw, 32px)",
            boxShadow: "0 16px 40px rgba(38,27,19,0.08)",
            textAlign: "center",
          }}
        >
          <div style={{ display: "inline-flex", justifyContent: "center", marginBottom: "16px" }}>
            <AvsaraaLogo size="md" width={130} />
          </div>

          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "50%",
              backgroundColor: "#FAF7F2",
              border: "1px solid #CFBEAD",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 16px",
            }}
          >
            <ShieldCheckIcon size={26} color="#866951" />
          </div>

          <h1
            style={{
              fontSize: "22px",
              fontWeight: 600,
              color: "#261B13",
              fontFamily: "var(--font-serif)",
              marginBottom: "8px",
            }}
          >
            Admin Login
          </h1>
          <p style={{ fontSize: "13px", color: "#866951", lineHeight: "1.5", marginBottom: "22px" }}>
            Enter your admin password to open the Avsaraa dashboard.
          </p>

          {sessionUser && sessionUser.email && sessionUser.id !== "admin-master" && sessionUser.id !== "admin-env-user" && (
            <div
              style={{
                backgroundColor: "#FFFBEB",
                border: "1px solid #FDE68A",
                color: "#92400E",
                padding: "10px 14px",
                borderRadius: "10px",
                fontSize: "12px",
                marginBottom: "16px",
                textAlign: "left",
                lineHeight: "1.5",
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: "2px" }}>Logged in as customer</div>
              Signed in as <strong>{sessionUser.email}</strong>. Enter the admin password below for admin access.
            </div>
          )}

          {authGateError && (
            <div
              style={{
                backgroundColor: "#FEE2E2",
                border: "1px solid #FCA5A5",
                color: "#B91C1C",
                padding: "10px 14px",
                borderRadius: "8px",
                fontSize: "12px",
                marginBottom: "16px",
                textAlign: "left",
              }}
            >
              {authGateError}
            </div>
          )}

          <form onSubmit={handleAdminGateLogin} style={{ display: "flex", flexDirection: "column", gap: "16px", textAlign: "left" }}>
            <div>
              <label
                htmlFor="admin-password-input"
                style={{
                  display: "block",
                  fontSize: "11px",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: "#866951",
                  marginBottom: "6px",
                }}
              >
                Admin Password
              </label>
              <div style={{ position: "relative" }}>
                <input
                  id="admin-password-input"
                  type={showPassword ? "text" : "password"}
                  required
                  autoFocus
                  value={authGatePassword}
                  onChange={(e) => setAuthGatePassword(e.target.value)}
                  placeholder="Enter password"
                  style={{
                    width: "100%",
                    padding: "12px 42px 12px 14px",
                    borderRadius: "10px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FCFAF7",
                    fontSize: "14px",
                    color: "#261B13",
                    boxSizing: "border-box",
                    outline: "none",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: "absolute",
                    right: "10px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "#866951",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "4px",
                  }}
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  <EyeIcon size={18} color="#866951" />
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoggingIn}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                padding: "12px 20px",
                borderRadius: "10px",
                backgroundColor: "#261B13",
                color: "#F7F2EE",
                fontSize: "13px",
                fontWeight: 600,
                marginTop: "4px",
                cursor: isLoggingIn ? "not-allowed" : "pointer",
                boxShadow: "0 4px 14px rgba(38,27,19,0.2)",
                border: "none",
              }}
            >
              {isLoggingIn ? <SpinnerIcon size={16} color="#FFFFFF" /> : <ShieldCheckIcon size={16} color="#C4AB94" />}
              <span>{isLoggingIn ? "Signing in..." : "Sign In"}</span>
            </button>
          </form>

          <div
            style={{
              marginTop: "20px",
              borderTop: "1px solid #E8DED3",
              paddingTop: "16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
            }}
          >
            <Link
              href="/"
              style={{
                fontSize: "12px",
                color: "#866951",
                textDecoration: "underline",
              }}
            >
              ← Back to Website
            </Link>
            {sessionUser && (
              <button
                type="button"
                onClick={handleAdminSignOut}
                style={{
                  fontSize: "12px",
                  color: "#B91C1C",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  // ---------------------------------------------------------------------------
  // MAIN DASHBOARD: AUTHENTICATED SUPER ADMIN COMMAND CENTER
  // ---------------------------------------------------------------------------
  return (
    <div className="admin-shell">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className="admin-toast"
          style={{
            padding: "12px 20px",
            borderRadius: "12px",
            backgroundColor:
              toastMessage.type === "error"
                ? "#B91C1C"
                : toastMessage.type === "info"
                ? "#1E70A2"
                : "#261B13",
            color: "#FFFFFF",
            fontSize: "13.5px",
            fontWeight: 500,
            boxShadow: "0 10px 30px rgba(0,0,0,0.25)",
            display: "flex",
            alignItems: "center",
            gap: "10px",
            animation: "fadeIn 0.2s ease",
          }}
        >
          {toastMessage.type === "success" && <CheckIcon size={16} color="#4ADE80" />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Top Header / Executive Command Bar */}
      <header className="admin-header">
        <div className="admin-header-inner">
          {/* Left: Brand Wordmark & Security Pill */}
          <div className="admin-header-brand">
            <Link href="/" style={{ display: "inline-block", transition: "opacity 0.15s" }}>
              <AvsaraaLogo size="sm" width={118} />
            </Link>
            <div className="admin-header-divider" style={{ height: "24px", width: "1px", backgroundColor: "#E8DED3" }} />
            <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "4px 10px",
                  borderRadius: "20px",
                  backgroundColor: "#F4EFFC",
                  color: "#6F42C1",
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  border: "1px solid #D8C7F5",
                }}
              >
                <ShieldCheckIcon size={12} color="#6F42C1" />
                ADMIN PANEL
              </span>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "4px 10px",
                  borderRadius: "20px",
                  backgroundColor: "#EBF8F2",
                  border: "1px solid #B5E8D2",
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#0F7A50",
                }}
                title="Website and admin APIs are online"
              >
                <span
                  style={{
                    width: "7px",
                    height: "7px",
                    borderRadius: "50%",
                    backgroundColor: "#10B981",
                    display: "inline-block",
                    boxShadow: "0 0 0 2px rgba(16, 185, 129, 0.25)",
                  }}
                />
                <span>Store Online</span>
              </div>
            </div>
          </div>

          {/* Right: Quick Actions & Profile */}
          <div className="admin-header-actions">
            {/* Global Command Palette Trigger (Ctrl+K) */}
            <button
              type="button"
              onClick={() => {
                setCommandQuery("");
                setShowCommandPalette(true);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                fontWeight: 600,
                color: "#543E2E",
                padding: "7px 10px",
                borderRadius: "8px",
                backgroundColor: "#FAF7F2",
                border: "1px solid #CFBEAD",
                cursor: "pointer",
              }}
              title={`Quick Search Orders, Products, Customers (${shortcutHint})`}
            >
              <SearchIcon size={13} color="#866951" />
              <span>Search</span>
              <kbd style={{ fontSize: "10px", padding: "1px 5px", borderRadius: "4px", backgroundColor: "#FFFFFF", border: "1px solid #E8DED3", color: "#866951", fontFamily: "monospace" }}>
                {shortcutHint}
              </kbd>
            </button>

            {/* Quick Add Product Shortcut (hidden on Products tab where primary Add Product lives) */}
            {activeTab !== "products" && (
            <button
              type="button"
              onClick={() => {
                setActiveTab("products");
                openAddProductModal();
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontSize: "12px",
                fontWeight: 600,
                color: "#FAF7F2",
                padding: "7px 12px",
                borderRadius: "8px",
                backgroundColor: "#261B13",
                border: "none",
                cursor: "pointer",
              }}
              title="Create a new product"
            >
              <PlusIcon size={13} color="#C5A059" />
              <span>Add Product</span>
            </button>
            )}

            {/* Live Data Refresh Button */}
            <button
              onClick={handleRefreshData}
              disabled={isRefreshing || isLoading}
              title="Reload latest data"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                fontWeight: 600,
                color: "#6E5B4E",
                padding: "7px 12px",
                borderRadius: "8px",
                backgroundColor: "#FFFFFF",
                border: "1px solid #CFBEAD",
                cursor: isRefreshing || isLoading ? "not-allowed" : "pointer",
                transition: "all 0.15s ease",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center" }}>
                {isRefreshing ? <SpinnerIcon size={14} color="#866951" /> : <RefreshIcon size={14} color="#866951" />}
              </span>
              <span>{isRefreshing ? "Refreshing..." : "Refresh Data"}</span>
            </button>

            {/* Storefront Link */}
            <Link
              href="/"
              target="_blank"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                fontWeight: 600,
                color: "#261B13",
                padding: "7px 12px",
                borderRadius: "8px",
                backgroundColor: "#FAF7F2",
                border: "1px solid #CFBEAD",
                textDecoration: "none",
                transition: "all 0.15s ease",
              }}
              title="Open website in a new tab"
            >
              <span>Open Website</span>
              <span style={{ fontSize: "11px", color: "#866951" }}>↗</span>
            </Link>

            {/* Super Admin Profile Pill & Sign Out */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "4px 6px 4px 10px",
                borderRadius: "30px",
                backgroundColor: "#FFFFFF",
                border: "1px solid #CFBEAD",
                boxShadow: "0 2px 6px rgba(38,27,19,0.03)",
              }}
            >
              <div
                style={{
                  width: "26px",
                  height: "26px",
                  borderRadius: "50%",
                  backgroundColor: "#261B13",
                  color: "#C5A059",
                  border: "1.5px solid #C5A059",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "10px",
                  fontWeight: 700,
                }}
              >
                {superAdmin.full_name ? superAdmin.full_name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2) : "SA"}
              </div>
              <span style={{ fontSize: "12px", fontWeight: 600, color: "#261B13" }}>
                {superAdmin.full_name}
              </span>
              <button
                onClick={handleAdminSignOut}
                title="Sign out of Super Admin Console"
                style={{
                  padding: "4px 8px",
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#B91C1C",
                  borderRadius: "6px",
                  border: "1px solid #FCA5A5",
                  backgroundColor: "#FEF2F2",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                }}
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="admin-main">
        {(() => {
          const selectTab = (tabId: typeof activeTab) => {
            setActiveTab(tabId);
            setSearchQuery("");
            setShowCatalogToolsMenu(false);
            setShowCustomerToolsMenu(false);
            if (tabId === "products") setCategoryFilter("ALL");
            if (tabId === "customers") setCustomerSegmentFilter("ALL");
            if (tabId === "inquiries") setInquiryStatusFilter("ALL");
          };

          const navGroups: Array<{
            group: string;
            items: Array<{
              id: typeof activeTab;
              label: string;
              count?: number;
              alertCount?: number;
              icon: React.ReactNode;
            }>;
          }> = [
            {
              group: "Overview",
              items: [{ id: "analytics", label: "Sales Overview", icon: <DiamondCrownIcon size={16} /> }],
            },
            {
              group: "Storefront",
              items: [
                { id: "orders", label: "Orders", count: adminOrders.length, icon: <DeliveryVanIcon size={16} /> },
                { id: "products", label: "Products", count: products.length, icon: <ShoppingBagIcon size={16} /> },
                { id: "coupons", label: "Promo Codes", icon: <TagIcon size={16} /> },
              ],
            },
            {
              group: "Customers",
              items: [
                { id: "customers", label: "Customers", count: customerProfiles.length, icon: <UserIcon size={16} /> },
                {
                  id: "inquiries",
                  label: "Messages",
                  count: inquiries.length,
                  alertCount: inquiryStats.unreadCount,
                  icon: <MailIcon size={16} />,
                },
                { id: "reviews", label: "Reviews", count: reviews.length, icon: <StarIcon size={16} /> },
              ],
            },
            {
              group: "System",
              items: [
                { id: "audit_logs", label: "Audit Logs", icon: <ShieldCheckIcon size={16} /> },
                { id: "super_admin", label: "Admin Settings", icon: <ShieldCheckIcon size={16} /> },
              ],
            },
          ];

          const allNavItems = navGroups.flatMap((g) => g.items);

          const sectionMeta: Record<typeof activeTab, { title: string; subtitle: string }> = {
            analytics: {
              title: "Sales Overview",
              subtitle: "Revenue, order volume, and store performance at a glance.",
            },
            orders: {
              title: "Orders & Fulfillment",
              subtitle: "Track shipments, update statuses, and manage exchanges.",
            },
            products: {
              title: "Products & Inventory",
              subtitle: "Manage catalog items, pricing, colour variants, and storefront order.",
            },
            customers: {
              title: "Customers & CRM",
              subtitle: "View buyer profiles, order history, loyalty tiers, and notes.",
            },
            coupons: {
              title: "Promo Codes & Offers",
              subtitle: "Create percentage, flat, or free-shipping discount codes.",
            },
            inquiries: {
              title: "Messages & Subscribers",
              subtitle: "Respond to customer inquiries and manage newsletter signups.",
            },
            reviews: {
              title: "Customer Reviews",
              subtitle: "Moderate verified buyer reviews and customer photos.",
            },
            audit_logs: {
              title: "Audit Logs & Webhooks",
              subtitle: "Monitor administrative changes and deduplicated webhook activity.",
            },
            super_admin: {
              title: "Admin Settings",
              subtitle: "Super administrator profile, permissions, and governance.",
            },
          };

          const currentMeta = sectionMeta[activeTab];

          return (
            <div className="admin-workspace-shell">
              {/* Desktop Left Sidebar */}
              <aside className="admin-sidebar" aria-label="Admin Navigation">
                {navGroups.map((group) => (
                  <div key={group.group} style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                    <div className="admin-nav-group-label">{group.group}</div>
                    {group.items.map((item) => {
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => selectTab(item.id)}
                          className="admin-sidebar-item"
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
                            <span style={{ color: isActive ? "#C5A059" : "#866951", display: "inline-flex", flexShrink: 0 }}>
                              {item.icon}
                            </span>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {item.label}
                            </span>
                          </span>
                          {item.count !== undefined && (
                            <span
                              style={{
                                fontSize: "11px",
                                fontWeight: 700,
                                padding: "1px 7px",
                                borderRadius: "999px",
                                backgroundColor: isActive
                                  ? "#C5A059"
                                  : item.alertCount && item.alertCount > 0
                                  ? "#FEE2E2"
                                  : "#F2EBE3",
                                color: isActive
                                  ? "#261B13"
                                  : item.alertCount && item.alertCount > 0
                                  ? "#B91C1C"
                                  : "#6E5B4E",
                                flexShrink: 0,
                              }}
                            >
                              {item.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}

                {/* Sidebar Store Pulse */}
                <button
                  type="button"
                  onClick={() => {
                    if (products.length === 0) {
                      setActiveTab("products");
                      openAddProductModal();
                    } else {
                      selectTab("products");
                      if (inventoryStats.outOfStockCount > 0) setCategoryFilter("OUT_OF_STOCK");
                      else if (inventoryStats.lowStockCount > 0) setCategoryFilter("LOW_STOCK");
                    }
                  }}
                  style={{
                    marginTop: "4px",
                    padding: "12px",
                    borderRadius: "12px",
                    backgroundColor: "#FAF7F2",
                    border: "1px solid #E8DED3",
                    display: "flex",
                    flexDirection: "column",
                    gap: "5px",
                    textAlign: "left",
                    cursor: "pointer",
                    width: "100%",
                  }}
                >
                  <div style={{ fontSize: "10.5px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951" }}>
                    Inventory Pulse
                  </div>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: "#261B13" }}>
                    {products.length === 0 ? "No products yet" : `${inventoryStats.totalStockSum} units in stock`}
                  </div>
                  <div
                    style={{
                      fontSize: "11px",
                      color:
                        products.length === 0
                          ? "#866951"
                          : inventoryStats.lowStockCount > 0 || inventoryStats.outOfStockCount > 0
                          ? "#B91C1C"
                          : "#0F7A50",
                      fontWeight: 600,
                    }}
                  >
                    {products.length === 0
                      ? "+ Add first product →"
                      : inventoryStats.outOfStockCount > 0 || inventoryStats.lowStockCount > 0
                      ? `${inventoryStats.outOfStockCount} OOS · ${inventoryStats.lowStockCount} Low Stock →`
                      : "All products stocked"}
                  </div>
                </button>
              </aside>

              {/* Main Workspace Column */}
              <div style={{ minWidth: 0 }}>
                {/* Mobile / Tablet Single-Row Scrollable Tab Bar */}
                <div className="admin-mobile-tabs-bar" style={{ marginBottom: "16px" }}>
                  <div
                    role="tablist"
                    aria-label="Admin Management Sections"
                    className="admin-tabs-scroll"
                    style={{
                      alignItems: "center",
                      gap: "4px",
                      backgroundColor: "#EFE8E1",
                      borderRadius: "14px",
                      padding: "4px",
                      maxWidth: "100%",
                      boxShadow: "inset 0 1px 3px rgba(38,27,19,0.06)",
                    }}
                  >
                    {allNavItems.map((tab) => {
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => selectTab(tab.id)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "7px",
                            padding: "8px 14px",
                            borderRadius: "10px",
                            fontSize: "13px",
                            fontWeight: isActive ? 700 : 500,
                            color: isActive ? "#FAF7F2" : "#6E5B4E",
                            backgroundColor: isActive ? "#261B13" : "transparent",
                            border: isActive ? "1px solid #261B13" : "1px solid transparent",
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                            boxShadow: isActive ? "0 2px 8px rgba(38,27,19,0.18)" : "none",
                            transition: "all 0.15s ease",
                          }}
                        >
                          <span style={{ color: isActive ? "#C5A059" : "inherit" }}>{tab.icon}</span>
                          <span>{tab.label}</span>
                          {tab.count !== undefined && (
                            <span
                              style={{
                                fontSize: "11px",
                                fontWeight: 700,
                                padding: "1px 6px",
                                borderRadius: "10px",
                                backgroundColor: isActive ? "#C5A059" : "rgba(110,91,78,0.14)",
                                color: isActive ? "#261B13" : "#6E5B4E",
                              }}
                            >
                              {tab.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Contextual Section Page Header */}
                <div className="admin-section-header">
                  <div>
                    <h1 style={{ fontSize: "clamp(20px, 2.4vw, 24px)", fontWeight: 700, color: "#261B13", margin: 0, lineHeight: 1.2 }}>
                      {currentMeta.title}
                    </h1>
                    <p style={{ fontSize: "12.5px", color: "#866951", margin: "4px 0 0", lineHeight: 1.4 }}>
                      {currentMeta.subtitle}
                    </p>
                  </div>

                  {/* Section-Specific Action Buttons */}
                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    {activeTab === "products" && (
                      <>
                        <div className="admin-tools-menu">
                          <button
                            type="button"
                            aria-expanded={showCatalogToolsMenu}
                            onClick={() => setShowCatalogToolsMenu((prev) => !prev)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "9px 14px",
                              backgroundColor: "#FFFFFF",
                              color: "#543E2E",
                              borderRadius: "10px",
                              fontSize: "12.5px",
                              fontWeight: 600,
                              border: "1px solid #CFBEAD",
                              cursor: "pointer",
                            }}
                          >
                            <span>Catalog Tools</span>
                            <span style={{ fontSize: "10px" }}>{showCatalogToolsMenu ? "▲" : "▼"}</span>
                          </button>
                          {showCatalogToolsMenu && (
                            <div className="admin-tools-popover" role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className="admin-tools-menu-item"
                                disabled={isReorderingShowcase}
                                onClick={() => {
                                  setShowCatalogToolsMenu(false);
                                  saveShowcaseOrder(products);
                                }}
                              >
                                <span>{isReorderingShowcase ? "⏳" : "✓"}</span>
                                <span>{isReorderingShowcase ? "Saving Display Order..." : "Save Display Order"}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="admin-tools-menu-item"
                                onClick={() => {
                                  setShowCatalogToolsMenu(false);
                                  setShowBulkImportModal(true);
                                  setBulkCsvFile(null);
                                  setBulkParsedProducts([]);
                                  setBulkImportError(null);
                                }}
                              >
                                <span>📄</span>
                                <span>Import Products CSV</span>
                              </button>
                              <a
                                role="menuitem"
                                href="/api/admin/products/template"
                                download="avsaraa-products-template.csv"
                                className="admin-tools-menu-item"
                                onClick={() => setShowCatalogToolsMenu(false)}
                              >
                                <span>📥</span>
                                <span>Download CSV Template</span>
                              </a>
                              <button
                                type="button"
                                role="menuitem"
                                className="admin-tools-menu-item"
                                onClick={() => {
                                  setShowCatalogToolsMenu(false);
                                  setShowCatalogFeedsModal(true);
                                }}
                              >
                                <span>🔗</span>
                                <span>Shopping &amp; Marketplace Feeds</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={loadWaitlist}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "9px 14px",
                            backgroundColor: "#FAF7F2",
                            color: "#543E2E",
                            borderRadius: "10px",
                            fontSize: "12.5px",
                            fontWeight: 600,
                            border: "1px solid #CFBEAD",
                            cursor: "pointer",
                          }}
                        >
                          <span>🔔 Waitlist Alerts</span>
                        </button>

                        <button
                          type="button"
                          onClick={openAddProductModal}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "9px 16px",
                            backgroundColor: "#261B13",
                            color: "#FAF7F2",
                            borderRadius: "10px",
                            fontSize: "13px",
                            fontWeight: 600,
                            border: "none",
                            cursor: "pointer",
                            boxShadow: "0 4px 14px rgba(38,27,19,0.15)",
                          }}
                        >
                          <PlusIcon size={15} color="#C5A059" />
                          <span>Add Product</span>
                        </button>
                      </>
                    )}

                    {activeTab === "customers" && (
                      <>
                        <div className="admin-tools-menu">
                          <button
                            type="button"
                            aria-expanded={showCustomerToolsMenu}
                            onClick={() => setShowCustomerToolsMenu((prev) => !prev)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "9px 14px",
                              backgroundColor: "#FFFFFF",
                              color: "#543E2E",
                              borderRadius: "10px",
                              fontSize: "12.5px",
                              fontWeight: 600,
                              border: "1px solid #CFBEAD",
                              cursor: "pointer",
                            }}
                          >
                            <span>Customer Tools</span>
                            <span style={{ fontSize: "10px" }}>{showCustomerToolsMenu ? "▲" : "▼"}</span>
                          </button>
                          {showCustomerToolsMenu && (
                            <div className="admin-tools-popover" role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className="admin-tools-menu-item"
                                disabled={isTriggeringPostDeliveryNudge}
                                onClick={() => {
                                  setShowCustomerToolsMenu(false);
                                  void handleRunPostDeliveryNudge();
                                }}
                              >
                                <span>{isTriggeringPostDeliveryNudge ? "⏳" : "✨"}</span>
                                <span>{isTriggeringPostDeliveryNudge ? "Sending Nudges..." : "Send Exchange & Review Nudges"}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="admin-tools-menu-item"
                                disabled={isTriggeringAbandonedCarts}
                                onClick={() => {
                                  setShowCustomerToolsMenu(false);
                                  void handleRunAbandonedCartRecovery();
                                }}
                              >
                                <span>{isTriggeringAbandonedCarts ? "⏳" : "🛒"}</span>
                                <span>{isTriggeringAbandonedCarts ? "Sending Recovery..." : "Recover Abandoned Carts"}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="admin-tools-menu-item"
                                onClick={() => {
                                  setShowCustomerToolsMenu(false);
                                  handleExportCustomersCsv();
                                }}
                              >
                                <span>📥</span>
                                <span>Export Customers CSV</span>
                              </button>
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={openAddCustomerModal}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "9px 16px",
                            backgroundColor: "#261B13",
                            color: "#FAF7F2",
                            borderRadius: "10px",
                            fontSize: "13px",
                            fontWeight: 600,
                            border: "none",
                            cursor: "pointer",
                            boxShadow: "0 4px 14px rgba(38,27,19,0.15)",
                          }}
                        >
                          <PlusIcon size={15} color="#C5A059" />
                          <span>Add Customer</span>
                        </button>
                      </>
                    )}

                    {activeTab === "reviews" && (
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "8px 14px",
                            backgroundColor: "#FAF6F0",
                            border: "1px solid #E8DED3",
                            borderRadius: "8px",
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#866951",
                          }}
                        >
                          <CameraIcon size={14} color="#866951" />
                          <span>{reviews.reduce((acc, r) => acc + (r.photos?.length || 0), 0)} Customer Photos</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReview(null);
                            setShowReviewModal(true);
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "9px 16px",
                            backgroundColor: "#261B13",
                            color: "#FAF7F2",
                            borderRadius: "10px",
                            fontSize: "13px",
                            fontWeight: 600,
                            border: "none",
                            cursor: "pointer",
                            boxShadow: "0 4px 14px rgba(38,27,19,0.15)",
                          }}
                        >
                          <PlusIcon size={15} color="#C5A059" />
                          <span>Add Review</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Action Center & Store Shortcuts (shown cleanly on Sales Overview) */}
                {activeTab === "analytics" && (
                  <div
                    className="admin-kpi-grid"
                    style={{
                      marginBottom: "22px",
                    }}
                  >
                    {/* Card 1: Orders Needing Attention */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => selectTab("orders")}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectTab("orders"); } }}
                      style={{
                        backgroundColor: "#FFFFFF",
                        border: orderStats.exchangeRequestedCount > 0 ? "1px solid #F59E0B" : "1px solid #E8DED3",
                        borderRadius: "14px",
                        padding: "16px 18px",
                        boxShadow: "0 3px 12px rgba(38,27,19,0.03)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <span style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951", fontWeight: 700 }}>
                          Orders to Handle
                        </span>
                        <div style={{ fontSize: "22px", fontWeight: 700, color: "#261B13", marginTop: "4px" }}>
                          {orderStats.awaitingDispatchCount + orderStats.exchangeRequestedCount} Pending
                        </div>
                        <span style={{ fontSize: "11.5px", color: orderStats.exchangeRequestedCount > 0 ? "#B37A2C" : "#0F7A50", fontWeight: 600 }}>
                          {orderStats.exchangeRequestedCount > 0
                            ? `${orderStats.awaitingDispatchCount} to ship · ${orderStats.exchangeRequestedCount} exchange →`
                            : orderStats.awaitingDispatchCount > 0
                            ? `${orderStats.awaitingDispatchCount} ready to pack & ship →`
                            : `${adminOrders.length} total orders · View all →`}
                        </span>
                      </div>
                      <div
                        style={{
                          width: "40px",
                          height: "40px",
                          borderRadius: "12px",
                          backgroundColor: "#F7F2EE",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        <DeliveryVanIcon size={19} color="#866951" />
                      </div>
                    </div>

                    {/* Card 2: Stock Alerts */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (products.length === 0) {
                          setActiveTab("products");
                          openAddProductModal();
                        } else {
                          selectTab("products");
                          if (inventoryStats.outOfStockCount > 0) setCategoryFilter("OUT_OF_STOCK");
                          else if (inventoryStats.lowStockCount > 0) setCategoryFilter("LOW_STOCK");
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          selectTab("products");
                        }
                      }}
                      style={{
                        backgroundColor: "#FFFFFF",
                        border: inventoryStats.outOfStockCount > 0 ? "1px solid #FCA5A5" : "1px solid #E8DED3",
                        borderRadius: "14px",
                        padding: "16px 18px",
                        boxShadow: "0 3px 12px rgba(38,27,19,0.03)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <span style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951", fontWeight: 700 }}>
                          Catalog &amp; Stock
                        </span>
                        <div style={{ fontSize: "22px", fontWeight: 700, color: "#261B13", marginTop: "4px" }}>
                          {products.length === 0
                            ? "Empty Catalog"
                            : inventoryStats.outOfStockCount + inventoryStats.lowStockCount > 0
                            ? `${inventoryStats.outOfStockCount + inventoryStats.lowStockCount} Stock Alerts`
                            : `${products.length} Products`}
                        </div>
                        <span
                          style={{
                            fontSize: "11.5px",
                            color: inventoryStats.lowStockCount > 0 || inventoryStats.outOfStockCount > 0 ? "#B91C1C" : "#0F7A50",
                            fontWeight: 600,
                          }}
                        >
                          {products.length === 0
                            ? "+ Click to add your first item →"
                            : inventoryStats.lowStockCount > 0 || inventoryStats.outOfStockCount > 0
                            ? `${inventoryStats.outOfStockCount} sold out · ${inventoryStats.lowStockCount} low →`
                            : `${inventoryStats.totalStockSum} units ready to sell →`}
                        </span>
                      </div>
                      <div
                        style={{
                          width: "40px",
                          height: "40px",
                          borderRadius: "12px",
                          backgroundColor: "#EBF8F2",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        <ShoppingBagIcon size={19} color="#0F7A50" />
                      </div>
                    </div>

                    {/* Card 3: Customer Messages */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        selectTab("inquiries");
                        if (inquiryStats.unreadCount > 0) setInquiryStatusFilter("Unread");
                      }}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectTab("inquiries"); } }}
                      style={{
                        backgroundColor: "#FFFFFF",
                        border: inquiryStats.unreadCount > 0 ? "1px solid #C4B5FD" : "1px solid #E8DED3",
                        borderRadius: "14px",
                        padding: "16px 18px",
                        boxShadow: "0 3px 12px rgba(38,27,19,0.03)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <span style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951", fontWeight: 700 }}>
                          Customer Inbox
                        </span>
                        <div style={{ fontSize: "22px", fontWeight: 700, color: "#261B13", marginTop: "4px" }}>
                          {inquiryStats.unreadCount > 0 ? `${inquiryStats.unreadCount} Unread` : "All Caught Up"}
                        </div>
                        <span style={{ fontSize: "11.5px", color: inquiryStats.unreadCount > 0 ? "#B91C1C" : "#6E5B4E", fontWeight: 600 }}>
                          {inquiries.length} inquiries · {subscribers.length} subscribers →
                        </span>
                      </div>
                      <div
                        style={{
                          width: "40px",
                          height: "40px",
                          borderRadius: "12px",
                          backgroundColor: "#F5F3FF",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        <MailIcon size={19} color="#7C3AED" />
                      </div>
                    </div>

                    {/* Card 4: One-Click Tasks */}
                    <div
                      style={{
                        backgroundColor: "#FFFFFF",
                        border: "1px solid #E8DED3",
                        borderRadius: "14px",
                        padding: "14px 16px",
                        boxShadow: "0 3px 12px rgba(38,27,19,0.03)",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        gap: "10px",
                      }}
                    >
                      <span style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951", fontWeight: 700 }}>
                        Quick Shortcuts
                      </span>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab("products");
                            openAddProductModal();
                          }}
                          style={{
                            flex: "1 1 auto",
                            padding: "8px 10px",
                            borderRadius: "8px",
                            backgroundColor: "#261B13",
                            color: "#FAF7F2",
                            border: "none",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                          }}
                        >
                          + Add Product
                        </button>
                        <button
                          type="button"
                          onClick={() => selectTab("coupons")}
                          style={{
                            flex: "1 1 auto",
                            padding: "8px 10px",
                            borderRadius: "8px",
                            backgroundColor: "#FAF7F2",
                            color: "#261B13",
                            border: "1px solid #CFBEAD",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Promo Codes
                        </button>
                      </div>
                    </div>
                  </div>
                )}

        {/* Search & Filter Toolbar with Quick Pills */}
        {activeTab !== "analytics" && activeTab !== "orders" && activeTab !== "coupons" && activeTab !== "audit_logs" && activeTab !== "super_admin" && (
          <div
            style={{
              backgroundColor: "#FFFFFF",
              border: "1px solid #E8DED3",
              borderRadius: "14px",
              padding: "14px 18px",
              marginBottom: "20px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              boxShadow: "0 2px 10px rgba(38,27,19,0.03)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
              {/* Search input */}
              <div
                className="admin-search-box"
                style={{
                  backgroundColor: "#FCFAF7",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                }}
              >
                <SearchIcon size={16} color="#866951" />
                <input
                  type="text"
                  placeholder={
                    activeTab === "products"
                      ? "Search products by name, fabric, description..."
                      : activeTab === "customers"
                      ? "Search customers by name, phone, email, city..."
                      : activeTab === "reviews"
                      ? "Search reviews by customer, product, city, or text..."
                      : "Search messages by name, subject, or text..."
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{
                    width: "100%",
                    fontSize: "13px",
                    color: "#261B13",
                    backgroundColor: "transparent",
                    border: "none",
                    outline: "none",
                  }}
                />
                {searchQuery && (
                  <button onClick={() => setSearchQuery("")} style={{ background: "none", border: "none", cursor: "pointer", padding: "2px" }}>
                    <CloseIcon size={14} color="#866951" />
                  </button>
                )}
              </div>

              {/* Counter badge & select dropdown */}
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "12px", color: "#866951", fontWeight: 600 }}>
                  {activeTab === "products"
                    ? `Showing ${filteredProducts.length} of ${products.length} products`
                    : activeTab === "customers"
                    ? `Showing ${filteredCustomers.length} of ${customerProfiles.length} customers`
                    : activeTab === "reviews"
                    ? `Showing ${filteredReviews.length} of ${reviews.length} reviews`
                    : `Showing ${filteredInquiries.length} of ${inquiries.length} messages`}
                </span>

                {/* Filter Dropdown */}
                {activeTab === "products" && (
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    style={{
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "12.5px",
                      fontWeight: 500,
                      color: "#261B13",
                    }}
                  >
                    <option value="ALL">All Categories</option>
                    <option value="PROMO">🏷️ Promo & Sale Deals</option>
                    <option value="LOW_STOCK">⚠️ Low Stock (≤ 3)</option>
                    <option value="OUT_OF_STOCK">● Sold Out (0)</option>
                    <option value="UNDER_1299">💎 Under ₹1,299</option>
                    {PRODUCT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}

                {activeTab === "customers" && (
                  <select
                    value={customerSegmentFilter}
                    onChange={(e) => setCustomerSegmentFilter(e.target.value)}
                    style={{
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "12.5px",
                      fontWeight: 500,
                      color: "#261B13",
                    }}
                  >
                    <option value="ALL">All Customers ({customerProfiles.length})</option>
                    <option value="VIP Atelier">👑 VIP Customers</option>
                    <option value="Repeat Patron">🔁 Repeat Buyers</option>
                    <option value="Active Patron">🛍️ Regular Buyers</option>
                    <option value="Guest Buyer">👤 Guests</option>
                    <option value="Prospective Lead">✉️ Leads</option>
                    <option value="REGISTERED">Registered Accounts Only</option>
                    <option value="GUEST">Guest Orders Only</option>
                  </select>
                )}

                {activeTab === "inquiries" && (
                  <select
                    value={inquiryStatusFilter}
                    onChange={(e) => setInquiryStatusFilter(e.target.value)}
                    style={{
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "12.5px",
                      fontWeight: 500,
                      color: "#261B13",
                    }}
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="Unread">Unread</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Resolved">Resolved</option>
                    <option value="Archived">Archived</option>
                  </select>
                )}
              </div>
            </div>

            {/* Quick Filter Tag Chips for Single-Click Status/Stock Navigation */}
            {activeTab === "products" && (
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", paddingTop: "4px", borderTop: "1px dashed #E8DED3" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.04em", marginRight: "4px" }}>
                  Status &amp; Stock:
                </span>
                {[
                  { key: "ALL", label: `All (${products.length})` },
                  { key: "PUBLISHED", label: `● Live (${products.filter((p) => !p.publish_status || p.publish_status === "published").length})` },
                  { key: "DRAFTS", label: `📝 Drafts & Hidden (${products.filter((p) => p.publish_status && p.publish_status !== "published").length})` },
                  { key: "LOW_STOCK", label: `⚠️ Low Stock (${inventoryStats.lowStockCount})` },
                  { key: "OUT_OF_STOCK", label: `● Sold Out (${inventoryStats.outOfStockCount})` },
                  { key: "PROMO", label: "🏷️ On Sale" },
                ].map((chip) => {
                  const isSel = categoryFilter === chip.key;
                  return (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => setCategoryFilter(chip.key)}
                      style={{
                        fontSize: "11px",
                        padding: "3px 10px",
                        borderRadius: "14px",
                        fontWeight: isSel ? 700 : 500,
                        backgroundColor: isSel ? "#261B13" : "#FAF7F2",
                        color: isSel ? "#FAF7F2" : "#6E5B4E",
                        border: isSel ? "1px solid #261B13" : "1px solid #CFBEAD",
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                      }}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            )}

            {activeTab === "inquiries" && (
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", paddingTop: "4px", borderTop: "1px dashed #E8DED3" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.04em", marginRight: "4px" }}>
                  Status:
                </span>
                {(["ALL", "Unread", "In Progress", "Resolved", "Archived"] as const).map((statusKey) => {
                  const isSel = inquiryStatusFilter === statusKey;
                  const count = statusKey === "ALL" ? inquiries.length : inquiries.filter((i) => i.status === statusKey).length;
                  return (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setInquiryStatusFilter(statusKey)}
                      style={{
                        fontSize: "11px",
                        padding: "3px 10px",
                        borderRadius: "14px",
                        fontWeight: isSel ? 700 : 500,
                        backgroundColor: isSel ? "#261B13" : "#FAF7F2",
                        color: isSel ? "#FAF7F2" : "#6E5B4E",
                        border: isSel ? "1px solid #261B13" : "1px solid #CFBEAD",
                        cursor: "pointer",
                        transition: "all 0.15s ease",
                      }}
                    >
                      {statusKey === "ALL" ? `All (${count})` : `${statusKey} (${count})`}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* VIEW 00: SALES, REVENUE & BUSINESS KPI ANALYTICS                  */}
        {/* ================================================================= */}
        {activeTab === "analytics" && (
          <AnalyticsAdminTab
            orders={adminOrders}
            products={products}
            customers={customerProfiles}
          />
        )}

        {/* ================================================================= */}
        {/* VIEW 0: ORDERS & FULFILLMENT MANAGEMENT                           */}
        {/* ================================================================= */}
        {activeTab === "orders" && (
          <OrdersAdminTab
            orders={adminOrders}
            onRefresh={fetchData}
            showToast={showToast}
            getAuthHeaders={getAuthHeaders}
          />
        )}

        {/* ================================================================= */}
        {/* VIEW 0B: PROMOTIONAL COUPONS & OFFERS                             */}
        {/* ================================================================= */}
        {activeTab === "coupons" && (
          <CouponsAdminTab
            showToast={showToast}
            getAuthHeaders={getAuthHeaders}
          />
        )}

        {activeTab === "audit_logs" && (
          <AuditLogsAdminTab
            getAuthHeaders={getAuthHeaders}
            showToast={showToast}
          />
        )}

        {/* ================================================================= */}
        {/* VIEW 1: PRODUCTS TABLE (LUXURY CATALOG INVENTORY)                  */}
        {/* ================================================================= */}
        {activeTab === "products" && (
          <>
            <SectionVisibilityCard onNotify={(msg, type) => showToast(msg, type)} />
            <ProductsAdminTab
            products={products}
            filteredProducts={filteredProducts}
            searchQuery={searchQuery}
            categoryFilter={categoryFilter}
            isReorderingShowcase={isReorderingShowcase}
            draggedProductIndex={draggedProductIndex}
            dragOverProductIndex={dragOverProductIndex}
            selectedProductIds={selectedProductIds}
            isBulkMutating={isBulkMutating}
            inlineEditProductId={inlineEditProductId}
            inlineStockInput={inlineStockInput}
            inlinePriceInput={inlinePriceInput}
            inlinePublishInput={inlinePublishInput}
            isSavingInline={isSavingInline}
            onSetSearchQuery={setSearchQuery}
            onSetCategoryFilter={setCategoryFilter}
            onOpenAddProductModal={openAddProductModal}
            onSetSelectedProductIds={setSelectedProductIds}
            onBulkProductAction={handleBulkProductAction}
            onProductDragStart={handleProductDragStart}
            onProductDragOver={handleProductDragOver}
            onProductDragEnd={handleProductDragEnd}
            onProductDrop={handleProductDrop}
            onNudgeProductOrder={handleNudgeProductOrder}
            onStartInlineProductEdit={startInlineProductEdit}
            onCancelInlineProductEdit={() => setInlineEditProductId(null)}
            onSetInlinePriceInput={setInlinePriceInput}
            onSetInlineStockInput={setInlineStockInput}
            onSetInlinePublishInput={setInlinePublishInput}
            onSaveInlineProductEdit={handleInlineProductSave}
            onViewProduct={setViewingProduct}
            onEditProduct={openEditProductModal}
            onCloneProduct={openCloneProductModal}
            onDeleteProduct={setDeletingProduct}
          />
          </>
        )}

        {/* ================================================================= */}
        {/* VIEW 2: CUSTOMER PROFILES TABLE                                   */}
        {/* ================================================================= */}
        {activeTab === "customers" && (
          <CustomersAdminTab
            customerProfiles={customerProfiles}
            filteredCustomers={filteredCustomers}
            crmMetrics={crmMetrics}
            customerSegmentFilter={customerSegmentFilter}
            onSetSegmentFilter={setCustomerSegmentFilter}
            onOpenViewCustomer={openViewCustomerModal}
            onOpenEditCustomer={openEditCustomerModal}
            onDeleteCustomer={setDeletingCustomer}
          />
        )}

        {/* ================================================================= */}
        {/* VIEW 3: INQUIRIES & NEWSLETTER LEADS                              */}
        {/* ================================================================= */}
        {activeTab === "inquiries" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
            {/* Sub-section 1: Contact Inquiries */}
            <div
              style={{
                backgroundColor: "#FFFFFF",
                border: "1px solid #E8DED3",
                borderRadius: "14px",
                boxShadow: "0 4px 20px rgba(38,27,19,0.04)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  padding: "16px 20px",
                  borderBottom: "1px solid #E8DED3",
                  backgroundColor: "#FAF7F2",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "6px 12px",
                }}
              >
                <h3 style={{ fontSize: "16px", fontWeight: 600, color: "#261B13" }}>
                  Customer Messages ({inquiries.length})
                </h3>
                <span style={{ fontSize: "12px", color: "#866951" }}>
                  Messages sent from the Contact page
                </span>
              </div>

              <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Customer messages table">
                <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
                  <thead>
                    <tr style={{ backgroundColor: "#FCFAF7", borderBottom: "1px solid #E8DED3", color: "#866951" }}>
                      <th style={{ padding: "12px 18px", fontWeight: 700 }}>Sender</th>
                      <th style={{ padding: "12px 18px", fontWeight: 700 }}>Subject</th>
                      <th style={{ padding: "12px 18px", fontWeight: 700 }}>Status</th>
                      <th style={{ padding: "12px 18px", fontWeight: 700 }}>Date</th>
                      <th style={{ padding: "12px 18px", fontWeight: 700, textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInquiries.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ padding: "30px", textAlign: "center", color: "#866951" }}>
                          No inquiries found.
                        </td>
                      </tr>
                    ) : (
                      filteredInquiries.map((inq) => (
                        <tr
                          key={inq.id}
                          style={{ borderBottom: "1px solid #F0E8DF" }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#FCFAF7")}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
                        >
                          <td style={{ padding: "14px 18px" }}>
                            <div style={{ fontWeight: 600, color: "#261B13" }}>{inq.full_name}</div>
                            <div style={{ fontSize: "11px", color: "#866951" }}>{inq.email} {inq.phone_number ? `• ${inq.phone_number}` : ""}</div>
                          </td>

                          <td style={{ padding: "14px 18px", maxWidth: "320px" }}>
                            <div style={{ fontWeight: 600, color: "#261B13" }}>{inq.subject}</div>
                            <div
                              style={{
                                fontSize: "12px",
                                color: "#543E2E",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {inq.message}
                            </div>
                          </td>

                          <td style={{ padding: "14px 18px" }}>
                            <select
                              value={inq.status}
                              onChange={(e) => handleUpdateInquiryStatus(inq.id, e.target.value as ContactInquiry["status"])}
                              style={{
                                padding: "4px 8px",
                                borderRadius: "6px",
                                fontSize: "11px",
                                fontWeight: 600,
                                border: "1px solid #E8DED3",
                                backgroundColor:
                                  inq.status === "Unread"
                                    ? "#FFF8ED"
                                    : inq.status === "Resolved"
                                    ? "#EBF8F2"
                                    : "#FFFFFF",
                                color:
                                  inq.status === "Unread"
                                    ? "#B78103"
                                    : inq.status === "Resolved"
                                    ? "#0F7A50"
                                    : "#261B13",
                              }}
                            >
                              <option value="Unread">Unread</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Resolved">Resolved</option>
                              <option value="Archived">Archived</option>
                            </select>
                          </td>

                          <td style={{ padding: "14px 18px", color: "#866951", fontSize: "12px" }}>
                            {new Date(inq.created_at).toLocaleDateString()}
                          </td>

                          <td style={{ padding: "14px 18px", textAlign: "right" }}>
                            <div style={{ display: "inline-flex", gap: "6px" }}>
                              <button
                                onClick={() => setViewingInquiry(inq)}
                                title="View Message"
                                style={{
                                  padding: "6px",
                                  borderRadius: "6px",
                                  border: "1px solid #E8DED3",
                                  backgroundColor: "#FFFFFF",
                                  color: "#866951",
                                }}
                              >
                                <EyeIcon size={14} />
                              </button>
                              <button
                                onClick={() => setDeletingInquiry(inq)}
                                title="Delete Inquiry"
                                style={{
                                  padding: "6px",
                                  borderRadius: "6px",
                                  border: "1px solid #FCA5A5",
                                  backgroundColor: "#FFF5F5",
                                  color: "#DC2626",
                                }}
                              >
                                <TrashIcon size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Sub-section 2: Newsletter Subscribers */}
            <div
              style={{
                backgroundColor: "#FFFFFF",
                border: "1px solid #E8DED3",
                borderRadius: "14px",
                boxShadow: "0 4px 20px rgba(38,27,19,0.04)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  padding: "16px 20px",
                  borderBottom: "1px solid #E8DED3",
                  backgroundColor: "#FAF7F2",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "6px 12px",
                }}
              >
                <h3 style={{ fontSize: "16px", fontWeight: 600, color: "#261B13" }}>
                  Newsletter Subscribers ({subscribers.length})
                </h3>
                <span style={{ fontSize: "12px", color: "#866951" }}>
                  Signed up via the website footer
                </span>
              </div>

              <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Newsletter subscribers table">
                <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
                  <thead>
                    <tr style={{ backgroundColor: "#FCFAF7", borderBottom: "1px solid #E8DED3", color: "#866951" }}>
                      <th style={{ padding: "12px 18px", fontWeight: 700 }}>Subscriber Email</th>
                      <th style={{ padding: "12px 18px", fontWeight: 700 }}>Status</th>
                      <th style={{ padding: "12px 18px", fontWeight: 700 }}>Source</th>
                      <th style={{ padding: "12px 18px", fontWeight: 700 }}>Date Subscribed</th>
                      <th style={{ padding: "12px 18px", fontWeight: 700, textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subscribers.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ padding: "30px", textAlign: "center", color: "#866951" }}>
                          No newsletter subscribers recorded yet.
                        </td>
                      </tr>
                    ) : (
                      subscribers.map((sub) => (
                        <tr key={sub.id} style={{ borderBottom: "1px solid #F0E8DF" }}>
                          <td style={{ padding: "14px 18px", fontWeight: 600, color: "#261B13" }}>
                            {sub.email}
                          </td>
                          <td style={{ padding: "14px 18px" }}>
                            <span
                              style={{
                                display: "inline-block",
                                padding: "3px 8px",
                                borderRadius: "12px",
                                fontSize: "11px",
                                fontWeight: 600,
                                backgroundColor: "#EBF8F2",
                                color: "#0F7A50",
                              }}
                            >
                              ● {sub.status}
                            </span>
                          </td>
                          <td style={{ padding: "14px 18px", color: "#866951" }}>
                            {sub.source || "Website Footer"}
                          </td>
                          <td style={{ padding: "14px 18px", color: "#866951", fontSize: "12px" }}>
                            {new Date(sub.created_at).toLocaleDateString()}
                          </td>
                          <td style={{ padding: "14px 18px", textAlign: "right" }}>
                            <button
                              onClick={() => handleDeleteSubscriber(sub.id)}
                              title="Remove Subscriber"
                              style={{
                                padding: "6px",
                                borderRadius: "6px",
                                border: "1px solid #FCA5A5",
                                backgroundColor: "#FFF5F5",
                                color: "#DC2626",
                              }}
                            >
                              <TrashIcon size={14} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* VIEW 2: PATRON REVIEWS & MEDIA MANAGEMENT (PHOTOS)                */}
        {/* ================================================================= */}
        {activeTab === "reviews" && (
          <div>
            {/* Header Controls Bar */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "20px",
                flexWrap: "wrap",
                gap: "12px",
              }}
            >
              {/* Filter Pills */}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "#866951",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    marginRight: "4px",
                  }}
                >
                  Filter:
                </span>
                <button
                  type="button"
                  onClick={() => setReviewFilter("ALL")}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    backgroundColor: reviewFilter === "ALL" ? "#261B13" : "#FAF6F0",
                    color: reviewFilter === "ALL" ? "#F7F2EE" : "#866951",
                    border: "1px solid",
                    borderColor: reviewFilter === "ALL" ? "#261B13" : "#E8DED3",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                >
                  All Reviews ({reviews.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("WITH_MEDIA")}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    backgroundColor: reviewFilter === "WITH_MEDIA" ? "#261B13" : "#FAF6F0",
                    color: reviewFilter === "WITH_MEDIA" ? "#F7F2EE" : "#866951",
                    border: "1px solid",
                    borderColor: reviewFilter === "WITH_MEDIA" ? "#261B13" : "#E8DED3",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <CameraIcon size={13} />
                  <span>
                    With Photos (
                    {
                      reviews.filter(
                        (r) =>
                          (r.photos?.length || 0) > 0
                      ).length
                    }
                    )
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("5_STAR")}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    backgroundColor: reviewFilter === "5_STAR" ? "#261B13" : "#FAF6F0",
                    color: reviewFilter === "5_STAR" ? "#F7F2EE" : "#866951",
                    border: "1px solid",
                    borderColor: reviewFilter === "5_STAR" ? "#261B13" : "#E8DED3",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <StarIcon size={13} color="#C5A059" />
                  <span>5-Star Reviews ({reviews.filter((r) => r.rating === 5).length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("FLAGGED")}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "20px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    backgroundColor: reviewFilter === "FLAGGED" ? "#261B13" : "#FAF6F0",
                    color: reviewFilter === "FLAGGED" ? "#F7F2EE" : "#866951",
                    border: "1px solid",
                    borderColor: reviewFilter === "FLAGGED" ? "#261B13" : "#E8DED3",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                >
                  Hidden ({reviews.filter((r) => r.status === "hidden" || r.status === "flagged").length})
                </button>
              </div>

              {/* Helper Hint */}
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "12px",
                  color: "#866951",
                }}
              >
                <ShieldCheckIcon size={14} color="#6F42C1" />
                <span>Hide or remove reviews below</span>
              </div>
            </div>

            {/* Reviews List */}
            {filteredReviews.length === 0 ? (
              <div
                style={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E8DED3",
                  borderRadius: "14px",
                  padding: "48px 24px",
                  textAlign: "center",
                  color: "#866951",
                }}
              >
                <div style={{ fontSize: "36px", marginBottom: "12px" }}>✦</div>
                <h3 style={{ fontSize: "16px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                  No Reviews Found
                </h3>
                <p style={{ fontSize: "13px" }}>
                  No reviews match your filter. Try a different filter or clear search.
                </p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                {filteredReviews.map((review) => (
                  <div
                    key={review.id}
                    style={{
                      backgroundColor: "#FFFFFF",
                      border: "1px solid #E8DED3",
                      borderRadius: "14px",
                      padding: "24px",
                      boxShadow: "0 4px 18px rgba(38,27,19,0.03)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "16px",
                      transition: "all 0.2s ease",
                    }}
                  >
                    {/* Header Row */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "12px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                        <div
                          style={{
                            width: "44px",
                            height: "44px",
                            borderRadius: "50%",
                            background: "linear-gradient(135deg, #FAF6F0, #EAE0D5)",
                            border: "1px solid #C5A059",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "16px",
                            fontWeight: 700,
                            color: "#866951",
                            fontFamily: "var(--font-playfair), serif",
                          }}
                        >
                          {review.customer_name ? review.customer_name.charAt(0).toUpperCase() : "P"}
                        </div>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                            <span style={{ fontSize: "15px", fontWeight: 700, color: "#261B13" }}>
                              {review.customer_name}
                            </span>
                            {review.verified_purchase && (
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  padding: "2px 8px",
                                  borderRadius: "12px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  backgroundColor: "#EBF8F2",
                                  color: "#0F7A50",
                                  border: "1px solid #A7F3D0",
                                }}
                              >
                                <CheckIcon size={10} color="#0F7A50" />
                                Verified Buyer
                              </span>
                            )}
                            <span
                              style={{
                                padding: "2px 8px",
                                borderRadius: "12px",
                                fontSize: "11px",
                                fontWeight: 600,
                                backgroundColor: review.status === "published" ? "#FAF7F2" : "#FEE2E2",
                                color: review.status === "published" ? "#866951" : "#DC2626",
                                border: "1px solid",
                                borderColor: review.status === "published" ? "#E8DED3" : "#FCA5A5",
                              }}
                            >
                              ● {review.status.toUpperCase()}
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: "10px", fontSize: "12px", color: "#866951", marginTop: "3px" }}>
                            {review.customer_city && <span>{review.customer_city}</span>}
                            {review.customer_email && <span>• {review.customer_email}</span>}
                            <span>
                              •{" "}
                              {new Date(review.created_at).toLocaleDateString("en-IN", {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Admin Actions */}
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReview(review);
                            setShowReviewModal(true);
                          }}
                          title="Edit review"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            padding: "7px 12px",
                            borderRadius: "8px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FFFFFF",
                            color: "#261B13",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          <EditIcon size={13} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleReviewStatus(review)}
                          title="Toggle review visibility"
                          style={{
                            padding: "7px 12px",
                            borderRadius: "8px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FAF7F2",
                            color: "#261B13",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {review.status === "published" ? "Hide from Store" : "Publish to Store"}
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingReviewId === review.id}
                          onClick={() => handleDeleteReview(review.id)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "7px 14px",
                            borderRadius: "8px",
                            border: "1px solid #FCA5A5",
                            backgroundColor: "#FFF5F5",
                            color: "#DC2626",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: isDeletingReviewId === review.id ? "not-allowed" : "pointer",
                            transition: "all 0.2s ease",
                          }}
                        >
                          {isDeletingReviewId === review.id ? (
                            <SpinnerIcon size={13} color="#DC2626" />
                          ) : (
                            <TrashIcon size={13} color="#DC2626" />
                          )}
                          <span>Delete Review</span>
                        </button>
                      </div>
                    </div>

                    {/* Rating & Product Tag */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "8px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <div style={{ display: "flex", gap: "2px" }}>
                          {[...Array(5)].map((_, i) => (
                            <StarIcon key={i} size={15} color="#C5A059" filled={i < review.rating} />
                          ))}
                        </div>
                        {review.title && (
                          <h4 style={{ fontSize: "15px", fontWeight: 700, color: "#261B13", margin: 0 }}>
                            {review.title}
                          </h4>
                        )}
                      </div>
                      {review.product_name && (
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "4px 10px",
                            borderRadius: "6px",
                            backgroundColor: "#FAF7F2",
                            border: "1px solid #E8DED3",
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#866951",
                          }}
                        >
                          <ShoppingBagIcon size={12} color="#866951" />
                          <span>{review.product_name}</span>
                        </div>
                      )}
                    </div>

                    {/* Review Comment */}
                    {review.comment?.trim() ? (
                      <p style={{ fontSize: "14px", color: "#3B2E25", lineHeight: "1.65", margin: 0 }}>
                        &ldquo;{review.comment}&rdquo;
                      </p>
                    ) : (
                      <p style={{ fontSize: "12.5px", color: "#8C7B6F", fontStyle: "italic", margin: 0 }}>
                        Rating only (no written feedback)
                      </p>
                    )}

                    {/* Real Customer Photos */}
                    {review.photos && review.photos.length > 0 && (
                      <div style={{ paddingTop: "6px" }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                            fontSize: "11px",
                            fontWeight: 700,
                            color: "#866951",
                            textTransform: "uppercase",
                            letterSpacing: "0.06em",
                            marginBottom: "8px",
                          }}
                        >
                          <CameraIcon size={13} color="#866951" />
                          <span>Customer Photos ({review.photos.length})</span>
                        </div>
                        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                          {review.photos.map((photoUrl, photoIdx) => (
                            <div
                              key={photoIdx}
                              onClick={() =>
                                setPreviewMediaModal({
                                  url: photoUrl,
                                  title: `${review.customer_name}'s Saree Photo`,
                                })
                              }
                              style={{
                                position: "relative",
                                width: "90px",
                                height: "90px",
                                borderRadius: "8px",
                                overflow: "hidden",
                                border: "1px solid #E8DED3",
                                cursor: "pointer",
                                boxShadow: "0 2px 8px rgba(38,27,19,0.06)",
                              }}
                            >
                              <Image
                                src={photoUrl}
                                alt={`Customer photo ${photoIdx + 1}`}
                                fill
                                sizes="90px"
                                style={{ objectFit: "cover" }}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* VIEW 4: SUPER ADMIN MASTER PROFILE & SECURITY                     */}
        {/* ================================================================= */}
        {activeTab === "super_admin" && (
          <div className="admin-two-col-cards">
            {/* Master Super Admin Card */}
            <div
              style={{
                backgroundColor: "#FFFFFF",
                border: "1px solid #D8C7F5",
                borderRadius: "16px",
                padding: "clamp(18px, 3vw, 28px)",
                boxShadow: "0 6px 24px rgba(111,66,193,0.06)",
                minWidth: 0,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", marginBottom: "20px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                  <div
                    style={{
                      width: "60px",
                      height: "60px",
                      borderRadius: "50%",
                      backgroundColor: "#261B13",
                      color: "#F7F2EE",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "20px",
                      fontWeight: 700,
                      boxShadow: "0 4px 12px rgba(38,27,19,0.2)",
                    }}
                  >
                    {(superAdmin.full_name || "Avsaraa Admin")
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase() || "")
                      .join("") || "AA"}
                  </div>
                  <div>
                    <h2 style={{ fontSize: "20px", fontWeight: 700, color: "#261B13" }}>
                      {superAdmin.full_name}
                    </h2>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "3px 10px",
                        borderRadius: "20px",
                        backgroundColor: "#F4EFFC",
                        color: "#6F42C1",
                        fontSize: "11px",
                        fontWeight: 700,
                        border: "1px solid #D8C7F5",
                        marginTop: "4px",
                      }}
                    >
                      <ShieldCheckIcon size={12} color="#6F42C1" />
                      MAIN ADMIN
                    </span>
                  </div>
                </div>

                <button
                  onClick={openEditSuperAdminModal}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    color: "#261B13",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  <EditIcon size={13} />
                  <span>Edit Profile</span>
                </button>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                  padding: "16px",
                  borderRadius: "12px",
                  backgroundColor: "#FCFAF7",
                  border: "1px solid #E8DED3",
                  fontSize: "13px",
                }}
              >
                <div className="admin-kv-row">
                  <span style={{ color: "#866951" }}>Email Address:</span>
                  <span className="admin-kv-val" style={{ fontWeight: 600, color: "#261B13" }}>{superAdmin.email}</span>
                </div>
                <div className="admin-kv-row">
                  <span style={{ color: "#866951" }}>Phone Number:</span>
                  <span className="admin-kv-val" style={{ fontWeight: 600, color: "#261B13" }}>{superAdmin.phone_number || "Not set"}</span>
                </div>
                <div className="admin-kv-row">
                  <span style={{ color: "#866951" }}>Department:</span>
                  <span className="admin-kv-val" style={{ fontWeight: 600, color: "#261B13" }}>{superAdmin.department}</span>
                </div>
                <div className="admin-kv-row">
                  <span style={{ color: "#866951" }}>Status:</span>
                  <span className="admin-kv-val" style={{ fontWeight: 600, color: "#0F7A50" }}>● {superAdmin.status}</span>
                </div>
                <div className="admin-kv-row">
                  <span style={{ color: "#866951" }}>Verified Session:</span>
                  <span className="admin-kv-val" style={{ color: "#543E2E", fontWeight: 500 }}>
                    {sessionUser?.email || "Master Super Admin Key"}
                  </span>
                </div>
                <div className="admin-kv-row">
                  <span style={{ color: "#866951" }}>Last Active Session:</span>
                  <span className="admin-kv-val" style={{ color: "#543E2E" }}>
                    {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                  </span>
                </div>
              </div>

              {superAdmin.notes && (
                <div style={{ marginTop: "16px", fontSize: "12.5px", color: "#543E2E", fontStyle: "italic" }}>
                  &ldquo;{superAdmin.notes}&rdquo;
                </div>
              )}
            </div>

            {/* Platform Master Privileges Card */}
            <div
              style={{
                backgroundColor: "#FFFFFF",
                border: "1px solid #E8DED3",
                borderRadius: "16px",
                padding: "clamp(18px, 3vw, 28px)",
                boxShadow: "0 4px 20px rgba(38,27,19,0.04)",
                minWidth: 0,
              }}
            >
              <h3 style={{ fontSize: "18px", fontWeight: 600, color: "#261B13", marginBottom: "8px" }}>
                What You Can Manage
              </h3>
              <p style={{ fontSize: "12.5px", color: "#866951", lineHeight: "1.5", marginBottom: "18px" }}>
                Avsaraa uses a single admin login that controls all store settings.
              </p>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {[
                  { title: "Products & Pricing", desc: "Add, edit, price, and remove any product in the store." },
                  { title: "Customers & Loyalty", desc: "View and update customer profiles, tiers, and reward points." },
                  { title: "Messages & Newsletter", desc: "Read customer messages, send replies, and manage email subscribers." },
                  { title: "Full Database Access", desc: "Protected server-side access for orders, payments, and catalog updates." },
                  { title: "Single Admin Only", desc: "Extra staff accounts are turned off for tighter security." },
                ].map((priv, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "10px",
                      padding: "10px 14px",
                      borderRadius: "10px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid #E8DED3",
                    }}
                  >
                    <div style={{ marginTop: "2px" }}>
                      <CheckIcon size={15} color="#0F7A50" />
                    </div>
                    <div>
                      <div style={{ fontSize: "13px", fontWeight: 600, color: "#261B13" }}>{priv.title}</div>
                      <div style={{ fontSize: "11.5px", color: "#866951" }}>{priv.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
              </div>
            </div>
          );
        })()}
      </main>

      {/* ===================================================================== */}
      {/* MODAL 1: EDIT SUPER ADMIN DETAILS                                     */}
      {/* ===================================================================== */}
      {showEditSuperAdminModal && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowEditSuperAdminModal(false);
          }}
        >
          <div className="admin-modal-card admin-modal-md">
            <div className="admin-modal-header" style={{ alignItems: "center", marginBottom: "20px" }}>
              <h3 style={{ fontSize: "18px", fontWeight: 600, color: "#261B13" }}>
                Edit Admin Profile
              </h3>
              <button onClick={() => setShowEditSuperAdminModal(false)} style={{ padding: "6px", color: "#866951" }}>
                <CloseIcon size={18} />
              </button>
            </div>

            <form onSubmit={handleUpdateSuperAdmin}>
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={superAdminForm.full_name}
                    onChange={(e) => setSuperAdminForm({ ...superAdminForm, full_name: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "14px",
                      color: "#261B13",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={superAdminForm.email}
                    onChange={(e) => setSuperAdminForm({ ...superAdminForm, email: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "14px",
                      color: "#261B13",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                    Phone Number
                  </label>
                  <input
                    type="text"
                    value={superAdminForm.phone_number}
                    onChange={(e) => setSuperAdminForm({ ...superAdminForm, phone_number: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "14px",
                      color: "#261B13",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                    Admin Notes
                  </label>
                  <textarea
                    rows={3}
                    value={superAdminForm.notes}
                    onChange={(e) => setSuperAdminForm({ ...superAdminForm, notes: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "13px",
                      color: "#261B13",
                      resize: "vertical",
                    }}
                  />
                </div>
              </div>

              <div className="admin-modal-actions" style={{ marginTop: "24px" }}>
                <button
                  type="button"
                  onClick={() => setShowEditSuperAdminModal(false)}
                  style={{
                    padding: "10px 16px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#866951",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    padding: "10px 20px",
                    borderRadius: "8px",
                    backgroundColor: "#6F42C1",
                    color: "#FFFFFF",
                    fontSize: "13px",
                    fontWeight: 600,
                  }}
                >
                  {isSubmitting ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: ADD / EDIT PRODUCT (4-STEP TABBED WORKFLOW)                  */}
      {/* ===================================================================== */}
      {(showAddProductModal || editingProduct) && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowAddProductModal(false);
              setEditingProduct(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-modal-title"
            className="admin-modal-card admin-modal-xl"
          >
            <div className="admin-modal-header" style={{ alignItems: "center", marginBottom: "14px", paddingBottom: "14px", borderBottom: "1px solid #E8DED3" }}>
              <div>
                <h3 id="product-modal-title" style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", margin: 0 }}>
                  {editingProduct ? "Edit Product" : "Add New Product"}
                </h3>
                <p style={{ fontSize: "12px", color: "#866951", margin: "3px 0 0" }}>
                  Step through the tabs below, or save anytime once Name, Photo, and Price are filled.
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                {productForm.price && (
                  <span style={{ fontSize: "12px", fontWeight: 700, color: "#261B13", backgroundColor: "#FAF7F2", border: "1px solid #E8DED3", padding: "5px 10px", borderRadius: "999px" }}>
                    ₹{Number(productForm.price).toLocaleString("en-IN")}
                    {Number(productForm.discount_percent) > 0 ? ` · ${productForm.discount_percent}% OFF` : ""}
                    {` · ${productForm.stock_count || 0} in stock`}
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Close product modal"
                  onClick={() => {
                    setShowAddProductModal(false);
                    setEditingProduct(null);
                  }}
                  style={{ padding: "6px", color: "#866951", background: "none", border: "none", cursor: "pointer" }}
                >
                  <CloseIcon size={18} />
                </button>
              </div>
            </div>

            {/* Guided 4-Tab Step Bar */}
            <div
              role="tablist"
              aria-label="Product editor sections"
              style={{
                display: "flex",
                gap: "6px",
                flexWrap: "wrap",
                padding: "5px",
                backgroundColor: "#EFE8E1",
                borderRadius: "12px",
                marginBottom: "18px",
              }}
            >
              {(
                [
                  {
                    id: "basics",
                    label: "1. Basics & Photos",
                    ready: Boolean(productForm.name.trim() && productForm.image_url.trim()),
                  },
                  {
                    id: "pricing",
                    label: "2. Price & Sizes",
                    ready: Boolean(productForm.price && Number(productForm.price) > 0),
                  },
                  {
                    id: "variants",
                    label: `3. Colours (${productForm.color_variants.length})`,
                    ready: productForm.color_variants.length > 0,
                  },
                  {
                    id: "details",
                    label: "4. Details & Tax",
                    ready: Boolean(
                      productForm.fabric.trim() ||
                        productForm.weave.trim() ||
                        productForm.extra_specs.pattern.trim() ||
                        productForm.extra_specs.fit.trim() ||
                        productForm.extra_specs.occasion.trim() ||
                        productForm.extra_specs.set_includes.trim() ||
                        productForm.extra_specs.product_length.trim() ||
                        productForm.extra_specs.care_instructions.trim() ||
                        productForm.extra_specs.fragrance_family.trim() ||
                        productForm.extra_specs.base_metal.trim() ||
                        productForm.extra_specs.custom_details.some((r) => r.label.trim() && r.value.trim()) ||
                        productForm.cluster_origin.trim() ||
                        productForm.hsn_code.trim()
                    ),
                  },
                ] as const
              ).map((step) => {
                const isCurrent = productModalStep === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    onClick={() => setProductModalStep(step.id)}
                    style={{
                      flex: "1 1 130px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "none",
                      backgroundColor: isCurrent ? "#261B13" : "transparent",
                      color: isCurrent ? "#FAF7F2" : "#5A4535",
                      fontSize: "12.5px",
                      fontWeight: isCurrent ? 700 : 600,
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span>{step.label}</span>
                    {step.ready && (
                      <span
                        style={{
                          fontSize: "10px",
                          color: isCurrent ? "#4ADE80" : "#0F7A50",
                          fontWeight: 700,
                        }}
                        aria-hidden="true"
                      >
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <form onSubmit={editingProduct ? handleUpdateProduct : handleCreateProduct} noValidate>
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                {/* STEP 1: BASICS & PHOTOS */}
                {productModalStep === "basics" && (
                  <>
                    <div className="admin-form-grid-2">
                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                          Product Name *
                        </label>
                        <input
                          type="text"
                          value={productForm.name}
                          onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                          placeholder={
                            (productForm.categories[0] || productForm.category) === "Perfumes"
                              ? "e.g. Royal Saffron & Mysore Sandalwood EDP"
                              : (productForm.categories[0] || productForm.category) === "Jewelry"
                              ? "e.g. Heritage Antique Gold Kundan Choker Set"
                              : (productForm.categories[0] || productForm.category) === "Men's Wear"
                              ? "e.g. Ivory Raw Silk Ceremonial Kurta Set"
                              : "e.g. Royal Banarasi Katan Silk Saree"
                          }
                          style={{
                            width: "100%",
                            padding: "10px 14px",
                            borderRadius: "8px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FCFAF7",
                            fontSize: "14px",
                            color: "#261B13",
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                          Storefront Visibility
                        </label>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "6px" }}>
                          {(
                            [
                              { value: "published", label: "● Live (Published)" },
                              { value: "draft", label: "📝 Draft (Hidden)" },
                              { value: "scheduled", label: "⏰ Scheduled" },
                              { value: "archived", label: "📦 Archived" },
                            ] as const
                          ).map((opt) => {
                            const active = productForm.publish_status === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => setProductForm((prev) => ({ ...prev, publish_status: opt.value }))}
                                style={{
                                  padding: "7px 10px",
                                  borderRadius: "8px",
                                  border: active ? "1px solid #261B13" : "1px solid #CFBEAD",
                                  backgroundColor: active ? "#261B13" : "#FFFFFF",
                                  color: active ? "#FAF7F2" : "#543E2E",
                                  fontSize: "11.5px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  textAlign: "left",
                                }}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px" }}>
                        <label style={{ fontSize: "12px", fontWeight: 600, color: "#866951" }}>
                          Category * <span style={{ fontWeight: 400, fontSize: "11px" }}>(Primary: <strong>{productForm.categories[0] || productForm.category}</strong>)</span>
                        </label>
                        <span style={{ fontSize: "11px", color: "#866951" }}>
                          Sets default sizes &amp; GST automatically
                        </span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "12px", borderRadius: "10px", border: "1px solid #CFBEAD", backgroundColor: "#FCFAF7" }}>
                        <div>
                          <span style={{ display: "block", fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#866951", marginBottom: "5px" }}>
                            Women&apos;s Apparel (Select 1 or more)
                          </span>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                            {WOMEN_APPAREL_CATEGORIES.map((cat) => {
                              const selected = productForm.categories.includes(cat);
                              const isPrimary = productForm.categories[0] === cat;
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => {
                                    setProductForm((prev) => {
                                      const womenOnlyPrev = prev.categories.filter(
                                        (c) => !SECONDARY_SECTION_CATEGORIES.includes(c)
                                      );
                                      const already = womenOnlyPrev.includes(cat);
                                      if (already && womenOnlyPrev.length === 1) return prev;
                                      const nextCats = already
                                        ? womenOnlyPrev.filter((c) => c !== cat)
                                        : [...womenOnlyPrev, cat];
                                      const nextPrimary = nextCats[0] || cat;
                                      const autoWomenPatch: Partial<typeof prev> =
                                        !editingProduct && SECONDARY_SECTION_CATEGORIES.includes(prev.category)
                                          ? {
                                              hsn_code:
                                                nextPrimary === "Sarees"
                                                  ? "5007"
                                                  : nextPrimary === "Lehenga" || nextPrimary === "Chaniya Choli"
                                                  ? "6211"
                                                  : "6204",
                                              gst_rate: "5",
                                              available_sizes: nextPrimary === "Sarees" ? ["Free Size"] : ["S", "M", "L", "XL"],
                                              size_inventory:
                                                nextPrimary === "Sarees"
                                                  ? { "Free Size": 10 }
                                                  : { S: 10, M: 10, L: 10, XL: 10 },
                                              ...(prev.color_variants.length === 0
                                                ? { stock_count: nextPrimary === "Sarees" ? "10" : "40" }
                                                : {}),
                                            }
                                          : {};
                                      return {
                                        ...prev,
                                        ...autoWomenPatch,
                                        categories: nextCats.length > 0 ? nextCats : [cat],
                                        category: nextPrimary,
                                        subcategories: [],
                                      };
                                    });
                                  }}
                                  style={{
                                    padding: "5px 11px",
                                    borderRadius: "999px",
                                    border: selected ? "1px solid #261B13" : "1px solid #CFBEAD",
                                    backgroundColor: selected ? "#261B13" : "#FFFFFF",
                                    color: selected ? "#FAF7F2" : "#5A4535",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "4px",
                                  }}
                                >
                                  <span>{cat}</span>
                                  {isPrimary && <span style={{ fontSize: "9px", color: "#ECC880" }}>★</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div style={{ borderTop: "1px dashed #DFD2C4", paddingTop: "8px" }}>
                          <span style={{ display: "block", fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#866951", marginBottom: "5px" }}>
                            Other Sections (Men&apos;s · Perfumes · Jewelry)
                          </span>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                            {SECONDARY_SECTION_CATEGORIES.map((cat) => {
                              const selected = productForm.categories.includes(cat);
                              const isPrimary = productForm.categories[0] === cat;
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => {
                                    setProductForm((prev) => {
                                      const already = prev.categories.includes(cat) && prev.categories[0] === cat;
                                      if (already) return prev;
                                      const nextCats: ProductCategory[] = [cat];
                                      const nextPrimary = cat;
                                      const autoTaxPatch: Partial<typeof prev> =
                                        !editingProduct
                                          ? nextPrimary === "Perfumes"
                                            ? {
                                                hsn_code: "3303",
                                                gst_rate: "18",
                                                available_sizes: ["30 ml", "50 ml", "100 ml"],
                                                size_inventory: { "30 ml": 15, "50 ml": 15, "100 ml": 10 },
                                                ...(prev.color_variants.length === 0 ? { stock_count: "40" } : {}),
                                                extra_specs: { ...prev.extra_specs, surface_only: true },
                                              }
                                            : nextPrimary === "Jewelry"
                                            ? {
                                                hsn_code: "7117",
                                                gst_rate: "3",
                                                available_sizes: ["Free Size"],
                                                size_inventory: { "Free Size": 15 },
                                                ...(prev.color_variants.length === 0 ? { stock_count: "15" } : {}),
                                              }
                                            : nextPrimary === "Men's Wear"
                                            ? {
                                                hsn_code: "6205",
                                                gst_rate: "5",
                                                available_sizes: ["38 (S)", "40 (M)", "42 (L)", "44 (XL)"],
                                                size_inventory: { "38 (S)": 10, "40 (M)": 10, "42 (L)": 10, "44 (XL)": 10 },
                                                ...(prev.color_variants.length === 0 ? { stock_count: "40" } : {}),
                                              }
                                            : {}
                                          : {};
                                      return {
                                        ...prev,
                                        ...autoTaxPatch,
                                        categories: nextCats,
                                        category: nextPrimary,
                                        subcategories: prev.category === nextPrimary ? prev.subcategories : [],
                                      };
                                    });
                                  }}
                                  style={{
                                    padding: "5px 11px",
                                    borderRadius: "999px",
                                    border: selected ? "1px solid #866951" : "1px solid #CFBEAD",
                                    backgroundColor: selected ? "#866951" : "#FFFFFF",
                                    color: selected ? "#FAF7F2" : "#5A4535",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "4px",
                                  }}
                                >
                                  <span>{cat}</span>
                                  {isPrimary && <span style={{ fontSize: "9px", color: "#ECC880" }}>★</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {(() => {
                          const activePrimary = productForm.categories[0] || productForm.category;
                          const subOptions = SUBCATEGORIES_BY_SECTION[activePrimary];
                          if (!subOptions || subOptions.length === 0) return null;
                          return (
                            <div style={{ borderTop: "1px dashed #DFD2C4", paddingTop: "8px" }}>
                              <span style={{ display: "block", fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#866951", marginBottom: "5px" }}>
                                {activePrimary === "Jewelry" ? "Jewelry Sub-categories" : "Men's Sub-categories"} (Select 1 or more)
                              </span>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                                {subOptions.map((sub) => {
                                  const selected = productForm.subcategories.includes(sub);
                                  const isPrimary = productForm.subcategories[0] === sub;
                                  return (
                                    <button
                                      key={sub}
                                      type="button"
                                      onClick={() => {
                                        setProductForm((prev) => {
                                          const already = prev.subcategories.includes(sub);
                                          const nextSubs = already
                                            ? prev.subcategories.filter((s) => s !== sub)
                                            : [...prev.subcategories, sub];
                                          return {
                                            ...prev,
                                            subcategories: nextSubs,
                                          };
                                        });
                                      }}
                                      style={{
                                        padding: "5px 11px",
                                        borderRadius: "999px",
                                        border: selected ? "1px solid #261B13" : "1px solid #CFBEAD",
                                        backgroundColor: selected ? "#261B13" : "#FFFFFF",
                                        color: selected ? "#FAF7F2" : "#5A4535",
                                        fontSize: "12px",
                                        fontWeight: 600,
                                        cursor: "pointer",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "4px",
                                      }}
                                    >
                                      <span>{sub}</span>
                                      {isPrimary && <span style={{ fontSize: "9px", color: "#ECC880" }}>★</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="admin-form-grid-wide-2">
                      <div style={{ padding: "14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                          <div>
                            <label style={{ fontSize: "12px", fontWeight: 700, color: "#261B13", display: "block" }}>
                              Main Product Photo *
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowProductUrlInput((prev) => !prev)}
                              style={{
                                background: "none",
                                border: "none",
                                padding: 0,
                                fontSize: "11px",
                                color: "#866951",
                                textDecoration: "underline",
                                cursor: "pointer",
                              }}
                            >
                              {showProductUrlInput ? "Hide image URL" : "Or paste image URL"}
                            </button>
                          </div>
                          <label
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "6px 12px",
                              borderRadius: "8px",
                              backgroundColor: isUploadingProductPhoto ? "#CFBEAD" : "#261B13",
                              color: "#FAF7F2",
                              fontSize: "11.5px",
                              fontWeight: 600,
                              cursor: isUploadingProductPhoto ? "not-allowed" : "pointer",
                              userSelect: "none",
                              transition: "background-color 0.2s ease",
                            }}
                          >
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/jpg,image/avif,image/heic,image/heif"
                              disabled={isUploadingProductPhoto}
                              onChange={handleUploadProductPhoto}
                              style={{ display: "none" }}
                            />
                            <span>{isUploadingProductPhoto ? "Uploading..." : productForm.image_url ? "Change Photo" : "📷 Upload Photo"}</span>
                          </label>
                        </div>

                        {showProductUrlInput && (
                          <input
                            type="text"
                            value={productForm.image_url}
                            onChange={(e) => setProductForm({ ...productForm, image_url: e.target.value })}
                            placeholder="https://... (Paste image URL)"
                            style={{
                              width: "100%",
                              padding: "8px 12px",
                              borderRadius: "8px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#261B13",
                              marginBottom: "8px",
                            }}
                          />
                        )}

                        {productPhotoUploadNotice && (
                          <div style={{ fontSize: "11px", color: "#1E5E3A", marginTop: "4px", fontWeight: 600 }}>
                            {productPhotoUploadNotice}
                          </div>
                        )}

                        {productForm.image_url ? (
                          <div
                            draggable
                            onDragStart={(e) => {
                              setDraggingGallerySource("main");
                              e.dataTransfer.effectAllowed = "move";
                              e.dataTransfer.setData("text/plain", "main");
                            }}
                            onDragOver={(e) => {
                              if (typeof draggingGallerySource === "number") {
                                e.preventDefault();
                                e.dataTransfer.dropEffect = "move";
                                if (dragOverGalleryTarget !== "main") setDragOverGalleryTarget("main");
                              }
                            }}
                            onDragLeave={() => {
                              if (dragOverGalleryTarget === "main") setDragOverGalleryTarget(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleDropProductImage("main");
                            }}
                            onDragEnd={() => {
                              setDraggingGallerySource(null);
                              setDragOverGalleryTarget(null);
                            }}
                            style={{
                              marginTop: "6px",
                              display: "flex",
                              alignItems: "center",
                              gap: "12px",
                              padding: "8px",
                              backgroundColor: dragOverGalleryTarget === "main" ? "#F7EFE4" : "#FFFFFF",
                              borderRadius: "8px",
                              border: dragOverGalleryTarget === "main" ? "2px dashed #866951" : "1px solid #E8DED3",
                              opacity: draggingGallerySource === "main" ? 0.5 : 1,
                              cursor: "grab",
                              transition: "border 0.15s ease, background-color 0.15s ease",
                            }}
                          >
                            <div
                              style={{
                                width: "52px",
                                height: "66px",
                                borderRadius: "6px",
                                overflow: "hidden",
                                border: "1px solid #CFBEAD",
                                position: "relative",
                                backgroundColor: "#F2EBE3",
                                flexShrink: 0,
                              }}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={productForm.image_url}
                                alt="Preview"
                                style={{ width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }}
                              />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: "12px", fontWeight: 600, color: "#0F7A50" }}>✓ Main cover photo ready</div>
                              <div style={{ fontSize: "11px", color: "#866951", marginTop: "2px" }}>
                                {dragOverGalleryTarget === "main"
                                  ? "Drop here to set as Main Cover photo"
                                  : "Drag an extra photo here to swap as Main Cover."}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div
                            onDragOver={(e) => {
                              if (typeof draggingGallerySource === "number") {
                                e.preventDefault();
                                e.dataTransfer.dropEffect = "move";
                                if (dragOverGalleryTarget !== "main") setDragOverGalleryTarget("main");
                              }
                            }}
                            onDragLeave={() => {
                              if (dragOverGalleryTarget === "main") setDragOverGalleryTarget(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleDropProductImage("main");
                            }}
                            style={{
                              padding: "14px",
                              borderRadius: "8px",
                              border: dragOverGalleryTarget === "main" ? "2px dashed #866951" : "1px dashed #CFBEAD",
                              backgroundColor: dragOverGalleryTarget === "main" ? "#F7EFE4" : "#FFFFFF",
                              textAlign: "center",
                              fontSize: "12px",
                              color: "#866951",
                            }}
                          >
                            Upload a main cover photo (JPG, PNG, or WebP)
                          </div>
                        )}
                      </div>

                      {/* Additional Gallery Photos Section */}
                      <div style={{ padding: "14px", backgroundColor: "#F7F3EE", borderRadius: "10px", border: "1px dashed #CFBEAD" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                          <div>
                            <label style={{ fontSize: "12px", fontWeight: 600, color: "#866951", display: "block" }}>
                              Extra Product Photos ({productForm.gallery_images?.length || 0})
                            </label>
                            <span style={{ fontSize: "10.5px", color: "#866951" }}>
                              Drag photos to reorder · Drop on Main Cover or click ★ to swap
                            </span>
                          </div>
                          <label
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "5px 10px",
                              borderRadius: "6px",
                              backgroundColor: isUploadingGallery ? "#CFBEAD" : "#866951",
                              color: "#FAF7F2",
                              fontSize: "11.5px",
                              fontWeight: 600,
                              cursor: isUploadingGallery ? "not-allowed" : "pointer",
                              userSelect: "none",
                              transition: "background-color 0.2s ease",
                            }}
                          >
                            <input
                              type="file"
                              multiple
                              accept="image/jpeg,image/png,image/webp,image/jpg,image/avif,image/heic,image/heif"
                              disabled={isUploadingGallery}
                              onChange={handleUploadGalleryPhotos}
                              style={{ display: "none" }}
                            />
                            <span>{isUploadingGallery ? "Uploading..." : "📷 + Add Photos"}</span>
                          </label>
                        </div>

                        {galleryUploadNotice && (
                          <div style={{ fontSize: "11px", color: "#1E5E3A", marginBottom: "8px", fontWeight: 600 }}>
                            {galleryUploadNotice}
                          </div>
                        )}

                        {productForm.gallery_images && productForm.gallery_images.length > 0 ? (
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(70px, 1fr))", gap: "8px", marginTop: "8px" }}>
                            {productForm.gallery_images.map((imgUrl, idx) => {
                              const isDragging = draggingGallerySource === idx;
                              const isDragOver = dragOverGalleryTarget === idx && draggingGallerySource !== idx;
                              return (
                                <div
                                  key={`${imgUrl}-${idx}`}
                                  draggable
                                  onDragStart={(e) => {
                                    setDraggingGallerySource(idx);
                                    e.dataTransfer.effectAllowed = "move";
                                    e.dataTransfer.setData("text/plain", String(idx));
                                  }}
                                  onDragOver={(e) => {
                                    if (draggingGallerySource !== null && draggingGallerySource !== idx) {
                                      e.preventDefault();
                                      e.dataTransfer.dropEffect = "move";
                                      if (dragOverGalleryTarget !== idx) setDragOverGalleryTarget(idx);
                                    }
                                  }}
                                  onDragLeave={() => {
                                    if (dragOverGalleryTarget === idx) setDragOverGalleryTarget(null);
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    handleDropProductImage(idx);
                                  }}
                                  onDragEnd={() => {
                                    setDraggingGallerySource(null);
                                    setDragOverGalleryTarget(null);
                                  }}
                                  title="Drag to reorder or drop on Main Cover"
                                  style={{
                                    position: "relative",
                                    width: "100%",
                                    paddingTop: "125%",
                                    borderRadius: "6px",
                                    overflow: "hidden",
                                    border: isDragOver ? "2px dashed #866951" : "1px solid #CFBEAD",
                                    backgroundColor: "#EDE4D8",
                                    opacity: isDragging ? 0.45 : 1,
                                    transform: isDragOver ? "scale(1.04)" : "none",
                                    cursor: "grab",
                                    transition: "transform 0.15s ease, opacity 0.15s ease, border 0.15s ease",
                                  }}
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={imgUrl}
                                    alt={`Gallery ${idx + 1}`}
                                    style={{
                                      position: "absolute",
                                      top: 0,
                                      left: 0,
                                      width: "100%",
                                      height: "100%",
                                      objectFit: "cover",
                                      pointerEvents: "none",
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handlePromoteGalleryToMain(idx);
                                    }}
                                    title="Set as Main Cover photo"
                                    style={{
                                      position: "absolute",
                                      top: "3px",
                                      left: "3px",
                                      backgroundColor: "rgba(38, 27, 19, 0.75)",
                                      color: "#ECC880",
                                      border: "none",
                                      borderRadius: "50%",
                                      width: "18px",
                                      height: "18px",
                                      fontSize: "10px",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      cursor: "pointer",
                                    }}
                                  >
                                    ★
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRemoveGalleryImage(idx);
                                    }}
                                    title="Remove image"
                                    style={{
                                      position: "absolute",
                                      top: "3px",
                                      right: "3px",
                                      backgroundColor: "rgba(38, 27, 19, 0.75)",
                                      color: "#FFFFFF",
                                      border: "none",
                                      borderRadius: "50%",
                                      width: "18px",
                                      height: "18px",
                                      fontSize: "10px",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      cursor: "pointer",
                                    }}
                                  >
                                    ✕
                                  </button>
                                  <span
                                    style={{
                                      position: "absolute",
                                      bottom: "2px",
                                      left: "3px",
                                      fontSize: "9px",
                                      color: "#FFFFFF",
                                      backgroundColor: "rgba(0,0,0,0.5)",
                                      padding: "1px 4px",
                                      borderRadius: "3px",
                                    }}
                                  >
                                    #{idx + 1}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div style={{ fontSize: "11px", color: "#866951", fontStyle: "italic", textAlign: "center", padding: "8px 0" }}>
                            No extra photos added yet. Click &quot;+ Add Photos&quot; to upload more views.
                          </div>
                        )}
                      </div>
                    </div>

                    {(() => {
                      const activeCat = productForm.categories[0] || productForm.category;
                      const isPerfumeCat = activeCat === "Perfumes";
                      const isJewelryCat = activeCat === "Jewelry";
                      const isMensCat = activeCat === "Men's Wear";

                      const standardRows: Array<{
                        key: string;
                        label: string;
                        placeholder: string;
                        value: string;
                        onChange: (val: string) => void;
                      }> = isPerfumeCat
                        ? [
                            {
                              key: "fragrance_family",
                              label: "Fragrance Family",
                              placeholder: "e.g. Amber · Saffron · Oud",
                              value: productForm.extra_specs.fragrance_family,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, fragrance_family: val } })),
                            },
                            {
                              key: "concentration",
                              label: "Concentration",
                              placeholder: "e.g. Eau de Parfum (20%)",
                              value: productForm.extra_specs.concentration,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, concentration: val } })),
                            },
                            {
                              key: "top_notes",
                              label: "Top Notes",
                              placeholder: "e.g. Saffron, Bergamot",
                              value: productForm.extra_specs.top_notes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, top_notes: val } })),
                            },
                            {
                              key: "heart_notes",
                              label: "Heart Notes",
                              placeholder: "e.g. Kannauj Rose, Jasmine",
                              value: productForm.extra_specs.heart_notes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, heart_notes: val } })),
                            },
                            {
                              key: "base_notes",
                              label: "Base Notes",
                              placeholder: "e.g. Mysore Sandalwood, Musk",
                              value: productForm.extra_specs.base_notes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, base_notes: val } })),
                            },
                            {
                              key: "longevity",
                              label: "Longevity",
                              placeholder: "e.g. 8–12 Hours on Skin",
                              value: productForm.extra_specs.longevity,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, longevity: val } })),
                            },
                            {
                              key: "occasion",
                              label: "Occasion",
                              placeholder: "e.g. Evening, Festive, Wedding",
                              value: productForm.extra_specs.occasion,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, occasion: val } })),
                            },
                            {
                              key: "set_includes",
                              label: "Box Includes",
                              placeholder: "e.g. 1 Glass Flacon in Keepsake Box",
                              value: productForm.extra_specs.set_includes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, set_includes: val } })),
                            },
                            {
                              key: "product_length",
                              label: "Shelf Life / Volume",
                              placeholder: "e.g. 50 ml · 36 Months",
                              value: productForm.extra_specs.product_length,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, product_length: val } })),
                            },
                            {
                              key: "care_instructions",
                              label: "Storage & Care",
                              placeholder: "e.g. Store cool & dry away from sun",
                              value: productForm.extra_specs.care_instructions,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, care_instructions: val } })),
                            },
                          ]
                        : isJewelryCat
                        ? [
                            {
                              key: "base_metal",
                              label: "Base Metal",
                              placeholder: "e.g. Lead-Free Brass Alloy",
                              value: productForm.extra_specs.base_metal,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, base_metal: val } })),
                            },
                            {
                              key: "plating",
                              label: "Plating / Finish",
                              placeholder: "e.g. 22k Antique Gold",
                              value: productForm.extra_specs.plating,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, plating: val } })),
                            },
                            {
                              key: "stone_type",
                              label: "Stone / Craft",
                              placeholder: "e.g. Uncut Polki & Pearls",
                              value: productForm.extra_specs.stone_type,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, stone_type: val } })),
                            },
                            {
                              key: "closure_type",
                              label: "Closure / Fit",
                              placeholder: "e.g. Adjustable Dori / Push-Back",
                              value: productForm.extra_specs.closure_type,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, closure_type: val } })),
                            },
                            {
                              key: "occasion",
                              label: "Occasion",
                              placeholder: "e.g. Bridal, Festive, Reception",
                              value: productForm.extra_specs.occasion,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, occasion: val } })),
                            },
                            {
                              key: "set_includes",
                              label: "Set Includes",
                              placeholder: "e.g. 1 Choker + 1 Pair Jhumkas",
                              value: productForm.extra_specs.set_includes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, set_includes: val } })),
                            },
                            {
                              key: "product_length",
                              label: "Dimensions",
                              placeholder: "e.g. Necklace 18 in · Adjustable",
                              value: productForm.extra_specs.product_length,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, product_length: val } })),
                            },
                            {
                              key: "care_instructions",
                              label: "Care Instructions",
                              placeholder: "e.g. Wipe with dry cloth; keep in velvet box",
                              value: productForm.extra_specs.care_instructions,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, care_instructions: val } })),
                            },
                          ]
                        : [
                            {
                              key: "fabric",
                              label: "Fabric",
                              placeholder: isMensCat ? "e.g. Pure Indian Raw Silk & Linen" : "e.g. Pure Mulberry Katan Silk",
                              value: productForm.fabric,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, fabric: val })),
                            },
                            {
                              key: "weave",
                              label: "Work / Embroidery",
                              placeholder: isMensCat ? "e.g. Mandarin Collar & Pintuck Placket" : "e.g. Real Gold Zari Kadhwa Weave",
                              value: productForm.weave,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, weave: val })),
                            },
                            {
                              key: "pattern",
                              label: "Pattern",
                              placeholder: "e.g. Floral Boota / Solid / Block Print",
                              value: productForm.extra_specs.pattern,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, pattern: val } })),
                            },
                            {
                              key: "fit",
                              label: "Fit",
                              placeholder: "e.g. Regular Fit / Flared / Relaxed",
                              value: productForm.extra_specs.fit,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, fit: val } })),
                            },
                            {
                              key: "occasion",
                              label: "Occasion",
                              placeholder: "e.g. Festive, Wedding, Casual",
                              value: productForm.extra_specs.occasion,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, occasion: val } })),
                            },
                            {
                              key: "set_includes",
                              label: "Set Includes",
                              placeholder: "e.g. 1 Saree + 0.8m Unstitched Blouse Piece",
                              value: productForm.extra_specs.set_includes,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, set_includes: val } })),
                            },
                            {
                              key: "product_length",
                              label: "Product Length",
                              placeholder: "e.g. Top 28 in / Saree 5.5m",
                              value: productForm.extra_specs.product_length,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, product_length: val } })),
                            },
                            {
                              key: "care_instructions",
                              label: "Care Instructions",
                              placeholder: "e.g. Dry clean only / Gentle cold wash",
                              value: productForm.extra_specs.care_instructions,
                              onChange: (val) => setProductForm((prev) => ({ ...prev, extra_specs: { ...prev.extra_specs, care_instructions: val } })),
                            },
                          ];

                      const handleSplitLegacyText = () => {
                        const parsed = parseDescriptionToDetailRows(legacyDescriptionDraft);
                        if (parsed.length === 0) {
                          showToast("Paste some description text or Key: Value lines first.", "error");
                          return;
                        }
                        setProductForm((prev) => {
                          let nextFabric = prev.fabric;
                          let nextWeave = prev.weave;
                          const nextSpecs = { ...prev.extra_specs };
                          const extraCustom = [...prev.extra_specs.custom_details];
                          const existingLabels = new Set(extraCustom.map((r) => r.label.trim().toLowerCase()));

                          for (const row of parsed) {
                            const key = row.label.trim().toLowerCase();
                            if (!isPerfumeCat && !isJewelryCat && key === "fabric" && !nextFabric.trim()) {
                              nextFabric = row.value;
                            } else if (!isPerfumeCat && !isJewelryCat && (key === "work / embroidery" || key === "work" || key === "weave") && !nextWeave.trim()) {
                              nextWeave = row.value;
                            } else if (key === "pattern" && !nextSpecs.pattern.trim()) {
                              nextSpecs.pattern = row.value;
                            } else if (key === "fit" && !nextSpecs.fit.trim()) {
                              nextSpecs.fit = row.value;
                            } else if (key === "occasion" && !nextSpecs.occasion.trim()) {
                              nextSpecs.occasion = row.value;
                            } else if ((key === "set includes" || key === "box includes") && !nextSpecs.set_includes.trim()) {
                              nextSpecs.set_includes = row.value;
                            } else if ((key === "product length" || key === "dimensions" || key === "shelf life / volume") && !nextSpecs.product_length.trim()) {
                              nextSpecs.product_length = row.value;
                            } else if ((key === "care instructions" || key === "storage & care") && !nextSpecs.care_instructions.trim()) {
                              nextSpecs.care_instructions = row.value;
                            } else if (!existingLabels.has(key)) {
                              existingLabels.add(key);
                              extraCustom.push({ label: row.label, value: row.value });
                            }
                          }
                          nextSpecs.custom_details = extraCustom;
                          return {
                            ...prev,
                            fabric: nextFabric,
                            weave: nextWeave,
                            extra_specs: nextSpecs,
                          };
                        });
                        setLegacyDescriptionDraft("");
                        setShowDescriptionImport(false);
                        showToast(`Added ${parsed.length} row(s) into the Product Details Table.`);
                      };

                      const filledCount =
                        standardRows.filter((r) => r.value.trim().length > 0).length +
                        productForm.extra_specs.custom_details.filter((r) => r.label.trim() && r.value.trim()).length;

                      return (
                        <div style={{ padding: "14px", borderRadius: "10px", border: "1px solid #DFD2C4", backgroundColor: "#FAF7F2" }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                            <div>
                              <span style={{ display: "block", fontSize: "12.5px", fontWeight: 700, color: "#261B13" }}>
                                Product Details Table ({filledCount} filled)
                              </span>
                              <span style={{ fontSize: "11px", color: "#6E5B4E" }}>
                                Displayed in table form under the Product Details tab on the storefront. Blank rows are hidden.
                              </span>
                            </div>
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                onClick={() => setShowDescriptionImport((prev) => !prev)}
                                style={{
                                  padding: "5px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid #CFBEAD",
                                  backgroundColor: "#FFFFFF",
                                  color: "#543E2E",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                {showDescriptionImport ? "Close Text Splitter" : "Paste Text to Split"}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setProductForm((prev) => ({
                                    ...prev,
                                    extra_specs: {
                                      ...prev.extra_specs,
                                      custom_details: [...prev.extra_specs.custom_details, { label: "", value: "" }],
                                    },
                                  }))
                                }
                                style={{
                                  padding: "5px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid #C5A059",
                                  backgroundColor: "#261B13",
                                  color: "#FAF7F2",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                + Add Custom Row
                              </button>
                            </div>
                          </div>

                          {showDescriptionImport && (
                            <div style={{ padding: "10px", borderRadius: "8px", border: "1px dashed #C5A059", backgroundColor: "#FFFFFF", marginBottom: "10px" }}>
                              <textarea
                                rows={3}
                                value={legacyDescriptionDraft}
                                onChange={(e) => setLegacyDescriptionDraft(e.target.value)}
                                placeholder={"Paste lines like:\nFabric: Pure Mulberry Silk\nSleeve: 3/4th Bell Sleeve\nOr multi-sentence text to split into table rows..."}
                                style={{
                                  width: "100%",
                                  padding: "8px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid #CFBEAD",
                                  backgroundColor: "#FCFAF7",
                                  fontSize: "12px",
                                  color: "#261B13",
                                  marginBottom: "8px",
                                  resize: "vertical",
                                }}
                              />
                              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                                <button
                                  type="button"
                                  onClick={handleSplitLegacyText}
                                  style={{
                                    padding: "5px 12px",
                                    borderRadius: "6px",
                                    border: "none",
                                    backgroundColor: "#261B13",
                                    color: "#FAF7F2",
                                    fontSize: "11.5px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                >
                                  Break into Table Rows
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="product-detail-table-wrap">
                            <table className="product-detail-table">
                              <thead>
                                <tr>
                                  <th style={{ width: "36%", backgroundColor: "#EFE6DC", color: "#261B13", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                    Detail Label
                                  </th>
                                  <th style={{ backgroundColor: "#EFE6DC", color: "#261B13", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                    Value (Shown in Storefront Table)
                                  </th>
                                  <th style={{ width: "44px", backgroundColor: "#EFE6DC" }} aria-label="Actions" />
                                </tr>
                              </thead>
                              <tbody>
                                {standardRows.map((row) => (
                                  <tr key={row.key}>
                                    <th scope="row" style={{ verticalAlign: "middle" }}>
                                      {row.label}
                                    </th>
                                    <td style={{ padding: "6px 8px" }}>
                                      <input
                                        type="text"
                                        value={row.value}
                                        onChange={(e) => row.onChange(e.target.value)}
                                        placeholder={row.placeholder}
                                        aria-label={row.label}
                                        style={{
                                          width: "100%",
                                          padding: "7px 10px",
                                          borderRadius: "6px",
                                          border: "1px solid #CFBEAD",
                                          backgroundColor: "#FFFFFF",
                                          fontSize: "12.5px",
                                          color: "#261B13",
                                        }}
                                      />
                                    </td>
                                    <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                                      {row.value.trim() ? (
                                        <button
                                          type="button"
                                          aria-label={`Clear ${row.label}`}
                                          onClick={() => row.onChange("")}
                                          style={{
                                            width: "26px",
                                            height: "26px",
                                            borderRadius: "6px",
                                            border: "1px solid #E8DED3",
                                            backgroundColor: "#FAF7F2",
                                            color: "#866951",
                                            fontSize: "11px",
                                            cursor: "pointer",
                                          }}
                                        >
                                          ✕
                                        </button>
                                      ) : null}
                                    </td>
                                  </tr>
                                ))}

                                {productForm.extra_specs.custom_details.map((row, rowIdx) => (
                                  <tr key={`custom-${rowIdx}`}>
                                    <th scope="row" style={{ padding: "6px 8px", verticalAlign: "middle" }}>
                                      <input
                                        type="text"
                                        value={row.label}
                                        onChange={(e) => {
                                          const next = [...productForm.extra_specs.custom_details];
                                          next[rowIdx] = { ...next[rowIdx], label: e.target.value };
                                          setProductForm({
                                            ...productForm,
                                            extra_specs: { ...productForm.extra_specs, custom_details: next },
                                          });
                                        }}
                                        placeholder="Custom Label (e.g. Sleeve)"
                                        aria-label={`Custom row ${rowIdx + 1} label`}
                                        style={{
                                          width: "100%",
                                          padding: "6px 8px",
                                          borderRadius: "6px",
                                          border: "1px solid #CFBEAD",
                                          backgroundColor: "#FFFFFF",
                                          fontSize: "12px",
                                          fontWeight: 600,
                                          color: "#261B13",
                                        }}
                                      />
                                    </th>
                                    <td style={{ padding: "6px 8px", verticalAlign: "middle" }}>
                                      <input
                                        type="text"
                                        value={row.value}
                                        onChange={(e) => {
                                          const next = [...productForm.extra_specs.custom_details];
                                          next[rowIdx] = { ...next[rowIdx], value: e.target.value };
                                          setProductForm({
                                            ...productForm,
                                            extra_specs: { ...productForm.extra_specs, custom_details: next },
                                          });
                                        }}
                                        placeholder="Detail Value (e.g. 3/4th Bell Sleeve)"
                                        aria-label={`Custom row ${rowIdx + 1} value`}
                                        style={{
                                          width: "100%",
                                          padding: "6px 8px",
                                          borderRadius: "6px",
                                          border: "1px solid #CFBEAD",
                                          backgroundColor: "#FFFFFF",
                                          fontSize: "12.5px",
                                          color: "#261B13",
                                        }}
                                      />
                                    </td>
                                    <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                                      <button
                                        type="button"
                                        aria-label="Remove detail row"
                                        onClick={() => {
                                          const next = productForm.extra_specs.custom_details.filter((_, idx) => idx !== rowIdx);
                                          setProductForm({
                                            ...productForm,
                                            extra_specs: { ...productForm.extra_specs, custom_details: next },
                                          });
                                        }}
                                        style={{
                                          width: "26px",
                                          height: "26px",
                                          borderRadius: "6px",
                                          border: "1px solid #FCA5A5",
                                          backgroundColor: "#FFF5F5",
                                          color: "#DC2626",
                                          fontSize: "11px",
                                          cursor: "pointer",
                                        }}
                                      >
                                        ✕
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}

                {/* STEP 2: PRICE, OFFERS & SIZES */}
                {productModalStep === "pricing" && (
                  <>
                    <div style={{ padding: "14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
                      <span style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", marginBottom: "10px", letterSpacing: "0.06em" }}>
                        Pricing, Discount &amp; Stock
                      </span>
                      <div className="admin-form-grid-4">
                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                            Sale Price (₹) *
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={productForm.price}
                            onChange={(e) => {
                              const p = e.target.value;
                              const numP = Number(p);
                              const numM = Number(productForm.mrp);
                              let disc = productForm.discount_percent;
                              if (numM > numP && numP > 0) {
                                disc = String(Math.round(((numM - numP) / numM) * 100));
                              } else if (numM > 0 && numP >= numM) {
                                disc = "0";
                              }
                              setProductForm({ ...productForm, price: p, discount_percent: disc });
                            }}
                            placeholder="e.g. 2499"
                            style={{
                              width: "100%",
                              padding: "9px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13.5px",
                              fontWeight: 700,
                              color: "#261B13",
                            }}
                          />
                        </div>

                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Regular Price / MRP (₹)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={productForm.mrp}
                            onChange={(e) => {
                              const m = e.target.value;
                              const numM = Number(m);
                              const numP = Number(productForm.price);
                              let disc = productForm.discount_percent;
                              if (numM > numP && numP > 0) {
                                disc = String(Math.round(((numM - numP) / numM) * 100));
                              }
                              setProductForm({ ...productForm, mrp: m, discount_percent: disc });
                            }}
                            placeholder="Optional (e.g. 3199)"
                            style={{
                              width: "100%",
                              padding: "9px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#866951",
                            }}
                          />
                        </div>

                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Discount (%)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={productForm.discount_percent}
                            onChange={(e) => {
                              const d = e.target.value;
                              const numD = Math.min(100, Math.max(0, Number(d) || 0));
                              const numM = Number(productForm.mrp);
                              const nextPrice = numM > 0 ? String(Math.round(numM * (1 - numD / 100))) : productForm.price;
                              setProductForm({ ...productForm, discount_percent: d, price: nextPrice });
                            }}
                            placeholder="0"
                            style={{
                              width: "100%",
                              padding: "9px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#261B13",
                            }}
                          />
                        </div>

                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            {productForm.color_variants.length > 0 || productForm.available_sizes.length > 1
                              ? "Total Stock (Auto)"
                              : "Stock Quantity"}
                          </label>
                          <input
                            type="number"
                            min="0"
                            readOnly={productForm.color_variants.length > 0 || productForm.available_sizes.length > 1}
                            value={productForm.stock_count}
                            onChange={(e) => {
                              const val = e.target.value;
                              const numVal = Math.max(0, Number(val) || 0);
                              setProductForm((prev) => ({
                                ...prev,
                                stock_count: val,
                                ...(prev.available_sizes.length === 1
                                  ? { size_inventory: { [prev.available_sizes[0]]: numVal } }
                                  : {}),
                              }));
                            }}
                            placeholder="10"
                            style={{
                              width: "100%",
                              padding: "9px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor:
                                productForm.color_variants.length > 0 || productForm.available_sizes.length > 1
                                  ? "#F2EBE3"
                                  : "#FFFFFF",
                              fontSize: "13px",
                              fontWeight: 600,
                              color: "#261B13",
                            }}
                          />
                        </div>
                      </div>
                      <div style={{ marginTop: "10px", maxWidth: "240px" }}>
                        <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                          Total Bought Count (Social Proof)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={productForm.sales_count}
                          onChange={(e) => setProductForm({ ...productForm, sales_count: e.target.value })}
                          placeholder="0"
                          style={{
                            width: "100%",
                            padding: "8px 10px",
                            borderRadius: "6px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FFFFFF",
                            fontSize: "13px",
                            fontWeight: 600,
                            color: "#261B13",
                          }}
                        />
                      </div>
                    </div>

                    <div className="admin-form-grid-2">
                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                          Offer Badge
                        </label>
                        <select
                          value={productForm.promo_tag}
                          onChange={(e) => setProductForm({ ...productForm, promo_tag: e.target.value })}
                          style={{
                            width: "100%",
                            padding: "10px 14px",
                            borderRadius: "8px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FCFAF7",
                            fontSize: "13.5px",
                            color: "#261B13",
                          }}
                        >
                          <option value="">None (Standard Catalog)</option>
                          <option value="Best Seller">⭐ Best Seller</option>
                          <option value="Special Promo">🏷️ Special Promo</option>
                          <option value="Festive Offer">✨ Festive Offer</option>
                          <option value="Sale">🔥 Sale</option>
                          <option value="Under ₹1,299">💎 Under ₹1,299</option>
                          <option value="Flash Deal">⚡ Flash Deal</option>
                          <option value="Limited Deal">⏳ Limited Deal</option>
                        </select>
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                          Occasion Tags
                        </label>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", padding: "8px", borderRadius: "8px", border: "1px solid #E8DED3", backgroundColor: "#FCFAF7" }}>
                          {OCCASIONS_LIST.map((occ) => {
                            const active = productForm.occasion_tags.some(
                              (t) => t.toLowerCase() === occ.title.toLowerCase()
                            );
                            return (
                              <button
                                key={occ.id}
                                type="button"
                                onClick={() => {
                                  setProductForm((prev) => {
                                    const exists = prev.occasion_tags.some(
                                      (t) => t.toLowerCase() === occ.title.toLowerCase()
                                    );
                                    return {
                                      ...prev,
                                      occasion_tags: exists
                                        ? prev.occasion_tags.filter((t) => t.toLowerCase() !== occ.title.toLowerCase())
                                        : [...prev.occasion_tags, occ.title],
                                    };
                                  });
                                }}
                                style={{
                                  padding: "4px 9px",
                                  borderRadius: "999px",
                                  border: active ? "1px solid #866951" : "1px solid #CFBEAD",
                                  backgroundColor: active ? "#866951" : "#FFFFFF",
                                  color: active ? "#FAF7F2" : "#5A4535",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                {active ? "✓ " : ""}{occ.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {productForm.color_variants.length > 0 && (
                      <div
                        style={{
                          padding: "12px 14px",
                          borderRadius: "10px",
                          backgroundColor: "#FFFBEB",
                          border: "1px solid #FDE68A",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: "10px",
                          fontSize: "12.5px",
                          color: "#92400E",
                        }}
                      >
                        <span>
                          Total stock (<strong>{productForm.stock_count || 0} pcs</strong>) is automatically summed from your <strong>{productForm.color_variants.length}</strong> colour {productForm.color_variants.length === 1 ? "variant" : "variants"} — each colour can have its own sizes, stock &amp; SKUs.
                        </span>
                        <button
                          type="button"
                          onClick={() => setProductModalStep("variants")}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid #D97706",
                            backgroundColor: "#FFFFFF",
                            color: "#92400E",
                            fontSize: "11.5px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          Edit Colour Sizes &amp; SKUs →
                        </button>
                      </div>
                    )}

                    <VariantBuilderSection
                      section="sizes"
                      productName={productForm.name}
                      primaryCategory={productForm.categories[0] || productForm.category}
                      styleSequence={nextStyleSequence}
                      mainImageUrl={productForm.image_url}
                      baseGalleryImages={productForm.gallery_images}
                      availableSizes={productForm.available_sizes}
                      sizeInventory={productForm.size_inventory}
                      colorVariants={productForm.color_variants}
                      uploadingColorVariantIdx={uploadingColorVariantIdx}
                      setUploadingColorVariantIdx={setUploadingColorVariantIdx}
                      onChange={(patch) => setProductForm((prev) => ({ ...prev, ...patch }))}
                      showToast={showToast}
                      getUploadAuthHeaders={getUploadAuthHeaders}
                      onAuthExpired={handleSessionExpired}
                    />

                    <SizeChartEditorSection
                      primaryCategory={productForm.categories[0] || productForm.category}
                      availableSizes={productForm.available_sizes}
                      sizeChart={productForm.size_chart}
                      onChange={(nextChart) => setProductForm((prev) => ({ ...prev, size_chart: nextChart }))}
                    />
                  </>
                )}

                {/* STEP 3: COLOURS & VARIANTS */}
                {productModalStep === "variants" && (
                  <VariantBuilderSection
                    section="variants"
                    productName={productForm.name}
                    primaryCategory={productForm.categories[0] || productForm.category}
                    styleSequence={nextStyleSequence}
                    mainImageUrl={productForm.image_url}
                    baseGalleryImages={productForm.gallery_images}
                    availableSizes={productForm.available_sizes}
                    sizeInventory={productForm.size_inventory}
                    colorVariants={productForm.color_variants}
                    uploadingColorVariantIdx={uploadingColorVariantIdx}
                    setUploadingColorVariantIdx={setUploadingColorVariantIdx}
                    onChange={(patch) => setProductForm((prev) => ({ ...prev, ...patch }))}
                    showToast={showToast}
                    getUploadAuthHeaders={getUploadAuthHeaders}
                    onAuthExpired={handleSessionExpired}
                  />
                )}

                {/* STEP 4: FABRIC, ORIGIN & TAX DETAILS */}
                {productModalStep === "details" && (() => {
                  const activeCat = productForm.categories[0] || productForm.category;
                  const isPerfumeCat = activeCat === "Perfumes";
                  const isJewelryCat = activeCat === "Jewelry";
                  const isMensCat = activeCat === "Men's Wear";
                  const sectionHeading = isPerfumeCat
                    ? "Origin, Courier Rules & Tax Details"
                    : isJewelryCat
                    ? "Origin, Hygiene Rules & Tax Details"
                    : "Origin & Tax Details (Optional)";
                  const filteredHsnPresets = HSN_CODE_PRESETS.filter((h) =>
                    isPerfumeCat
                      ? h.code === "3303"
                      : isJewelryCat
                      ? h.code === "7113" || h.code === "7117"
                      : isMensCat
                      ? h.code === "6205" || h.code === "5208" || h.code === "6211"
                      : !["3303", "7113", "7117"].includes(h.code)
                  );
                  return (
                    <div style={{ padding: "16px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "14px" }}>
                        <span style={{ fontSize: "13px", fontWeight: 700, color: "#261B13" }}>
                          {sectionHeading}
                        </span>
                        <span style={{ fontSize: "11.5px", fontWeight: 600, color: "#866951" }}>
                          {productForm.hsn_code ? `HSN ${productForm.hsn_code}` : "HSN Auto"} · {productForm.gst_rate === "0" ? "No GST" : `${productForm.gst_rate || 5}% GST`}
                        </span>
                      </div>

                      <div style={{ marginBottom: "12px" }}>
                        <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          {isPerfumeCat ? "Distillery / Origin" : isJewelryCat ? "Karigar Studio / Origin" : "Made In / Origin"}
                        </label>
                        <input
                          type="text"
                          value={productForm.cluster_origin}
                          onChange={(e) => setProductForm({ ...productForm, cluster_origin: e.target.value })}
                          placeholder={
                            isPerfumeCat
                              ? "e.g. Kannauj Botanical Distillery & Fragrance Atelier"
                              : isJewelryCat
                              ? "e.g. Jaipur Kundan & Heritage Karigar Guild"
                              : isMensCat
                              ? "e.g. Gujarat Raw Silk Studio, India"
                              : "e.g. Artisan Zari Guild & Varanasi Weaving Cluster"
                          }
                          style={{
                            width: "100%",
                            padding: "8px 10px",
                            borderRadius: "6px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: "#FFFFFF",
                            fontSize: "13px",
                            color: "#261B13",
                          }}
                        />
                      </div>

                      {isPerfumeCat && (
                        <div style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid #DFD2C4", backgroundColor: "#FFFFFF", marginBottom: "12px" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: 600, color: "#261B13", cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={productForm.extra_specs.surface_only}
                              onChange={(e) => setProductForm({ ...productForm, extra_specs: { ...productForm.extra_specs, surface_only: e.target.checked } })}
                            />
                            <span>Surface-Only Courier (Alcohol / Liquid EDP)</span>
                          </label>
                        </div>
                      )}

                      {isJewelryCat && (
                        <div style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid #DFD2C4", backgroundColor: "#FFFFFF", marginBottom: "12px" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: 600, color: "#261B13", cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={productForm.extra_specs.pierced_hygiene}
                              onChange={(e) => setProductForm({ ...productForm, extra_specs: { ...productForm.extra_specs, pierced_hygiene: e.target.checked } })}
                            />
                            <span>Pierced Earring / Ear Ornament (Non-exchangeable once hygiene seal is broken)</span>
                          </label>
                        </div>
                      )}

                      <div style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid #DFD2C4", backgroundColor: "#FFFFFF", marginBottom: "12px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                        <span style={{ fontSize: "12px", color: "#543E2E" }}>
                          Product Details Table rows are configured in <strong>Step 1 (Basics &amp; Photos)</strong>.
                        </span>
                        <button
                          type="button"
                          onClick={() => setProductModalStep("basics")}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid #C5A059",
                            backgroundColor: "#FAF7F2",
                            color: "#261B13",
                            fontSize: "11.5px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Edit Detail Table →
                        </button>
                      </div>

                      <div className="admin-form-grid-3">
                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Product Code (SKU)
                          </label>
                          <input
                            type="text"
                            value={productForm.sku}
                            onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                            placeholder={
                              isPerfumeCat
                                ? `Auto (e.g. AVS-PRF-EDP-50ML-${String(nextStyleSequence).padStart(4, "0")})`
                                : isJewelryCat
                                ? `Auto (e.g. AVS-JWL-GLD-FS-${String(nextStyleSequence).padStart(4, "0")})`
                                : isMensCat
                                ? `Auto (e.g. AVS-MEN-IVR-40-${String(nextStyleSequence).padStart(4, "0")})`
                                : `Auto (e.g. AVS-DRS-WHT-M-${String(nextStyleSequence).padStart(4, "0")})`
                            }
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#261B13",
                              fontFamily: "monospace",
                            }}
                          />
                        </div>
                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Tax Code (HSN)
                          </label>
                          <input
                            type="text"
                            list="avsaraa-hsn-presets"
                            value={productForm.hsn_code}
                            onChange={(e) => setProductForm({ ...productForm, hsn_code: e.target.value })}
                            placeholder={isPerfumeCat ? "e.g. 3303" : isJewelryCat ? "e.g. 7113, 7117" : "e.g. 5007, 5208, 6204"}
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              border: "1px solid #CFBEAD",
                              backgroundColor: "#FFFFFF",
                              fontSize: "13px",
                              color: "#261B13",
                              fontFamily: "monospace",
                            }}
                          />
                          <datalist id="avsaraa-hsn-presets">
                            {filteredHsnPresets.map((h) => (
                              <option key={h.code} value={h.code}>
                                {h.label}
                              </option>
                            ))}
                          </datalist>
                        </div>
                        <div>
                          <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#866951", marginBottom: "4px" }}>
                            Tax Rate (GST %)
                          </label>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "6px" }}>
                            {GST_RATE_OPTIONS.map((rate) => {
                              const isSelected = Number(productForm.gst_rate) === rate;
                              return (
                                <button
                                  key={rate}
                                  type="button"
                                  onClick={() => setProductForm({ ...productForm, gst_rate: String(rate) })}
                                  style={{
                                    minHeight: "34px",
                                    padding: "4px 6px",
                                    whiteSpace: "nowrap",
                                    borderRadius: "6px",
                                    border: isSelected ? "1px solid #261B13" : "1px solid #CFBEAD",
                                    backgroundColor: isSelected ? "#261B13" : "#FFFFFF",
                                    color: isSelected ? "#FAF7F2" : "#261B13",
                                    fontSize: "11.5px",
                                    fontWeight: 700,
                                    cursor: "pointer",
                                  }}
                                >
                                  {rate === 0 ? "No GST" : `${rate}%`}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "10px" }}>
                        {filteredHsnPresets.map((h) => (
                          <button
                            key={h.code}
                            type="button"
                            onClick={() =>
                              setProductForm({
                                ...productForm,
                                hsn_code: h.code,
                                gst_rate: String(h.defaultGst),
                              })
                            }
                            style={{
                              fontSize: "10.5px",
                              padding: "3px 9px",
                              borderRadius: "4px",
                              border: productForm.hsn_code === h.code ? "1px solid #866951" : "1px solid #E8DED3",
                              backgroundColor: productForm.hsn_code === h.code ? "#F2EBE3" : "#FFFFFF",
                              color: "#5A4535",
                              cursor: "pointer",
                            }}
                          >
                            {h.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="admin-modal-sticky-footer">
                <span style={{ fontSize: "12px", color: "#866951", fontWeight: 500 }}>
                  {productForm.color_variants.length > 0
                    ? (() => {
                        const skuTotal = productForm.color_variants.reduce(
                          (sum, cv) => sum + (cv.sizes && cv.sizes.length > 0 ? cv.sizes.length : 1),
                          0
                        );
                        return `${productForm.color_variants.length} ${productForm.color_variants.length === 1 ? "colour" : "colours"} · ${skuTotal} ${skuTotal === 1 ? "SKU" : "SKUs"} · ${productForm.stock_count || 0} units`;
                      })()
                    : `${productForm.available_sizes.length} ${productForm.available_sizes.length === 1 ? "size" : "sizes"} · ${productForm.stock_count || 0} units`}
                </span>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  {productModalStep !== "basics" && (
                    <button
                      type="button"
                      onClick={() => {
                        const order: Array<"basics" | "pricing" | "variants" | "details"> = ["basics", "pricing", "variants", "details"];
                        const idx = order.indexOf(productModalStep);
                        if (idx > 0) setProductModalStep(order[idx - 1]);
                      }}
                      style={{
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #CFBEAD",
                        backgroundColor: "#FFFFFF",
                        fontSize: "13px",
                        fontWeight: 600,
                        color: "#543E2E",
                        cursor: "pointer",
                      }}
                    >
                      ← Back
                    </button>
                  )}
                  {productModalStep !== "details" && (
                    <button
                      type="button"
                      onClick={() => {
                        const order: Array<"basics" | "pricing" | "variants" | "details"> = ["basics", "pricing", "variants", "details"];
                        const idx = order.indexOf(productModalStep);
                        if (idx < order.length - 1) setProductModalStep(order[idx + 1]);
                      }}
                      style={{
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #866951",
                        backgroundColor: "#FAF7F2",
                        fontSize: "13px",
                        fontWeight: 600,
                        color: "#261B13",
                        cursor: "pointer",
                      }}
                    >
                      Next →
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddProductModal(false);
                      setEditingProduct(null);
                    }}
                    style={{
                      padding: "10px 16px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FAF7F2",
                      fontSize: "13px",
                      fontWeight: 600,
                      color: "#866951",
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    style={{
                      padding: "10px 22px",
                      borderRadius: "8px",
                      backgroundColor: "#261B13",
                      color: "#F7F2EE",
                      fontSize: "13px",
                      fontWeight: 600,
                      border: "none",
                      cursor: isSubmitting ? "not-allowed" : "pointer",
                    }}
                  >
                    {isSubmitting ? "Saving..." : editingProduct ? "Update Product" : "Add Product"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: CATALOG FEEDS & MARKETPLACE EXPORTS                            */}
      {/* ===================================================================== */}
      {showCatalogFeedsModal && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCatalogFeedsModal(false);
          }}
        >
          <div className="admin-modal-card admin-modal-lg">
            <div className="admin-modal-header" style={{ marginBottom: "18px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase" }}>
                  Shopping Channels
                </span>
                <h3 style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  Store Links &amp; Marketplace Files
                </h3>
                <p style={{ fontSize: "12.5px", color: "#6E5B4E", marginTop: "4px" }}>
                  Copy these links for Facebook, Instagram, or Google Shopping, or download product spreadsheets for Amazon, Myntra, and Ajio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCatalogFeedsModal(false)}
                style={{ padding: "6px", color: "#866951", background: "none", border: "none", cursor: "pointer" }}
              >
                <CloseIcon size={18} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div style={{ padding: "14px 16px", backgroundColor: "#FAF7F2", borderRadius: "12px", border: "1px solid #E6DACF" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", color: "#261B13" }}>
                    Meta (Facebook / Instagram) &amp; Google Merchant Center — XML Feed URL
                  </strong>
                  <span style={{ fontSize: "10px", fontWeight: 700, color: "#1E5E3A", backgroundColor: "#E8F5E9", padding: "2px 8px", borderRadius: "999px" }}>
                    LIVE LINK
                  </span>
                </div>
                <p style={{ fontSize: "11.5px", color: "#6E5B4E", marginBottom: "8px" }}>
                  Paste this link in Meta Commerce Manager (Data Feed → Use a URL) or Google Merchant Center.
                </p>
                <div className="admin-feed-row">
                  <input
                    type="text"
                    readOnly
                    value={`${typeof window !== "undefined" ? window.location.origin : "https://avsaraa.in"}/api/catalog/feed?format=xml`}
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      borderRadius: "6px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FFFFFF",
                      fontSize: "12px",
                      fontFamily: "monospace",
                      color: "#261B13",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/api/catalog/feed?format=xml`;
                      void navigator.clipboard.writeText(url);
                      showToast("XML Catalog Feed URL copied!");
                    }}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "6px",
                      backgroundColor: "#261B13",
                      color: "#FAF7F2",
                      fontSize: "12px",
                      fontWeight: 600,
                      border: "none",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Copy URL
                  </button>
                </div>
              </div>

              <div style={{ padding: "14px 16px", backgroundColor: "#FAF7F2", borderRadius: "12px", border: "1px solid #E6DACF" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", color: "#261B13" }}>
                    Meta &amp; Google Merchant Center — CSV Feed URL
                  </strong>
                  <span style={{ fontSize: "10px", fontWeight: 700, color: "#1E5E3A", backgroundColor: "#E8F5E9", padding: "2px 8px", borderRadius: "999px" }}>
                    LIVE LINK
                  </span>
                </div>
                <div className="admin-feed-row">
                  <input
                    type="text"
                    readOnly
                    value={`${typeof window !== "undefined" ? window.location.origin : "https://avsaraa.in"}/api/catalog/feed?format=csv`}
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      borderRadius: "6px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FFFFFF",
                      fontSize: "12px",
                      fontFamily: "monospace",
                      color: "#261B13",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/api/catalog/feed?format=csv`;
                      void navigator.clipboard.writeText(url);
                      showToast("CSV Catalog Feed URL copied!");
                    }}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "6px",
                      backgroundColor: "#261B13",
                      color: "#FAF7F2",
                      fontSize: "12px",
                      fontWeight: 600,
                      border: "none",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Copy URL
                  </button>
                  <a
                    href="/api/catalog/feed?format=csv&download=1"
                    download="avsaraa-meta-google-catalog.csv"
                    style={{
                      padding: "8px 12px",
                      borderRadius: "6px",
                      backgroundColor: "#FFFFFF",
                      color: "#866951",
                      border: "1px solid #CFBEAD",
                      fontSize: "12px",
                      fontWeight: 600,
                      textDecoration: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Download
                  </a>
                </div>
              </div>

              <div style={{ padding: "14px 16px", backgroundColor: "#FFFFFF", borderRadius: "12px", border: "1px solid #E6DACF" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", color: "#261B13" }}>
                    Amazon, Myntra &amp; Ajio — Bulk Marketplace Sheets
                  </strong>
                  <span style={{ fontSize: "10px", fontWeight: 700, color: "#866951", backgroundColor: "#F7F2EE", padding: "2px 8px", borderRadius: "999px" }}>
                    FILE UPLOAD
                  </span>
                </div>
                <p style={{ fontSize: "11.5px", color: "#6E5B4E", marginBottom: "12px" }}>
                  Amazon Seller Central, Myntra Partner Portal, and Ajio Seller Portal do not support pasting external catalog URLs; download their formatted CSV sheets below to upload inside each seller portal.
                </p>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <a
                    href="/api/catalog/feed?channel=amazon"
                    download="avsaraa-amazon-catalog.csv"
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid #CFBEAD",
                      color: "#261B13",
                      fontSize: "12px",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    📥 Amazon CSV
                  </a>
                  <a
                    href="/api/catalog/feed?channel=myntra"
                    download="avsaraa-myntra-catalog.csv"
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid #CFBEAD",
                      color: "#261B13",
                      fontSize: "12px",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    📥 Myntra CSV
                  </a>
                  <a
                    href="/api/catalog/feed?channel=ajio"
                    download="avsaraa-ajio-catalog.csv"
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      backgroundColor: "#FAF7F2",
                      border: "1px solid #CFBEAD",
                      color: "#261B13",
                      fontSize: "12px",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    📥 Ajio CSV
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: BULK PRODUCT INGESTION (CSV)                                   */}
      {/* ===================================================================== */}
      {showBulkImportModal && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !bulkImporting) setShowBulkImportModal(false);
          }}
        >
          <div className="admin-modal-card admin-modal-lg">
            <div className="admin-modal-header" style={{ marginBottom: "18px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase" }}>
                  Bulk Upload
                </span>
                <h3 style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  Upload Products Spreadsheet (CSV)
                </h3>
                <p style={{ fontSize: "12.5px", color: "#6E5B4E", marginTop: "4px" }}>
                  Upload a CSV file from Excel or Google Sheets to add many products at once.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkImportModal(false)}
                disabled={bulkImporting}
                style={{ padding: "6px", color: "#866951", background: "none", border: "none", cursor: "pointer" }}
              >
                <CloseIcon size={18} />
              </button>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", marginBottom: "20px", padding: "12px 14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px dashed #CFBEAD" }}>
              <div style={{ flex: "1 1 200px", fontSize: "12px", color: "#5A4535" }}>
                <strong>Need the format?</strong> Download our verified pre-filled spreadsheet template with sample sarees and dresses.
              </div>
              <a
                href="/api/admin/products/template"
                download="avsaraa-products-template.csv"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "8px 12px",
                  backgroundColor: "#261B13",
                  color: "#FAF7F2",
                  borderRadius: "6px",
                  fontSize: "12px",
                  fontWeight: 600,
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                }}
              >
                <span>📥 Download Template</span>
              </a>
            </div>

            {/* Upload Area */}
            <div
              style={{
                border: "2px dashed #CFBEAD",
                borderRadius: "12px",
                padding: "24px",
                textAlign: "center",
                backgroundColor: "#FCFAF7",
                marginBottom: "20px",
              }}
            >
              <input
                type="file"
                id="csv-file-input"
                accept=".csv,text/csv"
                onChange={handleCsvFileSelected}
                disabled={bulkImporting}
                style={{ display: "none" }}
              />
              <label
                htmlFor="csv-file-input"
                style={{
                  cursor: bulkImporting ? "not-allowed" : "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <span style={{ fontSize: "28px" }}>📄</span>
                <span style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13" }}>
                  {bulkCsvFile ? bulkCsvFile.name : "Click to select or drop CSV spreadsheet"}
                </span>
                <span style={{ fontSize: "11px", color: "#866951" }}>
                  {bulkCsvFile ? `${(bulkCsvFile.size / 1024).toFixed(1)} KB` : "Standard .csv file from Excel or Google Sheets"}
                </span>
              </label>
            </div>

            {/* Error Message */}
            {bulkImportError && (
              <div
                style={{
                  padding: "10px 14px",
                  backgroundColor: "#FDF2F2",
                  color: "#991B1B",
                  borderRadius: "8px",
                  fontSize: "12px",
                  marginBottom: "16px",
                  border: "1px solid #FCA5A5",
                }}
              >
                {bulkImportError}
              </div>
            )}

            {/* Preview Parsed Rows */}
            {bulkParsedProducts.length > 0 && (
              <div style={{ marginBottom: "20px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                  <span style={{ fontSize: "12.5px", fontWeight: 700, color: "#1E5E3A" }}>
                    ✓ Ready to Import: {bulkParsedProducts.length} Valid Products
                  </span>
                  <span style={{ fontSize: "11px", color: "#866951" }}>
                    Showing first {Math.min(5, bulkParsedProducts.length)} items
                  </span>
                </div>

                <div
                  style={{
                    maxHeight: "180px",
                    overflow: "auto",
                    borderRadius: "8px",
                    border: "1px solid #EAE0D5",
                    fontSize: "11.5px",
                  }}
                >
                  <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                    <thead>
                      <tr style={{ backgroundColor: "#F7F2EE", borderBottom: "1px solid #EAE0D5" }}>
                        <th style={{ padding: "8px 10px" }}>#</th>
                        <th style={{ padding: "8px 10px" }}>Name</th>
                        <th style={{ padding: "8px 10px" }}>Category</th>
                        <th style={{ padding: "8px 10px" }}>Price</th>
                        <th style={{ padding: "8px 10px" }}>Stock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bulkParsedProducts.slice(0, 5).map((p, idx) => (
                        <tr key={idx} style={{ borderBottom: "1px solid #F0E8DF" }}>
                          <td style={{ padding: "6px 10px", color: "#866951" }}>{idx + 1}</td>
                          <td style={{ padding: "6px 10px", fontWeight: 600, color: "#261B13" }}>{String(p.name)}</td>
                          <td style={{ padding: "6px 10px", color: "#6E5B4E" }}>{String(p.category)}</td>
                          <td style={{ padding: "6px 10px", color: "#261B13", fontWeight: 600 }}>₹{Number(p.price).toLocaleString("en-IN")}</td>
                          <td style={{ padding: "6px 10px", color: "#1E5E3A" }}>{String(p.stock_count || 10)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="admin-modal-actions">
              <button
                type="button"
                onClick={() => setShowBulkImportModal(false)}
                disabled={bulkImporting}
                style={{
                  padding: "10px 16px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#866951",
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleExecuteBulkImport}
                disabled={bulkImporting || bulkParsedProducts.length === 0}
                style={{
                  padding: "10px 20px",
                  borderRadius: "8px",
                  backgroundColor: bulkParsedProducts.length > 0 ? "#1E5E3A" : "#CFBEAD",
                  color: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  border: "none",
                  cursor: bulkParsedProducts.length > 0 && !bulkImporting ? "pointer" : "not-allowed",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <span>{bulkImporting ? "Importing to Catalog..." : `Import ${bulkParsedProducts.length} Products`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: VIEW PRODUCT DETAILS                                         */}
      {/* ===================================================================== */}
      {viewingProduct && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingProduct(null);
          }}
        >
          <div className="admin-modal-card admin-modal-lg">
            <div className="admin-modal-header" style={{ marginBottom: "16px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase" }}>
                  {viewingProduct.category}
                </span>
                <h3 style={{ fontSize: "20px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  {viewingProduct.name}
                </h3>
              </div>
              <button onClick={() => setViewingProduct(null)} style={{ padding: "6px", color: "#866951" }}>
                <CloseIcon size={18} />
              </button>
            </div>

            <div
              style={{
                width: "100%",
                height: "clamp(190px, 42vw, 260px)",
                position: "relative",
                borderRadius: "12px",
                overflow: "hidden",
                marginBottom: "18px",
                backgroundColor: "#FAF7F2",
              }}
            >
              <Image
                src={viewingProduct.image_url}
                alt={viewingProduct.name}
                fill
                style={{ objectFit: "cover" }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <div style={{ fontSize: "22px", fontWeight: 700, color: "#261B13" }}>
                ₹{Number(viewingProduct.price).toLocaleString("en-IN")}
              </div>
              <span
                style={{
                  fontSize: "12px",
                  padding: "4px 10px",
                  borderRadius: "20px",
                  backgroundColor: "#EBF8F2",
                  color: "#0F7A50",
                  fontWeight: 600,
                }}
              >
                Active in Store
              </span>
            </div>

            {(() => {
              const rows = getProductDetailRows(viewingProduct);
              if (rows.length === 0) {
                return (
                  <p style={{ fontSize: "13px", color: "#866951", fontStyle: "italic", marginTop: "10px" }}>
                    No product detail rows configured yet.
                  </p>
                );
              }
              return (
                <div style={{ marginTop: "14px", marginBottom: "14px" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                    Product Detail Table ({rows.length})
                  </span>
                  <div className="product-detail-table-wrap" tabIndex={0} role="region" aria-label="Product Detail Table">
                    <table className="product-detail-table">
                      <tbody>
                        {rows.map((row, idx) => (
                          <tr key={`${row.label}-${idx}`}>
                            <th scope="row">{row.label}</th>
                            <td>{row.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* Sizes in View Modal */}
            {viewingProduct.available_sizes && viewingProduct.available_sizes.length > 0 && (() => {
              const hasVariantSizes = Boolean(
                viewingProduct.color_variants?.some((v) => Array.isArray(v.sizes) && v.sizes.length > 0)
              );
              const aggregatedSizeStock: Record<string, number> = {};
              if (hasVariantSizes && viewingProduct.color_variants) {
                for (const cv of viewingProduct.color_variants) {
                  for (const s of cv.sizes || []) {
                    const key = s.size.trim().toLowerCase();
                    aggregatedSizeStock[key] =
                      (aggregatedSizeStock[key] || 0) + Math.max(0, Number(s.stock) || 0);
                  }
                }
              }
              const sizeInv =
                viewingProduct.size_inventory ||
                ((viewingProduct.specifications as Record<string, unknown> | undefined)?.size_inventory as
                  | Record<string, number>
                  | undefined);

              return (
                <div style={{ marginTop: "14px", marginBottom: "14px" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                    Available Sizes & Stock ({viewingProduct.available_sizes.length})
                  </span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {viewingProduct.available_sizes.map((sz, idx) => {
                      const stock = hasVariantSizes
                        ? (aggregatedSizeStock[sz.trim().toLowerCase()] ?? sizeInv?.[sz])
                        : sizeInv?.[sz];
                      return (
                        <span
                          key={idx}
                          style={{
                            padding: "3px 8px",
                            borderRadius: "4px",
                            backgroundColor: stock === 0 ? "#FEF2F2" : "#FAF7F2",
                            border: stock === 0 ? "1px solid #FCA5A5" : "1px solid #CFBEAD",
                            fontSize: "11.5px",
                            fontWeight: 600,
                            color: "#261B13",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                          }}
                        >
                          <span>{sz}</span>
                          {stock !== undefined && (
                            <span style={{ fontSize: "10px", color: stock === 0 ? "#DC2626" : "#866951", fontWeight: stock === 0 ? 700 : 500 }}>
                              ({stock === 0 ? "Out of Stock" : `${stock} pcs`})
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Colourways in View Modal */}
            {viewingProduct.color_variants && viewingProduct.color_variants.length > 0 && (
              <div style={{ marginTop: "14px", marginBottom: "14px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                  Colours &amp; Stock ({viewingProduct.color_variants.length})
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {viewingProduct.color_variants.map((v, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: "8px 10px",
                        borderRadius: "6px",
                        backgroundColor: "#FAF7F2",
                        border: "1px solid #E8DED3",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: v.sizes && v.sizes.length > 0 ? "6px" : "0" }}>
                        <span
                          style={{
                            width: "18px",
                            height: "18px",
                            borderRadius: "50%",
                            backgroundColor: v.hex || "#261B13",
                            border: "1px solid #CFBEAD",
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ fontSize: "12px", fontWeight: 600, color: "#261B13", flex: 1 }}>
                          {v.name}
                        </span>
                        {v.stock !== undefined && (
                          <span style={{ fontSize: "11px", color: v.stock === 0 ? "#DC2626" : "#0F7A50", fontWeight: 600 }}>
                            {v.stock === 0 ? "Out of stock" : `${v.stock} in stock`}
                          </span>
                        )}
                        {(v.image_url || v.primary_image) && (
                          <div
                            style={{
                              width: "30px",
                              height: "40px",
                              borderRadius: "4px",
                              overflow: "hidden",
                              border: "1px solid #CFBEAD",
                              flexShrink: 0,
                              position: "relative",
                            }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={v.image_url || v.primary_image}
                              alt={v.name}
                              style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            />
                          </div>
                        )}
                      </div>
                      {v.sizes && v.sizes.length > 0 ? (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginLeft: "clamp(0px, 4vw, 28px)" }}>
                          {v.sizes.map((s, sIdx) => (
                            <span
                              key={sIdx}
                              style={{
                                fontSize: "10.5px",
                                padding: "2px 6px",
                                borderRadius: "3px",
                                backgroundColor: Number(s.stock) === 0 ? "#FEF2F2" : "#FFFFFF",
                                border: Number(s.stock) === 0 ? "1px solid #FCA5A5" : "1px solid #CFBEAD",
                                color: Number(s.stock) === 0 ? "#DC2626" : "#261B13",
                                fontWeight: 500,
                              }}
                            >
                              {s.size}: {Number(s.stock) === 0 ? "OOS" : `${s.stock} pcs`}
                              {s.sku ? ` · ${s.sku}` : ""}
                            </span>
                          ))}
                        </div>
                      ) : v.sku ? (
                        <div style={{ fontSize: "10.5px", fontFamily: "monospace", color: "#866951", marginLeft: "clamp(0px, 4vw, 28px)", marginTop: "4px" }}>
                          SKU: {v.sku}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "24px" }}>
              <button
                onClick={() => setViewingProduct(null)}
                style={{
                  padding: "10px 18px",
                  borderRadius: "8px",
                  backgroundColor: "#261B13",
                  color: "#F7F2EE",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 4: DELETE PRODUCT CONFIRMATION                                  */}
      {/* ===================================================================== */}
      {deletingProduct && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeletingProduct(null);
          }}
        >
          <div
            className="admin-modal-card admin-modal-sm"
            style={{
              textAlign: "center",
            }}
          >
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "50%",
                backgroundColor: "#FEE2E2",
                color: "#DC2626",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
              }}
            >
              <TrashIcon size={22} color="#DC2626" />
            </div>

            <h3 style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginBottom: "8px" }}>
              Remove from Catalog?
            </h3>
            <p style={{ fontSize: "13px", color: "#866951", lineHeight: "1.5", marginBottom: "24px" }}>
              Are you sure you want to delete <strong>{deletingProduct.name}</strong>? This action cannot be undone.
            </p>

            <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "10px" }}>
              <button
                type="button"
                onClick={() => setDeletingProduct(null)}
                style={{
                  padding: "10px 18px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#866951",
                }}
              >
                Keep Product
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleDeleteProduct}
                style={{
                  padding: "10px 20px",
                  borderRadius: "8px",
                  backgroundColor: "#DC2626",
                  color: "#FFFFFF",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                {isSubmitting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 5: ADD / EDIT CUSTOMER                                          */}
      {/* ===================================================================== */}
      {(showAddCustomerModal || editingCustomer) && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowAddCustomerModal(false);
              setEditingCustomer(null);
            }
          }}
        >
          <div className="admin-modal-card admin-modal-md">
            <div className="admin-modal-header" style={{ alignItems: "center", marginBottom: "20px" }}>
              <h3 style={{ fontSize: "18px", fontWeight: 600, color: "#261B13" }}>
                {editingCustomer ? "Edit Customer Profile" : "Add Customer Profile"}
              </h3>
              <button
                onClick={() => {
                  setShowAddCustomerModal(false);
                  setEditingCustomer(null);
                }}
                style={{ padding: "6px", color: "#866951" }}
              >
                <CloseIcon size={18} />
              </button>
            </div>

            <form onSubmit={editingCustomer ? handleUpdateCustomer : handleCreateCustomer}>
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                    Customer Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerForm.full_name}
                    onChange={(e) => setCustomerForm({ ...customerForm, full_name: e.target.value })}
                    placeholder="e.g. Priyadarshini Mehta"
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "14px",
                      color: "#261B13",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={customerForm.email}
                    onChange={(e) => setCustomerForm({ ...customerForm, email: e.target.value })}
                    placeholder="priya@domain.com"
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "14px",
                      color: "#261B13",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                    Phone Number
                  </label>
                  <input
                    type="text"
                    value={customerForm.phone_number}
                    onChange={(e) => setCustomerForm({ ...customerForm, phone_number: e.target.value })}
                    placeholder="+91 98230 44556"
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FCFAF7",
                      fontSize: "14px",
                      color: "#261B13",
                    }}
                  />
                </div>

                <div className="admin-form-grid-3">
                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                      Account Status
                    </label>
                    <select
                      value={customerForm.status}
                      onChange={(e) => setCustomerForm({ ...customerForm, status: e.target.value })}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #CFBEAD",
                        backgroundColor: "#FCFAF7",
                        fontSize: "14px",
                        color: "#261B13",
                      }}
                    >
                      <option value="Active">Active</option>
                      <option value="Suspended">Suspended</option>
                      <option value="Inactive">Inactive</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                      Customer Tier
                    </label>
                    <select
                      value={customerForm.membership_tier}
                      onChange={(e) => setCustomerForm({ ...customerForm, membership_tier: e.target.value })}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #CFBEAD",
                        backgroundColor: "#FCFAF7",
                        fontSize: "14px",
                        color: "#261B13",
                      }}
                    >
                      <option value="Standard">Standard</option>
                      <option value="Privilege">Privilege</option>
                      <option value="Atelier Circle">Gold Tier</option>
                      <option value="VIP">VIP</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                      Reward Points
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={customerForm.reward_points}
                      onChange={(e) => setCustomerForm({ ...customerForm, reward_points: e.target.value })}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #CFBEAD",
                        backgroundColor: "#FCFAF7",
                        fontSize: "14px",
                        color: "#261B13",
                      }}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#866951", marginBottom: "6px" }}>
                      Staff Notes (Private)
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Size notes, fabric likes, special requests..."
                      value={customerForm.concierge_notes}
                      onChange={(e) => setCustomerForm({ ...customerForm, concierge_notes: e.target.value })}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #CFBEAD",
                        backgroundColor: "#FCFAF7",
                        fontSize: "13px",
                        color: "#261B13",
                        fontFamily: "inherit",
                        resize: "vertical",
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="admin-modal-actions" style={{ marginTop: "24px" }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddCustomerModal(false);
                    setEditingCustomer(null);
                  }}
                  style={{
                    padding: "10px 16px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#866951",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    padding: "10px 20px",
                    borderRadius: "8px",
                    backgroundColor: "#261B13",
                    color: "#F7F2EE",
                    fontSize: "13px",
                    fontWeight: 600,
                  }}
                >
                  {isSubmitting ? "Saving..." : editingCustomer ? "Update Profile" : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 5B: CUSTOMER 360° CRM PROFILE DRAWER / MODAL                   */}
      {/* ===================================================================== */}
      {viewingCustomer && (
        <div
          className="admin-modal-backdrop"
          style={{
            backgroundColor: "rgba(38,27,19,0.72)",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingCustomer(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Customer Profile Details"
            className="admin-modal-card-padded admin-modal-xl"
            style={{
              backgroundColor: "#FAF7F2",
              border: "1px solid #CFBEAD",
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 25px 60px rgba(38,27,19,0.35)",
              overflow: "hidden",
            }}
          >
            {/* Drawer Header */}
            <div
              style={{
                padding: "clamp(14px, 3vw, 20px) clamp(14px, 3vw, 24px)",
                borderBottom: "1px solid #E8DFD5",
                backgroundColor: "#F4EEE7",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px 16px",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                <div
                  style={{
                    width: "48px",
                    height: "48px",
                    borderRadius: "50%",
                    backgroundColor: "#261B13",
                    color: "#FAF7F2",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 700,
                    fontSize: "18px",
                    fontFamily: "serif",
                  }}
                >
                  {viewingCustomer.full_name?.charAt(0).toUpperCase() || "P"}
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <h2 style={{ fontSize: "19px", fontWeight: 700, color: "#261B13", fontFamily: "serif", margin: 0 }}>
                      {viewingCustomer.full_name}
                    </h2>
                    {viewingCustomer.rfm_segment && (
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: "12px",
                          backgroundColor:
                            viewingCustomer.rfm_segment === "VIP Atelier"
                              ? "#FDF6B2"
                              : viewingCustomer.rfm_segment === "Repeat Patron"
                              ? "#E1EFFE"
                              : viewingCustomer.rfm_segment === "Active Patron"
                              ? "#DEF7EC"
                              : viewingCustomer.rfm_segment === "Guest Buyer"
                              ? "#FEF08A"
                              : "#F3F4F6",
                          color:
                            viewingCustomer.rfm_segment === "VIP Atelier"
                              ? "#723B13"
                              : viewingCustomer.rfm_segment === "Repeat Patron"
                              ? "#1E429F"
                              : viewingCustomer.rfm_segment === "Active Patron"
                              ? "#03543F"
                              : viewingCustomer.rfm_segment === "Guest Buyer"
                              ? "#854D0E"
                              : "#374151",
                          border: "1px solid rgba(0,0,0,0.06)",
                        }}
                      >
                        {({ "VIP Atelier": "VIP", "Repeat Patron": "Repeat Buyer", "Active Patron": "Regular Buyer", "Guest Buyer": "Guest", "Prospective Lead": "Lead" } as Record<string, string>)[viewingCustomer.rfm_segment] || viewingCustomer.rfm_segment}
                      </span>
                    )}
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        padding: "2px 8px",
                        borderRadius: "12px",
                        backgroundColor: viewingCustomer.status === "Suspended" ? "#FDE8E8" : "#EDFDF2",
                        color: viewingCustomer.status === "Suspended" ? "#9B1C1C" : "#0E7044",
                      }}
                    >
                      {viewingCustomer.status || "Active"}
                    </span>
                    {viewingCustomer.is_guest && (
                      <span
                        style={{
                          fontSize: "10px",
                          fontWeight: 700,
                          padding: "2px 6px",
                          borderRadius: "6px",
                          backgroundColor: "#FEF3C7",
                          color: "#92400E",
                          border: "1px solid #FCD34D",
                        }}
                      >
                        Guest Checkout Account
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: "12px", color: "#866951", marginTop: "3px" }}>
                    {viewingCustomer.email || "No email"} • {viewingCustomer.phone_number || "No phone"} • Registered{" "}
                    {new Date(viewingCustomer.created_at).toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric" })}
                  </div>
                </div>
              </div>

              {/* Action buttons in header */}
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                {viewingCustomer.is_guest && (
                  <button
                    onClick={handleConvertGuestToPatron}
                    disabled={isConvertingGuest}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      backgroundColor: "#866951",
                      color: "#FAF7F2",
                      border: "none",
                      fontSize: "12px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {isConvertingGuest ? "Converting..." : "✓ Upgrade to Full Account"}
                  </button>
                )}
                <button
                  onClick={() => {
                    openEditCustomerModal(viewingCustomer);
                    setViewingCustomer(null);
                  }}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    color: "#261B13",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Edit Profile
                </button>
                <button
                  onClick={() => setViewingCustomer(null)}
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    color: "#866951",
                    fontSize: "16px",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Quick KPI Strip */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(125px, 100%), 1fr))",
                gap: "10px",
                padding: "clamp(12px, 2.5vw, 16px) clamp(14px, 3vw, 24px)",
                backgroundColor: "#FCFAF7",
                borderBottom: "1px solid #E8DFD5",
              }}
            >
              <div style={{ padding: "10px 14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DFD5" }}>
                <div style={{ fontSize: "11px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.5px" }}>Total Spent</div>
                <div style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  ₹{(viewingCustomer.total_spend || 0).toLocaleString("en-IN")}
                </div>
              </div>

              <div style={{ padding: "10px 14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DFD5" }}>
                <div style={{ fontSize: "11px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.5px" }}>Total Orders</div>
                <div style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  {viewingCustomer.order_count || viewingCustomer.orders?.length || 0}
                </div>
              </div>

              <div style={{ padding: "10px 14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DFD5" }}>
                <div style={{ fontSize: "11px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.5px" }}>Average Order</div>
                <div style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginTop: "2px" }}>
                  ₹{viewingCustomer.order_count ? Math.round((viewingCustomer.total_spend || 0) / viewingCustomer.order_count).toLocaleString("en-IN") : "0"}
                </div>
              </div>

              <div style={{ padding: "10px 14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DFD5" }}>
                <div style={{ fontSize: "11px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.5px" }}>Reward Points</div>
                <div style={{ fontSize: "18px", fontWeight: 700, color: "#866951", marginTop: "2px" }}>
                  {(viewingCustomer.reward_points ?? 0).toLocaleString()} pts
                </div>
              </div>

              <div style={{ padding: "10px 14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DFD5" }}>
                <div style={{ fontSize: "11px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.5px" }}>Primary City</div>
                <div style={{ fontSize: "14px", fontWeight: 600, color: "#261B13", marginTop: "4px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {viewingCustomer.primary_city || "Not recorded"}
                </div>
              </div>
            </div>

            {/* Subtabs Bar */}
            <div
              className="admin-tabs-scroll"
              style={{
                gap: "8px",
                padding: "10px clamp(14px, 3vw, 24px) 0",
                borderBottom: "1px solid #E8DFD5",
                backgroundColor: "#FAF7F2",
              }}
            >
              {[
                { key: "orders", label: `Orders (${viewingCustomer.orders?.length || 0})`, icon: "🛍️" },
                { key: "addresses", label: `Addresses (${viewingCustomer.addresses?.length || 0})`, icon: "📍" },
                { key: "inquiries", label: `Messages (${viewingCustomer.inquiries?.length || 0})`, icon: "💬" },
                { key: "notes", label: "Staff Notes", icon: "📝" },
              ].map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setCustomerDetailSubTab(tab.key as "orders" | "addresses" | "inquiries" | "notes")}
                  style={{
                    padding: "10px 16px",
                    border: "none",
                    borderBottom: customerDetailSubTab === tab.key ? "2px solid #261B13" : "2px solid transparent",
                    backgroundColor: "transparent",
                    color: customerDetailSubTab === tab.key ? "#261B13" : "#866951",
                    fontWeight: customerDetailSubTab === tab.key ? 700 : 500,
                    fontSize: "13px",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <span>{tab.icon}</span>
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Scrollable Subtab Content Area */}
            <div style={{ padding: "clamp(14px, 3vw, 20px) clamp(14px, 3vw, 24px)", overflowY: "auto", flex: 1, minHeight: "200px" }}>
              {/* SUBTAB 1: ORDERS */}
              {customerDetailSubTab === "orders" && (
                <div>
                  {!viewingCustomer.orders || viewingCustomer.orders.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "40px 20px", color: "#866951" }}>
                      <p style={{ fontSize: "14px", margin: 0 }}>No purchase transactions on record for this customer.</p>
                      <p style={{ fontSize: "12px", color: "#A89481", marginTop: "4px" }}>Orders placed with this email or phone number will automatically appear here.</p>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                      {viewingCustomer.orders.map((order) => (
                        <div
                          key={order.id}
                          style={{
                            border: "1px solid #E8DFD5",
                            borderRadius: "12px",
                            backgroundColor: "#FCFAF7",
                            padding: "16px",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              borderBottom: "1px solid #F0E8DF",
                              paddingBottom: "10px",
                              marginBottom: "10px",
                              flexWrap: "wrap",
                              gap: "8px",
                            }}
                          >
                            <div>
                              <span style={{ fontWeight: 700, fontSize: "14px", color: "#261B13" }}>
                                Order #{order.order_number}
                              </span>
                              <span style={{ fontSize: "12px", color: "#866951", marginLeft: "10px" }}>
                                {new Date(order.created_at).toLocaleDateString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                              <span
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  padding: "3px 8px",
                                  borderRadius: "6px",
                                  backgroundColor:
                                    order.order_status === "DELIVERED"
                                      ? "#DEF7EC"
                                      : order.order_status === "CANCELLED"
                                      ? "#FDE8E8"
                                      : "#E1EFFE",
                                  color:
                                    order.order_status === "DELIVERED"
                                      ? "#03543F"
                                      : order.order_status === "CANCELLED"
                                      ? "#9B1C1C"
                                      : "#1E429F",
                                }}
                              >
                                {order.order_status}
                              </span>
                              <span style={{ fontWeight: 700, fontSize: "15px", color: "#261B13" }}>
                                ₹{Number(order.total_amount).toLocaleString("en-IN")}
                              </span>
                            </div>
                          </div>

                          {/* Order Items */}
                          {order.order_items && order.order_items.length > 0 ? (
                            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                              {order.order_items.map((item, idx) => (
                                <div
                                  key={idx}
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    flexWrap: "wrap",
                                    gap: "6px",
                                    fontSize: "13px",
                                    padding: "4px 0",
                                    color: "#543E2E",
                                  }}
                                >
                                  <div>
                                    <span style={{ fontWeight: 600, color: "#261B13" }}>{item.product_name}</span>
                                    {(item.color || item.size) && (
                                      <span style={{ fontSize: "11px", color: "#866951", marginLeft: "6px" }}>
                                        ({[item.color, item.size].filter(Boolean).join(", ")})
                                      </span>
                                    )}
                                    <span style={{ fontSize: "11px", color: "#866951", marginLeft: "6px" }}>
                                      × {item.quantity}
                                    </span>
                                  </div>
                                  <div style={{ fontWeight: 600, color: "#261B13" }}>
                                    ₹{Number(item.total_price).toLocaleString("en-IN")}
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div style={{ fontSize: "12px", color: "#866951" }}>Item details saved with order.</div>
                          )}

                          {/* Shipping address summary */}
                          {order.shipping_address_snapshot && (
                            <div style={{ marginTop: "10px", paddingTop: "8px", borderTop: "1px dashed #E8DFD5", fontSize: "11px", color: "#866951" }}>
                              Delivered to: {order.shipping_address_snapshot.recipient_name} • {order.shipping_address_snapshot.city}, {order.shipping_address_snapshot.state} • Ph: {order.shipping_address_snapshot.phone}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SUBTAB 2: ADDRESSES */}
              {customerDetailSubTab === "addresses" && (
                <div>
                  {!viewingCustomer.addresses || viewingCustomer.addresses.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "40px 20px", color: "#866951" }}>
                      <p style={{ fontSize: "14px", margin: 0 }}>No saved delivery addresses found.</p>
                      <p style={{ fontSize: "12px", color: "#A89481", marginTop: "4px" }}>Addresses saved during checkout or profile updates will be listed here.</p>
                    </div>
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", gap: "14px" }}>
                      {viewingCustomer.addresses.map((addr) => (
                        <div
                          key={addr.id}
                          style={{
                            border: "1px solid #E8DFD5",
                            borderRadius: "12px",
                            backgroundColor: "#FCFAF7",
                            padding: "16px",
                            position: "relative",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px" }}>
                            <div style={{ fontWeight: 700, fontSize: "14px", color: "#261B13" }}>
                              {addr.recipient_name}
                            </div>
                            {addr.is_default && (
                              <span
                                style={{
                                  fontSize: "10px",
                                  fontWeight: 700,
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  backgroundColor: "#261B13",
                                  color: "#FAF7F2",
                                }}
                              >
                                Default
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "13px", color: "#543E2E", lineHeight: "1.5" }}>
                            <div>{addr.address_line1}</div>
                            <div>{addr.city}, {addr.state} - {addr.postal_code}</div>
                            <div style={{ marginTop: "6px", fontSize: "12px", color: "#866951" }}>
                              📞 {addr.phone_number}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SUBTAB 3: INQUIRIES */}
              {customerDetailSubTab === "inquiries" && (
                <div>
                  {!viewingCustomer.inquiries || viewingCustomer.inquiries.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "40px 20px", color: "#866951" }}>
                      <p style={{ fontSize: "14px", margin: 0 }}>No customer inquiries on record.</p>
                      <p style={{ fontSize: "12px", color: "#A89481", marginTop: "4px" }}>Support requests submitted via the contact form appear here.</p>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                      {viewingCustomer.inquiries.map((inq) => (
                        <div
                          key={inq.id}
                          style={{
                            border: "1px solid #E8DFD5",
                            borderRadius: "12px",
                            backgroundColor: "#FCFAF7",
                            padding: "16px",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px 10px", marginBottom: "6px" }}>
                            <span style={{ fontWeight: 700, fontSize: "14px", color: "#261B13" }}>
                              {inq.subject}
                            </span>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                              <span
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  padding: "2px 8px",
                                  borderRadius: "6px",
                                  backgroundColor:
                                    inq.status === "Resolved"
                                      ? "#DEF7EC"
                                      : inq.status === "In Progress"
                                      ? "#FEF08A"
                                      : "#F3F4F6",
                                  color:
                                    inq.status === "Resolved"
                                      ? "#03543F"
                                      : inq.status === "In Progress"
                                      ? "#854D0E"
                                      : "#374151",
                                }}
                              >
                                {inq.status}
                              </span>
                              <span style={{ fontSize: "12px", color: "#866951" }}>
                                {new Date(inq.created_at).toLocaleDateString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                })}
                              </span>
                            </div>
                          </div>
                          <p style={{ fontSize: "13px", color: "#543E2E", margin: 0, lineHeight: "1.5" }}>
                            {inq.message}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SUBTAB 4: CONCIERGE NOTES */}
              {customerDetailSubTab === "notes" && (
                <div>
                  <div
                    style={{
                      backgroundColor: "#FFFBEB",
                      border: "1px solid #FDE68A",
                      borderRadius: "8px",
                      padding: "12px 16px",
                      marginBottom: "16px",
                      fontSize: "12px",
                      color: "#92400E",
                      lineHeight: "1.5",
                    }}
                  >
                    💡 <strong>Private Staff Notes:</strong> Only visible to admins. Save sizing notes, preferences, or special requests here.
                  </div>

                  <textarea
                    rows={8}
                    value={crmNoteDraft}
                    onChange={(e) => setCrmNoteDraft(e.target.value)}
                    placeholder="Write private notes about this customer's sizes, preferences, or order history..."
                    style={{
                      width: "100%",
                      padding: "14px",
                      borderRadius: "10px",
                      border: "1px solid #CFBEAD",
                      backgroundColor: "#FFFFFF",
                      fontSize: "14px",
                      color: "#261B13",
                      fontFamily: "inherit",
                      lineHeight: "1.6",
                      resize: "vertical",
                      boxSizing: "border-box",
                    }}
                  />

                  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "14px" }}>
                    <button
                      onClick={handleSaveCrmNote}
                      disabled={isSavingCrmNote}
                      style={{
                        padding: "10px 22px",
                        borderRadius: "8px",
                        backgroundColor: "#261B13",
                        color: "#FAF7F2",
                        fontSize: "13px",
                        fontWeight: 600,
                        border: "none",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      {isSavingCrmNote ? "Saving Notes..." : "💾 Save Note"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                padding: "14px 24px",
                borderTop: "1px solid #E8DFD5",
                backgroundColor: "#F4EEE7",
                display: "flex",
                justifyContent: "flex-end",
              }}
            >
              <button
                onClick={() => setViewingCustomer(null)}
                style={{
                  padding: "8px 18px",
                  borderRadius: "8px",
                  backgroundColor: "#261B13",
                  color: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 6: DELETE CUSTOMER CONFIRMATION                                 */}
      {/* ===================================================================== */}
      {deletingCustomer && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeletingCustomer(null);
          }}
        >
          <div
            className="admin-modal-card admin-modal-sm"
            style={{
              textAlign: "center",
            }}
          >
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "50%",
                backgroundColor: "#FEE2E2",
                color: "#DC2626",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
              }}
            >
              <TrashIcon size={22} color="#DC2626" />
            </div>

            <h3 style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginBottom: "8px" }}>
              Delete Customer Account?
            </h3>
            <p style={{ fontSize: "13px", color: "#866951", lineHeight: "1.5", marginBottom: "24px" }}>
              Are you sure you want to delete the profile for <strong>{deletingCustomer.full_name}</strong>?
            </p>

            <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "10px" }}>
              <button
                type="button"
                onClick={() => setDeletingCustomer(null)}
                style={{
                  padding: "10px 18px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#866951",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleDeleteCustomer}
                style={{
                  padding: "10px 20px",
                  borderRadius: "8px",
                  backgroundColor: "#DC2626",
                  color: "#FFFFFF",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                {isSubmitting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 7: VIEW INQUIRY DETAILS                                         */}
      {/* ===================================================================== */}
      {viewingInquiry && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingInquiry(null);
          }}
        >
          <div className="admin-modal-card admin-modal-lg">
            <div className="admin-modal-header" style={{ marginBottom: "16px" }}>
              <div>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "3px 8px",
                    borderRadius: "12px",
                    backgroundColor: viewingInquiry.status === "Unread" ? "#FFF8ED" : "#EBF8F2",
                    color: viewingInquiry.status === "Unread" ? "#B78103" : "#0F7A50",
                  }}
                >
                  {viewingInquiry.status}
                </span>
                <h3 style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginTop: "8px" }}>
                  {viewingInquiry.subject}
                </h3>
              </div>
              <button onClick={() => setViewingInquiry(null)} style={{ padding: "6px", color: "#866951" }}>
                <CloseIcon size={18} />
              </button>
            </div>

            <div
              style={{
                padding: "14px",
                borderRadius: "10px",
                backgroundColor: "#FAF7F2",
                border: "1px solid #E8DED3",
                marginBottom: "16px",
                fontSize: "13px",
              }}
            >
              <div style={{ fontWeight: 600, color: "#261B13" }}>From: {viewingInquiry.full_name}</div>
              <div style={{ color: "#866951" }}>Email: {viewingInquiry.email}</div>
              {viewingInquiry.phone_number && <div style={{ color: "#866951" }}>Phone: {viewingInquiry.phone_number}</div>}
              <div style={{ color: "#866951", fontSize: "11px", marginTop: "4px" }}>
                Received: {new Date(viewingInquiry.created_at).toLocaleString()}
              </div>
            </div>

            <div style={{ marginBottom: "20px" }}>
              <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", marginBottom: "6px" }}>
                Message Content
              </label>
              <div
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  backgroundColor: "#FCFAF7",
                  border: "1px solid #CFBEAD",
                  fontSize: "13.5px",
                  color: "#261B13",
                  lineHeight: "1.6",
                  whiteSpace: "pre-wrap",
                }}
              >
                {viewingInquiry.message}
              </div>
            </div>

            <div className="admin-modal-actions-between">
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                <button
                  type="button"
                  onClick={() => handleUpdateInquiryStatus(viewingInquiry.id, "Resolved")}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    backgroundColor: "#0F7A50",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  Mark as Resolved
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateInquiryStatus(viewingInquiry.id, "In Progress")}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    color: "#261B13",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  Mark In Progress
                </button>
                <button
                  type="button"
                  disabled={sendingAckId === viewingInquiry.id}
                  onClick={() => handleSendInquiryAcknowledgement(viewingInquiry)}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid #C5A265",
                    backgroundColor: "#FBF7EF",
                    color: "#846124",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: sendingAckId === viewingInquiry.id ? "not-allowed" : "pointer",
                    opacity: sendingAckId === viewingInquiry.id ? 0.7 : 1,
                  }}
                >
                  {sendingAckId === viewingInquiry.id ? "Sending..." : "✉️ Send Reply Email (support@avsaraa.in)"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setViewingInquiry(null)}
                style={{
                  padding: "8px 16px",
                  borderRadius: "8px",
                  backgroundColor: "#261B13",
                  color: "#F7F2EE",
                  fontSize: "12px",
                  fontWeight: 600,
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 8: DELETE INQUIRY CONFIRMATION                                  */}
      {/* ===================================================================== */}
      {deletingInquiry && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeletingInquiry(null);
          }}
        >
          <div
            className="admin-modal-card admin-modal-sm"
            style={{
              textAlign: "center",
            }}
          >
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "50%",
                backgroundColor: "#FEE2E2",
                color: "#DC2626",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
              }}
            >
              <TrashIcon size={22} color="#DC2626" />
            </div>

            <h3 style={{ fontSize: "18px", fontWeight: 700, color: "#261B13", marginBottom: "8px" }}>
              Delete Inquiry?
            </h3>
            <p style={{ fontSize: "13px", color: "#866951", lineHeight: "1.5", marginBottom: "24px" }}>
              Delete message from <strong>{deletingInquiry.full_name}</strong> (&ldquo;{deletingInquiry.subject}&rdquo;)?
            </p>

            <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "10px" }}>
              <button
                type="button"
                onClick={() => setDeletingInquiry(null)}
                style={{
                  padding: "10px 18px",
                  borderRadius: "8px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#866951",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteInquiry}
                style={{
                  padding: "10px 20px",
                  borderRadius: "8px",
                  backgroundColor: "#DC2626",
                  color: "#FFFFFF",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                Delete Inquiry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 9: PATRON MEDIA PREVIEW (PHOTO ENLARGED)                        */}
      {/* ===================================================================== */}
      {previewMediaModal && (
        <div
          className="admin-modal-backdrop"
          style={{
            zIndex: 9999,
            backgroundColor: "rgba(18, 12, 8, 0.85)",
            backdropFilter: "blur(10px)",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewMediaModal(null);
          }}
        >
          <div
            className="admin-modal-card-padded admin-modal-lg"
            style={{
              backgroundColor: "#1C140E",
              border: "1px solid #C5A059",
              overflow: "hidden",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.5)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "16px 20px",
                borderBottom: "1px solid rgba(197, 160, 89, 0.2)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <CameraIcon size={18} color="#C5A059" />
                <span
                  style={{
                    fontSize: "14px",
                    fontWeight: 600,
                    color: "#F7F2EE",
                    fontFamily: "var(--font-playfair), serif",
                  }}
                >
                  {previewMediaModal.title || "Customer Photo"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewMediaModal(null)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#CFBEAD",
                  cursor: "pointer",
                  padding: "4px",
                }}
              >
                <CloseIcon size={20} />
              </button>
            </div>

            <div
              style={{
                padding: "16px",
                display: "flex",
                justifyContent: "center",
                backgroundColor: "#0F0A07",
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  height: "clamp(240px, 58dvh, 500px)",
                }}
              >
                <Image
                  src={previewMediaModal.url}
                  alt={previewMediaModal.title || "Customer Photo"}
                  fill
                  style={{ objectFit: "contain" }}
                />
              </div>
            </div>

            <div
              style={{
                padding: "12px 20px",
                display: "flex",
                justifyContent: "flex-end",
                backgroundColor: "#1C140E",
                borderTop: "1px solid rgba(197, 160, 89, 0.2)",
              }}
            >
              <button
                type="button"
                onClick={() => setPreviewMediaModal(null)}
                style={{
                  padding: "8px 18px",
                  borderRadius: "8px",
                  backgroundColor: "#C5A059",
                  color: "#1C140E",
                  fontSize: "13px",
                  fontWeight: 700,
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
      {showSessionExpiredModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(28, 20, 14, 0.72)",
            backdropFilter: "blur(4px)",
            zIndex: 1300,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "400px",
              backgroundColor: "#FFFFFF",
              borderRadius: "16px",
              border: "1px solid #E8DED3",
              padding: "24px",
              boxShadow: "0 20px 48px rgba(38,27,19,0.22)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <ShieldCheckIcon size={20} color="#866951" />
                <h3 style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "#261B13" }}>
                  Admin Session Expired
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSessionExpiredModal(false)}
                aria-label="Close"
                style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", color: "#866951" }}
              >
                <CloseIcon size={18} />
              </button>
            </div>
            <p style={{ fontSize: "12.5px", color: "#6B5240", lineHeight: 1.5, margin: "0 0 14px" }}>
              Your admin session timed out. Re-enter your admin password to continue without losing your form changes.
            </p>
            {sessionReauthError && (
              <div
                style={{
                  backgroundColor: "#FEE2E2",
                  border: "1px solid #FCA5A5",
                  color: "#B91C1C",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  fontSize: "12px",
                  marginBottom: "12px",
                }}
              >
                {sessionReauthError}
              </div>
            )}
            <form onSubmit={handleAdminReauth} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={{ position: "relative" }}>
                <input
                  type={showSessionReauthPassword ? "text" : "password"}
                  required
                  autoFocus
                  value={sessionReauthPassword}
                  onChange={(e) => setSessionReauthPassword(e.target.value)}
                  placeholder="Enter admin password"
                  style={{
                    width: "100%",
                    padding: "10px 40px 10px 12px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FCFAF7",
                    fontSize: "13.5px",
                    color: "#261B13",
                    boxSizing: "border-box",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowSessionReauthPassword((prev) => !prev)}
                  style={{
                    position: "absolute",
                    right: "8px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "#866951",
                    padding: "4px",
                    display: "flex",
                    alignItems: "center",
                  }}
                  title={showSessionReauthPassword ? "Hide password" : "Show password"}
                >
                  <EyeIcon size={16} color="#866951" />
                </button>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => setShowSessionExpiredModal(false)}
                  style={{
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    color: "#261B13",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReauthing}
                  style={{
                    padding: "9px 16px",
                    borderRadius: "8px",
                    border: "none",
                    backgroundColor: isReauthing ? "#866951" : "#261B13",
                    color: "#FAF7F2",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    cursor: isReauthing ? "not-allowed" : "pointer",
                  }}
                >
                  {isReauthing ? "Verifying..." : "Renew Session"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showWaitlistModal && (
        <AdminWaitlistModal
          isOpen={showWaitlistModal}
          loading={waitlistLoading}
          summary={waitlistSummary}
          rows={waitlistRows}
          notifyingWaitlistId={notifyingWaitlistId}
          onClose={() => setShowWaitlistModal(false)}
          onNotify={handleNotifyWaitlist}
        />
      )}

      {showCommandPalette && (
        <AdminCommandPalette
          isOpen={showCommandPalette}
          query={commandQuery}
          onQueryChange={setCommandQuery}
          onClose={() => setShowCommandPalette(false)}
          products={products}
          orders={adminOrders}
          customers={customerProfiles}
          onSelectTab={setActiveTab}
          onSelectProduct={openEditProductModal}
          onSetSearchQuery={setSearchQuery}
          onAddProduct={() => {
            setActiveTab("products");
            openAddProductModal();
          }}
          onRefreshData={handleRefreshData}
        />
      )}

      {showReviewModal && (
        <ReviewAdminModal
          key={editingReview?.id || "new-review"}
          isOpen={showReviewModal}
          editingReview={editingReview}
          products={products}
          getAuthHeaders={getAuthHeaders}
          getUploadAuthHeaders={getUploadAuthHeaders}
          onClose={() => {
            setShowReviewModal(false);
            setEditingReview(null);
          }}
          onSaved={(savedReview, isEdit) => {
            setReviews((prev) =>
              isEdit
                ? prev.map((r) => (r.id === savedReview.id ? savedReview : r))
                : [savedReview, ...prev]
            );
          }}
          onAuthExpired={handleSessionExpired}
          showToast={showToast}
        />
      )}
    </div>
  );
}
