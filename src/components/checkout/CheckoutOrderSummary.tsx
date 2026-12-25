"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import type { User } from "@supabase/supabase-js";
import {
  DeliveryVanIcon,
  ReturnBoxIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  SpinnerIcon,
} from "@/components/Icons";
import { formatINR, resolveProductImage } from "@/lib/productUtils";
import { parseCartItemDisplay } from "@/lib/cartUtils";
import type { CartItem } from "@/context/CartContext";
import type { PaymentMethod } from "@/types/order";
import type { AppliedGiftCardState } from "./types";

interface CheckoutFinancials {
  subtotal: number;
  baseShippingFee: number;
  shippingDiscount: number;
  codSurcharge: number;
  gstAmount: number;
  effectiveGstLabel?: string;
  totalAmount: number;
}

interface CheckoutOrderSummaryProps {
  cartItems: CartItem[];
  totalItems: number;
  financials: CheckoutFinancials;
  appliedCoupon: { code: string; discount_type?: string } | null;
  isFreeDeliveryCoupon: boolean;
  discountAmount: number;
  appliedRewardDiscount: number;
  appliedGiftCard: AppliedGiftCardState | null;
  appliedGiftCardAmount: number;
  setAppliedGiftCard: (card: AppliedGiftCardState | null) => void;
  user: User | null;
  availableRewardPoints: number;
  maxRedeemablePoints: number;
  redeemPointsEnabled: boolean;
  setRedeemPointsEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  giftCardInput: string;
  setGiftCardInput: (val: string) => void;
  validatingGiftCard: boolean;
  giftCardError: string | null;
  onApplyGiftCard: () => void;
  couponError: string | null;
  openCart: () => void;
  submittingOrder: boolean;
  hasValidAddress: boolean;
  paymentMethod: PaymentMethod;
  grandTotal: number;
  onPlaceOrder: () => void;
}

