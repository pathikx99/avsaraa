"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Coupon } from "@/types/order";
import { formatINR } from "@/lib/productUtils";
import {
  TagIcon,
  SparkleStarIcon,
  CheckIcon,
  CloseIcon,
  SearchIcon,
  SpinnerIcon,
  TrashIcon,
  EditIcon,
} from "@/components/Icons";

interface CouponsAdminTabProps {
  showToast: (text: string, type: "success" | "error" | "info") => void;
  getAuthHeaders: () => Promise<Record<string, string>>;
}

export default function CouponsAdminTab({
  showToast,
  getAuthHeaders,
}: CouponsAdminTabProps) {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");

  // Create / Edit Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newDiscountType, setNewDiscountType] = useState<"percentage" | "fixed" | "free_shipping">("percentage");
  const [newDiscountValue, setNewDiscountValue] = useState("");
  const [newMinOrderAmount, setNewMinOrderAmount] = useState("");
  const [newMaxDiscountAmount, setNewMaxDiscountAmount] = useState("");
  const [newUsageLimit, setNewUsageLimit] = useState("");
  const [newPerUserLimit, setNewPerUserLimit] = useState("1");
  const [newValidUntil, setNewValidUntil] = useState("");
  const [newIsActive, setNewIsActive] = useState(true);

  // Toggle & Delete processing states
  const [actionInProgressId, setActionInProgressId] = useState<string | null>(null);

  // Gift Cards & Store Credit State
  interface GiftCardRow {
    id: string;
    code: string;
    initial_balance: number;
    balance: number;
    recipient_email?: string | null;
    recipient_name?: string | null;
    notes?: string | null;
    is_active: boolean;
    expires_at?: string | null;
    created_at?: string;
  }
  const [giftCards, setGiftCards] = useState<GiftCardRow[]>([]);
  const [giftCardsLoading, setGiftCardsLoading] = useState(false);
  const [giftCardCodeInput, setGiftCardCodeInput] = useState("");
  const [giftCardBalanceInput, setGiftCardBalanceInput] = useState("1000");
  const [giftCardEmailInput, setGiftCardEmailInput] = useState("");
  const [giftCardNameInput, setGiftCardNameInput] = useState("");
  const [creatingGiftCard, setCreatingGiftCard] = useState(false);
  const [giftCardBusyId, setGiftCardBusyId] = useState<string | null>(null);

  const getAuthHeadersRef = useRef(getAuthHeaders);
  const showToastRef = useRef(showToast);
  useEffect(() => {
    getAuthHeadersRef.current = getAuthHeaders;
    showToastRef.current = showToast;
  }, [getAuthHeaders, showToast]);

  const fetchCoupons = useCallback(async () => {
    try {
      setLoading(true);
      const headers = await getAuthHeadersRef.current();
      const res = await fetch("/api/admin/coupons", { headers });
      const data = await res.json();

      if (data.success && Array.isArray(data.coupons)) {
        setCoupons(data.coupons);
      } else {
        showToastRef.current(data.error || "Failed to load coupons.", "error");
      }
    } catch (err) {
      console.error("Error fetching coupons:", err);
      showToastRef.current("Network error while loading promo coupons.", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadInitial() {
      try {
        const headers = await getAuthHeadersRef.current();
        const [res, gcRes] = await Promise.all([
          fetch("/api/admin/coupons", { headers, signal: controller.signal }),
          fetch("/api/admin/gift-cards", { headers, signal: controller.signal }).catch(() => null),
        ]);
        const data = await res.json();
        if (!active) return;

        if (data.success && Array.isArray(data.coupons)) {
          setCoupons(data.coupons);
        } else {
          showToastRef.current(data.error || "Failed to load coupons.", "error");
        }

        if (gcRes) {
          setGiftCardsLoading(true);
          try {
            const gcJson = await gcRes.json();
            if (active && gcRes.ok && gcJson.success && Array.isArray(gcJson.giftCards)) {
              setGiftCards(gcJson.giftCards);
            }
          } catch {
            // non-blocking
          } finally {
            if (active) setGiftCardsLoading(false);
          }
        }
      } catch (err) {
        if (!active || (err instanceof Error && err.name === "AbortError")) return;
        console.error("Error fetching coupons:", err);
        showToastRef.current("Network error while loading promo coupons.", "error");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // KPIs
  const activeCouponsCount = useMemo(
    () => coupons.filter((c) => c.is_active).length,
    [coupons]
  );
  const totalRedemptions = useMemo(
    () => coupons.reduce((acc, c) => acc + (c.used_count || 0), 0),
    [coupons]
  );
  const percentageCount = useMemo(
    () => coupons.filter((c) => c.discount_type === "percentage").length,
    [coupons]
  );

  // Filtered List
  const filteredCoupons = useMemo(() => {
    return coupons.filter((coupon) => {
      const matchesSearch =
        coupon.code.toLowerCase().includes(searchQuery.toLowerCase().trim());
      const matchesActive =
        activeFilter === "ALL"
          ? true
          : activeFilter === "ACTIVE"
          ? coupon.is_active
          : !coupon.is_active;
      return matchesSearch && matchesActive;
    });
  }, [coupons, searchQuery, activeFilter]);

  const openCreateModal = () => {
    setEditingCoupon(null);
    setNewCode("");
    setNewDiscountType("percentage");
    setNewDiscountValue("");
    setNewMinOrderAmount("");
    setNewMaxDiscountAmount("");
    setNewUsageLimit("");
    setNewPerUserLimit("1");
    setNewValidUntil("");
    setNewIsActive(true);
    setIsCreateModalOpen(true);
  };

  const openEditModal = (coupon: Coupon) => {
    setEditingCoupon(coupon);
    setNewCode(coupon.code || "");
    setNewDiscountType(coupon.discount_type || "percentage");
    setNewDiscountValue(coupon.discount_type === "free_shipping" ? "" : String(coupon.discount_value || ""));
    setNewMinOrderAmount(coupon.min_order_amount ? String(coupon.min_order_amount) : "");
    setNewMaxDiscountAmount(coupon.max_discount_amount ? String(coupon.max_discount_amount) : "");
    setNewUsageLimit(coupon.usage_limit ? String(coupon.usage_limit) : "");
    setNewPerUserLimit(coupon.per_user_limit ? String(coupon.per_user_limit) : "1");
    setNewValidUntil(coupon.valid_until ? new Date(coupon.valid_until).toISOString().slice(0, 10) : "");
    setNewIsActive(Boolean(coupon.is_active));
    setIsCreateModalOpen(true);
  };

  // Create or Update Coupon Submit Handler
  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim()) {
      showToast("Please enter a promo code.", "error");
      return;
    }
    const isFreeShipping = newDiscountType === "free_shipping";
    const val = isFreeShipping ? 0 : Number(newDiscountValue);
    if (!isFreeShipping && (!val || val <= 0)) {
      showToast("Please enter a valid discount value.", "error");
      return;
    }
    if (newDiscountType === "percentage" && val > 100) {
      showToast("Percentage discount cannot exceed 100%.", "error");
      return;
    }

    try {
      setIsSubmitting(true);
      const headers = await getAuthHeaders();
      const basePayload = {
        code: newCode.trim().toUpperCase(),
        discount_type: newDiscountType,
        discount_value: val,
        min_order_amount: newMinOrderAmount ? Number(newMinOrderAmount) : 0,
        max_discount_amount: newMaxDiscountAmount ? Number(newMaxDiscountAmount) : null,
        usage_limit: newUsageLimit ? Number(newUsageLimit) : null,
        per_user_limit: newPerUserLimit ? Number(newPerUserLimit) : 1,
        valid_until: newValidUntil ? new Date(`${newValidUntil}T23:59:59.000Z`).toISOString() : null,
      };

      const isEdit = Boolean(editingCoupon);
      const res = await fetch("/api/admin/coupons", {
        method: isEdit ? "PATCH" : "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          isEdit
            ? { id: editingCoupon!.id, is_active: newIsActive, ...basePayload }
            : basePayload
        ),
      });

      const data = await res.json();
      if (data.success) {
        showToast(
          data.message || (isEdit ? `Coupon ${basePayload.code} updated!` : `Coupon ${basePayload.code} created!`),
          "success"
        );
        setIsCreateModalOpen(false);
        setEditingCoupon(null);
        fetchCoupons();
      } else {
        showToast(data.error || `Failed to ${isEdit ? "update" : "create"} coupon.`, "error");
      }
    } catch (err) {
      console.error("Save coupon error:", err);
      showToast("An error occurred while saving coupon.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Toggle Active Status
  const handleToggleStatus = async (coupon: Coupon) => {
    try {
      setActionInProgressId(coupon.id);
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/coupons", {
        method: "PATCH",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id: coupon.id,
          is_active: !coupon.is_active,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setCoupons((prev) =>
          prev.map((c) =>
            c.id === coupon.id ? { ...c, is_active: !coupon.is_active } : c
          )
        );
        showToast(
          `Coupon ${coupon.code} is now ${!coupon.is_active ? "Active" : "Inactive"}.`,
          "success"
        );
      } else {
        showToast(data.error || "Failed to update status.", "error");
      }
    } catch (err) {
      console.error("Toggle coupon status error:", err);
      showToast("Failed to toggle coupon status.", "error");
    } finally {
      setActionInProgressId(null);
    }
  };

  // Delete Coupon Handler
  const handleDeleteCoupon = async (coupon: Coupon) => {
    if (
      !confirm(
        `Are you sure you want to delete promo coupon "${coupon.code}"? This action cannot be undone.`
      )
    ) {
      return;
    }

    try {
      setActionInProgressId(coupon.id);
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/coupons?id=${encodeURIComponent(coupon.id)}`, {
        method: "DELETE",
        headers,
      });

      const data = await res.json();
      if (data.success) {
        setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
        showToast(`Coupon ${coupon.code} deleted successfully.`, "success");
      } else {
        showToast(data.error || "Failed to delete coupon.", "error");
      }
    } catch (err) {
      console.error("Delete coupon error:", err);
      showToast("Failed to delete coupon.", "error");
    } finally {
      setActionInProgressId(null);
    }
  };

  const handleCreateGiftCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const balance = Number(giftCardBalanceInput);
    if (!Number.isFinite(balance) || balance <= 0) {
      showToast("Enter a positive Gift Card balance (₹).", "error");
      return;
    }
    setCreatingGiftCard(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/gift-cards", {
        method: "POST",
        headers,
        body: JSON.stringify({
          code: giftCardCodeInput.trim() || undefined,
          amount: balance,
          recipient_email: giftCardEmailInput.trim() || undefined,
          recipient_name: giftCardNameInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.giftCard) {
        throw new Error(json.error || "Failed to issue gift card");
      }
      setGiftCards((prev) => [json.giftCard, ...prev]);
      setGiftCardCodeInput("");
      setGiftCardEmailInput("");
      setGiftCardNameInput("");
      showToast(`Issued Gift Card ${json.giftCard.code} (₹${balance.toLocaleString("en-IN")}).`, "success");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to issue gift card", "error");
    } finally {
      setCreatingGiftCard(false);
    }
  };

  const handleToggleGiftCard = async (gc: GiftCardRow) => {
    setGiftCardBusyId(gc.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/admin/gift-cards", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ id: gc.id, is_active: !gc.is_active }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update gift card");
      }
      setGiftCards((prev) =>
        prev.map((row) => (row.id === gc.id ? { ...row, is_active: !gc.is_active } : row))
      );
      showToast(`Gift Card ${gc.code} ${!gc.is_active ? "activated" : "paused"}.`, "info");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Update failed", "error");
    } finally {
      setGiftCardBusyId(null);
    }
  };

  const handleDeleteGiftCard = async (gc: GiftCardRow) => {
    if (!window.confirm(`Delete Gift Card "${gc.code}"?`)) return;
    setGiftCardBusyId(gc.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/gift-cards?id=${encodeURIComponent(gc.id)}`, {
        method: "DELETE",
        headers,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Delete failed");
      }
      setGiftCards((prev) => prev.filter((row) => row.id !== gc.id));
      showToast(`Gift Card ${gc.code} deleted.`, "info");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Delete failed", "error");
    } finally {
      setGiftCardBusyId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      {/* 1. Header Bar with Create Action */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          backgroundColor: "#FFFFFF",
          padding: "20px 24px",
          borderRadius: 16,
          border: "1px solid #EFEBE4",
          boxShadow: "0 2px 10px rgba(38, 27, 19, 0.03)",
        }}
      >
        <div>
          <h2
            style={{
              fontFamily: "'Playfair Display', Georgia, serif",
              fontSize: "1.35rem",
              fontWeight: 600,
              color: "#261B13",
              margin: 0,
              display: "flex",
              alignItems: "center",
              gap: 10,
            }}
          >
            <TagIcon size={20} color="#E2BE72" />
            Promo Codes &amp; Discounts
          </h2>
          <p
            style={{
              fontSize: "0.85rem",
              color: "#7D7571",
              margin: "4px 0 0",
              fontFamily: "'Plus Jakarta Sans', sans-serif",
            }}
          >
            Create discount codes and free shipping offers for shoppers.
          </p>
        </div>

        <button
          onClick={openCreateModal}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            backgroundColor: "#261B13",
            color: "#FAF7F2",
            border: "1px solid #E2BE72",
            borderRadius: 10,
            padding: "10px 18px",
            fontSize: "0.85rem",
            fontWeight: 600,
            letterSpacing: "0.04em",
            cursor: "pointer",
            transition: "all 0.2s ease",
          }}
        >
          <SparkleStarIcon size={14} color="#E2BE72" />
          Create Promo Code
        </button>
      </div>

      {/* 2. KPI Cards */}
      <div className="admin-kpi-grid-compact">
        <div
          style={{
            backgroundColor: "#FFFFFF",
            padding: "18px 20px",
            borderRadius: 12,
            border: "1px solid #EFEBE4",
          }}
        >
          <div style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "#8E8782", fontWeight: 600 }}>
            Active Codes
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "#2E7D32", marginTop: 4 }}>
            {activeCouponsCount}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#7D7571", marginTop: 2 }}>
            Working at checkout now
          </div>
        </div>

        <div
          style={{
            backgroundColor: "#FFFFFF",
            padding: "18px 20px",
            borderRadius: 12,
            border: "1px solid #EFEBE4",
          }}
        >
          <div style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "#8E8782", fontWeight: 600 }}>
            Times Used
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "#261B13", marginTop: 4 }}>
            {totalRedemptions}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#7D7571", marginTop: 2 }}>
            Across all customer orders
          </div>
        </div>

        <div
          style={{
            backgroundColor: "#FFFFFF",
            padding: "18px 20px",
            borderRadius: 12,
            border: "1px solid #EFEBE4",
          }}
        >
          <div style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "#8E8782", fontWeight: 600 }}>
            % Discount Codes
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "#B37A2C", marginTop: 4 }}>
            {percentageCount}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#7D7571", marginTop: 2 }}>
            Percent-off offers
          </div>
        </div>

        <div
          style={{
            backgroundColor: "#FFFFFF",
            padding: "18px 20px",
            borderRadius: 12,
            border: "1px solid #EFEBE4",
          }}
        >
          <div style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "#8E8782", fontWeight: 600 }}>
            Total Codes
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "#261B13", marginTop: 4 }}>
            {coupons.length}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#7D7571", marginTop: 2 }}>
            All saved promo codes
          </div>
        </div>
      </div>

      {/* 3. Search & Filter Bar */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          backgroundColor: "#FFFFFF",
          padding: "14px 18px",
          borderRadius: 12,
          border: "1px solid #EFEBE4",
        }}
      >
        <div
          className="admin-search-box"
          style={{
            backgroundColor: "#FAF9F5",
            padding: "8px 14px",
            borderRadius: 8,
            border: "1px solid #E8E3DA",
            maxWidth: 520,
          }}
        >
          <SearchIcon size={16} color="#8E8782" />
          <input
            type="text"
            placeholder="Search promo code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              background: "transparent",
              border: "none",
              outline: "none",
              fontSize: "0.85rem",
              color: "#261B13",
              width: "100%",
            }}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
            >
              <CloseIcon size={14} color="#8E8782" />
            </button>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {(["ALL", "ACTIVE", "INACTIVE"] as const).map((filter) => {
            const isActive = activeFilter === filter;
            return (
              <button
                key={filter}
                onClick={() => setActiveFilter(filter)}
                style={{
                  padding: "6px 14px",
                  borderRadius: 20,
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  border: isActive ? "1px solid #261B13" : "1px solid #E8E3DA",
                  backgroundColor: isActive ? "#261B13" : "#FFFFFF",
                  color: isActive ? "#FAF7F2" : "#554D48",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                }}
              >
                {filter === "ALL" ? "All" : filter === "ACTIVE" ? "Active" : "Inactive"}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Coupons Table */}
      <div
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: 14,
          border: "1px solid #EFEBE4",
          overflow: "hidden",
          boxShadow: "0 2px 12px rgba(38, 27, 19, 0.03)",
        }}
      >
        {loading ? (
          <div
            style={{
              padding: "60px 20px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              color: "#7D7571",
            }}
          >
            <SpinnerIcon size={28} color="#C5A880" />
            <span style={{ fontSize: "0.85rem" }}>Loading promotion codes...</span>
          </div>
        ) : filteredCoupons.length === 0 ? (
          <div
            style={{
              padding: "60px 20px",
              textAlign: "center",
              color: "#7D7571",
            }}
          >
            <TagIcon size={36} color="#D5CBBB" style={{ margin: "0 auto 12px" }} />
            <h4 style={{ margin: 0, fontSize: "1rem", color: "#261B13", fontWeight: 600 }}>
              No coupons found
            </h4>
            <p style={{ margin: "6px 0 0", fontSize: "0.85rem" }}>
              {searchQuery
                ? `No promo codes match "${searchQuery}".`
                : "Create your first promotional discount offer above."}
            </p>
          </div>
        ) : (
          <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Promo codes table">
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                textAlign: "left",
                fontSize: "0.85rem",
              }}
            >
              <thead>
                <tr
                  style={{
                    backgroundColor: "#FAF9F5",
                    borderBottom: "1px solid #EFEBE4",
                    color: "#8E8782",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    fontSize: "0.72rem",
                    fontWeight: 600,
                  }}
                >
                  <th style={{ padding: "14px 20px" }}>Promo Code</th>
                  <th style={{ padding: "14px 16px" }}>Discount</th>
                  <th style={{ padding: "14px 16px" }}>Min Order &amp; Limit</th>
                  <th style={{ padding: "14px 16px" }}>Used</th>
                  <th style={{ padding: "14px 16px" }}>Expiry Date</th>
                  <th style={{ padding: "14px 16px" }}>Status</th>
                  <th style={{ padding: "14px 20px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCoupons.map((coupon) => {
                  const isBusy = actionInProgressId === coupon.id;
                  const isExpired =
                    coupon.valid_until && new Date(coupon.valid_until) < new Date();

                  return (
                    <tr
                      key={coupon.id}
                      style={{
                        borderBottom: "1px solid #F5F1EB",
                        transition: "background-color 0.15s ease",
                      }}
                      onMouseEnter={(e) =>
                        (e.currentTarget.style.backgroundColor = "#FDFAF6")
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.backgroundColor = "transparent")
                      }
                    >
                      {/* Code */}
                      <td style={{ padding: "16px 20px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span
                            style={{
                              fontFamily: "monospace",
                              fontWeight: 700,
                              fontSize: "0.95rem",
                              letterSpacing: "0.08em",
                              backgroundColor: "#FAF7F2",
                              color: "#261B13",
                              padding: "4px 10px",
                              borderRadius: 6,
                              border: "1px dashed #C5A880",
                            }}
                          >
                            {coupon.code}
                          </span>
                        </div>
                      </td>

                      {/* Benefit */}
                      <td style={{ padding: "16px 16px" }}>
                        <div style={{ fontWeight: 600, color: "#261B13" }}>
                          {coupon.discount_type === "free_shipping"
                            ? "🚚 FREE DELIVERY"
                            : coupon.discount_type === "percentage"
                            ? `${coupon.discount_value}% OFF`
                            : `${formatINR(coupon.discount_value)} FLAT OFF`}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "#8E8782" }}>
                          {coupon.discount_type === "free_shipping"
                            ? "100% Waived Delivery Fee"
                            : coupon.discount_type === "percentage"
                            ? "Percentage discount"
                            : "Direct flat deduction"}
                        </div>
                      </td>

                      {/* Thresholds */}
                      <td style={{ padding: "16px 16px" }}>
                        <div style={{ color: "#3B332E" }}>
                          Min Cart: {coupon.min_order_amount > 0 ? formatINR(coupon.min_order_amount) : "None"}
                        </div>
                        {coupon.max_discount_amount && (
                          <div style={{ fontSize: "0.75rem", color: "#8E8782" }}>
                            Max Cap: {formatINR(coupon.max_discount_amount)}
                          </div>
                        )}
                      </td>

                      {/* Redemptions */}
                      <td style={{ padding: "16px 16px" }}>
                        <div>
                          <span style={{ fontWeight: 600, color: "#261B13" }}>
                            {coupon.used_count || 0}
                          </span>
                          {coupon.usage_limit ? (
                            <span style={{ color: "#8E8782", fontSize: "0.75rem" }}>
                              {" "}
                              / {coupon.usage_limit} limit
                            </span>
                          ) : (
                            <span style={{ color: "#8E8782", fontSize: "0.75rem" }}>
                              {" "}
                              (unlimited)
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "#866951", marginTop: "2px" }}>
                          Limit: {coupon.per_user_limit || 1} / customer
                        </div>
                      </td>

                      {/* Validity */}
                      <td style={{ padding: "16px 16px" }}>
                        {coupon.valid_until ? (
                          <div
                            style={{
                              color: isExpired ? "#C62828" : "#554D48",
                              fontWeight: isExpired ? 600 : 400,
                            }}
                          >
                            {isExpired
                              ? "Expired"
                              : `Ends ${new Date(coupon.valid_until).toLocaleDateString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                })}`}
                          </div>
                        ) : (
                          <span style={{ color: "#2E7D32", fontSize: "0.8rem", fontWeight: 500 }}>
                            Never expires
                          </span>
                        )}
                      </td>

                      {/* Status */}
                      <td style={{ padding: "16px 16px" }}>
                        <button
                          onClick={() => handleToggleStatus(coupon)}
                          disabled={isBusy}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "4px 10px",
                            borderRadius: 14,
                            fontSize: "0.75rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            border: "none",
                            backgroundColor: coupon.is_active ? "#E8F5E9" : "#F5F5F5",
                            color: coupon.is_active ? "#2E7D32" : "#757575",
                            transition: "all 0.15s ease",
                          }}
                        >
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: "50%",
                              backgroundColor: coupon.is_active ? "#2E7D32" : "#9E9E9E",
                            }}
                          />
                          {coupon.is_active ? "Active" : "Disabled"}
                        </button>
                      </td>

                      {/* Actions */}
                      <td style={{ padding: "16px 20px", textAlign: "right" }}>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <button
                            type="button"
                            onClick={() => openEditModal(coupon)}
                            disabled={isBusy}
                            title="Edit coupon"
                            aria-label={`Edit coupon ${coupon.code}`}
                            style={{
                              background: "none",
                              border: "none",
                              cursor: isBusy ? "not-allowed" : "pointer",
                              padding: 6,
                              borderRadius: 6,
                              color: "#866951",
                              opacity: isBusy ? 0.4 : 0.85,
                              transition: "all 0.15s ease",
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
                            onMouseLeave={(e) => (e.currentTarget.style.opacity = isBusy ? "0.4" : "0.85")}
                          >
                            <EditIcon size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCoupon(coupon)}
                            disabled={isBusy}
                            title="Delete coupon"
                            aria-label={`Delete coupon ${coupon.code}`}
                            style={{
                              background: "none",
                              border: "none",
                              cursor: isBusy ? "not-allowed" : "pointer",
                              padding: 6,
                              borderRadius: 6,
                              color: "#C62828",
                              opacity: isBusy ? 0.4 : 0.8,
                              transition: "all 0.15s ease",
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
                            onMouseLeave={(e) => (e.currentTarget.style.opacity = isBusy ? "0.4" : "0.8")}
                          >
                            <TrashIcon size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4B. Gift Cards & Store Credit Management */}
      <div
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: 12,
          border: "1px solid #EFEBE4",
          padding: "20px",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700, color: "#261B13" }}>
              🎁 Digital Gift Cards &amp; Store Credit
            </h3>
            <p style={{ margin: "3px 0 0", fontSize: "0.82rem", color: "#7D7571" }}>
              Issue redeemable store credit codes for VIP gifts or admin goodwill credits.
            </p>
          </div>
          <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#866951" }}>
            {giftCards.filter((g) => g.is_active).length} active · Total Outstanding ₹
            {giftCards.reduce((sum, g) => sum + (g.is_active ? Number(g.balance || 0) : 0), 0).toLocaleString("en-IN")}
          </span>
        </div>

        <form
          onSubmit={handleCreateGiftCard}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: 10,
            padding: "14px",
            borderRadius: 10,
            backgroundColor: "#FAF7F2",
            border: "1px solid #E8DED3",
            alignItems: "end",
          }}
        >
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "#543E2E", marginBottom: 4 }}>
              Custom Code (Optional)
            </label>
            <input
              type="text"
              value={giftCardCodeInput}
              onChange={(e) => setGiftCardCodeInput(e.target.value.toUpperCase())}
              placeholder="Auto (AVS-GIFT-...)"
              style={{ width: "100%", padding: "8px 10px", borderRadius: 7, border: "1px solid #CFBEAD", fontSize: "0.82rem", backgroundColor: "#FFFFFF" }}
            />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "#543E2E", marginBottom: 4 }}>
              Credit Amount (₹) *
            </label>
            <input
              type="number"
              min={50}
              required
              value={giftCardBalanceInput}
              onChange={(e) => setGiftCardBalanceInput(e.target.value)}
              style={{ width: "100%", padding: "8px 10px", borderRadius: 7, border: "1px solid #CFBEAD", fontSize: "0.82rem", backgroundColor: "#FFFFFF" }}
            />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "#543E2E", marginBottom: 4 }}>
              Recipient Name
            </label>
            <input
              type="text"
              value={giftCardNameInput}
              onChange={(e) => setGiftCardNameInput(e.target.value)}
              placeholder="e.g. Ananya Rao"
              style={{ width: "100%", padding: "8px 10px", borderRadius: 7, border: "1px solid #CFBEAD", fontSize: "0.82rem", backgroundColor: "#FFFFFF" }}
            />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "#543E2E", marginBottom: 4 }}>
              Recipient Email
            </label>
            <input
              type="email"
              value={giftCardEmailInput}
              onChange={(e) => setGiftCardEmailInput(e.target.value)}
              placeholder="customer@example.com"
              style={{ width: "100%", padding: "8px 10px", borderRadius: 7, border: "1px solid #CFBEAD", fontSize: "0.82rem", backgroundColor: "#FFFFFF" }}
            />
          </div>
          <button
            type="submit"
            disabled={creatingGiftCard}
            style={{
              padding: "9px 14px",
              borderRadius: 8,
              border: "none",
              backgroundColor: "#261B13",
              color: "#FAF7F2",
              fontSize: "0.82rem",
              fontWeight: 700,
              cursor: creatingGiftCard ? "wait" : "pointer",
            }}
          >
            {creatingGiftCard ? "Issuing..." : "+ Issue Gift Card"}
          </button>
        </form>

        {giftCardsLoading ? (
          <div style={{ fontSize: "0.82rem", color: "#866951" }}>Loading gift cards...</div>
        ) : giftCards.length === 0 ? (
          <div style={{ fontSize: "0.82rem", color: "#866951", padding: "8px 0" }}>
            No gift cards issued yet. Issue a card above to provide customer store credit.
          </div>
        ) : (
          <div style={{ overflowX: "auto", border: "1px solid #EFEBE4", borderRadius: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.83rem", textAlign: "left" }}>
              <thead>
                <tr style={{ backgroundColor: "#FAF9F5", borderBottom: "1px solid #EFEBE4", color: "#7D7571" }}>
                  <th style={{ padding: "10px 14px" }}>Code</th>
                  <th style={{ padding: "10px 14px" }}>Balance / Initial</th>
                  <th style={{ padding: "10px 14px" }}>Recipient</th>
                  <th style={{ padding: "10px 14px" }}>Status</th>
                  <th style={{ padding: "10px 14px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {giftCards.map((gc) => (
                  <tr key={gc.id} style={{ borderBottom: "1px solid #F5F2ED" }}>
                    <td style={{ padding: "10px 14px", fontFamily: "monospace", fontWeight: 700, color: "#261B13" }}>
                      {gc.code}
                    </td>
                    <td style={{ padding: "10px 14px" }}>
                      <strong>{formatINR(Number(gc.balance || 0))}</strong>{" "}
                      <span style={{ color: "#866951", fontSize: "0.75rem" }}>
                        / {formatINR(Number(gc.initial_balance || 0))}
                      </span>
                    </td>
                    <td style={{ padding: "10px 14px", color: "#543E2E" }}>
                      {gc.recipient_name || gc.recipient_email || gc.notes || "General Store Credit"}
                    </td>
                    <td style={{ padding: "10px 14px" }}>
                      <button
                        type="button"
                        disabled={giftCardBusyId === gc.id}
                        onClick={() => handleToggleGiftCard(gc)}
                        style={{
                          padding: "3px 10px",
                          borderRadius: 999,
                          border: "none",
                          fontSize: "0.74rem",
                          fontWeight: 700,
                          cursor: "pointer",
                          backgroundColor: gc.is_active ? "#E8F5E9" : "#F5F5F5",
                          color: gc.is_active ? "#2E7D32" : "#757575",
                        }}
                      >
                        {gc.is_active ? "Active" : "Paused"}
                      </button>
                    </td>
                    <td style={{ padding: "10px 14px", textAlign: "right" }}>
                      <button
                        type="button"
                        disabled={giftCardBusyId === gc.id}
                        onClick={() => handleDeleteGiftCard(gc)}
                        style={{ background: "none", border: "none", color: "#C62828", cursor: "pointer", fontSize: "0.78rem", fontWeight: 600 }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5. Create Coupon Modal */}
      {isCreateModalOpen && (
        <div
          className="admin-modal-backdrop"
          style={{
            backgroundColor: "rgba(0, 0, 0, 0.5)",
            backdropFilter: "blur(3px)",
            zIndex: 1000,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCreateModalOpen(false);
          }}
        >
          <div
            className="admin-modal-card-padded admin-modal-lg"
            style={{
              boxShadow: "0 20px 40px rgba(38, 27, 19, 0.2)",
              border: "1px solid #EFEBE4",
            }}
          >
            {/* Modal Header */}
            <div
              className="admin-modal-header"
              style={{
                alignItems: "center",
                padding: "clamp(14px, 3vw, 20px) clamp(16px, 3.5vw, 24px)",
                borderBottom: "1px solid #EFEBE4",
              }}
            >
              <div>
                <h3
                  style={{
                    fontFamily: "'Playfair Display', Georgia, serif",
                    fontSize: "1.2rem",
                    fontWeight: 600,
                    margin: 0,
                    color: "#261B13",
                  }}
                >
                  {editingCoupon ? `Edit Promo Code · ${editingCoupon.code}` : "New Promo Code"}
                </h3>
                <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "#8E8782" }}>
                  {editingCoupon
                    ? "Update discount value, minimum bag, usage limits, or expiry date."
                    : "Add a discount or free delivery code for checkout."}
                </p>
              </div>
              <button
                onClick={() => {
                  setIsCreateModalOpen(false);
                  setEditingCoupon(null);
                }}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: "#8E8782",
                }}
              >
                <CloseIcon size={18} />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveCoupon} style={{ padding: "clamp(16px, 3.5vw, 24px)" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                {/* Promo Code */}
                <div>
                  <label
                    style={{
                      display: "block",
                      fontSize: "0.78rem",
                      fontWeight: 600,
                      color: "#3B332E",
                      textTransform: "uppercase",
                      letterSpacing: "0.05em",
                      marginBottom: 6,
                    }}
                  >
                    Promo Code (e.g. DIWALI20) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. FESTIVE15"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: 8,
                      border: "1px solid #E0D9D0",
                      fontSize: "0.95rem",
                      fontFamily: "monospace",
                      letterSpacing: "0.06em",
                      textTransform: "uppercase",
                      outline: "none",
                    }}
                  />
                </div>

                {/* Discount Type & Value */}
                <div className="admin-form-grid-2">
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "#3B332E",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        marginBottom: 6,
                      }}
                    >
                      Discount Type
                    </label>
                    <select
                      value={newDiscountType}
                      onChange={(e) =>
                        setNewDiscountType(e.target.value as "percentage" | "fixed" | "free_shipping")
                      }
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid #E0D9D0",
                        fontSize: "0.85rem",
                        outline: "none",
                        backgroundColor: "#FFFFFF",
                      }}
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed">Flat Rupee (₹)</option>
                      <option value="free_shipping">Free Shipping</option>
                    </select>
                  </div>

                  <div>
                    {newDiscountType === "free_shipping" ? (
                      <div
                        style={{
                          height: "100%",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "flex-end",
                        }}
                      >
                        <div
                          style={{
                            padding: "9px 12px",
                            borderRadius: 8,
                            backgroundColor: "#F4EFFC",
                            border: "1px solid #D8C7F5",
                            fontSize: "0.78rem",
                            color: "#6F42C1",
                            fontWeight: 600,
                          }}
                        >
                          🚚 Standard delivery fee is 100% waived
                        </div>
                      </div>
                    ) : (
                      <>
                        <label
                          style={{
                            display: "block",
                            fontSize: "0.78rem",
                            fontWeight: 600,
                            color: "#3B332E",
                            textTransform: "uppercase",
                            letterSpacing: "0.05em",
                            marginBottom: 6,
                          }}
                        >
                          {newDiscountType === "percentage" ? "Percentage Off (%) *" : "Flat Off (₹) *"}
                        </label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={newDiscountType === "percentage" ? 100 : undefined}
                          placeholder={newDiscountType === "percentage" ? "10" : "500"}
                          value={newDiscountValue}
                          onChange={(e) => setNewDiscountValue(e.target.value)}
                          style={{
                            width: "100%",
                            padding: "10px 12px",
                            borderRadius: 8,
                            border: "1px solid #E0D9D0",
                            fontSize: "0.85rem",
                            outline: "none",
                          }}
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* Min Order & Max Discount */}
                <div className="admin-form-grid-2">
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "#3B332E",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        marginBottom: 6,
                      }}
                    >
                      Minimum Order (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="e.g. 1999 (0 for any)"
                      value={newMinOrderAmount}
                      onChange={(e) => setNewMinOrderAmount(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid #E0D9D0",
                        fontSize: "0.85rem",
                        outline: "none",
                      }}
                    />
                  </div>

                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "#3B332E",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        marginBottom: 6,
                      }}
                    >
                      Max Discount Cap (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="e.g. 1500 (optional)"
                      value={newMaxDiscountAmount}
                      onChange={(e) => setNewMaxDiscountAmount(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid #E0D9D0",
                        fontSize: "0.85rem",
                        outline: "none",
                      }}
                    />
                  </div>
                </div>

                {/* Usage Limits & Expiry Date */}
                <div className="admin-form-grid-3">
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "#3B332E",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        marginBottom: 6,
                      }}
                    >
                      Total Uses Allowed
                    </label>
                    <input
                      type="number"
                      min={1}
                      placeholder="e.g. 500 (optional)"
                      value={newUsageLimit}
                      onChange={(e) => setNewUsageLimit(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid #E0D9D0",
                        fontSize: "0.85rem",
                        outline: "none",
                      }}
                    />
                  </div>

                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "#3B332E",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        marginBottom: 6,
                      }}
                    >
                      Uses Per Customer
                    </label>
                    <input
                      type="number"
                      min={1}
                      placeholder="1 (default)"
                      value={newPerUserLimit}
                      onChange={(e) => setNewPerUserLimit(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid #E0D9D0",
                        fontSize: "0.85rem",
                        outline: "none",
                      }}
                    />
                  </div>

                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "#3B332E",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        marginBottom: 6,
                      }}
                    >
                      Expiry Date
                    </label>
                    <input
                      type="date"
                      value={newValidUntil}
                      onChange={(e) => setNewValidUntil(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid #E0D9D0",
                        fontSize: "0.85rem",
                        outline: "none",
                        backgroundColor: "#FFFFFF",
                      }}
                    />
                  </div>
                </div>

                {editingCoupon && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, padding: "10px 14px", borderRadius: 8, backgroundColor: "#FAF9F5", border: "1px solid #EFEBE4" }}>
                    <div>
                      <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#261B13" }}>Promo Status</div>
                      <div style={{ fontSize: "0.74rem", color: "#7D7571" }}>Enable or pause this code at checkout</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNewIsActive((prev) => !prev)}
                      style={{
                        padding: "6px 14px",
                        borderRadius: 999,
                        border: "none",
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        backgroundColor: newIsActive ? "#E8F5E9" : "#F5F5F5",
                        color: newIsActive ? "#2E7D32" : "#757575",
                      }}
                    >
                      {newIsActive ? "● Active" : "○ Disabled"}
                    </button>
                  </div>
                )}

                {/* Actions */}
                <div className="admin-modal-actions" style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreateModalOpen(false);
                      setEditingCoupon(null);
                    }}
                    style={{
                      padding: "10px 18px",
                      borderRadius: 8,
                      border: "1px solid #E0D9D0",
                      backgroundColor: "#FFFFFF",
                      color: "#554D48",
                      fontSize: "0.85rem",
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "10px 22px",
                      borderRadius: 8,
                      border: "none",
                      backgroundColor: "#261B13",
                      color: "#FAF7F2",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                      cursor: isSubmitting ? "not-allowed" : "pointer",
                      opacity: isSubmitting ? 0.7 : 1,
                    }}
                  >
                    {isSubmitting ? (
                      <>
                        <SpinnerIcon size={14} color="#FAF7F2" />
                        {editingCoupon ? "Saving..." : "Creating..."}
                      </>
                    ) : (
                      <>
                        <CheckIcon size={14} color="#E2BE72" />
                        {editingCoupon ? "Save Changes" : "Save Promo Code"}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

