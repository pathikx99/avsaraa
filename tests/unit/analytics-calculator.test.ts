import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeBusinessAnalytics } from "../../src/lib/analyticsCalculator.ts";
import type { Order } from "../../src/types/order.ts";
import type { Product } from "../../src/types/product.ts";
import type { CustomerProfile } from "../../src/types/admin.ts";

describe("Business KPI & Sales Analytics Calculator", () => {
  const fixedNow = new Date("2026-12-01T12:00:00+05:30");

  const products: Product[] = [
    {
      id: "p1",
      name: "White Chikankari Anarkali",
      category: "Dresses",
      price: 3499,
      image_url: "/images/memorial_white_anarkali.jpg",
      stock_count: 10,
      gst_rate: 5,
    },
    {
      id: "p2",
      name: "Banarasi Silk Saree",
      category: "Sarees",
      price: 12000,
      image_url: "/images/saree_model_hero.jpg",
      stock_count: 3,
      gst_rate: 5,
    },
    {
      id: "p3",
      name: "Ivory Linen Dress",
      category: "Dresses",
      price: 2799,
      image_url: "/images/memorial_white_linen_dress.jpg",
      stock_count: 0,
      gst_rate: 0,
    },
  ];

  const customers: CustomerProfile[] = [
    {
      id: "c1",
      full_name: "Ananya",
      email: "ananya@example.com",
      phone_number: "+919876543210",
      membership_tier: "Gold",
      order_count: 2,
      total_spend: 15499,
      created_at: "2026-11-29T10:00:00+05:30",
      updated_at: "2026-11-29T10:00:00+05:30",
    },
    {
      id: "c2",
      full_name: "Meera",
      email: "meera@example.com",
      phone_number: "+919811112222",
      membership_tier: "Standard",
      order_count: 1,
      total_spend: 2799,
      created_at: "2026-09-10T10:00:00+05:30",
      updated_at: "2026-09-10T10:00:00+05:30",
    },
  ];

  const makeOrder = (overrides: Partial<Order>): Order => ({
    id: "ord-1",
    user_id: "c1",
    order_number: "AVS-20261201-00001",
    subtotal: 3499,
    discount_amount: 0,
    shipping_fee: 0,
    total_amount: 3499,
    order_status: "Delivered",
    payment_status: "Paid",
    payment_method: "Razorpay",
    created_at: "2026-11-30T11:00:00+05:30",
    updated_at: "2026-11-30T11:00:00+05:30",
    shipping_address_snapshot: {
      recipient_name: "Ananya",
      phone_number: "+919876543210",
      email: "ananya@example.com",
      address_line1: "12 MG Road",
      city: "Ahmedabad",
      state: "Gujarat",
      postal_code: "380001",
      country: "India",
    },
    order_items: [
      {
        product_id: "p1",
        product_name: "White Chikankari Anarkali",
        image_url: "/images/memorial_white_anarkali.jpg",
        unit_price: 3499,
        quantity: 1,
        total_price: 3499,
      },
    ],
    ...overrides,
  });

  const orders: Order[] = [
    // Current week: Paid Razorpay
    makeOrder({ id: "o1", created_at: "2026-11-30T11:00:00+05:30", total_amount: 3499, coupon_code: "WELCOME10", discount_amount: 350 }),
    // Current week: Pending COD
    makeOrder({
      id: "o2",
      created_at: "2026-11-28T15:00:00+05:30",
      payment_method: "COD",
      payment_status: "Pending",
      order_status: "Dispatched",
      subtotal: 12000,
      total_amount: 12020,
      order_items: [
        {
          product_id: "p2",
          product_name: "Banarasi Silk Saree",
          image_url: "/images/saree_model_hero.jpg",
          unit_price: 12000,
          quantity: 1,
          total_price: 12000,
        },
      ],
    }),
    // Current week: Cancelled (excluded from gross sales)
    makeOrder({
      id: "o3",
      created_at: "2026-11-27T12:00:00+05:30",
      order_status: "Cancelled",
      total_amount: 9999,
    }),
    // Prior week (for delta comparison)
    makeOrder({
      id: "o4",
      user_id: "c2",
      created_at: "2026-11-20T12:00:00+05:30",
      total_amount: 2799,
      subtotal: 2799,
      shipping_address_snapshot: {
        recipient_name: "Meera",
        phone_number: "+919811112222",
        email: "meera@example.com",
        address_line1: "45 Park St",
        city: "Mumbai",
        state: "Maharashtra",
        postal_code: "400001",
        country: "India",
      },
      order_items: [
        {
          product_id: "p3",
          product_name: "Ivory Linen Dress",
          image_url: "/images/memorial_white_linen_dress.jpg",
          unit_price: 2799,
          quantity: 1,
          total_price: 2799,
        },
      ],
    }),
    // 5 months ago (appears in 6m & yearly)
    makeOrder({
      id: "o5",
      created_at: "2026-07-15T12:00:00+05:30",
      total_amount: 5000,
      subtotal: 5000,
    }),
  ];

  it("computes weekly KPIs, period comparisons, cancellations, and inventory health", () => {
    const report = computeBusinessAnalytics(orders, products, customers, "weekly", fixedNow);

    assert.equal(report.timeSeries.length, 7);
    assert.equal(report.kpis.grossSales.current, 15519); // 3499 + 12020 (excludes cancelled)
    assert.equal(report.kpis.collectedRevenue.current, 3499);
    assert.equal(report.kpis.pendingCodRevenue, 12020);
    assert.equal(report.kpis.orderCount.current, 2);
    assert.equal(report.kpis.cancelledCount, 1);
    assert.equal(report.kpis.cancellationRatePct, 33.3);
    assert.equal(report.kpis.averageOrderValue.current, 7760);
    assert.equal(report.kpis.unitsSold.current, 2);
    assert.equal(report.kpis.newCustomers.current, 1);
    assert.equal(report.kpis.repeatBuyerRatePct, 100); // Ananya has lifetime >= 2 non-cancelled orders
    assert.equal(report.kpis.promoOrdersCount, 1);
    assert.equal(report.kpis.totalDiscounts, 350);
    assert.equal(report.inventoryHealth.totalSkus, 3);
    assert.equal(report.inventoryHealth.lowStockCount, 1);
    assert.equal(report.inventoryHealth.outOfStockCount, 1);
    assert.equal(report.topProducts[0].id, "p2");
    assert.equal(report.topStates[0].state, "Gujarat");
  });

  it("produces expected bucket counts for monthly, 3m, 6m, and yearly timeframes", () => {
    const m = computeBusinessAnalytics(orders, products, customers, "monthly", fixedNow);
    const q = computeBusinessAnalytics(orders, products, customers, "3m", fixedNow);
    const h = computeBusinessAnalytics(orders, products, customers, "6m", fixedNow);
    const y = computeBusinessAnalytics(orders, products, customers, "yearly", fixedNow);

    assert.equal(m.timeSeries.length, 30);
    assert.equal(q.timeSeries.length, 13);
    assert.equal(h.timeSeries.length, 6);
    assert.equal(y.timeSeries.length, 12);
    assert.equal(m.kpis.grossSales.current, 18318); // includes Nov 20 order
    assert.equal(h.kpis.grossSales.current, 23318); // includes Jul 15 order
    assert.equal(y.kpis.grossSales.current, 23318);
  });
});
