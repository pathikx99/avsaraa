import type { Order } from "../types/order.ts";
import type { Product } from "../types/product.ts";
import type { CustomerProfile } from "../types/admin.ts";
import { computeInclusiveGst } from "./financials.ts";

export type AnalyticsTimeframe = "weekly" | "monthly" | "3m" | "6m" | "yearly";

export const ANALYTICS_TIMEFRAMES: Array<{
  id: AnalyticsTimeframe;
  label: string;
  shortLabel: string;
  comparisonLabel: string;
}> = [
  { id: "weekly", label: "Weekly (7D)", shortLabel: "7D", comparisonLabel: "vs prior 7 days" },
  { id: "monthly", label: "Monthly (30D)", shortLabel: "30D", comparisonLabel: "vs prior 30 days" },
  { id: "3m", label: "3 Months", shortLabel: "3M", comparisonLabel: "vs prior 3 months" },
  { id: "6m", label: "6 Months", shortLabel: "6M", comparisonLabel: "vs prior 6 months" },
  { id: "yearly", label: "Yearly (12M)", shortLabel: "1Y", comparisonLabel: "vs prior 12 months" },
];

export interface TimeSeriesBucket {
  key: string;
  label: string;
  revenue: number;
  collectedRevenue: number;
  orders: number;
  units: number;
}

export interface ProductPerformanceRow {
  id: string;
  name: string;
  category: string;
  units: number;
  revenue: number;
}

export interface CategoryPerformanceRow {
  category: string;
  units: number;
  revenue: number;
  sharePct: number;
}

export interface RegionPerformanceRow {
  state: string;
  orders: number;
  revenue: number;
}

export interface CouponPerformanceRow {
  code: string;
  uses: number;
  discountGiven: number;
  revenue: number;
}

export interface PeriodComparisonMetric {
  current: number;
  previous: number;
  deltaPct: number | null;
}

export interface BusinessAnalyticsReport {
  timeframe: AnalyticsTimeframe;
  rangeStartIso: string;
  rangeEndIso: string;
  kpis: {
    grossSales: PeriodComparisonMetric;
    collectedRevenue: PeriodComparisonMetric;
    orderCount: PeriodComparisonMetric;
    averageOrderValue: PeriodComparisonMetric;
    unitsSold: PeriodComparisonMetric;
    newCustomers: PeriodComparisonMetric;
    pendingCodRevenue: number;
    merchandiseSubtotal: number;
    totalDiscounts: number;
    discountRatePct: number;
    totalShipping: number;
    estimatedGst: number;
    netRevenueExTax: number;
    totalOrdersWithCancelled: number;
    deliveredCount: number;
    cancelledCount: number;
    cancellationRatePct: number;
    exchangeCount: number;
    exchangeRatePct: number;
    avgItemsPerOrder: number;
    activeBuyersCount: number;
    repeatBuyersCount: number;
    repeatBuyerRatePct: number;
    prepaidOrdersCount: number;
    prepaidRevenue: number;
    codOrdersCount: number;
    codRevenue: number;
    promoOrdersCount: number;
    promoRevenue: number;
    promoUsageRatePct: number;
  };
  inventoryHealth: {
    totalSkus: number;
    totalUnitsInStock: number;
    inventoryRetailValue: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  timeSeries: TimeSeriesBucket[];
  topProducts: ProductPerformanceRow[];
  categoryBreakdown: CategoryPerformanceRow[];
  topStates: RegionPerformanceRow[];
  couponBreakdown: CouponPerformanceRow[];
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toIstDate(date: Date): Date {
  return new Date(date.getTime() + IST_OFFSET_MS);
}

function fromIstParts(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day, 0, 0, 0, 0) - IST_OFFSET_MS);
}

