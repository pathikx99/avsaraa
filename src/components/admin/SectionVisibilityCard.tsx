"use client";

import React, { useEffect, useState } from "react";
import { useStoreSettings } from "@/context/StoreSettingsContext";
import type { SectionVisibility } from "@/lib/storeSettings";

interface SectionVisibilityCardProps {
  onNotify?: (message: string, type: "success" | "error") => void;
}

const SECTION_ITEMS: Array<{
  key: keyof SectionVisibility;
  label: string;
  description: string;
}> = [
  {
    key: "mens",
    label: "Men's Section",
    description: "Show /mens in navigation, homepage, footer & sitemap",
  },
  {
    key: "perfumes",
    label: "Perfumes & Attars",
    description: "Show /perfumes in navigation, homepage, footer & sitemap",
  },
];

export default function SectionVisibilityCard({ onNotify }: SectionVisibilityCardProps) {
  const { sections, setSections } = useStoreSettings();
  const [savingKey, setSavingKey] = useState<keyof SectionVisibility | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/settings/sections", { credentials: "include", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success && data.sections) {
          setSections(data.sections);
        }
      })
      .catch(() => {
        // Keep SSR-hydrated initial values
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [setSections]);

  const handleToggle = async (key: keyof SectionVisibility) => {
    if (savingKey) return;
    const prev = sections;
    const nextValue = !prev[key];
    const next: SectionVisibility = { ...prev, [key]: nextValue };

    setSavingKey(key);
    setSections(next);

    try {
      const res = await fetch("/api/admin/settings/sections", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ [key]: nextValue }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setSections(prev);
        onNotify?.(data.error || "Failed to update section visibility.", "error");
        return;
      }
      if (data.sections) {
        setSections(data.sections);
      }
      const label = key === "mens" ? "Men's Section" : "Perfumes";
      onNotify?.(`${label} is now ${nextValue ? "ON (visible on storefront)" : "OFF (hidden from storefront)"}.`, "success");
    } catch {
      setSections(prev);
      onNotify?.("Network error while updating section visibility.", "error");
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div
      style={{
        backgroundColor: "#FFFFFF",
        border: "1px solid #E6DACF",
        borderRadius: "14px",
        padding: "14px 18px",
        marginBottom: "16px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: "12px",
        boxShadow: "0 2px 10px rgba(38, 27, 19, 0.03)",
      }}
    >
      <div>
        <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#261B13", letterSpacing: "0.02em" }}>
          Storefront Section Toggles
        </div>
        <div style={{ fontSize: "11.5px", color: "#6E5B4E", marginTop: "2px" }}>
          Sections stay completely hidden across the store until turned ON.
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
        {SECTION_ITEMS.map((item) => {
          const isOn = sections[item.key];
          const isBusy = savingKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="switch"
              aria-checked={isOn}
              aria-label={`Toggle ${item.label}`}
              title={item.description}
              disabled={loading || Boolean(savingKey)}
              onClick={() => void handleToggle(item.key)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "10px",
                padding: "8px 12px",
                borderRadius: "999px",
                border: isOn ? "1px solid #1E5E3A" : "1px solid #CFBEAD",
                backgroundColor: isOn ? "#EEF7F1" : "#FAF7F2",
                color: isOn ? "#1E5E3A" : "#5A4535",
                fontSize: "12px",
                fontWeight: 600,
                cursor: loading || savingKey ? "wait" : "pointer",
                transition: "all 0.2s ease",
              }}
            >
              <span>{item.label}</span>
              <span
                style={{
                  position: "relative",
                  width: "34px",
                  height: "18px",
                  borderRadius: "999px",
                  backgroundColor: isOn ? "#1E5E3A" : "#C9BAAC",
                  display: "inline-block",
                  transition: "background-color 0.2s ease",
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    position: "absolute",
                    top: "2px",
                    left: isOn ? "18px" : "2px",
                    width: "14px",
                    height: "14px",
                    borderRadius: "50%",
                    backgroundColor: "#FFFFFF",
                    boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
                    transition: "left 0.2s ease",
                  }}
                />
              </span>
              <span style={{ fontSize: "11px", fontWeight: 700, minWidth: "24px", textAlign: "center" }}>
                {isBusy ? "..." : isOn ? "ON" : "OFF"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
