"use client";

import React, { useMemo, useState } from "react";
import { Order } from "@/types/order";
import { Product } from "@/types/product";
import { CustomerProfile } from "@/types/admin";
import {
  ANALYTICS_TIMEFRAMES,
  AnalyticsTimeframe,
  computeBusinessAnalytics,
  PeriodComparisonMetric,
} from "@/lib/analyticsCalculator";
import { formatINR } from "@/lib/productUtils";

interface AnalyticsAdminTabProps {
  orders: Order[];
  products: Product[];
  customers: CustomerProfile[];
}

function DeltaBadge({
  metric,
  comparisonLabel,
}: {
  metric: PeriodComparisonMetric;
  comparisonLabel: string;
}) {
  if (metric.deltaPct === null) {
    return (
      <span style={{ fontSize: "11px", color: "#866951", fontWeight: 500 }}>
        No prior period baseline ({comparisonLabel})
      </span>
    );
  }
  if (metric.previous <= 0 && metric.current > 0) {
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "4px",
          fontSize: "11px",
          fontWeight: 600,
          color: "#0F7A50",
        }}
      >
        <span>+{metric.current.toLocaleString("en-IN")} new</span>
        <span style={{ fontWeight: 500, color: "#866951" }}>({comparisonLabel})</span>
      </span>
    );
  }
  const isUp = metric.deltaPct > 0;
  const isFlat = metric.deltaPct === 0;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "4px",
        fontSize: "11px",
        fontWeight: 700,
        color: isFlat ? "#6E5B4E" : isUp ? "#0F7A50" : "#B91C1C",
      }}
    >
      <span>{isFlat ? "• 0%" : isUp ? `▲ +${metric.deltaPct}%` : `▼ ${metric.deltaPct}%`}</span>
      <span style={{ fontWeight: 500, color: "#866951" }}>{comparisonLabel}</span>
    </span>
  );
}

