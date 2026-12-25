"use client";

import React from "react";
import type { CustomerProfile } from "@/types/admin";

export type CustomerDetailSubTab = "orders" | "addresses" | "inquiries" | "notes";

interface Customer360ModalProps {
  customer: CustomerProfile;
  subTab: CustomerDetailSubTab;
  setSubTab: (t: CustomerDetailSubTab) => void;
  crmNoteDraft: string;
  setCrmNoteDraft: (val: string) => void;
  isSavingCrmNote: boolean;
  isConvertingGuest: boolean;
  onSaveNote: () => void;
  onConvertGuest: () => void;
  onEditCustomer: (customer: CustomerProfile) => void;
  onClose: () => void;
}

export default function Customer360Modal({
  customer: viewingCustomer,
  subTab: customerDetailSubTab,
  setSubTab: setCustomerDetailSubTab,
  crmNoteDraft,
  setCrmNoteDraft,
  isSavingCrmNote,
  isConvertingGuest,
  onSaveNote: handleSaveCrmNote,
  onConvertGuest: handleConvertGuestToPatron,
  onEditCustomer: openEditCustomerModal,
  onClose,
}: Customer360ModalProps) {
  const setViewingCustomer = (c: CustomerProfile | null) => {
    if (!c) onClose();
  };
  return (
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
  );
}
