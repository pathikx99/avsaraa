"use client";

import React from "react";
import type { User } from "@supabase/supabase-js";
import { PhoneIcon, PlusIcon, SpinnerIcon } from "@/components/Icons";
import { ALL_INDIAN_STATES } from "@/lib/pincodeLookup";
import type { CheckoutAddressItem, NewAddressDraft } from "./types";

interface CheckoutAddressSectionProps {
  user: User | null;
  addresses: CheckoutAddressItem[];
  selectedAddressId: string | null;
  setSelectedAddressId: (id: string) => void;
  loadingAddresses: boolean;
  isAddingNewAddress: boolean;
  setIsAddingNewAddress: (value: boolean) => void;
  savingAddress: boolean;
  newAddress: NewAddressDraft;
  setNewAddress: React.Dispatch<React.SetStateAction<NewAddressDraft>>;
  pinLookupLoading: boolean;
  isNewAddressPinValid: boolean;
  verifiedAuthEmail: string | null;
  checkoutEmail: string;
  setCheckoutEmail: (value: string) => void;
  onPinChange: (rawVal: string) => void;
  onSaveAddress: (e: React.FormEvent) => void;
}

export default function CheckoutAddressSection({
  user,
  addresses,
  selectedAddressId,
  setSelectedAddressId,
  loadingAddresses,
  isAddingNewAddress,
  setIsAddingNewAddress,
  savingAddress,
  newAddress,
  setNewAddress,
  pinLookupLoading,
  isNewAddressPinValid,
  verifiedAuthEmail,
  checkoutEmail,
  setCheckoutEmail,
  onPinChange,
  onSaveAddress,
}: CheckoutAddressSectionProps) {
  return (
    <div
      style={{
        backgroundColor: "#FFFFFF",
        borderRadius: "16px",
        padding: "28px",
        border: "1px solid rgba(38, 27, 19, 0.08)",
        boxShadow: "0 4px 20px rgba(38, 27, 19, 0.03)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "20px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              backgroundColor: "#261B13",
              color: "#FAF7F2",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "14px",
              fontWeight: 600,
            }}
          >
            1
          </div>
          <h2
            style={{
              fontFamily: "var(--font-serif), serif",
              fontSize: "19px",
              fontWeight: 600,
              letterSpacing: "0.03em",
              margin: 0,
            }}
          >
            Delivery Destination
          </h2>
        </div>

        {!isAddingNewAddress && addresses.length > 0 && (
          <button
            type="button"
            onClick={() => setIsAddingNewAddress(true)}
            style={{
              background: "none",
              border: "none",
              color: "#866951",
              fontSize: "12px",
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "4px",
            }}
          >
            <PlusIcon size={14} color="#866951" />
            <span>Add New</span>
          </button>
        )}
      </div>

      {loadingAddresses ? (
        <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "16px 0" }}>
          <SpinnerIcon size={18} color="#866951" />
          <span style={{ fontSize: "13px", color: "#866951" }}>
            Loading saved addresses...
          </span>
        </div>
      ) : (
        <>
          {!isAddingNewAddress && addresses.length > 0 && (
            <div role="radiogroup" aria-label="Saved Delivery Addresses" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {addresses.map((addr) => {
                const isSelected = selectedAddressId === addr.id;
                return (
                  <div
                    key={addr.id}
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={0}
                    onClick={() => setSelectedAddressId(addr.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedAddressId(addr.id);
                      }
                    }}
                    style={{
                      border: isSelected
                        ? "2px solid #261B13"
                        : "1px solid rgba(38, 27, 19, 0.12)",
                      borderRadius: "12px",
                      padding: "16px",
                      cursor: "pointer",
                      backgroundColor: isSelected ? "rgba(197, 168, 128, 0.08)" : "#FFFFFF",
                      transition: "all 0.2s ease",
                      position: "relative",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        marginBottom: "6px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: 600, fontSize: "14px" }}>
                          {addr.recipient_name}
                        </span>
                        <span
                          style={{
                            fontSize: "10px",
                            padding: "2px 8px",
                            borderRadius: "12px",
                            backgroundColor: "rgba(38, 27, 19, 0.08)",
                            color: "#5A4535",
                            textTransform: "uppercase",
                            letterSpacing: "0.06em",
                            fontWeight: 600,
                          }}
                        >
                          {addr.address_type || "Home"}
                        </span>
                        {addr.is_default && (
                          <span
                            style={{
                              fontSize: "10px",
                              padding: "2px 8px",
                              borderRadius: "12px",
                              backgroundColor: "rgba(169, 124, 80, 0.2)",
                              color: "#866951",
                              textTransform: "uppercase",
                              fontWeight: 600,
                            }}
                          >
                            Default
                          </span>
                        )}
                      </div>

                      <div
                        style={{
                          width: "18px",
                          height: "18px",
                          borderRadius: "50%",
                          border: isSelected ? "5px solid #261B13" : "2px solid #C5A880",
                          backgroundColor: "#FFFFFF",
                        }}
                      />
                    </div>

                    <p
                      style={{
                        fontSize: "13px",
                        color: "#5A4535",
                        margin: "4px 0",
                        lineHeight: "1.5",
                      }}
                    >
                      {addr.address_line1}
                      {addr.address_line2 ? `, ${addr.address_line2}` : ""}
                      {addr.landmark ? ` (Landmark: ${addr.landmark})` : ""}
                    </p>
                    <p style={{ fontSize: "13px", color: "#5A4535", margin: "2px 0" }}>
                      {addr.city}, {addr.state} — {addr.postal_code}
                    </p>
                    <p
                      style={{
                        fontSize: "12px",
                        color: "#866951",
                        margin: "4px 0 0",
                        fontWeight: 500,
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      <PhoneIcon size={13} color="#866951" />
                      <span>{addr.phone_number}</span>
                      {addr.email && <span>· {addr.email}</span>}
                    </p>
                  </div>
                );
              })}

              {!verifiedAuthEmail && (
                <div
                  style={{
                    marginTop: "6px",
                    padding: "14px 16px",
                    borderRadius: "12px",
                    border: "1px solid #E2D7CC",
                    backgroundColor: "#FAF7F2",
                  }}
                >
                  <label
                    htmlFor="checkout_saved_addr_email"
                    style={{
                      display: "block",
                      fontSize: "11px",
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                      color: "#866951",
                      fontWeight: 700,
                      marginBottom: "6px",
                    }}
                  >
                    Email Address for Invoice &amp; Tracking *
                  </label>
                  <input
                    id="checkout_saved_addr_email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com · GST invoice & courier alerts"
                    value={checkoutEmail}
                    onChange={(e) => setCheckoutEmail(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(38, 27, 19, 0.22)",
                      fontSize: "13px",
                      backgroundColor: "#FFFFFF",
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {isAddingNewAddress && (
            <form onSubmit={onSaveAddress} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: "4px",
                }}
              >
                <span style={{ fontSize: "13px", fontWeight: 600, color: "#261B13" }}>
                  New Delivery Address
                </span>
                {addresses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsAddingNewAddress(false)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#866951",
                      fontSize: "12px",
                      cursor: "pointer",
                      textDecoration: "underline",
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>

              <div className="checkout-form-row-2">
                <div>
                  <label htmlFor="checkout_recipient_name" style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                    Recipient Name *
                  </label>
                  <input
                    id="checkout_recipient_name"
                    name="recipient_name"
                    type="text"
                    required
                    placeholder="Full Name"
                    value={newAddress.recipient_name}
                    onChange={(e) => setNewAddress({ ...newAddress, recipient_name: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(38, 27, 19, 0.18)",
                      fontSize: "13px",
                      backgroundColor: "#FAF7F2",
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="checkout_phone_number" style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                    Phone Number *
                  </label>
                  <input
                    id="checkout_phone_number"
                    name="phone_number"
                    type="tel"
                    required
                    pattern="[0-9]{10}"
                    maxLength={10}
                    placeholder="10-digit mobile"
                    value={newAddress.phone_number}
                    onChange={(e) => setNewAddress({ ...newAddress, phone_number: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(38, 27, 19, 0.18)",
                      fontSize: "13px",
                      backgroundColor: "#FAF7F2",
                    }}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="checkout_email" style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                  Email Address {!user && "*"}
                </label>
                <input
                  id="checkout_email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required={!user}
                  placeholder="you@example.com · invoice & tracking"
                  value={newAddress.email}
                  onChange={(e) => setNewAddress({ ...newAddress, email: e.target.value })}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    border: "1px solid rgba(38, 27, 19, 0.18)",
                    fontSize: "13px",
                    backgroundColor: "#FAF7F2",
                  }}
                />
              </div>

              <div>
                <label htmlFor="checkout_address_line1" style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                  Address (House / Flat / Building No.) *
                </label>
                <input
                  id="checkout_address_line1"
                  name="address_line1"
                  type="text"
                  required
                  placeholder="e.g. Flat 402, Royal Palms Apartment"
                  value={newAddress.address_line1}
                  onChange={(e) => setNewAddress({ ...newAddress, address_line1: e.target.value })}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    border: "1px solid rgba(38, 27, 19, 0.18)",
                    fontSize: "13px",
                    backgroundColor: "#FAF7F2",
                  }}
                />
              </div>

              <div className="checkout-form-row-2">
                <div>
                  <label style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                    Street / Area
                  </label>
                  <input
                    type="text"
                    placeholder="Street / Colony"
                    value={newAddress.address_line2}
                    onChange={(e) => setNewAddress({ ...newAddress, address_line2: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(38, 27, 19, 0.18)",
                      fontSize: "13px",
                      backgroundColor: "#FAF7F2",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                    Landmark
                  </label>
                  <input
                    type="text"
                    placeholder="Nearby landmark"
                    value={newAddress.landmark}
                    onChange={(e) => setNewAddress({ ...newAddress, landmark: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(38, 27, 19, 0.18)",
                      fontSize: "13px",
                      backgroundColor: "#FAF7F2",
                    }}
                  />
                </div>
              </div>

              <div className="checkout-form-row-3">
                <div>
                  <label htmlFor="checkout_postal_code" style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                    PIN Code * {pinLookupLoading ? "(Auto-filling...)" : ""}
                  </label>
                  <input
                    id="checkout_postal_code"
                    name="postal_code"
                    type="text"
                    required
                    maxLength={6}
                    placeholder="e.g. 380001"
                    value={newAddress.postal_code}
                    onChange={(e) => onPinChange(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(38, 27, 19, 0.18)",
                      fontSize: "13px",
                      backgroundColor: "#FAF7F2",
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="checkout_city" style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                    City *
                  </label>
                  <input
                    id="checkout_city"
                    name="city"
                    type="text"
                    required
                    placeholder="City"
                    value={newAddress.city}
                    onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(38, 27, 19, 0.18)",
                      fontSize: "13px",
                      backgroundColor: "#FAF7F2",
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="checkout_state" style={{ display: "block", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#866951", marginBottom: "4px" }}>
                    State *
                  </label>
                  <select
                    id="checkout_state"
                    name="state"
                    value={newAddress.state}
                    onChange={(e) => setNewAddress({ ...newAddress, state: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(38, 27, 19, 0.18)",
                      fontSize: "13px",
                      backgroundColor: "#FAF7F2",
                    }}
                  >
                    {ALL_INDIAN_STATES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {newAddress.postal_code.trim().length > 0 &&
                newAddress.postal_code.trim().length === 6 &&
                !isNewAddressPinValid && (
                <p
                  role="alert"
                  style={{
                    margin: "6px 0 0",
                    fontSize: "12px",
                    color: "#9A2226",
                    backgroundColor: "rgba(154, 34, 38, 0.08)",
                    padding: "8px 12px",
                    borderRadius: "8px",
                    border: "1px solid rgba(154, 34, 38, 0.25)",
                  }}
                >
                  {`PIN Code "${newAddress.postal_code.trim()}" is invalid. Please enter a valid 6-digit Indian PIN code (100000–999999).`}
                </p>
              )}

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", marginTop: "4px" }}>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {["Home", "Work", "Studio", "Other"].map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setNewAddress({ ...newAddress, address_type: type })}
                      style={{
                        padding: "6px 14px",
                        borderRadius: "16px",
                        fontSize: "12px",
                        border:
                          newAddress.address_type === type
                            ? "1px solid #261B13"
                            : "1px solid rgba(38, 27, 19, 0.12)",
                        backgroundColor:
                          newAddress.address_type === type ? "#261B13" : "transparent",
                        color: newAddress.address_type === type ? "#FAF7F2" : "#5A4535",
                        cursor: "pointer",
                      }}
                    >
                      {type}
                    </button>
                  ))}
                </div>

                <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#5A4535", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={newAddress.is_default}
                    onChange={(e) => setNewAddress({ ...newAddress, is_default: e.target.checked })}
                  />
                  <span>Set as default</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingAddress}
                style={{
                  marginTop: "8px",
                  padding: "12px 20px",
                  borderRadius: "24px",
                  border: "none",
                  backgroundColor: "#261B13",
                  color: "#FAF7F2",
                  fontSize: "12px",
                  fontWeight: 600,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                }}
              >
                {savingAddress && <SpinnerIcon size={14} color="#FAF7F2" />}
                <span>Save and Use Address</span>
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