export default function CheckoutOrderSummary({
  cartItems,
  totalItems,
  financials,
  appliedCoupon,
  isFreeDeliveryCoupon,
  discountAmount,
  appliedRewardDiscount,
  appliedGiftCard,
  appliedGiftCardAmount,
  setAppliedGiftCard,
  user,
  availableRewardPoints,
  maxRedeemablePoints,
  redeemPointsEnabled,
  setRedeemPointsEnabled,
  giftCardInput,
  setGiftCardInput,
  validatingGiftCard,
  giftCardError,
  onApplyGiftCard,
  couponError,
  openCart,
  submittingOrder,
  hasValidAddress,
  paymentMethod,
  grandTotal,
  onPlaceOrder,
}: CheckoutOrderSummaryProps) {
  return (
    <div style={{ position: "sticky", top: "24px" }}>
      <div
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: "16px",
          padding: "28px",
          border: "1px solid rgba(38, 27, 19, 0.08)",
          boxShadow: "0 8px 32px rgba(38, 27, 19, 0.05)",
        }}
      >
        <h2
          style={{
            fontFamily: "var(--font-serif), serif",
            fontSize: "19px",
            fontWeight: 600,
            letterSpacing: "0.03em",
            margin: "0 0 16px 0",
            paddingBottom: "12px",
            borderBottom: "1px solid rgba(38, 27, 19, 0.08)",
          }}
        >
          Order Summary ({totalItems} {totalItems === 1 ? "Piece" : "Pieces"})
        </h2>

        <div
          style={{
            maxHeight: "260px",
            overflowY: "auto",
            paddingRight: "4px",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
            marginBottom: "20px",
          }}
        >
          {cartItems.map((item, idx) => {
            const parsed = parseCartItemDisplay(item.product);
            return (
              <div
                key={`${item.product.id}-${idx}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  paddingBottom: "12px",
                  borderBottom: "1px dashed rgba(38, 27, 19, 0.08)",
                }}
              >
                <div
                  style={{
                    position: "relative",
                    width: "56px",
                    height: "70px",
                    borderRadius: "8px",
                    overflow: "hidden",
                    flexShrink: 0,
                    backgroundColor: "#EFECE6",
                  }}
                >
                  <Image
                    src={resolveProductImage(item.product.image_url)}
                    alt={parsed.title}
                    fill
                    sizes="56px"
                    style={{ objectFit: "cover" }}
                  />
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <p
                    style={{
                      fontSize: "13px",
                      fontWeight: 600,
                      margin: 0,
                      color: "#261B13",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {parsed.title}
                  </p>
                  {(parsed.size || parsed.color) && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginTop: "3px" }}>
                      {parsed.size && (
                        <span style={{ fontSize: "10px", padding: "1px 6px", borderRadius: "4px", backgroundColor: "#FAF7F2", border: "1px solid #E2D7CC", color: "#543E2E", fontWeight: 600 }}>
                          {parsed.size}
                        </span>
                      )}
                      {parsed.color && (
                        <span style={{ fontSize: "10px", padding: "1px 6px", borderRadius: "4px", backgroundColor: "#FAF7F2", border: "1px solid #E2D7CC", color: "#543E2E", fontWeight: 600 }}>
                          {parsed.color}
                        </span>
                      )}
                    </div>
                  )}
                  <p style={{ fontSize: "11.5px", color: "#6A584B", margin: "3px 0 0" }}>
                    Qty: {item.quantity} · {formatINR(item.product.price)}
                  </p>
                </div>

                <span style={{ fontSize: "13px", fontWeight: 600, color: "#261B13", flexShrink: 0 }}>
                  {formatINR(item.product.price * item.quantity)}
                </span>
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#5A4535" }}>
            <span>Subtotal</span>
            <span>{formatINR(financials.subtotal)}</span>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#5A4535" }}>
            <span>Shipping</span>
            <span style={{ fontWeight: 600, color: "#261B13" }}>
              {formatINR(financials.baseShippingFee)}
            </span>
          </div>

          {appliedCoupon && isFreeDeliveryCoupon && financials.shippingDiscount > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#1E5E3A", fontWeight: 600 }}>
              <span>Free-shipping promo discount ({appliedCoupon.code})</span>
              <span>−{formatINR(financials.shippingDiscount)}</span>
            </div>
          )}

          {appliedCoupon && !isFreeDeliveryCoupon && discountAmount > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#1E5E3A", fontWeight: 600 }}>
              <span>Promo discount ({appliedCoupon.code})</span>
              <span>−{formatINR(discountAmount)}</span>
            </div>
          )}

          {appliedRewardDiscount > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#1E5E3A", fontWeight: 600 }}>
              <span>Reward Points Redeemed ({appliedRewardDiscount} pts)</span>
              <span>−{formatINR(appliedRewardDiscount)}</span>
            </div>
          )}

          {appliedGiftCard && appliedGiftCardAmount > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#1E5E3A", fontWeight: 600 }}>
              <span>Gift Card ({appliedGiftCard.code})</span>
              <span>−{formatINR(appliedGiftCardAmount)}</span>
            </div>
          )}

          {user && availableRewardPoints > 0 && maxRedeemablePoints > 0 && (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "10px",
                backgroundColor: "#FAF7F2",
                border: "1px solid #E6DACF",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
              }}
            >
              <div>
                <div style={{ fontSize: "12px", fontWeight: 700, color: "#261B13" }}>
                  ✦ Avsaraa Reward Points ({availableRewardPoints.toLocaleString("en-IN")} pts)
                </div>
                <div style={{ fontSize: "11px", color: "#6A584B" }}>
                  Use up to {maxRedeemablePoints.toLocaleString("en-IN")} pts to save {formatINR(maxRedeemablePoints)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRedeemPointsEnabled((prev) => !prev)}
                style={{
                  padding: "5px 10px",
                  borderRadius: "8px",
                  border: "1px solid #261B13",
                  backgroundColor: redeemPointsEnabled ? "#261B13" : "#FFFFFF",
                  color: redeemPointsEnabled ? "#FAF7F2" : "#261B13",
                  fontSize: "11px",
                  fontWeight: 700,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {redeemPointsEnabled ? "✓ Applied" : "Redeem"}
              </button>
            </div>
          )}

          <div
            style={{
              padding: "10px 12px",
              borderRadius: "10px",
              backgroundColor: "#FAF7F2",
              border: "1px solid #E6DACF",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <span style={{ fontSize: "11px", fontWeight: 700, color: "#5A4535", textTransform: "uppercase", letterSpacing: "0.05em" }}>
              Gift Card / Store Credit
            </span>
            {appliedGiftCard ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px", color: "#1E5E3A", fontWeight: 600 }}>
                <span>
                  ✓ {appliedGiftCard.code} (Bal: {formatINR(appliedGiftCard.availableBalance)})
                </span>
                <button
                  type="button"
                  onClick={() => setAppliedGiftCard(null)}
                  style={{ background: "none", border: "none", color: "#866951", textDecoration: "underline", fontSize: "11px", cursor: "pointer" }}
                >
                  Remove
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", gap: "6px" }}>
                <input
                  type="text"
                  value={giftCardInput}
                  onChange={(e) => setGiftCardInput(e.target.value.toUpperCase())}
                  placeholder="AVS-GIFT-XXXXXX"
                  style={{
                    flex: 1,
                    padding: "7px 10px",
                    borderRadius: "7px",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FFFFFF",
                    fontSize: "12px",
                    color: "#261B13",
                  }}
                />
                <button
                  type="button"
                  disabled={validatingGiftCard}
                  onClick={onApplyGiftCard}
                  style={{
                    padding: "7px 12px",
                    borderRadius: "7px",
                    border: "none",
                    backgroundColor: "#261B13",
                    color: "#FAF7F2",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: validatingGiftCard ? "wait" : "pointer",
                  }}
                >
                  {validatingGiftCard ? "..." : "Apply"}
                </button>
              </div>
            )}
            {giftCardError && (
              <span style={{ fontSize: "11px", color: "#B91C1C" }}>{giftCardError}</span>
            )}
          </div>

          {couponError && (
            <div
              style={{
                padding: "8px 10px",
                borderRadius: "8px",
                backgroundColor: "#FEF2F2",
                border: "1px solid #FECACA",
                fontSize: "11.5px",
                color: "#B91C1C",
              }}
            >
              {couponError}
            </div>
          )}

          {!appliedCoupon && (
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={openCart}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  fontSize: "11.5px",
                  color: "#866951",
                  textDecoration: "underline",
                  cursor: "pointer",
                }}
              >
                Have a promo code? Apply in Shopping Bag →
              </button>
            </div>
          )}

          {financials.codSurcharge > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#5A4535" }}>
              <span>Cash on Delivery (COD) Surcharge</span>
              <span style={{ fontWeight: 600, color: "#866951" }}>{formatINR(financials.codSurcharge)}</span>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#866951" }}>
            <span>Inclusive {financials.effectiveGstLabel || "5%"} GST</span>
            <span>
              ₹{financials.gstAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Included)
            </span>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "18px",
              fontWeight: 700,
              color: "#261B13",
              paddingTop: "12px",
              borderTop: "1px solid rgba(38, 27, 19, 0.12)",
              marginTop: "4px",
            }}
          >
            <span>Total</span>
            <span>{formatINR(financials.totalAmount)}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onPlaceOrder}
          disabled={submittingOrder || !hasValidAddress}
          className="avsaraa-btn-primary btn-shine"
          style={{
            width: "100%",
            height: "50px",
            borderRadius: "25px",
            border: "none",
            backgroundColor: !hasValidAddress ? "#866951" : "#261B13",
            color: "#FAF7F2",
            fontSize: "13px",
            fontWeight: 600,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            cursor: submittingOrder || !hasValidAddress ? "not-allowed" : "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "10px",
            transition: "background-color 0.2s ease",
            boxShadow: "0 4px 16px rgba(38, 27, 19, 0.2)",
          }}
        >
          {submittingOrder ? (
            <>
              <SpinnerIcon size={16} color="#FAF7F2" />
              <span>Confirming Your Order...</span>
            </>
          ) : (
            <>
              <ShoppingBagIcon size={16} color="#FAF7F2" />
              <span>
                {grandTotal === 0
                  ? "Confirm Order (Paid via Store Credit / Points)"
                  : paymentMethod === "COD"
                  ? "Place Cash on Delivery Order"
                  : "Place Order & Pay"}{" "}
                · {formatINR(grandTotal)}
              </span>
            </>
          )}
        </button>

        {!hasValidAddress ? (
          <p style={{ textAlign: "center", fontSize: "11px", color: "#866951", margin: "8px 0 0" }}>
            * Please enter or select a delivery address above to confirm your order.
          </p>
        ) : (
          <p style={{ textAlign: "center", fontSize: "11px", color: "#1E5E3A", margin: "8px 0 0", fontWeight: 500 }}>
            ✦ Quick WhatsApp &amp; Email OTP verification may appear to protect your delivery.
          </p>
        )}

        <p style={{ textAlign: "center", fontSize: "11px", color: "#6E5B4E", margin: "12px 0 0", lineHeight: 1.5 }}>
          By placing your order, you agree to Avsaraa&apos;s{" "}
          <Link href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: "#261B13", textDecoration: "underline", fontWeight: 600 }}>
            Terms &amp; Conditions
          </Link>{" "}
          and{" "}
          <Link href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: "#261B13", textDecoration: "underline", fontWeight: 600 }}>
            Privacy Policy
          </Link>
          .
        </p>

        <div
          style={{
            marginTop: "24px",
            paddingTop: "20px",
            borderTop: "1px solid rgba(38, 27, 19, 0.08)",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#5A4535" }}>
            <DeliveryVanIcon size={16} color="#866951" />
            <span>
              {isFreeDeliveryCoupon
                ? "Complimentary Shipping Unlocked via Promo Code"
                : "Insured Pan-India Express Shipping"}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#5A4535" }}>
            <ReturnBoxIcon size={16} color="#866951" />
            <span>7-Day Easy Size &amp; Style Exchange Guarantee</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#5A4535" }}>
            <ShieldCheckIcon size={16} color="#866951" />
            <span>Authentic Handcrafted Masterpieces with Silk Mark Standards</span>
          </div>
        </div>
      </div>
    </div>
  );
}