function formatDayKey(istDate: Date): string {
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, "0");
  const d = String(istDate.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatMonthKey(istDate: Date): string {
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function computeDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) {
    return current > 0 ? 100 : null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function getWindowBounds(
  timeframe: AnalyticsTimeframe,
  now: Date
): {
  currentStart: Date;
  currentEnd: Date;
  previousStart: Date;
  previousEnd: Date;
  buckets: Array<{ key: string; label: string; startMs: number; endMs: number }>;
} {
  const istNow = toIstDate(now);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const d = istNow.getUTCDate();
  const todayStart = fromIstParts(y, m, d);
  const tomorrowStart = fromIstParts(y, m, d + 1);
  const dayMs = 24 * 60 * 60 * 1000;

  if (timeframe === "weekly") {
    const currentStart = new Date(todayStart.getTime() - 6 * dayMs);
    const previousStart = new Date(currentStart.getTime() - 7 * dayMs);
    const buckets = Array.from({ length: 7 }, (_, idx) => {
      const bStart = new Date(currentStart.getTime() + idx * dayMs);
      const bEnd = new Date(bStart.getTime() + dayMs);
      const bIst = toIstDate(bStart);
      return {
        key: formatDayKey(bIst),
        label: bIst.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
        startMs: bStart.getTime(),
        endMs: bEnd.getTime(),
      };
    });
    return { currentStart, currentEnd: tomorrowStart, previousStart, previousEnd: currentStart, buckets };
  }

  if (timeframe === "monthly") {
    const currentStart = new Date(todayStart.getTime() - 29 * dayMs);
    const previousStart = new Date(currentStart.getTime() - 30 * dayMs);
    const buckets = Array.from({ length: 30 }, (_, idx) => {
      const bStart = new Date(currentStart.getTime() + idx * dayMs);
      const bEnd = new Date(bStart.getTime() + dayMs);
      const bIst = toIstDate(bStart);
      return {
        key: formatDayKey(bIst),
        label: bIst.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
        startMs: bStart.getTime(),
        endMs: bEnd.getTime(),
      };
    });
    return { currentStart, currentEnd: tomorrowStart, previousStart, previousEnd: currentStart, buckets };
  }

  if (timeframe === "3m") {
    // 13 weekly buckets covering ~91 days
    const totalWeeks = 13;
    const weekMs = 7 * dayMs;
    const currentStart = new Date(tomorrowStart.getTime() - totalWeeks * weekMs);
    const previousStart = new Date(currentStart.getTime() - totalWeeks * weekMs);
    const buckets = Array.from({ length: totalWeeks }, (_, idx) => {
      const bStart = new Date(currentStart.getTime() + idx * weekMs);
      const bEnd = new Date(bStart.getTime() + weekMs);
      const bIst = toIstDate(bStart);
      return {
        key: `w-${formatDayKey(bIst)}`,
        label: bIst.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
        startMs: bStart.getTime(),
        endMs: bEnd.getTime(),
      };
    });
    return { currentStart, currentEnd: tomorrowStart, previousStart, previousEnd: currentStart, buckets };
  }

  const monthCount = timeframe === "6m" ? 6 : 12;
  const currentStart = fromIstParts(y, m - (monthCount - 1), 1);
  const previousStart = fromIstParts(y, m - (monthCount * 2 - 1), 1);
  const buckets = Array.from({ length: monthCount }, (_, idx) => {
    const bStart = fromIstParts(y, m - (monthCount - 1) + idx, 1);
    const bEnd = fromIstParts(y, m - (monthCount - 1) + idx + 1, 1);
    const bIst = toIstDate(bStart);
    return {
      key: formatMonthKey(bIst),
      label: bIst.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }),
      startMs: bStart.getTime(),
      endMs: Math.min(bEnd.getTime(), tomorrowStart.getTime()),
    };
  });

  return { currentStart, currentEnd: tomorrowStart, previousStart, previousEnd: currentStart, buckets };
}

