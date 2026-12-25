"use client";

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCart } from "@/context/CartContext";
import { Order } from "@/types/order";
import { Product } from "@/types/product";
import {
  formatINR,
  resolveProductImage,
  resolveVariantUnitPrice,
  resolveVariantStock,
  getColorVariantPrimaryImage,
} from "@/lib/productUtils";
import { calculateExchangeAdjustment } from "@/lib/exchangePricing";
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
  onRefreshOrders?: () => Promise<void> | void;
  showToast: (message: string) => void;
}

export default function OrdersAccountTab({
  orders,
  loadingOrders,
  onOrdersUpdate,
  onRefreshOrders,
  showToast,
}: OrdersAccountTabProps) {
  const { addToCart } = useCart();

  // Exchange Portal State
  const [selectedExchangeOrder, setSelectedExchangeOrder] = useState<Order | null>(null);
  const [exchangeMode, setExchangeMode] = useState<"same" | "different">("same");
  const [exchangeReplacementProductId, setExchangeReplacementProductId] = useState("");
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

  // Cancel Order State
  const [selectedCancelOrder, setSelectedCancelOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState("Changed my mind");
  const [cancellingOrder, setCancellingOrder] = useState(false);

  // Edit Shipping Address State
  const [selectedEditOrder, setSelectedEditOrder] = useState<Order | null>(null);
  const [editRecipientName, setEditRecipientName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editAddressLine1, setEditAddressLine1] = useState("");
  const [editAddressLine2, setEditAddressLine2] = useState("");
  const [editLandmark, setEditLandmark] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editState, setEditState] = useState("");
  const [editPostalCode, setEditPostalCode] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editReason, setEditReason] = useState("Updated delivery instructions or address");
  const [savingEditOrder, setSavingEditOrder] = useState(false);
  const [editPhoneOtpSent, setEditPhoneOtpSent] = useState(false);
  const [editPhoneOtpCode, setEditPhoneOtpCode] = useState("");
  const [editPhoneToken, setEditPhoneToken] = useState("");
  const [editPhoneVerifiedDigits, setEditPhoneVerifiedDigits] = useState("");
  const [sendingEditOtp, setSendingEditOtp] = useState(false);
  const [verifyingEditOtp, setVerifyingEditOtp] = useState(false);

  const loadCatalogProducts = async (): Promise<Product[]> => {
    if (exchangeCatalogProducts.length > 0) return exchangeCatalogProducts;
    setLoadingExchangeCatalog(true);
    try {
      const res = await fetch("/api/products");
      const data = await res.json();
      if (data?.success && Array.isArray(data.products)) {
        const prods = data.products as Product[];
        setExchangeCatalogProducts(prods);
        return prods;
      }
    } catch {
      // ignore; fallback behavior still works
    } finally {
      setLoadingExchangeCatalog(false);
    }
    return [];
  };

  const openExchangeModal = async (order: Order) => {
    setSelectedExchangeOrder(order);
    setExchangeMode("same");
    setExchangeReplacementProductId("");
    setExchangeItemIndex(0);
    setExchangeReason("Size too small (Need larger size)");
    const firstItem = order.order_items?.[0];
    setExchangeColor(firstItem?.color || "");
    setExchangeSize(firstItem?.size || "");
    setExchangeReplacement("");
    setExchangeDetails("");

    await loadCatalogProducts();
  };

  const openEditAddressModal = (order: Order) => {
    const snap = order.shipping_address_snapshot;
    setSelectedEditOrder(order);
    setEditRecipientName(snap?.recipient_name || "");
    setEditPhone(snap?.phone_number || "");
    setEditAddressLine1(snap?.address_line1 || "");
    setEditAddressLine2(snap?.address_line2 || "");
    setEditLandmark(snap?.landmark || "");
    setEditCity(snap?.city || "");
    setEditState(snap?.state || "");
    setEditPostalCode(snap?.postal_code || "");
    setEditNotes(order.notes || "");
    setEditReason("Updated delivery address");
    setEditPhoneOtpSent(false);
    setEditPhoneOtpCode("");
    setEditPhoneToken("");
    setEditPhoneVerifiedDigits("");
  };

  // Reorder & Claim Guest Order state
  const [reorderingOrderId, setReorderingOrderId] = useState<string | null>(null);
  const [showClaimBox, setShowClaimBox] = useState(false);
  const [claimOrderNumber, setClaimOrderNumber] = useState("");
  const [claimingOrder, setClaimingOrder] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  const handleClaimOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNum = claimOrderNumber.trim().toUpperCase();
    if (!cleanNum) {
      setClaimError("Please enter your Order Number (e.g. AVS-20261216-XXXX).");
      return;
    }
    setClaimingOrder(true);
    setClaimError(null);
    try {
      const res = await fetch("/api/customer/claim-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber: cleanNum }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setClaimError(data.error || "Could not link order to your account.");
        return;
      }
      if (data.order) {
        const claimed = data.order as Order;
        if (!orders.some((o) => o.id === claimed.id)) {
          onOrdersUpdate([claimed, ...orders]);
        }
      }
      if (onRefreshOrders) {
        await onRefreshOrders();
      }
      setClaimOrderNumber("");
      setShowClaimBox(false);
      showToast(data.message || "Guest order linked to your account!");
    } catch {
      setClaimError("Network error while claiming order.");
    } finally {
      setClaimingOrder(false);
    }
  };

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

    if (exchangeMode === "different" && !exchangeReplacementProductId) {
      showToast("Please select a replacement piece.");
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
          requested_product_id: exchangeMode === "different" ? exchangeReplacementProductId : undefined,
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

      if (data.requiresTopUp && data.topUp) {
        const targetOrder = selectedExchangeOrder;
        const topUpInfo = data.topUp as {
          amount: number;
          paise: number;
          currency: string;
          razorpayOrderId: string;
          keyId: string;
          sandboxMode?: boolean;
          sandboxPaymentId?: string;
          sandboxSignature?: string;
        };

        const verifyTopUp = async (payload: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          const verifyRes = await fetch(`/api/orders/${targetOrder.id}/exchange/verify-topup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const verifyData = await verifyRes.json();
          if (!verifyRes.ok || !verifyData.success) {
            throw new Error(verifyData.message || "Top-up payment verification failed.");
          }
          onOrdersUpdate(
            orders.map((ord) =>
              ord.id === targetOrder.id
                ? {
                    ...ord,
                    order_status: "Exchange Requested",
                    notes: verifyData.order?.notes || ord.notes,
                    shipping_address_snapshot:
                      verifyData.order?.shipping_address_snapshot || ord.shipping_address_snapshot,
                  }
                : ord
            )
          );
          showToast(
            `Top-up of ₹${Number(topUpInfo.amount).toLocaleString("en-IN")} paid! Exchange request sent for admin approval.`
          );
          setSelectedExchangeOrder(null);
          setExchangeMode("same");
          setExchangeReplacementProductId("");
          setExchangeReplacement("");
          setExchangeDetails("");
        };

        // Keep delivered snapshot in state while awaiting top-up completion
        onOrdersUpdate(
          orders.map((ord) =>
            ord.id === targetOrder.id
              ? {
                  ...ord,
                  shipping_address_snapshot:
                    data.order?.shipping_address_snapshot || ord.shipping_address_snapshot,
                }
              : ord
          )
        );

        if (topUpInfo.sandboxMode && topUpInfo.sandboxPaymentId && topUpInfo.sandboxSignature) {
          await verifyTopUp({
            razorpay_order_id: topUpInfo.razorpayOrderId,
            razorpay_payment_id: topUpInfo.sandboxPaymentId,
            razorpay_signature: topUpInfo.sandboxSignature,
          });
          return;
        }

        const loaded = await new Promise<boolean>((resolve) => {
          if (typeof window !== "undefined" && (window as unknown as { Razorpay?: unknown }).Razorpay) {
            resolve(true);
            return;
          }
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.async = true;
          script.onload = () => resolve(Boolean((window as unknown as { Razorpay?: unknown }).Razorpay));
          script.onerror = () => {
            script.remove();
            resolve(false);
          };
          document.body.appendChild(script);
        });

        if (!loaded) {
          throw new Error("Could not load Razorpay checkout. Please disable ad-blockers and try again.");
        }

        type RazorpayCtor = new (opts: Record<string, unknown>) => {
          open: () => void;
          on: (event: string, cb: () => void) => void;
        };
        const RazorpayModal = (window as unknown as { Razorpay: RazorpayCtor }).Razorpay;
        const rzp = new RazorpayModal({
          key: topUpInfo.keyId,
          amount: topUpInfo.paise,
          currency: topUpInfo.currency || "INR",
          order_id: topUpInfo.razorpayOrderId,
          name: "AVSARAA",
          description: `Exchange Price Difference · #${targetOrder.order_number}`,
          prefill: {
            name: targetOrder.shipping_address_snapshot?.recipient_name || "",
            email: targetOrder.shipping_address_snapshot?.email || "",
            contact: targetOrder.shipping_address_snapshot?.phone_number || "",
          },
          theme: { color: "#261B13" },
          modal: {
            ondismiss: () => {
              showToast(
                "Top-up payment cancelled. Your order remains Delivered and you can retry anytime."
              );
            },
          },
          handler: (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            void verifyTopUp(response).catch((verifyErr) => {
              showToast(
                verifyErr instanceof Error
                  ? verifyErr.message
                  : "Payment received, verification pending. Do not pay again."
              );
            });
          },
        });
        rzp.open();
        return;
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

      if (data.storeCredit?.code) {
        showToast(
          `7-Day Exchange requested! Store credit ${data.storeCredit.code} (₹${Number(data.storeCredit.amount || 0).toLocaleString("en-IN")}) issued.`
        );
      } else {
        showToast("7-Day Exchange request sent for admin approval.");
      }
      setSelectedExchangeOrder(null);
      setExchangeMode("same");
      setExchangeReplacementProductId("");
      setExchangeReplacement("");
      setExchangeDetails("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error submitting exchange request.";
      showToast(msg);
    } finally {
      setSubmittingExchange(false);
    }
  };

  const handleConfirmCancelOrder = async () => {
    if (!selectedCancelOrder) return;
    setCancellingOrder(true);
    try {
      const res = await fetch(`/api/orders/${selectedCancelOrder.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: cancelReason }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Could not cancel order.");
      }
      onOrdersUpdate(
        orders.map((ord) =>
          ord.id === selectedCancelOrder.id
            ? {
                ...ord,
                order_status: "Cancelled",
                notes: data.order?.notes || ord.notes,
              }
            : ord
        )
      );
      if (onRefreshOrders) {
        await onRefreshOrders();
      }
      showToast(data.message || "Order cancelled successfully.");
      setSelectedCancelOrder(null);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to cancel order.");
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleSendEditPhoneOtp = async () => {
    if (!editPhone.trim()) {
      showToast("Please enter a valid mobile number first.");
      return;
    }
    setSendingEditOtp(true);
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact: editPhone.trim(), channel: "whatsapp" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not send WhatsApp OTP.");
      }
      setEditPhoneOtpSent(true);
      showToast("WhatsApp OTP sent to your new phone number.");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to send OTP.");
    } finally {
      setSendingEditOtp(false);
    }
  };

  const handleVerifyEditPhoneOtp = async () => {
    if (!editPhoneOtpCode.trim()) {
      showToast("Enter the 6-digit OTP sent to your new number.");
      return;
    }
    setVerifyingEditOtp(true);
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contact: editPhone.trim(),
          otp: editPhoneOtpCode.trim(),
          purpose: "order_phone",
        }),
      });
      const data = await res.json();
      const verifiedToken = data.verificationToken || data.token;
      if (!res.ok || !data.success || !verifiedToken) {
        throw new Error(data.error || "Invalid or expired OTP.");
      }
      const digits = editPhone.replace(/\D/g, "").slice(-10);
      setEditPhoneToken(verifiedToken);
      setEditPhoneVerifiedDigits(digits);
      showToast("New phone number verified.");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to verify OTP.");
    } finally {
      setVerifyingEditOtp(false);
    }
  };

  const handleSaveEditOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEditOrder) return;

    if (!/^[1-9][0-9]{5}$/.test(editPostalCode.trim())) {
      showToast("Please enter a valid 6-digit Indian PIN code.");
      return;
    }

    const origDigits = String(selectedEditOrder.shipping_address_snapshot?.phone_number || "")
      .replace(/\D/g, "")
      .slice(-10);
    const nextDigits = editPhone.replace(/\D/g, "").slice(-10);
    const phoneChanged = Boolean(origDigits && nextDigits !== origDigits);
    if (phoneChanged && (!editPhoneToken || editPhoneVerifiedDigits !== nextDigits)) {
      showToast("Please verify your new phone number with WhatsApp OTP before saving.");
      return;
    }

    setSavingEditOrder(true);
    try {
      const res = await fetch(`/api/orders/${selectedEditOrder.id}/edit`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: editReason.trim() || "Customer address update",
          notes: editNotes.trim() || null,
          phone_token: phoneChanged ? editPhoneToken : undefined,
          shipping_address_snapshot: {
            ...selectedEditOrder.shipping_address_snapshot,
            recipient_name: editRecipientName.trim(),
            phone_number: editPhone.trim(),
            address_line1: editAddressLine1.trim(),
            address_line2: editAddressLine2.trim() || null,
            landmark: editLandmark.trim() || null,
            city: editCity.trim(),
            state: editState.trim(),
            postal_code: editPostalCode.trim(),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Could not update delivery details.");
      }

      onOrdersUpdate(
        orders.map((ord) =>
          ord.id === selectedEditOrder.id
            ? {
                ...ord,
                notes: data.order?.notes ?? editNotes.trim(),
                shipping_address_snapshot:
                  data.order?.shipping_address_snapshot ?? {
                    ...ord.shipping_address_snapshot,
                    recipient_name: editRecipientName.trim(),
                    phone_number: editPhone.trim(),
                    address_line1: editAddressLine1.trim(),
                    address_line2: editAddressLine2.trim() || null,
                    landmark: editLandmark.trim() || null,
                    city: editCity.trim(),
                    state: editState.trim(),
                    postal_code: editPostalCode.trim(),
                  },
              }
            : ord
        )
      );
      if (onRefreshOrders) {
        await onRefreshOrders();
      }
      showToast("Delivery address updated successfully.");
      setSelectedEditOrder(null);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to update order.");
    } finally {
      setSavingEditOrder(false);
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

      const catalog = await loadCatalogProducts();
      const catalogMap = new Map(catalog.map((p) => [p.id, p]));

      let addedCount = 0;
      let skippedCount = 0;

      for (const item of items) {
        const productId = item.product_id?.trim();
        if (!productId) {
          skippedCount += 1;
          continue;
        }
        const liveProd = catalogMap.get(productId);
        if (!liveProd && catalog.length > 0) {
          skippedCount += 1;
          continue;
        }

        const sizeLabel =
          item.size && item.size !== "Standard Size" && item.size !== "Standard" ? item.size : "";
        const colorLabel = item.color && item.color !== "Default" ? item.color : "";
        const variantSuffix = [sizeLabel, colorLabel].filter(Boolean).join(" · ");
        const baseName = liveProd?.name || item.product_name;
        const fullName =
          variantSuffix && !baseName.includes(`· ${sizeLabel || colorLabel}`)
            ? `${baseName} · ${variantSuffix}`
            : baseName;

        const liveStock = liveProd
          ? resolveVariantStock(liveProd, colorLabel || undefined, sizeLabel || undefined)
          : null;
        if (liveProd && !liveProd.pre_order && liveStock !== null && liveStock <= 0) {
          skippedCount += 1;
          continue;
        }

        const unitPrice = liveProd
          ? resolveVariantUnitPrice(liveProd, colorLabel || undefined, sizeLabel || undefined)
          : item.unit_price;
        const matchedColorVar = liveProd?.color_variants?.find(
          (cv) => colorLabel && cv.name.toLowerCase() === colorLabel.toLowerCase()
        );
        const liveImage = resolveProductImage(
          getColorVariantPrimaryImage(matchedColorVar) || liveProd?.image_url || item.image_url
        );

        const maxQty =
          liveProd?.pre_order || liveStock === null
            ? item.quantity
            : Math.min(item.quantity, liveStock);

        const ok = addToCart(
          {
            ...(liveProd || {}),
            id: productId,
            name: fullName,
            price: unitPrice,
            image_url: liveImage,
            category: liveProd?.category || "Occasion Wear",
            description: liveProd?.description || "",
            color_variants:
              liveProd?.color_variants ||
              (colorLabel ? [{ name: colorLabel, hex: "#261B13", image_url: liveImage }] : []),
            available_sizes: liveProd?.available_sizes || [item.size || "Standard Size"],
            stock_count: liveStock ?? liveProd?.stock_count ?? 10,
            selectedSize: item.size || "Standard Size",
            selectedColor: colorLabel || undefined,
            tailoredBlouse: item.tailored_blouse,
          } as Product,
          Math.max(1, maxQty)
        );
        if (ok) addedCount += 1;
        else skippedCount += 1;
      }

      if (addedCount === 0) {
        showToast("Sorry, items from this order are currently sold out or discontinued.");
      } else {
        showToast(
          skippedCount > 0
            ? `Added ${addedCount} available item(s) to your bag (${skippedCount} sold-out/discontinued skipped).`
            : `Added ${addedCount} item(s) from order ${order.order_number} to your bag.`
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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "16px" }}>
        <div>
          <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", display: "block" }}>
            PURCHASE HISTORY
          </span>
          <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", color: "#261B13", margin: 0 }}>
            My Orders ({orders.length})
          </h3>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => {
              setShowClaimBox((prev) => !prev);
              setClaimError(null);
            }}
            className="avsaraa-btn-outline"
            style={{ height: "36px", padding: "0 14px", fontSize: "12px", width: "auto" }}
          >
            {showClaimBox ? "Close" : "+ Link Guest Order"}
          </button>

          <Link
            href="/"
            className="avsaraa-btn-outline"
            style={{ height: "36px", padding: "0 16px", fontSize: "12px", width: "auto" }}
          >
            Explore Collection
          </Link>
        </div>
      </div>

      {showClaimBox && (
        <form
          onSubmit={handleClaimOrder}
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #DFD0C2",
            borderRadius: "14px",
            padding: "14px 16px",
            marginBottom: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ fontSize: "12.5px", fontWeight: 600, color: "#261B13" }}>
            Placed an order as a guest before signing in? Enter the Order Number to add it here.
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input
              type="text"
              placeholder="Order Number (e.g. AVS-20261216-1234)"
              value={claimOrderNumber}
              onChange={(e) => setClaimOrderNumber(e.target.value)}
              style={{
                flex: 1,
                minWidth: "210px",
                height: "40px",
                padding: "0 12px",
                borderRadius: "8px",
                border: "1px solid #CFBEAD",
                fontSize: "13px",
                backgroundColor: "#FAF7F2",
              }}
            />
            <button
              type="submit"
              disabled={claimingOrder}
              className="avsaraa-btn-primary"
              style={{ height: "40px", padding: "0 18px", fontSize: "12px", width: "auto" }}
            >
              {claimingOrder ? "Linking..." : "Link Order"}
            </button>
          </div>
          {claimError && (
            <p style={{ margin: 0, fontSize: "12px", color: "#9A2226" }}>{claimError}</p>
          )}
        </form>
      )}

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
              snapWithDelivery?.delivered_at ||
              (order as Order & { delivered_at?: string | null }).delivered_at ||
              order.updated_at ||
              order.created_at
            ).getTime();
            const daysSinceDelivery = (now - deliveryTimestamp) / (1000 * 60 * 60 * 24);
            const canRequestExchange =
              order.order_status === "Delivered" &&
              daysSinceDelivery <= 7;
            const isCancellableWindow = ["Pending", "Confirmed", "Processing"].includes(order.order_status);
            const canCancelOrder = isCancellableWindow && order.payment_status !== "Paid";
            const isPrepaidUnshipped = isCancellableWindow && order.payment_status === "Paid";
            const canEditAddress = ["Pending", "Confirmed"].includes(order.order_status);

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

                    {canEditAddress && (
                      <button
                        type="button"
                        onClick={() => openEditAddressModal(order)}
                        style={{
                          height: "36px",
                          padding: "0 14px",
                          fontSize: "12px",
                          fontWeight: 600,
                          borderRadius: "18px",
                          border: "1px solid #C8B49B",
                          backgroundColor: "#FFFFFF",
                          color: "#261B13",
                          cursor: "pointer",
                        }}
                      >
                        Edit Address
                      </button>
                    )}

                    {canCancelOrder && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCancelOrder(order);
                          setCancelReason("Changed my mind");
                        }}
                        style={{
                          height: "36px",
                          padding: "0 14px",
                          fontSize: "12px",
                          fontWeight: 600,
                          borderRadius: "18px",
                          border: "1px solid #E4B4B8",
                          backgroundColor: "rgba(220, 53, 69, 0.06)",
                          color: "#B42318",
                          cursor: "pointer",
                        }}
                      >
                        Cancel Order
                      </button>
                    )}

                    {isPrepaidUnshipped && (
                      <span
                        title="Prepaid orders are non-refundable and eligible for 7-day exchange upon delivery."
                        style={{
                          height: "36px",
                          padding: "0 12px",
                          fontSize: "11px",
                          fontWeight: 600,
                          borderRadius: "18px",
                          border: "1px solid #E8DED3",
                          backgroundColor: "#FAF7F2",
                          color: "#866951",
                          display: "inline-flex",
                          alignItems: "center",
                        }}
                      >
                        Exchange Only (Prepaid)
                      </span>
                    )}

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
        const paidUnitPrice = Number(selectedItem?.unit_price || 0);
        const orderSnap = (selectedExchangeOrder.shipping_address_snapshot || {}) as unknown as Record<string, unknown>;
        const orderGiftCardAmount = Number(
          (selectedExchangeOrder as { gift_card_amount?: number }).gift_card_amount ??
            orderSnap.gift_card_amount ??
            0
        );
        const eligibleDifferentProducts = exchangeCatalogProducts.filter(
          (p) => p.id !== selectedItem?.product_id && Number(p.price) > 0
        );
        const matchedCatalogProduct =
          exchangeMode === "different"
            ? exchangeCatalogProducts.find((p) => p.id === exchangeReplacementProductId)
            : selectedItem?.product_id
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
        const replacementUnitPrice = matchedCatalogProduct
          ? resolveVariantUnitPrice(matchedCatalogProduct, exchangeColor, exchangeSize)
          : paidUnitPrice;
        const exchangeAdj =
          exchangeMode === "different" && Boolean(matchedCatalogProduct)
            ? calculateExchangeAdjustment({
                paidUnitPrice,
                replacementUnitPrice,
                quantity: Number(selectedItem?.quantity || 1),
                orderSubtotal: Number(selectedExchangeOrder.subtotal || 0),
                orderDiscountAmount: Number(selectedExchangeOrder.discount_amount || 0),
                giftCardAmount: orderGiftCardAmount,
              })
            : calculateExchangeAdjustment({
                paidUnitPrice,
                replacementUnitPrice: paidUnitPrice,
                quantity: Number(selectedItem?.quantity || 1),
              });
        const storeCreditPerUnit = exchangeAdj.storeCreditPerUnit;
        const storeCreditTotal = exchangeAdj.storeCreditTotal;
        const topUpPerUnit = exchangeAdj.topUpPerUnit;
        const topUpTotal = exchangeAdj.topUpTotal;
        const hasCouponAdjustedPaidPrice =
          exchangeAdj.effectivePaidUnitPrice > 0 &&
          exchangeAdj.effectivePaidUnitPrice < exchangeAdj.paidUnitPrice;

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
                {/* Exchange Type Toggle: Same Piece vs Different Design (Equal or Lower Value) */}
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                    Replacement Option
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <button
                      type="button"
                      onClick={() => {
                        setExchangeMode("same");
                        setExchangeReplacementProductId("");
                        setExchangeColor(selectedItem?.color || "");
                        setExchangeSize(selectedItem?.size || "");
                      }}
                      style={{
                        padding: "9px 10px",
                        borderRadius: "10px",
                        border: exchangeMode === "same" ? "2px solid #261B13" : "1px solid #D6C7B7",
                        backgroundColor: exchangeMode === "same" ? "#261B13" : "#FAF7F2",
                        color: exchangeMode === "same" ? "#FAF7F2" : "#261B13",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Same Piece (Size / Colour)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExchangeMode("different");
                        const firstAlt = eligibleDifferentProducts[0];
                        if (firstAlt) {
                          setExchangeReplacementProductId(firstAlt.id);
                          const firstCol = firstAlt.color_variants?.[0];
                          setExchangeColor(firstCol?.name || "");
                          setExchangeSize(
                            firstCol?.sizes?.find((s) => s.stock > 0)?.size ||
                              firstAlt.available_sizes?.[0] ||
                              "Standard"
                          );
                        } else {
                          setExchangeReplacementProductId("");
                          setExchangeColor("");
                          setExchangeSize("");
                        }
                      }}
                      style={{
                        padding: "9px 10px",
                        borderRadius: "10px",
                        border: exchangeMode === "different" ? "2px solid #261B13" : "1px solid #D6C7B7",
                        backgroundColor: exchangeMode === "different" ? "#261B13" : "#FAF7F2",
                        color: exchangeMode === "different" ? "#FAF7F2" : "#261B13",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Different Design (Credit or Top-Up)
                    </button>
                  </div>
                </div>

                {exchangeMode === "different" && (
                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                      Select Replacement Piece *
                    </label>
                    {eligibleDifferentProducts.length > 0 ? (
                      <select
                        required
                        value={exchangeReplacementProductId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setExchangeReplacementProductId(nextId);
                          const prod = eligibleDifferentProducts.find((p) => p.id === nextId);
                          const firstCol = prod?.color_variants?.[0];
                          setExchangeColor(firstCol?.name || "");
                          setExchangeSize(
                            firstCol?.sizes?.find((s) => s.stock > 0)?.size ||
                              prod?.available_sizes?.[0] ||
                              "Standard"
                          );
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
                        <option value="">Select a replacement design...</option>
                        {eligibleDifferentProducts.map((p) => {
                          const optAdj = calculateExchangeAdjustment({
                            paidUnitPrice,
                            replacementUnitPrice: Number(p.price),
                            quantity: Number(selectedItem?.quantity || 1),
                            orderSubtotal: Number(selectedExchangeOrder.subtotal || 0),
                            orderDiscountAmount: Number(selectedExchangeOrder.discount_amount || 0),
                            giftCardAmount: orderGiftCardAmount,
                          });
                          const deltaTag =
                            optAdj.direction === "higher"
                              ? ` (+₹${optAdj.topUpTotal.toLocaleString("en-IN")} top-up)`
                              : optAdj.direction === "lower"
                              ? ` (₹${optAdj.storeCreditTotal.toLocaleString("en-IN")} store credit)`
                              : " (even exchange)";
                          return (
                            <option key={p.id} value={p.id}>
                              {p.name} — ₹{Number(p.price).toLocaleString("en-IN")}{deltaTag}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <div style={{ padding: "10px 12px", borderRadius: "8px", backgroundColor: "#FFF7ED", border: "1px solid #FED7AA", fontSize: "12px", color: "#9A3412" }}>
                        No other catalog pieces are currently available for exchange. Please switch to Same Piece exchange.
                      </div>
                    )}
                  </div>
                )}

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

                {storeCreditTotal > 0 && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "10px",
                      backgroundColor: "#ECFDF5",
                      border: "1px solid #A7F3D0",
                      fontSize: "12px",
                      color: "#065F46",
                      lineHeight: 1.5,
                    }}
                  >
                    <strong>AVSARAA Store Credit Notice:</strong> Based on your net paid price of{" "}
                    <strong>{formatINR(exchangeAdj.effectivePaidUnitPrice)}</strong>
                    {hasCouponAdjustedPaidPrice ? " (after order discount)" : ""}, the replacement costs{" "}
                    <strong>{formatINR(storeCreditPerUnit)}</strong> less per item. An automatic Store Credit gift card for{" "}
                    <strong>{formatINR(storeCreditTotal)}</strong> will be issued on approval (no cash or bank refunds).
                  </div>
                )}

                {topUpTotal > 0 && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "10px",
                      backgroundColor: "#FFFBEB",
                      border: "1px solid #FDE68A",
                      fontSize: "12px",
                      color: "#92400E",
                      lineHeight: 1.5,
                    }}
                  >
                    <strong>Price Difference Top-Up:</strong> Based on your net paid price of{" "}
                    <strong>{formatINR(exchangeAdj.effectivePaidUnitPrice)}</strong>
                    {hasCouponAdjustedPaidPrice ? " (after order discount)" : ""}, the replacement costs{" "}
                    <strong>{formatINR(topUpPerUnit)}</strong> more per item. Total top-up payable online via Razorpay:{" "}
                    <strong>{formatINR(topUpTotal)}</strong>. Your exchange will be sent for admin approval right after payment.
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
                      opacity: submittingExchange ? 0.6 : 1,
                      cursor: submittingExchange ? "not-allowed" : "pointer",
                    }}
                  >
                    {submittingExchange ? (
                      <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <SpinnerIcon size={14} color="#FAF7F2" />
                        {topUpTotal > 0 ? "Opening Payment..." : "Submitting..."}
                      </span>
                    ) : topUpTotal > 0 ? (
                      `Pay ${formatINR(topUpTotal)} & Submit Exchange →`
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

      {/* Cancel Unpaid / COD Order Modal */}
      {selectedCancelOrder && (
        <div
          style={{
            position: "fixed",
            inset: 0,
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
              maxWidth: "460px",
              width: "100%",
              padding: "26px 24px",
              boxShadow: "0 20px 40px rgba(38, 27, 19, 0.2)",
              border: "1px solid #E8DED3",
              position: "relative",
            }}
          >
            <button
              type="button"
              onClick={() => setSelectedCancelOrder(null)}
              style={{
                position: "absolute",
                top: "18px",
                right: "18px",
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "#8E7D70",
              }}
            >
              <CloseIcon size={20} />
            </button>
            <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "20px", color: "#261B13", margin: "0 0 8px" }}>
              Cancel Order {selectedCancelOrder.order_number}?
            </h3>
            <p style={{ fontSize: "13px", color: "#6E5B4E", lineHeight: 1.5, margin: "0 0 16px" }}>
              Reserved inventory, coupons, and gift card / wallet balances will be restored automatically.
            </p>
            <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
              Cancellation Reason
            </label>
            <select
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              style={{
                width: "100%",
                padding: "10px 12px",
                borderRadius: "8px",
                border: "1px solid #D6C7B7",
                backgroundColor: "#FAF7F2",
                fontSize: "13px",
                color: "#261B13",
                marginBottom: "18px",
              }}
            >
              <option value="Changed my mind">Changed my mind</option>
              <option value="Ordered wrong size or colour">Ordered wrong size or colour</option>
              <option value="Need to update shipping address">Need to update shipping address</option>
              <option value="Delivery timeline longer than needed">Delivery timeline longer than needed</option>
            </select>
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => setSelectedCancelOrder(null)}
                style={{
                  height: "38px",
                  padding: "0 16px",
                  borderRadius: "19px",
                  border: "1px solid #D6C7B7",
                  backgroundColor: "transparent",
                  color: "#6E5B4E",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={() => void handleConfirmCancelOrder()}
                style={{
                  height: "38px",
                  padding: "0 18px",
                  borderRadius: "19px",
                  border: "none",
                  backgroundColor: "#B42318",
                  color: "#FFFFFF",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: cancellingOrder ? "not-allowed" : "pointer",
                  opacity: cancellingOrder ? 0.7 : 1,
                }}
              >
                {cancellingOrder ? "Cancelling..." : "Confirm Cancel"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Delivery Address Modal */}
      {selectedEditOrder && (() => {
        const origPhoneDigits = String(selectedEditOrder.shipping_address_snapshot?.phone_number || "")
          .replace(/\D/g, "")
          .slice(-10);
        const nextPhoneDigits = editPhone.replace(/\D/g, "").slice(-10);
        const phoneNumberChanged = Boolean(origPhoneDigits && nextPhoneDigits !== origPhoneDigits);
        const phoneVerifiedForNext = Boolean(editPhoneToken && editPhoneVerifiedDigits === nextPhoneDigits);

        return (
          <div
            style={{
              position: "fixed",
              inset: 0,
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
                padding: "26px 24px",
                boxShadow: "0 20px 40px rgba(38, 27, 19, 0.2)",
                border: "1px solid #E8DED3",
                position: "relative",
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedEditOrder(null)}
                style={{
                  position: "absolute",
                  top: "18px",
                  right: "18px",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: "#8E7D70",
                }}
              >
                <CloseIcon size={20} />
              </button>
              <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "20px", color: "#261B13", margin: "0 0 6px" }}>
                Edit Delivery Details · {selectedEditOrder.order_number}
              </h3>
              <p style={{ fontSize: "12.5px", color: "#6E5B4E", margin: "0 0 16px" }}>
                Available while your order has not yet been dispatched.
              </p>

              <form onSubmit={handleSaveEditOrder} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                      Recipient Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={editRecipientName}
                      onChange={(e) => setEditRecipientName(e.target.value)}
                      style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                      Mobile Number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                    />
                  </div>
                </div>

                {phoneNumberChanged && (
                  <div style={{ padding: "10px 12px", borderRadius: "10px", backgroundColor: phoneVerifiedForNext ? "#ECFDF5" : "#FFFBEB", border: `1px solid ${phoneVerifiedForNext ? "#A7F3D0" : "#FDE68A"}`, fontSize: "12px" }}>
                    {phoneVerifiedForNext ? (
                      <span style={{ color: "#065F46", fontWeight: 600 }}>New phone number verified via WhatsApp OTP.</span>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <span style={{ color: "#92400E" }}>
                          Changing your mobile number requires WhatsApp OTP verification.
                        </span>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                          <button
                            type="button"
                            disabled={sendingEditOtp}
                            onClick={() => void handleSendEditPhoneOtp()}
                            style={{ padding: "6px 12px", borderRadius: "8px", border: "1px solid #261B13", backgroundColor: "#261B13", color: "#FAF7F2", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}
                          >
                            {sendingEditOtp ? "Sending..." : editPhoneOtpSent ? "Resend OTP" : "Send WhatsApp OTP"}
                          </button>
                          {editPhoneOtpSent && (
                            <>
                              <input
                                type="text"
                                placeholder="6-digit OTP"
                                value={editPhoneOtpCode}
                                onChange={(e) => setEditPhoneOtpCode(e.target.value)}
                                style={{ width: "110px", padding: "6px 8px", borderRadius: "8px", border: "1px solid #D6C7B7", fontSize: "12px" }}
                              />
                              <button
                                type="button"
                                disabled={verifyingEditOtp}
                                onClick={() => void handleVerifyEditPhoneOtp()}
                                style={{ padding: "6px 12px", borderRadius: "8px", border: "1px solid #866951", backgroundColor: "#FFFFFF", color: "#866951", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}
                              >
                                {verifyingEditOtp ? "Verifying..." : "Verify"}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    Address Line 1 *
                  </label>
                  <input
                    type="text"
                    required
                    value={editAddressLine1}
                    onChange={(e) => setEditAddressLine1(e.target.value)}
                    style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                      Address Line 2
                    </label>
                    <input
                      type="text"
                      value={editAddressLine2}
                      onChange={(e) => setEditAddressLine2(e.target.value)}
                      style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                      Landmark
                    </label>
                    <input
                      type="text"
                      value={editLandmark}
                      onChange={(e) => setEditLandmark(e.target.value)}
                      style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 110px", gap: "10px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                      City *
                    </label>
                    <input
                      type="text"
                      required
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                      State *
                    </label>
                    <input
                      type="text"
                      required
                      value={editState}
                      onChange={(e) => setEditState(e.target.value)}
                      style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                      PIN Code *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={editPostalCode}
                      onChange={(e) => setEditPostalCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    Order / Delivery Notes
                  </label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Gate code, preferred delivery time..."
                    style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid #D6C7B7", backgroundColor: "#FAF7F2", fontSize: "13px" }}
                  />
                </div>

                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "6px" }}>
                  <button
                    type="button"
                    onClick={() => setSelectedEditOrder(null)}
                    style={{ height: "38px", padding: "0 16px", borderRadius: "19px", border: "1px solid #D6C7B7", backgroundColor: "transparent", color: "#6E5B4E", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEditOrder || (phoneNumberChanged && !phoneVerifiedForNext)}
                    className="avsaraa-btn-primary"
                    style={{
                      height: "38px",
                      padding: "0 20px",
                      fontSize: "13px",
                      opacity: savingEditOrder || (phoneNumberChanged && !phoneVerifiedForNext) ? 0.6 : 1,
                      cursor: savingEditOrder || (phoneNumberChanged && !phoneVerifiedForNext) ? "not-allowed" : "pointer",
                    }}
                  >
                    {savingEditOrder ? "Saving..." : "Save Changes"}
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
