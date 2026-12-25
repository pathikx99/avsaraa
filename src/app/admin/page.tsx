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
import InquiriesAdminTab from "@/components/admin/InquiriesAdminTab";
import ReviewsAdminTab from "@/components/admin/ReviewsAdminTab";
import SuperAdminProfileTab from "@/components/admin/SuperAdminProfileTab";
import EditSuperAdminModal from "@/components/admin/EditSuperAdminModal";
import CatalogFeedsModal from "@/components/admin/CatalogFeedsModal";
import BulkImportModal from "@/components/admin/BulkImportModal";
import ViewProductModal from "@/components/admin/ViewProductModal";
import DeleteProductModal from "@/components/admin/DeleteProductModal";
import CustomerFormModal from "@/components/admin/CustomerFormModal";
import Customer360Modal from "@/components/admin/Customer360Modal";
import DeleteCustomerModal from "@/components/admin/DeleteCustomerModal";
import ViewInquiryModal from "@/components/admin/ViewInquiryModal";
import DeleteInquiryModal from "@/components/admin/DeleteInquiryModal";
import MediaPreviewModal from "@/components/admin/MediaPreviewModal";
import SessionExpiredModal from "@/components/admin/SessionExpiredModal";
import ProductFormModal from "@/components/admin/ProductFormModal";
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
          <InquiriesAdminTab
            inquiries={inquiries}
            filteredInquiries={filteredInquiries}
            subscribers={subscribers}
            onUpdateStatus={handleUpdateInquiryStatus}
            onViewInquiry={setViewingInquiry}
            onDeleteInquiry={setDeletingInquiry}
            onDeleteSubscriber={handleDeleteSubscriber}
          />
        )}

        {/* ================================================================= */}
        {/* VIEW 2: PATRON REVIEWS & MEDIA MANAGEMENT (PHOTOS)                */}
        {/* ================================================================= */}
        {activeTab === "reviews" && (
          <ReviewsAdminTab
            reviews={reviews}
            filteredReviews={filteredReviews}
            reviewFilter={reviewFilter}
            setReviewFilter={setReviewFilter}
            isDeletingReviewId={isDeletingReviewId}
            onNewReview={() => {
              setEditingReview(null);
              setShowReviewModal(true);
            }}
            onEditReview={(r) => {
              setEditingReview(r);
              setShowReviewModal(true);
            }}
            onToggleStatus={handleToggleReviewStatus}
            onDeleteReview={handleDeleteReview}
            onPreviewMedia={setPreviewMediaModal}
          />
        )}

        {/* ================================================================= */}
        {/* VIEW 4: SUPER ADMIN MASTER PROFILE & SECURITY                     */}
        {/* ================================================================= */}
        {activeTab === "super_admin" && (
          <SuperAdminProfileTab
            superAdmin={superAdmin}
            sessionUser={sessionUser}
            onEdit={openEditSuperAdminModal}
          />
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
        <EditSuperAdminModal
          form={superAdminForm}
          setForm={setSuperAdminForm}
          isSubmitting={isSubmitting}
          onSubmit={handleUpdateSuperAdmin}
          onClose={() => setShowEditSuperAdminModal(false)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: ADD / EDIT PRODUCT (4-STEP TABBED WORKFLOW)                  */}
      {/* ===================================================================== */}
      {(showAddProductModal || editingProduct) && (
        <ProductFormModal
          showAddProductModal={showAddProductModal}
          editingProduct={editingProduct}
          productForm={productForm}
          setProductForm={setProductForm}
          productModalStep={productModalStep}
          setProductModalStep={setProductModalStep}
          isSubmitting={isSubmitting}
          isUploadingProductPhoto={isUploadingProductPhoto}
          productPhotoUploadNotice={productPhotoUploadNotice}
          isUploadingGallery={isUploadingGallery}
          galleryUploadNotice={galleryUploadNotice}
          showProductUrlInput={showProductUrlInput}
          setShowProductUrlInput={setShowProductUrlInput}
          draggingGallerySource={draggingGallerySource}
          setDraggingGallerySource={setDraggingGallerySource}
          dragOverGalleryTarget={dragOverGalleryTarget}
          setDragOverGalleryTarget={setDragOverGalleryTarget}
          uploadingColorVariantIdx={uploadingColorVariantIdx}
          setUploadingColorVariantIdx={setUploadingColorVariantIdx}
          showDescriptionImport={showDescriptionImport}
          setShowDescriptionImport={setShowDescriptionImport}
          legacyDescriptionDraft={legacyDescriptionDraft}
          setLegacyDescriptionDraft={setLegacyDescriptionDraft}
          nextStyleSequence={nextStyleSequence}
          getUploadAuthHeaders={getUploadAuthHeaders}
          handleSessionExpired={handleSessionExpired}
          showToast={showToast}
          handleCreateProduct={handleCreateProduct}
          handleUpdateProduct={handleUpdateProduct}
          handleUploadProductPhoto={handleUploadProductPhoto}
          handleUploadGalleryPhotos={handleUploadGalleryPhotos}
          handleRemoveGalleryImage={handleRemoveGalleryImage}
          handlePromoteGalleryToMain={handlePromoteGalleryToMain}
          handleDropProductImage={handleDropProductImage}
          onClose={() => {
            setShowAddProductModal(false);
            setEditingProduct(null);
          }}
        />
      )}
      {/* ===================================================================== */}
      {/* MODAL: CATALOG FEEDS & MARKETPLACE EXPORTS                            */}
      {/* ===================================================================== */}
      {showCatalogFeedsModal && (
        <CatalogFeedsModal
          onClose={() => setShowCatalogFeedsModal(false)}
          showToast={showToast}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL: BULK PRODUCT INGESTION (CSV)                                   */}
      {/* ===================================================================== */}
      {showBulkImportModal && (
        <BulkImportModal
          bulkCsvFile={bulkCsvFile}
          bulkParsedProducts={bulkParsedProducts}
          bulkImporting={bulkImporting}
          bulkImportError={bulkImportError}
          onFileSelected={handleCsvFileSelected}
          onExecuteImport={handleExecuteBulkImport}
          onClose={() => setShowBulkImportModal(false)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: VIEW PRODUCT DETAILS                                         */}
      {/* ===================================================================== */}
      {viewingProduct && (
        <ViewProductModal
          product={viewingProduct}
          onClose={() => setViewingProduct(null)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 4: DELETE PRODUCT CONFIRMATION                                  */}
      {/* ===================================================================== */}
      {deletingProduct && (
        <DeleteProductModal
          product={deletingProduct}
          isSubmitting={isSubmitting}
          onConfirm={handleDeleteProduct}
          onClose={() => setDeletingProduct(null)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 5: ADD / EDIT CUSTOMER                                          */}
      {/* ===================================================================== */}
      {(showAddCustomerModal || editingCustomer) && (
        <CustomerFormModal
          editingCustomer={editingCustomer}
          form={customerForm}
          setForm={setCustomerForm}
          isSubmitting={isSubmitting}
          onCreate={handleCreateCustomer}
          onUpdate={handleUpdateCustomer}
          onClose={() => {
            setShowAddCustomerModal(false);
            setEditingCustomer(null);
          }}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 5B: CUSTOMER 360° CRM PROFILE DRAWER / MODAL                   */}
      {/* ===================================================================== */}
      {viewingCustomer && (
        <Customer360Modal
          customer={viewingCustomer}
          subTab={customerDetailSubTab}
          setSubTab={setCustomerDetailSubTab}
          crmNoteDraft={crmNoteDraft}
          setCrmNoteDraft={setCrmNoteDraft}
          isSavingCrmNote={isSavingCrmNote}
          isConvertingGuest={isConvertingGuest}
          onSaveNote={handleSaveCrmNote}
          onConvertGuest={handleConvertGuestToPatron}
          onEditCustomer={openEditCustomerModal}
          onClose={() => setViewingCustomer(null)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 6: DELETE CUSTOMER CONFIRMATION                                 */}
      {/* ===================================================================== */}
      {deletingCustomer && (
        <DeleteCustomerModal
          customer={deletingCustomer}
          isSubmitting={isSubmitting}
          onConfirm={handleDeleteCustomer}
          onClose={() => setDeletingCustomer(null)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 7: VIEW INQUIRY DETAILS                                         */}
      {/* ===================================================================== */}
      {viewingInquiry && (
        <ViewInquiryModal
          inquiry={viewingInquiry}
          sendingAckId={sendingAckId}
          onUpdateStatus={handleUpdateInquiryStatus}
          onSendAck={handleSendInquiryAcknowledgement}
          onClose={() => setViewingInquiry(null)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 8: DELETE INQUIRY CONFIRMATION                                  */}
      {/* ===================================================================== */}
      {deletingInquiry && (
        <DeleteInquiryModal
          inquiry={deletingInquiry}
          onConfirm={handleDeleteInquiry}
          onClose={() => setDeletingInquiry(null)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 9: PATRON MEDIA PREVIEW (PHOTO ENLARGED)                        */}
      {/* ===================================================================== */}
      {previewMediaModal && (
        <MediaPreviewModal
          media={previewMediaModal}
          onClose={() => setPreviewMediaModal(null)}
        />
      )}
      {showSessionExpiredModal && (
        <SessionExpiredModal
          password={sessionReauthPassword}
          setPassword={setSessionReauthPassword}
          showPassword={showSessionReauthPassword}
          setShowPassword={setShowSessionReauthPassword}
          error={sessionReauthError}
          isReauthing={isReauthing}
          onSubmit={handleAdminReauth}
          onClose={() => setShowSessionExpiredModal(false)}
        />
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
