"use client";

import React from "react";
import { SearchIcon } from "@/components/Icons";
import type { Product } from "@/types/product";
import type { Order } from "@/types/order";
import type { CustomerProfile } from "@/types/admin";

export type AdminTabKey =
  | "analytics"
  | "orders"
  | "customers"
  | "reviews"
  | "super_admin"
  | "products"
  | "inquiries"
  | "coupons"
  | "audit_logs";

interface AdminCommandPaletteProps {
  isOpen: boolean;
  query: string;
  onQueryChange: (val: string) => void;
  onClose: () => void;
  products: Product[];
  orders: Order[];
  customers: CustomerProfile[];
  onSelectTab: (tab: AdminTabKey) => void;
  onSelectProduct: (product: Product) => void;
  onSetSearchQuery: (q: string) => void;
  onAddProduct?: () => void;
  onRefreshData?: () => void;
}

export default function AdminCommandPalette({
  isOpen,
  query,
  onQueryChange,
  onClose,
  products,
  orders,
  customers,
  onSelectTab,
  onSelectProduct,
  onSetSearchQuery,
  onAddProduct,
  onRefreshData,
}: AdminCommandPaletteProps) {
  if (!isOpen) return null;

  const q = query.trim().toLowerCase();
  const quickActions = [
    ...(onAddProduct
      ? [
          {
            id: "add_product",
            label: "+ Add New Product",
            hint: "Create a catalog item",
            run: () => {
              onClose();
              onAddProduct();
            },
          },
        ]
      : []),
    {
      id: "create_promo",
      label: "Create or Manage Promo Codes",
      hint: "Offers & gift cards",
      run: () => {
        onSelectTab("coupons");
        onClose();
      },
    },
    ...(onRefreshData
      ? [
          {
            id: "refresh_data",
            label: "Refresh Store Data",
            hint: "Sync latest orders & stock",
            run: () => {
              onClose();
              onRefreshData();
            },
          },
        ]
      : []),
  ].filter((a) => !q || a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q));
  const tabHits = (
    [
      { id: "analytics", label: "Sales Overview & Revenue Analytics" },
      { id: "orders", label: "Orders, Exchanges & Shipments" },
      { id: "products", label: "Products, Stock & Variants" },
      { id: "customers", label: "Customers & CRM" },
      { id: "coupons", label: "Coupons & Gift Cards" },
      { id: "reviews", label: "Customer Reviews" },
      { id: "inquiries", label: "Inquiries & Messages" },
      { id: "audit_logs", label: "Audit Logs & Webhooks" },
      { id: "super_admin", label: "Admin Settings & Profile" },
    ] as const
  ).filter((t) => !q || t.label.toLowerCase().includes(q));

  const prodHits = q
    ? products
        .filter((p) => p.name.toLowerCase().includes(q) || (p.sku && p.sku.toLowerCase().includes(q)))
        .slice(0, 5)
    : [];

  const orderHits = q
    ? orders
        .filter((o) => {
          const recName = (o.shipping_address_snapshot?.recipient_name || "").toLowerCase();
          const recPhone = o.shipping_address_snapshot?.phone_number || "";
          const ordNum = (o.order_number || "").toLowerCase();
          return o.id.toLowerCase().includes(q) || ordNum.includes(q) || recName.includes(q) || recPhone.includes(q);
        })
        .slice(0, 5)
    : [];

  const custHits = q
    ? customers
        .filter(
          (c) =>
            c.full_name.toLowerCase().includes(q) ||
            (c.email && c.email.toLowerCase().includes(q)) ||
            (c.phone_number && c.phone_number.includes(q))
        )
        .slice(0, 4)
    : [];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(28, 20, 14, 0.7)",
        backdropFilter: "blur(4px)",
        zIndex: 140,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "80px 16px 16px",
        overscrollBehavior: "contain",
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global admin quick search"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: "600px",
          backgroundColor: "#FFFFFF",
          borderRadius: "14px",
          border: "1px solid #CFBEAD",
          boxShadow: "0 24px 60px rgba(0,0,0,0.3)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "14px 16px",
            borderBottom: "1px solid #E8DED3",
            display: "flex",
            alignItems: "center",
            gap: "10px",
            backgroundColor: "#FAF7F2",
          }}
        >
          <SearchIcon size={17} color="#866951" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Jump to orders, product SKUs, customers, or sections..."
            style={{ flex: 1, border: "none", background: "transparent", outline: "none", fontSize: "14px", color: "#261B13" }}
          />
          <button
            type="button"
            onClick={onClose}
            style={{
              fontSize: "11px",
              padding: "3px 8px",
              borderRadius: "6px",
              border: "1px solid #CFBEAD",
              backgroundColor: "#FFFFFF",
              color: "#866951",
              cursor: "pointer",
            }}
          >
            ESC
          </button>
        </div>

        <div style={{ maxHeight: "420px", overflowY: "auto", padding: "10px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {quickActions.length > 0 && (
              <div>
                <div style={{ fontSize: "10px", fontWeight: 700, color: "#866951", textTransform: "uppercase", padding: "4px 8px" }}>
                  Quick Actions
                </div>
                {quickActions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={act.run}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: "13px",
                      color: "#261B13",
                      fontWeight: 600,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span>{act.label}</span>
                    <span style={{ fontSize: "11px", color: "#866951", fontWeight: 500 }}>{act.hint}</span>
                  </button>
                ))}
              </div>
            )}

            {tabHits.length > 0 && (
              <div>
                <div style={{ fontSize: "10px", fontWeight: 700, color: "#866951", textTransform: "uppercase", padding: "4px 8px" }}>
                  Sections
                </div>
                {tabHits.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(t.id);
                      onClose();
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: "13px",
                      color: "#261B13",
                      fontWeight: 600,
                    }}
                  >
                    → {t.label}
                  </button>
                ))}
              </div>
            )}

            {prodHits.length > 0 && (
              <div>
                <div style={{ fontSize: "10px", fontWeight: 700, color: "#866951", textTransform: "uppercase", padding: "4px 8px" }}>
                  Products
                </div>
                {prodHits.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectTab("products");
                      onSetSearchQuery(p.name);
                      onClose();
                      onSelectProduct(p);
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: "13px",
                      color: "#261B13",
                      display: "flex",
                      justifyContent: "space-between",
                    }}
                  >
                    <span>👗 {p.name}</span>
                    <span style={{ color: "#866951", fontSize: "12px" }}>
                      ₹{Number(p.price).toLocaleString("en-IN")} · Stock {p.stock_count ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {orderHits.length > 0 && (
              <div>
                <div style={{ fontSize: "10px", fontWeight: 700, color: "#866951", textTransform: "uppercase", padding: "4px 8px" }}>
                  Orders
                </div>
                {orderHits.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      onSelectTab("orders");
                      onSetSearchQuery(o.id);
                      onClose();
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: "13px",
                      color: "#261B13",
                      display: "flex",
                      justifyContent: "space-between",
                    }}
                  >
                    <span>
                      📦 #{o.order_number || o.id.slice(0, 10)} · {o.shipping_address_snapshot?.recipient_name || "Customer"}
                    </span>
                    <span style={{ color: "#866951", fontSize: "12px" }}>
                      {o.order_status} · ₹{Number(o.total_amount).toLocaleString("en-IN")}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {custHits.length > 0 && (
              <div>
                <div style={{ fontSize: "10px", fontWeight: 700, color: "#866951", textTransform: "uppercase", padding: "4px 8px" }}>
                  Customers
                </div>
                {custHits.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      onSelectTab("customers");
                      onSetSearchQuery(c.full_name);
                      onClose();
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: "13px",
                      color: "#261B13",
                      display: "flex",
                      justifyContent: "space-between",
                    }}
                  >
                    <span>👤 {c.full_name}</span>
                    <span style={{ color: "#866951", fontSize: "12px" }}>
                      {c.phone_number || c.email || c.membership_tier}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
