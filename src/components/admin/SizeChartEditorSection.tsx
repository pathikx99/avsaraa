"use client";

import React from "react";
import type { ProductCategory, ProductSizeChart } from "@/types/product";
import { getDefaultSizeChartForCategory } from "@/lib/productUtils";

interface SizeChartEditorSectionProps {
  primaryCategory: ProductCategory;
  availableSizes: string[];
  sizeChart: ProductSizeChart | null;
  onChange: (nextChart: ProductSizeChart | null) => void;
}

export default function SizeChartEditorSection({
  primaryCategory,
  availableSizes,
  sizeChart,
  onChange,
}: SizeChartEditorSectionProps) {
  const handleLoadCategoryDefault = () => {
    const template = getDefaultSizeChartForCategory(primaryCategory, availableSizes);
    onChange({
      unit: template.unit || "in",
      columns: [...template.columns],
      rows: template.rows.map((r) => [...r]),
      ...(template.note ? { note: template.note } : {}),
    });
  };

  const handleCreateBlank = () => {
    const seedSizes = availableSizes.length > 0 ? availableSizes : ["Free Size"];
    onChange({
      unit: primaryCategory === "Perfumes" || primaryCategory === "Jewelry" || primaryCategory === "Sarees" ? "none" : "in",
      columns: [primaryCategory === "Perfumes" ? "Volume" : "Size", "Measurement"],
      rows: seedSizes.map((sz) => [sz, ""]),
    });
  };

  const handleSyncSizes = () => {
    if (!sizeChart) {
      handleLoadCategoryDefault();
      return;
    }
    const existingKeys = new Set(sizeChart.rows.map((r) => (r[0] || "").trim().toLowerCase()));
    const template = getDefaultSizeChartForCategory(primaryCategory, availableSizes);
    const addedRows: string[][] = [];

    for (const sz of availableSizes) {
      const key = sz.trim().toLowerCase();
      if (!key || existingKeys.has(key)) continue;
      const templateRow = template.rows.find((tr) => (tr[0] || "").trim().toLowerCase() === key);
      if (templateRow && templateRow.length === sizeChart.columns.length) {
        addedRows.push([...templateRow]);
      } else {
        addedRows.push([sz, ...sizeChart.columns.slice(1).map(() => "")]);
      }
      existingKeys.add(key);
    }

    if (addedRows.length === 0) return;
    onChange({
      ...sizeChart,
      rows: [...sizeChart.rows, ...addedRows],
    });
  };

  const handleUpdateColumnHeader = (colIdx: number, value: string) => {
    if (!sizeChart) return;
    const nextCols = [...sizeChart.columns];
    nextCols[colIdx] = value;
    onChange({ ...sizeChart, columns: nextCols });
  };

  const handleAddColumn = () => {
    if (!sizeChart) return;
    onChange({
      ...sizeChart,
      columns: [...sizeChart.columns, `Spec ${sizeChart.columns.length}`],
      rows: sizeChart.rows.map((r) => [...r, ""]),
    });
  };

  const handleRemoveColumn = (colIdx: number) => {
    if (!sizeChart || sizeChart.columns.length <= 2 || colIdx === 0) return;
    onChange({
      ...sizeChart,
      columns: sizeChart.columns.filter((_, idx) => idx !== colIdx),
      rows: sizeChart.rows.map((r) => r.filter((_, idx) => idx !== colIdx)),
    });
  };

  const handleUpdateCell = (rowIdx: number, colIdx: number, value: string) => {
    if (!sizeChart) return;
    const nextRows = sizeChart.rows.map((r, rI) =>
      rI === rowIdx ? r.map((cell, cI) => (cI === colIdx ? value : cell)) : r
    );
    onChange({ ...sizeChart, rows: nextRows });
  };

  const handleAddRow = () => {
    if (!sizeChart) return;
    onChange({
      ...sizeChart,
      rows: [...sizeChart.rows, sizeChart.columns.map(() => "")],
    });
  };

  const handleRemoveRow = (rowIdx: number) => {
    if (!sizeChart) return;
    const nextRows = sizeChart.rows.filter((_, idx) => idx !== rowIdx);
    onChange({ ...sizeChart, rows: nextRows });
  };

  return (
    <div style={{ padding: "14px", backgroundColor: "#FAF7F2", borderRadius: "10px", border: "1px solid #E8DED3" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
        <div>
          <span style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: "#866951", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Product Size Chart (Per Product)
          </span>
          <span style={{ fontSize: "11px", color: "#6E5B4E" }}>
            {sizeChart
              ? "Custom chart active — only this product's size chart will show on its page."
              : `Auto-using the ${primaryCategory} size chart for this product's sizes.`}
          </span>
        </div>

        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {!sizeChart ? (
            <>
              <button
                type="button"
                onClick={handleLoadCategoryDefault}
                style={{
                  padding: "5px 11px",
                  borderRadius: "6px",
                  border: "1px solid #261B13",
                  backgroundColor: "#261B13",
                  color: "#FAF7F2",
                  fontSize: "11.5px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Edit / Customize Size Chart
              </button>
              <button
                type="button"
                onClick={handleCreateBlank}
                style={{
                  padding: "5px 10px",
                  borderRadius: "6px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FFFFFF",
                  color: "#543E2E",
                  fontSize: "11.5px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                + Blank Chart
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleSyncSizes}
                style={{
                  padding: "4px 9px",
                  borderRadius: "6px",
                  border: "1px solid #C5A059",
                  backgroundColor: "#FFFFFF",
                  color: "#261B13",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                ↻ Sync Product Sizes
              </button>
              <button
                type="button"
                onClick={handleLoadCategoryDefault}
                style={{
                  padding: "4px 9px",
                  borderRadius: "6px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FFFFFF",
                  color: "#543E2E",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Reset to {primaryCategory} Default
              </button>
              <button
                type="button"
                onClick={() => onChange(null)}
                style={{
                  padding: "4px 9px",
                  borderRadius: "6px",
                  border: "1px solid #FCA5A5",
                  backgroundColor: "#FFF5F5",
                  color: "#DC2626",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Use Auto Default
              </button>
            </>
          )}
        </div>
      </div>

      {sizeChart && (
        <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #DFD2C4", borderRadius: "8px", padding: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "11px", fontWeight: 600, color: "#6E5B4E" }}>Unit:</span>
              {(
                [
                  { id: "in", label: "Inches (in)" },
                  { id: "cm", label: "CM (cm)" },
                  { id: "none", label: "Mixed / Text" },
                ] as const
              ).map((opt) => {
                const active = (sizeChart.unit || "in") === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ ...sizeChart, unit: opt.id })}
                    style={{
                      padding: "3px 9px",
                      borderRadius: "999px",
                      border: active ? "1px solid #261B13" : "1px solid #CFBEAD",
                      backgroundColor: active ? "#261B13" : "#FAF7F2",
                      color: active ? "#FAF7F2" : "#543E2E",
                      fontSize: "11px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: "6px" }}>
              <button
                type="button"
                onClick={handleAddColumn}
                style={{
                  padding: "4px 9px",
                  borderRadius: "6px",
                  border: "1px solid #CFBEAD",
                  backgroundColor: "#FAF7F2",
                  color: "#261B13",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                + Column
              </button>
              <button
                type="button"
                onClick={handleAddRow}
                style={{
                  padding: "4px 9px",
                  borderRadius: "6px",
                  border: "1px solid #C5A059",
                  backgroundColor: "#FAF7F2",
                  color: "#261B13",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                + Row
              </button>
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "460px" }}>
              <thead>
                <tr>
                  {sizeChart.columns.map((col, colIdx) => (
                    <th key={colIdx} style={{ padding: "4px", textAlign: "left", verticalAlign: "middle" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <input
                          type="text"
                          value={col}
                          onChange={(e) => handleUpdateColumnHeader(colIdx, e.target.value)}
                          aria-label={`Column ${colIdx + 1} header`}
                          placeholder={`Column ${colIdx + 1}`}
                          style={{
                            width: "100%",
                            padding: "6px 8px",
                            borderRadius: "6px",
                            border: "1px solid #C5A059",
                            backgroundColor: "#FAF7F2",
                            fontSize: "11.5px",
                            fontWeight: 700,
                            color: "#261B13",
                          }}
                        />
                        {colIdx > 0 && sizeChart.columns.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveColumn(colIdx)}
                            title="Remove column"
                            aria-label={`Remove ${col} column`}
                            style={{
                              width: "22px",
                              height: "22px",
                              borderRadius: "5px",
                              border: "1px solid #FCA5A5",
                              backgroundColor: "#FFF5F5",
                              color: "#DC2626",
                              fontSize: "10px",
                              flexShrink: 0,
                              cursor: "pointer",
                            }}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                  <th style={{ width: "32px" }} />
                </tr>
              </thead>
              <tbody>
                {sizeChart.rows.map((row, rowIdx) => (
                  <tr key={rowIdx}>
                    {sizeChart.columns.map((_, colIdx) => (
                      <td key={colIdx} style={{ padding: "4px" }}>
                        <input
                          type="text"
                          value={row[colIdx] ?? ""}
                          onChange={(e) => handleUpdateCell(rowIdx, colIdx, e.target.value)}
                          aria-label={`Row ${rowIdx + 1} ${sizeChart.columns[colIdx] || `Col ${colIdx + 1}`}`}
                          placeholder={colIdx === 0 ? "Size (e.g. M)" : "Value"}
                          style={{
                            width: "100%",
                            padding: "6px 8px",
                            borderRadius: "6px",
                            border: "1px solid #CFBEAD",
                            backgroundColor: colIdx === 0 ? "#FCFAF7" : "#FFFFFF",
                            fontSize: "12px",
                            fontWeight: colIdx === 0 ? 700 : 500,
                            color: "#261B13",
                          }}
                        />
                      </td>
                    ))}
                    <td style={{ padding: "4px", textAlign: "center" }}>
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(rowIdx)}
                        title="Remove row"
                        aria-label={`Remove row ${rowIdx + 1}`}
                        style={{
                          width: "26px",
                          height: "26px",
                          borderRadius: "6px",
                          border: "1px solid #FCA5A5",
                          backgroundColor: "#FFF5F5",
                          color: "#DC2626",
                          fontSize: "11px",
                          cursor: "pointer",
                        }}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#543E2E", marginBottom: "4px" }}>
              Size Chart Fit Note (Optional)
            </label>
            <input
              type="text"
              value={sizeChart.note || ""}
              onChange={(e) => onChange({ ...sizeChart, note: e.target.value })}
              placeholder="e.g. Model is 5'6&quot; wearing size S. Includes 2&quot; margin inside."
              style={{
                width: "100%",
                padding: "7px 10px",
                borderRadius: "6px",
                border: "1px solid #CFBEAD",
                backgroundColor: "#FCFAF7",
                fontSize: "12px",
                color: "#261B13",
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
