"use client";

import React from "react";
import type { User } from "@supabase/supabase-js";
import { CheckIcon, EditIcon, ShieldCheckIcon } from "@/components/Icons";
import type { AdminUser } from "@/types/admin";

interface SuperAdminProfileTabProps {
  superAdmin: AdminUser;
  sessionUser: User | null;
  onEdit: () => void;
}

export default function SuperAdminProfileTab({
  superAdmin,
  sessionUser,
  onEdit: openEditSuperAdminModal,
}: SuperAdminProfileTabProps) {
  return (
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
  );
}