function summarizeOrdersWindow(orders: Order[], productLookup: Map<string, Product>) {
  const nonCancelled = orders.filter((o) => o.order_status !== "Cancelled");
  const cancelledCount = orders.length - nonCancelled.length;
  const deliveredCount = nonCancelled.filter((o) => o.order_status === "Delivered").length;
  const exchangeCount = nonCancelled.filter(
    (o) => o.order_status === "Exchange Requested" || o.order_status === "Exchanged"
  ).length;

  let grossSales = 0;
  let collectedRevenue = 0;
  let pendingCodRevenue = 0;
  let merchandiseSubtotal = 0;
  let totalDiscounts = 0;
  let totalShipping = 0;
  let estimatedGst = 0;
  let unitsSold = 0;
  let prepaidOrdersCount = 0;
  let prepaidRevenue = 0;
  let codOrdersCount = 0;
  let codRevenue = 0;
  let promoOrdersCount = 0;
  let promoRevenue = 0;

  for (const order of nonCancelled) {
    const total = Number(order.total_amount) || 0;
    const sub = Number(order.subtotal) || 0;
    const disc = Number(order.discount_amount) || 0;
    const ship = Number(order.shipping_fee) || 0;

    grossSales += total;
    merchandiseSubtotal += sub;
    totalDiscounts += disc;
    totalShipping += ship;

    const isPaid = order.payment_status === "Paid" || order.order_status === "Delivered";
    if (isPaid) {
      collectedRevenue += total;
    } else if (order.payment_method === "COD") {
      pendingCodRevenue += total;
    }

    if (order.payment_method === "Razorpay") {
      prepaidOrdersCount += 1;
      prepaidRevenue += total;
    } else {
      codOrdersCount += 1;
      codRevenue += total;
    }

    if (order.coupon_code && order.coupon_code.trim()) {
      promoOrdersCount += 1;
      promoRevenue += total;
    }

    const items = Array.isArray(order.order_items) ? order.order_items : [];
    let orderItemGstSum = 0;
    let orderUnits = 0;
    for (const item of items) {
      const qty = Math.max(1, Number(item.quantity) || 1);
      orderUnits += qty;
      const lineTotal = Number(item.total_price) || Number(item.unit_price || 0) * qty;
      const matchedProd = item.product_id ? productLookup.get(item.product_id) : undefined;
      const gstPercent = typeof matchedProd?.gst_rate === "number" ? matchedProd.gst_rate : 5;
      orderItemGstSum += computeInclusiveGst(lineTotal, gstPercent).gstAmount;
    }
    unitsSold += orderUnits;
    if (items.length > 0) {
      estimatedGst += orderItemGstSum;
    } else {
      estimatedGst += computeInclusiveGst(Math.max(0, sub - disc), 5).gstAmount;
    }
  }

  estimatedGst = Math.round(estimatedGst * 100) / 100;
  const orderCount = nonCancelled.length;
  const averageOrderValue = orderCount > 0 ? Math.round(grossSales / orderCount) : 0;

  return {
    totalOrdersWithCancelled: orders.length,
    orderCount,
    cancelledCount,
    deliveredCount,
    exchangeCount,
    grossSales: Math.round(grossSales * 100) / 100,
    collectedRevenue: Math.round(collectedRevenue * 100) / 100,
    pendingCodRevenue: Math.round(pendingCodRevenue * 100) / 100,
    merchandiseSubtotal: Math.round(merchandiseSubtotal * 100) / 100,
    totalDiscounts: Math.round(totalDiscounts * 100) / 100,
    totalShipping: Math.round(totalShipping * 100) / 100,
    estimatedGst,
    unitsSold,
    averageOrderValue,
    prepaidOrdersCount,
    prepaidRevenue: Math.round(prepaidRevenue * 100) / 100,
    codOrdersCount,
    codRevenue: Math.round(codRevenue * 100) / 100,
    promoOrdersCount,
    promoRevenue: Math.round(promoRevenue * 100) / 100,
  };
}