export default function AnalyticsAdminTab({
  orders,
  products,
  customers,
}: AnalyticsAdminTabProps) {
  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>("monthly");
  const [hoveredBucketKey, setHoveredBucketKey] = useState<string | null>(null);

  const report = useMemo(
    () => computeBusinessAnalytics(orders, products, customers, timeframe),
    [orders, products, customers, timeframe]
  );

  const activeTfMeta =
    ANALYTICS_TIMEFRAMES.find((t) => t.id === timeframe) || ANALYTICS_TIMEFRAMES[1];

  const maxBucketRevenue = useMemo(() => {
    const maxVal = Math.max(...report.timeSeries.map((b) => b.revenue), 0);
    return maxVal > 0 ? maxVal : 1;
  }, [report.timeSeries]);

  const hoveredBucket =
    report.timeSeries.find((b) => b.key === hoveredBucketKey) || null;

  const handleExportCsv = () => {
    const rows = [
      ["Metric", "Value"],
      ["Timeframe", activeTfMeta.label],
      ["Range Start", report.rangeStartIso],
      ["Range End", report.rangeEndIso],
      ["Gross Sales (INR)", String(report.kpis.grossSales.current)],
      ["Collected Revenue (INR)", String(report.kpis.collectedRevenue.current)],
      ["Pending COD Revenue (INR)", String(report.kpis.pendingCodRevenue)],
      ["Net Revenue Ex-GST (INR)", String(report.kpis.netRevenueExTax)],
      ["Estimated Inclusive GST (INR)", String(report.kpis.estimatedGst)],
      ["Total Discounts (INR)", String(report.kpis.totalDiscounts)],
      ["Shipping Collected (INR)", String(report.kpis.totalShipping)],
      ["Orders (Non-Cancelled)", String(report.kpis.orderCount.current)],
      ["Delivered Orders", String(report.kpis.deliveredCount)],
      ["Cancelled Orders", String(report.kpis.cancelledCount)],
      ["Cancellation Rate (%)", String(report.kpis.cancellationRatePct)],
      ["Exchange Rate (%)", String(report.kpis.exchangeRatePct)],
      ["Average Order Value (INR)", String(report.kpis.averageOrderValue.current)],
      ["Units Sold", String(report.kpis.unitsSold.current)],
      ["New Customers", String(report.kpis.newCustomers.current)],
      ["Repeat Buyer Rate (%)", String(report.kpis.repeatBuyerRatePct)],
      [],
      ["Period Bucket", "Gross Revenue (INR)", "Collected Revenue (INR)", "Orders", "Units"],
      ...report.timeSeries.map((b) => [
        b.label,
        String(Math.round(b.revenue)),
        String(Math.round(b.collectedRevenue)),
        String(b.orders),
        String(b.units),
      ]),
    ];

    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `avsaraa-kpi-report-${timeframe}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const totalPaymentOrders = report.kpis.prepaidOrdersCount + report.kpis.codOrdersCount;
  const prepaidSharePct =
    totalPaymentOrders > 0
      ? Math.round((report.kpis.prepaidOrdersCount / totalPaymentOrders) * 100)
      : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Header & Timeframe Selector */}
      <div
        style={{
          backgroundColor: "#FFFFFF",
          border: "1px solid #E8DED3",
          borderRadius: "14px",
          padding: "18px 22px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "14px",
          boxShadow: "0 4px 16px rgba(38,27,19,0.03)",
        }}
      >
        <div>
          <h2
            style={{
              margin: 0,
              fontFamily: "var(--font-serif), Georgia, serif",
              fontSize: "20px",
              fontWeight: 600,
              color: "#261B13",
            }}
          >
            Performance Breakdown
          </h2>
          <p style={{ margin: "3px 0 0", fontSize: "12.5px", color: "#6E5B4E" }}>
            Showing:{" "}
            <strong>
              {new Date(report.rangeStartIso).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}{" "}
              –{" "}
              {new Date(new Date(report.rangeEndIso).getTime() - 1).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </strong>{" "}
            · Excludes cancelled orders
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <div
            role="tablist"
            aria-label="Analytics Timeframe"
            style={{
              display: "inline-flex",
              gap: "4px",
              backgroundColor: "#EFE8E1",
              padding: "4px",
              borderRadius: "10px",
              flexWrap: "wrap",
            }}
          >
            {ANALYTICS_TIMEFRAMES.map((tf) => {
              const active = timeframe === tf.id;
              return (
                <button
                  key={tf.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTimeframe(tf.id);
                    setHoveredBucketKey(null);
                  }}
                  style={{
                    padding: "7px 13px",
                    borderRadius: "8px",
                    border: "none",
                    backgroundColor: active ? "#261B13" : "transparent",
                    color: active ? "#FAF7F2" : "#5A4535",
                    fontSize: "12px",
                    fontWeight: active ? 700 : 600,
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                    whiteSpace: "nowrap",
                  }}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              border: "1px solid #C5A059",
              backgroundColor: "#FAF7F2",
              color: "#261B13",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            📥 Export CSV
          </button>
        </div>
      </div>

      {/* Primary KPI Grid (6 Key Business Metrics — 3x2 balanced on desktop) */}
      <div className="admin-kpi-grid-3col">
        {/* 1. Gross Sales */}
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "14px",
            padding: "18px 20px",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951" }}>
            Total Sales
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, color: "#261B13", marginTop: "6px" }}>
            {formatINR(report.kpis.grossSales.current)}
          </div>
          <div style={{ marginTop: "6px" }}>
            <DeltaBadge metric={report.kpis.grossSales} comparisonLabel={activeTfMeta.comparisonLabel} />
          </div>
        </div>

        {/* 2. Collected Revenue */}
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "14px",
            padding: "18px 20px",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951" }}>
            Money Received (Paid)
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, color: "#0F7A50", marginTop: "6px" }}>
            {formatINR(report.kpis.collectedRevenue.current)}
          </div>
          <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "2px" }}>
            <DeltaBadge metric={report.kpis.collectedRevenue} comparisonLabel={activeTfMeta.comparisonLabel} />
            {report.kpis.pendingCodRevenue > 0 && (
              <span style={{ fontSize: "11px", color: "#B37A2C", fontWeight: 600 }}>
                {formatINR(report.kpis.pendingCodRevenue)} Pending COD
              </span>
            )}
          </div>
        </div>

        {/* 3. Net Revenue (Ex-GST) & Tax */}
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "14px",
            padding: "18px 20px",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951" }}>
            Sales After Tax (Ex-GST)
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, color: "#261B13", marginTop: "6px" }}>
            {formatINR(report.kpis.netRevenueExTax)}
          </div>
          <div style={{ marginTop: "6px", fontSize: "11px", color: "#6E5B4E" }}>
            Est. GST: <strong>{formatINR(report.kpis.estimatedGst)}</strong> · Discounts:{" "}
            <strong>{formatINR(report.kpis.totalDiscounts)}</strong> ({report.kpis.discountRatePct}%)
          </div>
        </div>

        {/* 4. Orders & Fulfilment */}
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "14px",
            padding: "18px 20px",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951" }}>
            Active Orders
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, color: "#261B13", marginTop: "6px" }}>
            {report.kpis.orderCount.current}
          </div>
          <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "2px" }}>
            <DeltaBadge metric={report.kpis.orderCount} comparisonLabel={activeTfMeta.comparisonLabel} />
            <span style={{ fontSize: "11px", color: "#6E5B4E" }}>
              {report.kpis.deliveredCount} Delivered · {report.kpis.cancellationRatePct}% Cancel ·{" "}
              {report.kpis.exchangeRatePct}% Exchange
            </span>
          </div>
        </div>

        {/* 5. AOV & Units Sold */}
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "14px",
            padding: "18px 20px",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951" }}>
            Average Order Size
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, color: "#261B13", marginTop: "6px" }}>
            {formatINR(report.kpis.averageOrderValue.current)}
          </div>
          <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "2px" }}>
            <DeltaBadge metric={report.kpis.averageOrderValue} comparisonLabel={activeTfMeta.comparisonLabel} />
            <span style={{ fontSize: "11px", color: "#6E5B4E" }}>
              <strong>{report.kpis.unitsSold.current}</strong> Units Sold ({report.kpis.avgItemsPerOrder} items/order)
            </span>
          </div>
        </div>

        {/* 6. Customer Growth & Retention */}
        <div
          style={{
            backgroundColor: "#FFFFFF",
            border: "1px solid #E8DED3",
            borderRadius: "14px",
            padding: "18px 20px",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951" }}>
            Buyers &amp; Repeat Customers
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, color: "#261B13", marginTop: "6px" }}>
            {report.kpis.activeBuyersCount} Buyers
          </div>
          <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "2px" }}>
            <DeltaBadge metric={report.kpis.newCustomers} comparisonLabel="new signups vs prior" />
            <span style={{ fontSize: "11px", color: "#6E5B4E" }}>
              Returning Buyers: <strong>{report.kpis.repeatBuyerRatePct}%</strong> ({report.kpis.repeatBuyersCount} repeat)
            </span>
          </div>
        </div>
      </div>

      {/* Revenue & Orders Time-Series Chart */}
      <div
        style={{
          backgroundColor: "#FFFFFF",
          border: "1px solid #E8DED3",
          borderRadius: "14px",
          padding: "20px 22px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 700, color: "#261B13" }}>
              Sales Over Time · {activeTfMeta.label}
            </h3>
            <span style={{ fontSize: "12px", color: "#6E5B4E" }}>
              Hover or tap any bar to see details
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "14px", fontSize: "11.5px", color: "#5A4535" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span style={{ width: "10px", height: "10px", borderRadius: "2px", backgroundColor: "#C5A059" }} />
              Total Sales
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span style={{ width: "10px", height: "10px", borderRadius: "2px", backgroundColor: "#261B13" }} />
              Paid
            </span>
          </div>
        </div>

        {/* Hovered Bucket Readout */}
        <div
          style={{
            minHeight: "34px",
            padding: "7px 12px",
            borderRadius: "8px",
            backgroundColor: "#FAF7F2",
            border: "1px solid #EFE8E1",
            marginBottom: "14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "10px",
            fontSize: "12px",
            color: "#261B13",
          }}
        >
          {hoveredBucket ? (
            <>
              <strong>{hoveredBucket.label}</strong>
              <span>
                Total: <strong>{formatINR(hoveredBucket.revenue)}</strong> · Paid:{" "}
                <strong style={{ color: "#0F7A50" }}>{formatINR(hoveredBucket.collectedRevenue)}</strong> ·{" "}
                <strong>{hoveredBucket.orders}</strong> orders · <strong>{hoveredBucket.units}</strong> units
              </span>
            </>
          ) : (
            <span style={{ color: "#866951" }}>
              Total for {activeTfMeta.label}: <strong>{formatINR(report.kpis.grossSales.current)}</strong> across{" "}
              <strong>{report.kpis.orderCount.current}</strong> orders ({report.kpis.unitsSold.current} units).
            </span>
          )}
        </div>

        {/* Bars */}
        <div className="admin-chart-scroll" style={{ paddingLeft: "10px", paddingRight: "10px" }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${report.timeSeries.length}, minmax(0, 1fr))`,
              minWidth: report.timeSeries.length > 12 ? `${report.timeSeries.length * 26}px` : "100%",
              gap: report.timeSeries.length > 15 ? "4px" : "10px",
              alignItems: "end",
              height: "190px",
              paddingTop: "12px",
              paddingBottom: "4px",
              borderBottom: "1px solid #E8DED3",
            }}
          >
          {report.timeSeries.map((bucket, idx) => {
            const totalHeightPct = bucket.revenue > 0 ? Math.max(6, Math.round((bucket.revenue / maxBucketRevenue) * 100)) : 2;
            const collectedHeightPct =
              bucket.revenue > 0
                ? Math.round((bucket.collectedRevenue / bucket.revenue) * 100)
                : 0;
            const isHovered = hoveredBucketKey === bucket.key;
            const showLabel =
              report.timeSeries.length <= 13 ||
              idx === 0 ||
              idx === report.timeSeries.length - 1 ||
              idx % 5 === 0;

            return (
              <div
                key={bucket.key}
                onMouseEnter={() => setHoveredBucketKey(bucket.key)}
                onMouseLeave={() => setHoveredBucketKey(null)}
                style={{
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "flex-end",
                  alignItems: "center",
                  cursor: "pointer",
                }}
              >
                <div
                  style={{
                    width: "100%",
                    maxWidth: "38px",
                    height: `${totalHeightPct}%`,
                    backgroundColor: bucket.revenue > 0 ? (isHovered ? "#D4AF37" : "#C5A059") : "#EFE8E1",
                    borderRadius: "4px 4px 0 0",
                    position: "relative",
                    overflow: "hidden",
                    transition: "all 0.15s ease",
                  }}
                >
                  {bucket.collectedRevenue > 0 && (
                    <div
                      style={{
                        position: "absolute",
                        bottom: 0,
                        left: 0,
                        right: 0,
                        height: `${collectedHeightPct}%`,
                        backgroundColor: isHovered ? "#3A291D" : "#261B13",
                      }}
                    />
                  )}
                </div>
                <span
                  style={{
                    fontSize: "10px",
                    color: isHovered ? "#261B13" : "#866951",
                    fontWeight: isHovered ? 700 : 500,
                    marginTop: "6px",
                    whiteSpace: "nowrap",
                    visibility: showLabel ? "visible" : "hidden",
                  }}
                >
                  {bucket.label}
                </span>
              </div>
            );
          })}
          </div>
        </div>
      </div>

      {/* Secondary Panels: Payment Mix / Promo / Inventory Health */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(280px, 100%), 1fr))",
          gap: "16px",
        }}
      >
        {/* Payment & Promo Mix */}
        <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E8DED3", borderRadius: "14px", padding: "18px 20px" }}>
          <h3 style={{ margin: "0 0 12px", fontSize: "14px", fontWeight: 700, color: "#261B13" }}>
            Payment Mix &amp; Promo Performance
          </h3>
          <div style={{ marginBottom: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "6px" }}>
              <span>Razorpay Prepaid ({report.kpis.prepaidOrdersCount})</span>
              <strong>{formatINR(report.kpis.prepaidRevenue)}</strong>
            </div>
            <div style={{ height: "8px", borderRadius: "999px", backgroundColor: "#EFE8E1", overflow: "hidden" }}>
              <div style={{ width: `${prepaidSharePct}%`, height: "100%", backgroundColor: "#261B13" }} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginTop: "8px", color: "#6E5B4E" }}>
              <span>Cash on Delivery ({report.kpis.codOrdersCount})</span>
              <strong>{formatINR(report.kpis.codRevenue)}</strong>
            </div>
          </div>

          <div className="admin-analytics-2col" style={{ borderTop: "1px dashed #E8DED3", paddingTop: "12px", fontSize: "12px" }}>
            <div>
              <div style={{ color: "#866951", fontSize: "11px" }}>Orders Using Promo Codes</div>
              <div style={{ fontWeight: 700, fontSize: "15px", color: "#261B13" }}>
                {report.kpis.promoUsageRatePct}% ({report.kpis.promoOrdersCount})
              </div>
            </div>
            <div>
              <div style={{ color: "#866951", fontSize: "11px" }}>Shipping Collected</div>
              <div style={{ fontWeight: 700, fontSize: "15px", color: "#261B13" }}>
                {formatINR(report.kpis.totalShipping)}
              </div>
            </div>
          </div>
        </div>

        {/* Inventory & Catalog Health */}
        <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E8DED3", borderRadius: "14px", padding: "18px 20px" }}>
          <h3 style={{ margin: "0 0 12px", fontSize: "14px", fontWeight: 700, color: "#261B13" }}>
            Stock &amp; Product Value
          </h3>
          <div className="admin-analytics-2col" style={{ fontSize: "12.5px" }}>
            <div style={{ padding: "10px", borderRadius: "8px", backgroundColor: "#FAF7F2" }}>
              <div style={{ fontSize: "11px", color: "#866951" }}>Total Stock Value</div>
              <div style={{ fontWeight: 700, fontSize: "16px", color: "#261B13", marginTop: "2px" }}>
                {formatINR(report.inventoryHealth.inventoryRetailValue)}
              </div>
            </div>
            <div style={{ padding: "10px", borderRadius: "8px", backgroundColor: "#FAF7F2" }}>
              <div style={{ fontSize: "11px", color: "#866951" }}>Total Items in Stock</div>
              <div style={{ fontWeight: 700, fontSize: "16px", color: "#261B13", marginTop: "2px" }}>
                {report.inventoryHealth.totalUnitsInStock} ({report.inventoryHealth.totalSkus} Variants)
              </div>
            </div>
            <div style={{ padding: "10px", borderRadius: "8px", backgroundColor: "#FFFBEB" }}>
              <div style={{ fontSize: "11px", color: "#92400E" }}>Low Stock (1–5 pcs)</div>
              <div style={{ fontWeight: 700, fontSize: "16px", color: "#B37A2C", marginTop: "2px" }}>
                {report.inventoryHealth.lowStockCount}
              </div>
            </div>
            <div style={{ padding: "10px", borderRadius: "8px", backgroundColor: "#FEF2F2" }}>
              <div style={{ fontSize: "11px", color: "#991B1B" }}>Out of Stock</div>
              <div style={{ fontWeight: 700, fontSize: "16px", color: "#DC2626", marginTop: "2px" }}>
                {report.inventoryHealth.outOfStockCount}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Breakdowns: Top Products, Categories, States & Coupons */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(280px, 100%), 1fr))",
          gap: "16px",
        }}
      >
        {/* Top Products */}
        <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E8DED3", borderRadius: "14px", padding: "18px 20px" }}>
          <h3 style={{ margin: "0 0 12px", fontSize: "14px", fontWeight: 700, color: "#261B13" }}>
            Top Selling Products
          </h3>
          {report.topProducts.length === 0 ? (
            <p style={{ fontSize: "12.5px", color: "#866951", margin: 0 }}>No sales recorded in this timeframe.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {report.topProducts.map((p) => (
                <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", fontSize: "12.5px", borderBottom: "1px solid #F5EFE8", paddingBottom: "6px" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, color: "#261B13", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.name}
                    </div>
                    <div style={{ fontSize: "11px", color: "#866951" }}>
                      {p.category} · {p.units} sold
                    </div>
                  </div>
                  <strong style={{ color: "#261B13", flexShrink: 0 }}>{formatINR(p.revenue)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Category & Region Breakdown */}
        <div style={{ backgroundColor: "#FFFFFF", border: "1px solid #E8DED3", borderRadius: "14px", padding: "18px 20px" }}>
          <h3 style={{ margin: "0 0 12px", fontSize: "14px", fontWeight: 700, color: "#261B13" }}>
            Category Revenue &amp; Top States
          </h3>
          {report.categoryBreakdown.length === 0 && report.topStates.length === 0 ? (
            <p style={{ fontSize: "12.5px", color: "#866951", margin: 0 }}>No category or regional orders in this timeframe.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {report.categoryBreakdown.map((c) => (
                <div key={c.category}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                    <span style={{ fontWeight: 600, color: "#261B13" }}>
                      {c.category} ({c.units} pcs)
                    </span>
                    <span style={{ color: "#5A4535" }}>
                      {formatINR(c.revenue)} ({c.sharePct}%)
                    </span>
                  </div>
                  <div style={{ height: "6px", borderRadius: "999px", backgroundColor: "#F2EBE3", overflow: "hidden" }}>
                    <div style={{ width: `${c.sharePct}%`, height: "100%", backgroundColor: "#866951" }} />
                  </div>
                </div>
              ))}

              {report.topStates.length > 0 && (
                <div style={{ borderTop: "1px dashed #E8DED3", paddingTop: "10px" }}>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "#866951", textTransform: "uppercase", marginBottom: "6px" }}>
                    Top Shipping States
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {report.topStates.map((st) => (
                      <span
                        key={st.state}
                        style={{
                          fontSize: "11px",
                          padding: "4px 8px",
                          borderRadius: "6px",
                          backgroundColor: "#FAF7F2",
                          border: "1px solid #E8DED3",
                          color: "#261B13",
                        }}
                      >
                        {st.state}: <strong>{st.orders}</strong> ({formatINR(st.revenue)})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
