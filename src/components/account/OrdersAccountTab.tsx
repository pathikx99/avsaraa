"use client";

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCart } from "@/context/CartContext";
import { Order } from "@/types/order";
import { Product } from "@/types/product";
import { formatINR, resolveProductImage } from "@/lib/productUtils";
import {
  ShoppingBagIcon,
  DeliveryVanIcon,
  ReturnBoxIcon,
  CloseIcon,
  SpinnerIcon,
} from "@/components/Icons";

interface OrdersAccountTabProps {
  orders: Order[];
  loadingOrders: boolean;
  onOrdersUpdate: (orders: Order[]) => void;
  showToast: (message: string) => void;
}

export default function OrdersAccountTab({
  orders,
  loadingOrders,
  onOrdersUpdate,
  showToast,
}: OrdersAccountTabProps) {
  const { addToCart } = useCart();

  // Exchange Portal State
  const [selectedExchangeOrder, setSelectedExchangeOrder] = useState<Order | null>(null);
  const [exchangeItemIndex, setExchangeItemIndex] = useState(0);
  const [exchangeReason, setExchangeReason] = useState("Size too small (Need larger size)");
  const [exchangeColor, setExchangeColor] = useState("");
  const [exchangeSize, setExchangeSize] = useState("");
  const [exchangeReplacement, setExchangeReplacement] = useState("");
  const [exchangeDetails, setExchangeDetails] = useState("");
  const [exchangeCatalogProducts, setExchangeCatalogProducts] = useState<Product[]>([]);
  const [loadingExchangeCatalog, setLoadingExchangeCatalog] = useState(false);
  const [submittingExchange, setSubmittingExchange] = useState(false);
  const [now] = useState(() => Date.now());

  const openExchangeModal = async (order: Order) => {
    setSelectedExchangeOrder(order);
    setExchangeItemIndex(0);
    setExchangeReason("Size too small (Need larger size)");
    const firstItem = order.order_items?.[0];
    setExchangeColor(firstItem?.color || "");
    setExchangeSize(firstItem?.size || "");
    setExchangeReplacement("");
    setExchangeDetails("");

    if (exchangeCatalogProducts.length === 0) {
      setLoadingExchangeCatalog(true);
      try {
        const res = await fetch("/api/products");
        const data = await res.json();
        if (data?.success && Array.isArray(data.products)) {
          setExchangeCatalogProducts(data.products as Product[]);
        }
      } catch {
        // ignore; user can still type replacement colour/size manually
      } finally {
        setLoadingExchangeCatalog(false);
      }
    }
  };

  // Reorder state
  const [reorderingOrderId, setReorderingOrderId] = useState<string | null>(null);

  const handleSubmitExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExchangeOrder) return;

    const targetItem = selectedExchangeOrder.order_items?.[exchangeItemIndex] || selectedExchangeOrder.order_items?.[0];
    const replacementSummary =
      exchangeReplacement.trim() ||
      [exchangeColor.trim(), exchangeSize.trim()].filter(Boolean).join(" · ");

    if (!replacementSummary) {
      showToast("Please choose a replacement colour or size.");
      return;
    }

    setSubmittingExchange(true);
    try {
      const res = await fetch(`/api/orders/${selectedExchangeOrder.id}/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: targetItem?.id,
          reason: exchangeReason,
          requested_color: exchangeColor.trim() || undefined,
          requested_size: exchangeSize.trim() || undefined,
          requested_replacement: replacementSummary,
          details: exchangeDetails.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to submit exchange request.");
      }

      onOrdersUpdate(
        orders.map((ord) =>
          ord.id === selectedExchangeOrder.id
            ? {
                ...ord,
                order_status: "Exchange Requested",
                notes: data.order?.notes || ord.notes,
                shipping_address_snapshot: data.order?.shipping_address_snapshot || ord.shipping_address_snapshot,
              }
            : ord
        )
      );

      showToast("7-Day Exchange request sent for admin approval.");
      setSelectedExchangeOrder(null);
      setExchangeReplacement("");
      setExchangeDetails("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error submitting exchange request.";
      showToast(msg);
    } finally {
      setSubmittingExchange(false);
    }
  };

  const handleReorder = async (order: Order) => {
    setReorderingOrderId(order.id);
    try {
      const items = (order.order_items || []).map((item) => ({
        product_id: item.product_id,
        product_name: item.product_name,
        image_url: item.image_url,
        size: item.size || "Standard Size",
        color: item.color || "Default",
        tailored_blouse: item.tailored_blouse,
        unit_price: item.unit_price,
        quantity: item.quantity,
      }));

      if (items.length === 0) {
        showToast("No items found in this order to add back to your bag.");
        return;
      }

      const validItems = items.filter((item) => Boolean(item.product_id && item.product_id.trim()));
      if (validItems.length === 0) {
        showToast("Sorry, the items from this order are no longer in our catalog.");
        return;
      }

      const success = validItems.every((item) => {
        const sizeLabel = item.size && item.size !== "Standard Size" ? item.size : "";
        const colorLabel = item.color && item.color !== "Default" ? item.color : "";
        const variantSuffix = [sizeLabel, colorLabel].filter(Boolean).join(" · ");
        const fullName =
          variantSuffix && !item.product_name.includes(`· ${sizeLabel}`)
            ? `${item.product_name} · ${variantSuffix}`
            : item.product_name;

        return addToCart(
          {
            id: item.product_id || "",
            name: fullName,
            price: item.unit_price,
            image_url: item.image_url,
            category: "Occasion Wear",
            description: "",
            color_variants: colorLabel ? [{ name: colorLabel, hex: "#261B13", image_url: item.image_url }] : [],
            available_sizes: [item.size || "Standard Size"],
            stock_count: 10,
          } as Product,
          item.quantity
        );
      });

      if (success) {
        const skippedCount = items.length - validItems.length;
        showToast(
          skippedCount > 0
            ? `Added ${validItems.length} item(s) to your bag (${skippedCount} discontinued item skipped).`
            : `Added ${validItems.length} item(s) from order ${order.order_number} to your bag.`
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to reorder.";
      showToast(msg);
    } finally {
      setReorderingOrderId(null);
    }
  };

  return (
    <div className="fade-in-up">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
        <div>
          <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", display: "block" }}>
            PURCHASE HISTORY
          </span>
          <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", color: "#261B13", margin: 0 }}>
            My Orders ({orders.length})
          </h3>
        </div>

        <Link
          href="/"
          className="avsaraa-btn-outline"
          style={{ height: "36px", padding: "0 16px", fontSize: "12px", width: "auto" }}
        >
          Explore Collection
        </Link>
      </div>

      {loadingOrders ? (
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "18px",
            padding: "48px 24px",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "12px",
          }}
        >
          <SpinnerIcon size={24} color="#866951" />
          <p style={{ fontSize: "13px", color: "#866951", letterSpacing: "0.06em", textTransform: "uppercase" }}>
            Loading your order history...
          </p>
        </div>
      ) : orders.length === 0 ? (
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "18px",
            padding: "48px 24px",
            textAlign: "center",
            boxShadow: "0 6px 20px -6px rgba(38,27,19,0.04)",
          }}
        >
          <div
            style={{
              width: "60px",
              height: "60px",
              borderRadius: "50%",
              backgroundColor: "#FAF7F2",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 16px",
              border: "1px solid #EFE6DC",
            }}
          >
            <ShoppingBagIcon size={26} color="#866951" />
          </div>
          <h4 style={{ fontFamily: "var(--font-serif)", fontSize: "20px", color: "#261B13", marginBottom: "8px" }}>
            No Orders Placed Yet
          </h4>
          <p style={{ fontSize: "13.5px", color: "#6E5B4E", maxWidth: "420px", margin: "0 auto 20px", lineHeight: 1.5 }}>
            When you order from AVSARAA, your real-time tracking, courier details, and 7-day exchange options will appear here.
          </p>
          <Link
            href="/"
            className="avsaraa-btn-primary"
            style={{ display: "inline-flex", height: "42px", padding: "0 24px", fontSize: "12.5px" }}
          >
            Explore New Arrivals
          </Link>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {orders.map((order) => {
            // Determine status colors
            let badgeBg = "rgba(40, 167, 69, 0.12)";
            let badgeColor = "#28a745";
            let badgeBorder = "rgba(40, 167, 69, 0.25)";

            if (order.order_status === "Processing") {
              badgeBg = "rgba(197, 160, 89, 0.15)";
              badgeColor = "#A97C50";
              badgeBorder = "rgba(197, 160, 89, 0.3)";
            } else if (order.order_status === "Dispatched" || order.order_status === "Out for Delivery") {
              badgeBg = "rgba(0, 112, 243, 0.12)";
              badgeColor = "#0070f3";
              badgeBorder = "rgba(0, 112, 243, 0.25)";
            } else if (order.order_status === "Delivered") {
              badgeBg = "rgba(21, 87, 36, 0.15)";
              badgeColor = "#155724";
              badgeBorder = "rgba(21, 87, 36, 0.3)";
            } else if (order.order_status === "Exchange Requested") {
              badgeBg = "rgba(111, 66, 193, 0.12)";
              badgeColor = "#6f42c1";
              badgeBorder = "rgba(111, 66, 193, 0.25)";
            } else if (order.order_status === "Cancelled") {
              badgeBg = "rgba(220, 53, 69, 0.12)";
              badgeColor = "#dc3545";
              badgeBorder = "rgba(220, 53, 69, 0.25)";
            }

            // Check if eligible for 7-day exchange (strictly Delivered orders within 7 days of delivery; no returns)
            const snapWithDelivery = order.shipping_address_snapshot as (typeof order.shipping_address_snapshot & {
              delivered_at?: string;
            }) | undefined;
            const deliveryTimestamp = new Date(
              snapWithDelivery?.delivered_at || order.updated_at || order.created_at
            ).getTime();
            const daysSinceDelivery = (now - deliveryTimestamp) / (1000 * 60 * 60 * 24);
            const canRequestExchange =
              order.order_status === "Delivered" &&
              daysSinceDelivery <= 7;

            return (
              <div
                key={order.id}
                style={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E8DED3",
                  borderRadius: "18px",
                  overflow: "hidden",
                  boxShadow: "0 4px 16px rgba(38,27,19,0.03)",
                }}
              >
                {/* Header Strip */}
                <div
                  style={{
                    backgroundColor: "#FAF7F2",
                    padding: "16px 20px",
                    borderBottom: "1px solid #E8DED3",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "12px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                    <div>
                      <span style={{ fontSize: "11px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                        ORDER NUMBER
                      </span>
                      <div style={{ fontSize: "14px", fontWeight: 700, color: "#261B13" }}>
                        {order.order_number}
                      </div>
                    </div>

                    <div style={{ height: "24px", width: "1px", backgroundColor: "#E0D5C7" }} />

                    <div>
                      <span style={{ fontSize: "11px", color: "#866951", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                        PLACED ON
                      </span>
                      <div style={{ fontSize: "13px", color: "#5A4535" }}>
                        {new Date(order.created_at).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span
                      style={{
                        padding: "4px 12px",
                        borderRadius: "14px",
                        fontSize: "12px",
                        fontWeight: 600,
                        backgroundColor: badgeBg,
                        color: badgeColor,
                        border: `1px solid ${badgeBorder}`,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      <span
                        style={{
                          width: "6px",
                          height: "6px",
                          borderRadius: "50%",
                          backgroundColor: badgeColor,
                        }}
                      />
                      {order.order_status}
                    </span>
                  </div>
                </div>

                {/* Items in Order */}
                <div style={{ padding: "20px" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                    {(order.order_items || []).map((item, idx) => (
                      <div
                        key={item.id || idx}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          paddingBottom: idx !== (order.order_items?.length || 0) - 1 ? "14px" : "0",
                          borderBottom: idx !== (order.order_items?.length || 0) - 1 ? "1px solid #F5EFEB" : "none",
                          gap: "12px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                          <div
                            style={{
                              position: "relative",
                              width: "56px",
                              height: "72px",
                              borderRadius: "8px",
                              overflow: "hidden",
                              backgroundColor: "#FAF7F2",
                              flexShrink: 0,
                            }}
                          >
                            <Image
                              src={resolveProductImage(item.image_url)}
                              alt={item.product_name}
                              fill
                              sizes="56px"
                              style={{ objectFit: "cover" }}
                            />
                          </div>

                          <div>
                            <div style={{ fontSize: "14px", fontWeight: 600, color: "#261B13" }}>
                              {item.product_name}
                            </div>
                            <div style={{ fontSize: "12px", color: "#866951", marginTop: "2px" }}>
                              Qty: {item.quantity} {item.size ? `· Size: ${item.size}` : ""} {item.color ? `· Color: ${item.color}` : ""}
                            </div>
                            {item.tailored_blouse && (
                              <span
                                style={{
                                  display: "inline-block",
                                  marginTop: "4px",
                                  fontSize: "10px",
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  backgroundColor: "rgba(197, 160, 89, 0.15)",
                                  color: "#A97C50",
                                  fontWeight: 600,
                                }}
                              >
                                Tailored Blouse Included
                              </span>
                            )}
                          </div>
                        </div>

                        <div style={{ textAlign: "right" }}>
                          <span style={{ fontSize: "14px", fontWeight: 600, color: "#261B13" }}>
                            {formatINR(item.total_price)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Tracking details if available */}
                  {(order.tracking_number || order.courier_partner) && (
                    <div
                      style={{
                        marginTop: "16px",
                        padding: "12px 16px",
                        backgroundColor: "#FAF7F2",
                        borderRadius: "10px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "10px",
                        border: "1px solid #EFE6DC",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <DeliveryVanIcon size={18} color="#866951" />
                        <span style={{ fontSize: "12.5px", color: "#5A4535" }}>
                          <strong>{order.courier_partner || "Express Courier"}</strong> · AWB Tracking:{" "}
                          <span style={{ fontFamily: "monospace", fontWeight: 600, color: "#261B13" }}>
                            {order.tracking_number}
                          </span>
                        </span>
                      </div>
                      <Link
                        href={`/track?orderId=${encodeURIComponent(order.order_number)}&contact=${encodeURIComponent(order.shipping_address_snapshot?.phone_number || order.shipping_address_snapshot?.email || "")}`}
                        style={{
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "#866951",
                          textDecoration: "underline",
                        }}
                      >
                        Live Tracking Checkpoints →
                      </Link>
                    </div>
                  )}
                </div>

                {/* Footer Strip with Actions */}
                <div
                  style={{
                    backgroundColor: "#FAF9F6",
                    padding: "14px 20px",
                    borderTop: "1px solid #E8DED3",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "12px",
                  }}
                >
                  <div>
                    <span style={{ fontSize: "11px", color: "#866951", display: "block" }}>
                      Total Amount Paid
                    </span>
                    <span style={{ fontSize: "16px", fontWeight: 700, color: "#261B13" }}>
                      {formatINR(order.total_amount)}
                    </span>
                  </div>

                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                    <Link
                      href={`/track?orderId=${encodeURIComponent(order.order_number)}&contact=${encodeURIComponent(order.shipping_address_snapshot?.phone_number || order.shipping_address_snapshot?.email || "")}`}
                      className="avsaraa-btn-outline"
                      style={{
                        height: "36px",
                        padding: "0 14px",
                        fontSize: "12px",
                        width: "auto",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        backgroundColor: "#FAF7F2",
                      }}
                    >
                      <DeliveryVanIcon size={14} color="#866951" />
                      <span>Track Shipment</span>
                    </Link>

                    <Link
                      href={`/order-success/${order.id}`}
                      className="avsaraa-btn-outline"
                      style={{ height: "36px", padding: "0 14px", fontSize: "12px", width: "auto" }}
                    >
                      View Invoice
                    </Link>

                    <button
                      type="button"
                      onClick={() => handleReorder(order)}
                      disabled={reorderingOrderId === order.id}
                      style={{
                        height: "36px",
                        padding: "0 14px",
                        fontSize: "12px",
                        fontWeight: 600,
                        width: "auto",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        backgroundColor: "#FAF7F2",
                        border: "1px solid #E8DED3",
                        borderRadius: "18px",
                        color: "#261B13",
                        cursor: reorderingOrderId === order.id ? "not-allowed" : "pointer",
                      }}
                    >
                      {reorderingOrderId === order.id ? (
                        <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <SpinnerIcon size={12} color="#261B13" />
                          <span>Reordering...</span>
                        </span>
                      ) : (
                        <span>Reorder</span>
                      )}
                    </button>

                    {canRequestExchange && (
                      <button
                        type="button"
                        onClick={() => void openExchangeModal(order)}
                        style={{
                          height: "36px",
                          padding: "0 14px",
                          fontSize: "12px",
                          fontWeight: 600,
                          borderRadius: "18px",
                          border: "1px solid #866951",
                          backgroundColor: "rgba(134, 105, 81, 0.06)",
                          color: "#866951",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                        }}
                      >
                        <ReturnBoxIcon size={14} color="#866951" />
                        <span>Request 7-Day Exchange</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 7-Day Exchange Modal (Exchanges Only — No Returns) */}
      {selectedExchangeOrder && (() => {
        const orderItems = selectedExchangeOrder.order_items || [];
        const selectedItem = orderItems[exchangeItemIndex] || orderItems[0];
        const matchedCatalogProduct = selectedItem?.product_id
          ? exchangeCatalogProducts.find((p) => p.id === selectedItem.product_id)
          : undefined;
        const catalogColors = matchedCatalogProduct?.color_variants || [];
        const activeCatalogColor = catalogColors.find(
          (c) => c.name.toLowerCase() === exchangeColor.toLowerCase()
        ) || catalogColors[0];
        const catalogSizes =
          activeCatalogColor?.sizes && activeCatalogColor.sizes.length > 0
            ? activeCatalogColor.sizes.map((s) => ({ size: s.size, stock: s.stock }))
            : (matchedCatalogProduct?.available_sizes || []).map((sz) => ({
                size: sz,
                stock: matchedCatalogProduct?.size_inventory?.[sz] ?? matchedCatalogProduct?.stock_count ?? 5,
              }));

        return (
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: "rgba(38, 27, 19, 0.65)",
              backdropFilter: "blur(6px)",
              WebkitBackdropFilter: "blur(6px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 1000,
              padding: "16px",
            }}
          >
            <div
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: "20px",
                maxWidth: "560px",
                width: "100%",
                maxHeight: "90vh",
                overflowY: "auto",
                padding: "28px 26px",
                boxShadow: "0 20px 40px rgba(38, 27, 19, 0.2)",
                border: "1px solid #E8DED3",
                position: "relative",
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedExchangeOrder(null)}
                style={{
                  position: "absolute",
                  top: "20px",
                  right: "20px",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: "#8E7D70",
                }}
              >
                <CloseIcon size={20} />
              </button>

              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
                <ReturnBoxIcon size={22} color="#866951" />
                <span style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "#866951" }}>
                  7-DAY EXCHANGE ONLY · NO RETURNS
                </span>
              </div>

              <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "22px", color: "#261B13", margin: "0 0 6px" }}>
                Request Size or Colour Exchange
              </h3>

              <p style={{ fontSize: "13px", color: "#6E5B4E", lineHeight: 1.5, margin: "0 0 18px" }}>
                Order <strong>{selectedExchangeOrder.order_number}</strong> · Select your replacement colour or size below. Once approved by our team, your exchange runs automatically.
              </p>

              <form onSubmit={handleSubmitExchange} style={{ display: "flex", flexDirection: "column", gap: "15px" }}>
                {orderItems.length > 1 && (
                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                      Item to Exchange *
                    </label>
                    <select
                      value={exchangeItemIndex}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        setExchangeItemIndex(idx);
                        const item = orderItems[idx];
                        setExchangeColor(item?.color || "");
                        setExchangeSize(item?.size || "");
                      }}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: "1px solid #D6C7B7",
                        backgroundColor: "#FAF7F2",
                        fontSize: "13px",
                        color: "#261B13",
                      }}
                    >
                      {orderItems.map((it, idx) => (
                        <option key={it.id || idx} value={idx}>
                          {it.product_name} ({it.color || "Default"} · {it.size || "Standard"})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                    Reason for Exchange *
                  </label>
                  <select
                    value={exchangeReason}
                    onChange={(e) => setExchangeReason(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid #D6C7B7",
                      backgroundColor: "#FAF7F2",
                      fontSize: "13px",
                      color: "#261B13",
                    }}
                  >
                    <option value="Size too small (Need larger size)">Size too small (Need larger size)</option>
                    <option value="Size too large (Need smaller size)">Size too large (Need smaller size)</option>
                    <option value="Prefer a different colour">Prefer a different colour</option>
                    <option value="Received wrong size or colour">Received wrong size or colour</option>
                    <option value="Damaged or defective item received">Damaged or defective item received</option>
                    <option value="Fit or drape not as expected">Fit or drape not as expected</option>
                  </select>
                </div>

                {/* Live Variant Selection (Colour & Size) */}
                {loadingExchangeCatalog ? (
                  <div style={{ fontSize: "12px", color: "#866951" }}>Loading available colours &amp; sizes...</div>
                ) : catalogColors.length > 0 || catalogSizes.length > 0 ? (
                  <div style={{ padding: "12px", borderRadius: "10px", backgroundColor: "#FAF7F2", border: "1px solid #E8DED3", display: "flex", flexDirection: "column", gap: "12px" }}>
                    {catalogColors.length > 0 && (
                      <div>
                        <label style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: "#866951", marginBottom: "6px" }}>
                          New Colour *
                        </label>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                          {catalogColors.map((cv) => {
                            const selected = exchangeColor.toLowerCase() === cv.name.toLowerCase();
                            return (
                              <button
                                key={cv.name}
                                type="button"
                                onClick={() => setExchangeColor(cv.name)}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  padding: "6px 11px",
                                  borderRadius: "999px",
                                  border: selected ? "2px solid #261B13" : "1px solid #CFBEAD",
                                  backgroundColor: selected ? "#261B13" : "#FFFFFF",
                                  color: selected ? "#FAF7F2" : "#261B13",
                                  fontSize: "12px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                <span style={{ width: "12px", height: "12px", borderRadius: "50%", backgroundColor: cv.hex || "#866951", border: "1px solid rgba(0,0,0,0.2)" }} />
                                <span>{cv.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {catalogSizes.length > 0 && (
                      <div>
                        <label style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: "#866951", marginBottom: "6px" }}>
                          New Size *
                        </label>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                          {catalogSizes.map((szObj) => {
                            const oos = Number(szObj.stock) <= 0;
                            const selected = exchangeSize.toLowerCase() === szObj.size.toLowerCase();
                            return (
                              <button
                                key={szObj.size}
                                type="button"
                                disabled={oos}
                                onClick={() => setExchangeSize(szObj.size)}
                                style={{
                                  padding: "6px 12px",
                                  borderRadius: "8px",
                                  border: selected ? "2px solid #261B13" : "1px solid #CFBEAD",
                                  backgroundColor: oos ? "#F3F4F6" : selected ? "#261B13" : "#FFFFFF",
                                  color: oos ? "#9CA3AF" : selected ? "#FAF7F2" : "#261B13",
                                  fontSize: "12px",
                                  fontWeight: 600,
                                  cursor: oos ? "not-allowed" : "pointer",
                                  textDecoration: oos ? "line-through" : "none",
                                }}
                              >
                                {szObj.size} {oos ? "(Sold Out)" : ""}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                      Replacement Colour / Size *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Ivory White · Size M"
                      value={exchangeReplacement}
                      onChange={(e) => setExchangeReplacement(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: "1px solid #D6C7B7",
                        backgroundColor: "#FAF7F2",
                        fontSize: "13px",
                        color: "#261B13",
                      }}
                    />
                  </div>
                )}

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                    Additional Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Any pickup timing or sizing preference..."
                    value={exchangeDetails}
                    onChange={(e) => setExchangeDetails(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid #D6C7B7",
                      backgroundColor: "#FAF7F2",
                      fontSize: "13px",
                      color: "#261B13",
                      fontFamily: "inherit",
                      resize: "vertical",
                    }}
                  />
                </div>

                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "6px" }}>
                  <button
                    type="button"
                    onClick={() => setSelectedExchangeOrder(null)}
                    style={{
                      height: "40px",
                      padding: "0 18px",
                      fontSize: "13px",
                      fontWeight: 600,
                      borderRadius: "20px",
                      border: "1px solid #D6C7B7",
                      backgroundColor: "transparent",
                      color: "#6E5B4E",
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={submittingExchange}
                    className="avsaraa-btn-primary"
                    style={{
                      height: "40px",
                      padding: "0 22px",
                      fontSize: "13px",
                      opacity: submittingExchange ? 0.7 : 1,
                      cursor: submittingExchange ? "not-allowed" : "pointer",
                    }}
                  >
                    {submittingExchange ? (
                      <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <SpinnerIcon size={14} color="#FAF7F2" />
                        Submitting...
                      </span>
                    ) : (
                      "Submit Exchange Request"
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