/**
 * Computes comprehensive business KPIs, period-over-period comparisons, time-series buckets,
 * and product/category/region/promo breakdowns across Weekly, Monthly, 3M, 6M, and Yearly views.
 */
export function computeBusinessAnalytics(
  orders: Order[],
  products: Product[],
  customers: CustomerProfile[],
  timeframe: AnalyticsTimeframe,
  now: Date = new Date()
): BusinessAnalyticsReport {
  const { currentStart, currentEnd, previousStart, previousEnd, buckets } = getWindowBounds(timeframe, now);
  const curStartMs = currentStart.getTime();
  const curEndMs = currentEnd.getTime();
  const prevStartMs = previousStart.getTime();
  const prevEndMs = previousEnd.getTime();

  const productLookup = new Map<string, Product>();
  for (const p of products) {
    productLookup.set(p.id, p);
  }

  const currentOrders: Order[] = [];
  const previousOrders: Order[] = [];

  for (const order of orders) {
    const ts = new Date(order.created_at).getTime();
    if (!Number.isFinite(ts)) continue;
    if (ts >= curStartMs && ts < curEndMs) {
      currentOrders.push(order);
    } else if (ts >= prevStartMs && ts < prevEndMs) {
      previousOrders.push(order);
    }
  }

  const curSummary = summarizeOrdersWindow(currentOrders, productLookup);
  const prevSummary = summarizeOrdersWindow(previousOrders, productLookup);

  // Customer metrics
  let currentNewCustomers = 0;
  let previousNewCustomers = 0;
  for (const c of customers) {
    const ts = new Date(c.created_at).getTime();
    if (!Number.isFinite(ts)) continue;
    if (ts >= curStartMs && ts < curEndMs) currentNewCustomers += 1;
    else if (ts >= prevStartMs && ts < prevEndMs) previousNewCustomers += 1;
  }

  // Buyer frequency across non-cancelled lifetime orders for repeat-buyer tracking
  const lifetimeOrderCountByBuyer = new Map<string, number>();
  for (const o of orders) {
    if (o.order_status === "Cancelled") continue;
    const buyerKey =
      o.shipping_address_snapshot?.email?.toLowerCase().trim() ||
      o.shipping_address_snapshot?.phone_number?.replace(/\D/g, "").slice(-10) ||
      o.user_id;
    if (buyerKey) {
      lifetimeOrderCountByBuyer.set(buyerKey, (lifetimeOrderCountByBuyer.get(buyerKey) || 0) + 1);
    }
  }

  const periodBuyers = new Set<string>();
  for (const o of currentOrders) {
    if (o.order_status === "Cancelled") continue;
    const buyerKey =
      o.shipping_address_snapshot?.email?.toLowerCase().trim() ||
      o.shipping_address_snapshot?.phone_number?.replace(/\D/g, "").slice(-10) ||
      o.user_id;
    if (buyerKey) periodBuyers.add(buyerKey);
  }

  let repeatBuyersCount = 0;
  for (const buyer of periodBuyers) {
    if ((lifetimeOrderCountByBuyer.get(buyer) || 0) >= 2) {
      repeatBuyersCount += 1;
    }
  }

  // Time-series buckets + breakdowns (non-cancelled orders in current period)
  const bucketMap = new Map<string, TimeSeriesBucket>();
  for (const b of buckets) {
    bucketMap.set(b.key, {
      key: b.key,
      label: b.label,
      revenue: 0,
      collectedRevenue: 0,
      orders: 0,
      units: 0,
    });
  }

  const productPerfMap = new Map<string, ProductPerformanceRow>();
  const categoryPerfMap = new Map<string, { units: number; revenue: number }>();
  const statePerfMap = new Map<string, RegionPerformanceRow>();
  const couponPerfMap = new Map<string, CouponPerformanceRow>();

  for (const order of currentOrders) {
    if (order.order_status === "Cancelled") continue;
    const ts = new Date(order.created_at).getTime();
    const total = Number(order.total_amount) || 0;
    const isCollected = order.payment_status === "Paid" || order.order_status === "Delivered";
    const items = Array.isArray(order.order_items) ? order.order_items : [];
    const orderUnits = items.reduce((s, it) => s + Math.max(1, Number(it.quantity) || 1), 0);

    // Bucket
    for (const b of buckets) {
      if (ts >= b.startMs && ts < b.endMs) {
        const entry = bucketMap.get(b.key)!;
        entry.revenue += total;
        if (isCollected) entry.collectedRevenue += total;
        entry.orders += 1;
        entry.units += orderUnits;
        break;
      }
    }

    // Products & Categories
    for (const item of items) {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const lineRev = Number(item.total_price) || Number(item.unit_price || 0) * qty;
      const matched = item.product_id ? productLookup.get(item.product_id) : undefined;
      const prodKey = item.product_id || item.product_name;
      const cat = matched?.category || "Other";

      const prevProd = productPerfMap.get(prodKey) || {
        id: prodKey,
        name: matched?.name || item.product_name,
        category: cat,
        units: 0,
        revenue: 0,
      };
      prevProd.units += qty;
      prevProd.revenue += lineRev;
      productPerfMap.set(prodKey, prevProd);

      const prevCat = categoryPerfMap.get(cat) || { units: 0, revenue: 0 };
      prevCat.units += qty;
      prevCat.revenue += lineRev;
      categoryPerfMap.set(cat, prevCat);
    }

    // Region / State
    const rawState = (order.shipping_address_snapshot?.state || "Unknown").trim();
    const stateKey = rawState || "Unknown";
    const prevState = statePerfMap.get(stateKey) || { state: stateKey, orders: 0, revenue: 0 };
    prevState.orders += 1;
    prevState.revenue += total;
    statePerfMap.set(stateKey, prevState);

    // Promo
    if (order.coupon_code && order.coupon_code.trim()) {
      const code = order.coupon_code.trim().toUpperCase();
      const prevCoup = couponPerfMap.get(code) || { code, uses: 0, discountGiven: 0, revenue: 0 };
      prevCoup.uses += 1;
      prevCoup.discountGiven += Number(order.discount_amount) || 0;
      prevCoup.revenue += total;
      couponPerfMap.set(code, prevCoup);
    }
  }

  const totalCatRevenue = Array.from(categoryPerfMap.values()).reduce((s, c) => s + c.revenue, 0);
  const categoryBreakdown: CategoryPerformanceRow[] = Array.from(categoryPerfMap.entries())
    .map(([category, vals]) => ({
      category,
      units: vals.units,
      revenue: Math.round(vals.revenue),
      sharePct: totalCatRevenue > 0 ? Math.round((vals.revenue / totalCatRevenue) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const topProducts = Array.from(productPerfMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  const topStates = Array.from(statePerfMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  const couponBreakdown = Array.from(couponPerfMap.values())
    .sort((a, b) => b.uses - a.uses)
    .slice(0, 6);

  // Inventory Snapshot
  const totalUnitsInStock = products.reduce((s, p) => s + Math.max(0, Number(p.stock_count) || 0), 0);
  const inventoryRetailValue = products.reduce(
    (s, p) => s + Math.max(0, Number(p.price) || 0) * Math.max(0, Number(p.stock_count) || 0),
    0
  );
  const lowStockCount = products.filter(
    (p) => p.stock_count !== undefined && p.stock_count > 0 && p.stock_count <= 5
  ).length;
  const outOfStockCount = products.filter((p) => p.stock_count === 0).length;

  return {
    timeframe,
    rangeStartIso: currentStart.toISOString(),
    rangeEndIso: currentEnd.toISOString(),
    kpis: {
      grossSales: {
        current: curSummary.grossSales,
        previous: prevSummary.grossSales,
        deltaPct: computeDeltaPct(curSummary.grossSales, prevSummary.grossSales),
      },
      collectedRevenue: {
        current: curSummary.collectedRevenue,
        previous: prevSummary.collectedRevenue,
        deltaPct: computeDeltaPct(curSummary.collectedRevenue, prevSummary.collectedRevenue),
      },
      orderCount: {
        current: curSummary.orderCount,
        previous: prevSummary.orderCount,
        deltaPct: computeDeltaPct(curSummary.orderCount, prevSummary.orderCount),
      },
      averageOrderValue: {
        current: curSummary.averageOrderValue,
        previous: prevSummary.averageOrderValue,
        deltaPct: computeDeltaPct(curSummary.averageOrderValue, prevSummary.averageOrderValue),
      },
      unitsSold: {
        current: curSummary.unitsSold,
        previous: prevSummary.unitsSold,
        deltaPct: computeDeltaPct(curSummary.unitsSold, prevSummary.unitsSold),
      },
      newCustomers: {
        current: currentNewCustomers,
        previous: previousNewCustomers,
        deltaPct: computeDeltaPct(currentNewCustomers, previousNewCustomers),
      },
      pendingCodRevenue: curSummary.pendingCodRevenue,
      merchandiseSubtotal: curSummary.merchandiseSubtotal,
      totalDiscounts: curSummary.totalDiscounts,
      discountRatePct:
        curSummary.merchandiseSubtotal > 0
          ? Math.round((curSummary.totalDiscounts / curSummary.merchandiseSubtotal) * 1000) / 10
          : 0,
      totalShipping: curSummary.totalShipping,
      estimatedGst: curSummary.estimatedGst,
      netRevenueExTax: Math.max(0, Math.round((curSummary.grossSales - curSummary.estimatedGst) * 100) / 100),
      totalOrdersWithCancelled: curSummary.totalOrdersWithCancelled,
      deliveredCount: curSummary.deliveredCount,
      cancelledCount: curSummary.cancelledCount,
      cancellationRatePct:
        curSummary.totalOrdersWithCancelled > 0
          ? Math.round((curSummary.cancelledCount / curSummary.totalOrdersWithCancelled) * 1000) / 10
          : 0,
      exchangeCount: curSummary.exchangeCount,
      exchangeRatePct:
        curSummary.orderCount > 0
          ? Math.round((curSummary.exchangeCount / curSummary.orderCount) * 1000) / 10
          : 0,
      avgItemsPerOrder:
        curSummary.orderCount > 0
          ? Math.round((curSummary.unitsSold / curSummary.orderCount) * 10) / 10
          : 0,
      activeBuyersCount: periodBuyers.size,
      repeatBuyersCount,
      repeatBuyerRatePct:
        periodBuyers.size > 0 ? Math.round((repeatBuyersCount / periodBuyers.size) * 1000) / 10 : 0,
      prepaidOrdersCount: curSummary.prepaidOrdersCount,
      prepaidRevenue: curSummary.prepaidRevenue,
      codOrdersCount: curSummary.codOrdersCount,
      codRevenue: curSummary.codRevenue,
      promoOrdersCount: curSummary.promoOrdersCount,
      promoRevenue: curSummary.promoRevenue,
      promoUsageRatePct:
        curSummary.orderCount > 0
          ? Math.round((curSummary.promoOrdersCount / curSummary.orderCount) * 1000) / 10
          : 0,
    },
    inventoryHealth: {
      totalSkus: products.length,
      totalUnitsInStock,
      inventoryRetailValue: Math.round(inventoryRetailValue),
      lowStockCount,
      outOfStockCount,
    },
    timeSeries: buckets.map((b) => bucketMap.get(b.key)!),
    topProducts,
    categoryBreakdown,
    topStates,
    couponBreakdown,
  };
}
