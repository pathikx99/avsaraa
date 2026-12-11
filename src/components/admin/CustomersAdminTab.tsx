"use client";

import React from "react";
import type { CustomerProfile } from "@/types/admin";
import { EyeIcon, EditIcon, TrashIcon } from "@/components/Icons";

interface CustomersAdminTabProps {
  customerProfiles: CustomerProfile[];
  filteredCustomers: CustomerProfile[];
  crmMetrics: {
    totalCustomers: number;
    totalSpend: number;
    vipCount: number;
    repeatBuyers: number;
    guestCount: number;
  };
  customerSegmentFilter: string;
  onSetSegmentFilter: (seg: string) => void;
  onOpenViewCustomer: (customer: CustomerProfile) => void;
  onOpenEditCustomer: (customer: CustomerProfile) => void;
  onDeleteCustomer: (customer: CustomerProfile) => void;
}

export default function CustomersAdminTab({
  customerProfiles,
  filteredCustomers,
  crmMetrics,
  customerSegmentFilter,
  onSetSegmentFilter,
  onOpenViewCustomer,
  onOpenEditCustomer,
  onDeleteCustomer,
}: CustomersAdminTabProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* CRM KPI Metrics Summary Bar */}
      <div className="admin-kpi-grid-compact">
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "12px",
            padding: "16px",
            boxShadow: "0 2px 8px rgba(38,27,19,0.03)",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Total Customers
          </div>
          <div style={{ fontSize: "24px", fontWeight: 700, color: "#261B13", marginTop: "4px" }}>
            {crmMetrics.totalCustomers}
          </div>
          <div style={{ fontSize: "11.5px", color: "#866951", marginTop: "2px" }}>
            {crmMetrics.totalCustomers - crmMetrics.guestCount} Registered · {crmMetrics.guestCount} Guest Buyers
          </div>
        </div>

        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "12px",
            padding: "16px",
            boxShadow: "0 2px 8px rgba(38,27,19,0.03)",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Total Spent by Customers
          </div>
          <div style={{ fontSize: "24px", fontWeight: 700, color: "#1E5E3A", marginTop: "4px" }}>
            ₹{crmMetrics.totalSpend.toLocaleString("en-IN")}
          </div>
          <div style={{ fontSize: "11.5px", color: "#866951", marginTop: "2px" }}>
            All customer orders combined
          </div>
        </div>

        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "12px",
            padding: "16px",
            boxShadow: "0 2px 8px rgba(38,27,19,0.03)",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#B78103", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            VIP Customers
          </div>
          <div style={{ fontSize: "24px", fontWeight: 700, color: "#B78103", marginTop: "4px" }}>
            {crmMetrics.vipCount}
          </div>
          <div style={{ fontSize: "11.5px", color: "#866951", marginTop: "2px" }}>
            VIP &amp; Gold Members
          </div>
        </div>

        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "12px",
            padding: "16px",
            boxShadow: "0 2px 8px rgba(38,27,19,0.03)",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#6F42C1", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Repeat Buyers
          </div>
          <div style={{ fontSize: "24px", fontWeight: 700, color: "#6F42C1", marginTop: "4px" }}>
            {crmMetrics.repeatBuyers}
          </div>
          <div style={{ fontSize: "11.5px", color: "#866951", marginTop: "2px" }}>
            Customers with 2+ orders
          </div>
        </div>
      </div>

      {/* Segment Quick Filter Pills */}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
        <span style={{ fontSize: "12px", fontWeight: 700, color: "#866951", marginRight: "4px" }}>
          Filter:
        </span>
        {[
          { key: "ALL", label: `All Customers (${customerProfiles.length})` },
          { key: "VIP Atelier", label: "👑 VIP" },
          { key: "Repeat Patron", label: "🔁 Repeat Buyers" },
          { key: "Active Patron", label: "🛍️ Regular Buyers" },
          { key: "Guest Buyer", label: "👤 Guests" },
          { key: "Prospective Lead", label: "✉️ Leads" },
        ].map((seg) => {
          const isSelected = customerSegmentFilter === seg.key;
          return (
            <button
              key={seg.key}
              onClick={() => onSetSegmentFilter(seg.key)}
              style={{
                padding: "6px 12px",
                borderRadius: "20px",
                fontSize: "12px",
                fontWeight: 600,
                backgroundColor: isSelected ? "#261B13" : "#FFFFFF",
                color: isSelected ? "#F7F2EE" : "#866951",
                border: isSelected ? "1px solid #261B13" : "1px solid #E8DED3",
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              {seg.label}
            </button>
          );
        })}
      </div>

      {/* Customers & CRM Table */}
      <div
        style={{
          backgroundColor: "#FFFFFF",
          border: "1px solid #E8DED3",
          borderRadius: "14px",
          boxShadow: "0 4px 20px rgba(38,27,19,0.04)",
          overflow: "hidden",
        }}
      >
        <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Customers table">
          <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
            <thead>
              <tr style={{ backgroundColor: "#FAF7F2", borderBottom: "1px solid #E8DED3", color: "#866951" }}>
                <th style={{ padding: "10px 8px", fontWeight: 700 }}>Customer</th>
                <th style={{ padding: "10px 8px", fontWeight: 700 }}>Contact &amp; City</th>
                <th style={{ padding: "10px 8px", fontWeight: 700 }}>Type &amp; Tier</th>
                <th style={{ padding: "10px 8px", fontWeight: 700, whiteSpace: "nowrap" }}>Spent</th>
                <th style={{ padding: "10px 8px", fontWeight: 700, whiteSpace: "nowrap" }}>Orders</th>
                <th style={{ padding: "10px 8px", fontWeight: 700, whiteSpace: "nowrap" }}>Points</th>
                <th style={{ padding: "10px 8px", fontWeight: 700 }}>Status</th>
                <th style={{ padding: "10px 8px", fontWeight: 700, textAlign: "right", whiteSpace: "nowrap" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: "40px", textAlign: "center", color: "#866951" }}>
                    No customer accounts found matching your query.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((customer) => {
                  const tierBadgeColors: Record<string, { bg: string; text: string; border: string }> = {
                    VIP: { bg: "#FFF8ED", text: "#B78103", border: "#F9E4B7" },
                    "Atelier Circle": { bg: "#F4EFFC", text: "#6F42C1", border: "#D8C7F5" },
                    Privilege: { bg: "#EBF8F2", text: "#0F7A50", border: "#B5E8D2" },
                    Standard: { bg: "#FAF7F2", text: "#543E2E", border: "#E8DED3" },
                  };
                  const colors = tierBadgeColors[customer.membership_tier] || tierBadgeColors.Standard;

                  const statusColors: Record<string, { bg: string; text: string; border: string }> = {
                    Active: { bg: "#EBF8F2", text: "#0F7A50", border: "#B5E8D2" },
                    Suspended: { bg: "#FEF2F2", text: "#B91C1C", border: "#FCA5A5" },
                    Inactive: { bg: "#F3F4F6", text: "#4B5563", border: "#E5E7EB" },
                  };
                  const st = statusColors[customer.status || "Active"] || statusColors.Active;

                  const segmentColors: Record<string, { bg: string; text: string }> = {
                    "VIP Atelier": { bg: "#FFFBEB", text: "#92400E" },
                    "Repeat Patron": { bg: "#F3E8FF", text: "#6B21A8" },
                    "Active Patron": { bg: "#ECFDF5", text: "#065F46" },
                    "Guest Buyer": { bg: "#F3F4F6", text: "#374151" },
                    "Prospective Lead": { bg: "#EFF6FF", text: "#1E40AF" },
                  };
                  const segStyle = segmentColors[customer.rfm_segment || "Active Patron"] || segmentColors["Active Patron"];

                  return (
                    <tr
                      key={customer.id}
                      style={{ borderBottom: "1px solid #F0E8DF", transition: "background-color 0.15s ease" }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#FCFAF7")}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
                    >
                      <td style={{ padding: "10px 8px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <div
                            style={{
                              width: "36px",
                              height: "36px",
                              borderRadius: "50%",
                              backgroundColor: customer.is_guest ? "#F3F4F6" : "#FAF7F2",
                              border: "1px solid #CFBEAD",
                              color: "#866951",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontWeight: 700,
                              fontSize: "12px",
                              flexShrink: 0,
                            }}
                          >
                            {customer.full_name
                              ? customer.full_name
                                  .split(" ")
                                  .map((n) => n[0])
                                  .slice(0, 2)
                                  .join("")
                              : "P"}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: "#261B13", display: "flex", alignItems: "center", gap: "6px" }}>
                              <span>{customer.full_name}</span>
                              {customer.is_guest && (
                                <span
                                  style={{
                                    fontSize: "10px",
                                    padding: "1px 6px",
                                    borderRadius: "4px",
                                    backgroundColor: "#E5E7EB",
                                    color: "#4B5563",
                                    fontWeight: 600,
                                  }}
                                >
                                  Guest
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: "11px", color: "#866951", marginTop: "2px", whiteSpace: "nowrap" }}>
                              Joined:{" "}
                              {customer.created_at
                                ? new Date(customer.created_at).toLocaleDateString("en-IN", {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  })
                                : "—"}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td style={{ padding: "10px 8px", color: "#543E2E" }}>
                        <div
                          style={{
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            maxWidth: "185px",
                          }}
                          title={customer.email || undefined}
                        >
                          {customer.email || "—"}
                        </div>
                        <div style={{ fontSize: "11px", color: "#866951" }}>
                          {customer.phone_number || "—"} {customer.primary_city ? `· 📍 ${customer.primary_city}` : ""}
                        </div>
                      </td>

                      <td style={{ padding: "12px 12px" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "flex-start" }}>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: "12px",
                              fontSize: "10.5px",
                              fontWeight: 700,
                              backgroundColor: segStyle.bg,
                              color: segStyle.text,
                            }}
                          >
                            {({ "VIP Atelier": "VIP", "Repeat Patron": "Repeat Buyer", "Active Patron": "Regular Buyer", "Guest Buyer": "Guest", "Prospective Lead": "Lead" } as Record<string, string>)[customer.rfm_segment || "Active Patron"] || customer.rfm_segment || "Regular Buyer"}
                          </span>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: "12px",
                              fontSize: "10.5px",
                              fontWeight: 600,
                              backgroundColor: colors.bg,
                              color: colors.text,
                              border: `1px solid ${colors.border}`,
                            }}
                          >
                            ★ {customer.membership_tier === "Atelier Circle" ? "Gold Tier" : customer.membership_tier}
                          </span>
                        </div>
                      </td>

                      <td style={{ padding: "12px 12px", fontWeight: 700, color: "#1E5E3A", whiteSpace: "nowrap" }}>
                        ₹{(customer.total_spend || 0).toLocaleString("en-IN")}
                      </td>

                      <td style={{ padding: "12px 12px", fontWeight: 600, color: "#261B13", whiteSpace: "nowrap" }}>
                        <button
                          onClick={() => onOpenViewCustomer(customer)}
                          style={{
                            background: "none",
                            border: "none",
                            color: "#866951",
                            fontWeight: 700,
                            cursor: "pointer",
                            textDecoration: "underline",
                            padding: 0,
                            fontSize: "13px",
                          }}
                        >
                          {customer.order_count || customer.orders?.length || 0} Orders
                        </button>
                      </td>

                      <td style={{ padding: "12px 12px", fontWeight: 600, color: "#866951", whiteSpace: "nowrap" }}>
                        {(customer.reward_points ?? 0).toLocaleString()} pts
                      </td>

                      <td style={{ padding: "12px 12px", whiteSpace: "nowrap" }}>
                        <span
                          style={{
                            display: "inline-block",
                            padding: "3px 9px",
                            borderRadius: "14px",
                            fontSize: "11px",
                            fontWeight: 600,
                            backgroundColor: st.bg,
                            color: st.text,
                            border: `1px solid ${st.border}`,
                          }}
                        >
                          ● {customer.status || "Active"}
                        </span>
                      </td>

                      <td style={{ padding: "12px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: "5px" }}>
                          <button
                            onClick={() => onOpenViewCustomer(customer)}
                            title="View customer profile & orders"
                            style={{
                              padding: "6px 9px",
                              borderRadius: "8px",
                              border: "1px solid #E8DED3",
                              backgroundColor: "#FFFFFF",
                              color: "#866951",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            <EyeIcon size={14} />
                            <span>View</span>
                          </button>
                          <button
                            onClick={() => onOpenEditCustomer(customer)}
                            title="Edit Customer"
                            style={{ padding: "6px", borderRadius: "8px", border: "1px solid #E8DED3", backgroundColor: "#FFFFFF", color: "#261B13", cursor: "pointer" }}
                          >
                            <EditIcon size={14} />
                          </button>
                          <button
                            onClick={() => onDeleteCustomer(customer)}
                            title="Delete Customer Account"
                            style={{ padding: "6px", borderRadius: "8px", border: "1px solid #FCA5A5", backgroundColor: "#FFF5F5", color: "#DC2626", cursor: "pointer" }}
                          >
                            <TrashIcon size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
