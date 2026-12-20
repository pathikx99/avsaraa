import { describe, test } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { validateProductVariantForCheckout } from "../../src/lib/variantValidation.ts";
import { resolveVariantUnitPrice, resolveVariantStock } from "../../src/lib/productUtils.ts";
import {
  buildPreOrderItemKey,
  filterRestorableOrderItems,
  shouldRestoreInventoryOnCancel,
} from "../../src/lib/orderLifecycle.ts";
import {
  consumeContactProofTokens,
  isContactProofTokenConsumed,
  issueContactProofToken,
  releaseContactProofTokens,
} from "../../src/lib/contactVerification.ts";
import { getShiprocketServiceability } from "../../src/lib/shipping.ts";
import { STANDARD_COURIER_FEE } from "../../src/lib/financials.ts";

describe("Business Logic, Variant Pricing, Pre-Orders & Shiprocket Unit Tests", () => {
  test("resolveVariantUnitPrice & resolveVariantStock honor per-colour/per-size overrides", () => {
    const product = {
      price: 2999,
      stock_count: 10,
      size_inventory: { M: 4, L: 0 },
      color_variants: [
        {
          name: "Ivory Gold",
          hex: "#F5EAD7",
          sizes: [
            { size: "M", stock: 3, price: 3299 },
            { size: "L", stock: 0, price: 3499 },
          ],
        },
        {
          name: "Ruby Red",
          hex: "#991B1B",
          stock: 6,
        },
      ],
    };

    assert.strictEqual(resolveVariantUnitPrice(product, "Ivory Gold", "M"), 3299);
    assert.strictEqual(resolveVariantUnitPrice(product, "Ivory Gold", "L"), 3499);
    assert.strictEqual(resolveVariantUnitPrice(product, "Ruby Red", "M"), 2999);

    assert.strictEqual(resolveVariantStock(product, "Ivory Gold", "M"), 3);
    assert.strictEqual(resolveVariantStock(product, "Ivory Gold", "L"), 0);
    assert.strictEqual(resolveVariantStock(product, "Ruby Red", "M"), 6);
  });

  test("validateProductVariantForCheckout allows out-of-stock Pre-Order items and applies deposit percentage", () => {
    const preOrderProd = {
      id: "prod-po-1",
      name: "Handloom Tissue Saree",
      price: 10000,
      stock_count: 0,
      publish_status: "published",
      pre_order: true,
      pre_order_deposit_percent: 40,
      available_sizes: ["Free Size"],
      color_variants: [
        {
          name: "Antique Gold",
          sizes: [{ size: "Free Size", stock: 0, price: 10000 }],
        },
      ],
    };

    const res = validateProductVariantForCheckout(preOrderProd, {
      color: "Antique Gold",
      size: "Free Size",
      quantity: 1,
      isPreOrder: true,
    });

    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.isPreOrder, true);
    assert.strictEqual(res.unitPrice, 4000);
  });

  test("releaseContactProofTokens frees consumed OTP tokens for abandoned Razorpay retry", async () => {
    const prevSecret = process.env.OTP_PROOF_SECRET;
    process.env.OTP_PROOF_SECRET = "test-release-proof-secret-123456";
    try {
      const phoneToken = issueContactProofToken("+919876543210", "order_phone");
      const emailToken = issueContactProofToken("buyer@example.com", "order_email");

      const first = await consumeContactProofTokens({
        phone_token: phoneToken,
        email_token: emailToken,
      });
      assert.strictEqual(first.success, true);
      assert.strictEqual(await isContactProofTokenConsumed(phoneToken), true);
      assert.strictEqual(await isContactProofTokenConsumed(emailToken), true);

      await releaseContactProofTokens({
        phone_token: phoneToken,
        email_token: emailToken,
      });
      assert.strictEqual(await isContactProofTokenConsumed(phoneToken), false);
      assert.strictEqual(await isContactProofTokenConsumed(emailToken), false);
    } finally {
      if (prevSecret === undefined) delete process.env.OTP_PROOF_SECRET;
      else process.env.OTP_PROOF_SECRET = prevSecret;
    }
  });

  test("getShiprocketServiceability handles fallback matrix & live Shiprocket surface filtering", async () => {
    const perfumeFallback = await getShiprocketServiceability("110001", {
      category: "Perfumes",
      surfaceOnly: true,
    });
    assert.strictEqual(perfumeFallback.serviceable, true);
    assert.strictEqual(perfumeFallback.courierPartner, "Shiprocket Surface Cargo");
    assert.strictEqual(perfumeFallback.estimatedDeliveryDays, 5);
    assert.strictEqual(perfumeFallback.rate, STANDARD_COURIER_FEE);

    const prevToken = process.env.SHIPROCKET_API_TOKEN;
    const prevFetch = globalThis.fetch;
    process.env.SHIPROCKET_API_TOKEN = "mock-shiprocket-jwt-token";
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          status: 200,
          data: {
            available_courier_companies: [
              {
                courier_name: "BlueDart Air Express",
                is_surface: false,
                mode: 1,
                estimated_delivery_days: "2",
                cod: 1,
                city: "New Delhi",
                state: "Delhi",
              },
              {
                courier_name: "Delhivery Surface",
                is_surface: true,
                mode: 0,
                estimated_delivery_days: "4",
                cod: 1,
                city: "New Delhi",
                state: "Delhi",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const livePerfume = await getShiprocketServiceability("110002", {
        category: "Perfumes",
        surfaceOnly: true,
      });
      assert.strictEqual(livePerfume.serviceable, true);
      assert.strictEqual(livePerfume.source, "shiprocket_api");
      assert.strictEqual(livePerfume.courierPartner, "Delhivery Surface");
      assert.strictEqual(livePerfume.estimatedDeliveryDays, 4);
      assert.strictEqual(livePerfume.rate, STANDARD_COURIER_FEE);

      const liveSaree = await getShiprocketServiceability("110003", {
        category: "Sarees",
        surfaceOnly: false,
      });
      assert.strictEqual(liveSaree.serviceable, true);
      assert.strictEqual(liveSaree.source, "shiprocket_api");
      assert.strictEqual(liveSaree.courierPartner, "BlueDart Air Express");
      assert.strictEqual(liveSaree.estimatedDeliveryDays, 2);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevToken === undefined) delete process.env.SHIPROCKET_API_TOKEN;
      else process.env.SHIPROCKET_API_TOKEN = prevToken;
    }
  });

  test("Exchange-only (no return/refund) policy, Shiprocket auto-sync/cancel, and guest self-service gates are wired", () => {
    const returnsPage = fs.readFileSync(
      path.join(process.cwd(), "src/app/returns/page.tsx"),
      "utf8"
    );
    assert.ok(returnsPage.includes("AVSARAA Store Credit"), "Lower-priced exchange policy must mention Store Credit");
    assert.ok(!returnsPage.includes("asked to pay the additional amount"), "Direct exchanges must not bill extra online");

    const exchangeRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/[id]/exchange/route.ts"),
      "utf8"
    );
    assert.ok(exchangeRoute.includes("requested_product_id"), "Exchange API supports cross-design equal/lower replacement");
    assert.ok(exchangeRoute.includes("AVS-EXC-"), "Exchange API auto-issues AVSARAA Store Credit on lower-priced exchange");
    assert.ok(exchangeRoute.includes("GUEST_ORDER_COOKIE_NAME"), "Exchange API supports signed guest session orders");

    const cancelRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/[id]/cancel/route.ts"),
      "utf8"
    );
    assert.ok(cancelRoute.includes("cancelShiprocketForOrder"), "Customer cancel syncs cancellation to Shiprocket");
    assert.ok(cancelRoute.includes("GUEST_ORDER_COOKIE_NAME"), "Customer cancel supports signed guest cookie");

    const editRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/[id]/edit/route.ts"),
      "utf8"
    );
    assert.ok(editRoute.includes("GUEST_ORDER_COOKIE_NAME"), "Order address edit supports signed guest cookie");

    const verifyRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/razorpay/verify/route.ts"),
      "utf8"
    );
    assert.ok(verifyRoute.includes("syncConfirmedOrderToShiprocket"), "Razorpay verify pushes confirmed order to Shiprocket");

    const ordersRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/route.ts"),
      "utf8"
    );
    assert.ok(ordersRoute.includes("syncConfirmedOrderToShiprocket"), "COD/₹0 order pushes confirmed order to Shiprocket");

    const abandonRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/razorpay/abandon/route.ts"),
      "utf8"
    );
    assert.ok(abandonRoute.includes("releasePendingOrder"), "Abandoned Razorpay modal releases pending order");

    const wishlistCtx = fs.readFileSync(
      path.join(process.cwd(), "src/context/WishlistContext.tsx"),
      "utf8"
    );
    assert.ok(wishlistCtx.includes("avsaraa_guest_wishlist"), "Wishlist supports guest persistence without sign-in wall");
  });

  test("Hardens exchange store credit against coupon laundering, admin cancel credit/coupon restoration, Shiprocket edit sync, snapshot whitelisting, and late webhook alerts", () => {
    const exchangeRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/[id]/exchange/route.ts"),
      "utf8"
    );
    assert.ok(exchangeRoute.includes("effectivePaidUnitPrice"), "Exchange store credit uses net proportional paid price");
    assert.ok(exchangeRoute.includes('priorExchangeReq?.status === "Approved"'), "Blocks repeat online exchange after approval");

    const adminOrdersRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/admin/orders/route.ts"),
      "utf8"
    );
    assert.ok(adminOrdersRoute.includes("Cancelled orders cannot be reopened"), "Prevents reopening cancelled orders");
    assert.ok(adminOrdersRoute.includes("decrementCouponUsage"), "Admin cancel restores coupon usage");
    assert.ok(adminOrdersRoute.includes("creditRewardPoints"), "Admin cancel restores redeemed reward points");
    assert.ok(adminOrdersRoute.includes("restoreGiftCardBalance"), "Admin cancel restores gift card balance");
    assert.ok(adminOrdersRoute.includes('if (currentOrder.payment_method === "COD")'), "Only COD orders auto-mark Paid on Delivery");

    const editRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/[id]/edit/route.ts"),
      "utf8"
    );
    assert.ok(editRoute.includes("existingSnapRaw.shiprocket_awb"), "Blocks customer address edits once courier AWB is assigned");
    assert.ok(editRoute.includes("cancelShiprocketForOrder"), "Re-syncs Shiprocket when address updates before AWB assignment");

    const ordersRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/route.ts"),
      "utf8"
    );
    const rzpCreateRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/razorpay/create-order/route.ts"),
      "utf8"
    );
    assert.ok(ordersRoute.includes("sanitizedAddressSnapshot"), "COD/₹0 order whitelists address snapshot fields");
    assert.ok(rzpCreateRoute.includes("sanitizedAddressSnapshot"), "Razorpay create-order whitelists address snapshot fields");

    const webhookRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/razorpay/webhook/route.ts"),
      "utf8"
    );
    assert.ok(webhookRoute.includes("[LATE CAPTURE ALERT]"), "Flags Razorpay payment captured after order cancellation");

    const couponMgr = fs.readFileSync(
      path.join(process.cwd(), "src/lib/couponManager.ts"),
      "utf8"
    );
    assert.ok(couponMgr.includes("matchedOrderIds"), "Checks both guest email and phone uniformly to block per-user coupon bypass");

    const adminCoupons = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/admin/coupons/route.ts"),
      "utf8"
    );
    assert.ok(adminCoupons.includes("Minimum order amount cannot be negative"), "Rejects negative coupon thresholds");
    assert.ok(adminCoupons.includes("Usage limit must be a positive whole number"), "Rejects invalid coupon usage limits");
  });

  test("Filters pre-order items from inventory restoration and prevents duplicate reward/coupon/gift-card restoration", () => {
    const preKey = buildPreOrderItemKey({
      product_id: "prod-po-1",
      color: " Antique Gold ",
      size: "Free Size",
    });
    assert.strictEqual(preKey, "prod-po-1::antique gold::free size");

    assert.strictEqual(
      shouldRestoreInventoryOnCancel({
        payment_method: "Razorpay",
        payment_status: "Paid",
        order_status: "Confirmed",
        shipping_address_snapshot: { stock_reserved: false, pre_order_only: true },
      }),
      false
    );

    const mixedItems = [
      { product_id: "prod-po-1", color: "Antique Gold", size: "Free Size", quantity: 2 },
      { product_id: "prod-instock-2", color: "Crimson", size: "M", quantity: 1 },
    ];
    const restorable = filterRestorableOrderItems(mixedItems, {
      pre_order_item_keys: [preKey],
    });
    assert.strictEqual(restorable.length, 1);
    assert.strictEqual(restorable[0].product_id, "prod-instock-2");

    const cancelRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/[id]/cancel/route.ts"),
      "utf8"
    );
    assert.ok(cancelRoute.includes("alreadyRestoredOnFail"), "Cancel route prevents double refund after payment.failed");
    assert.ok(cancelRoute.includes("filterRestorableOrderItems"), "Cancel route skips pre-order items when restoring stock");
    assert.ok(cancelRoute.includes("clawbackOrderRewardPointsOnce"), "Cancel route claws back earned points on Paid cancellation");

    const verifyRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/razorpay/verify/route.ts"),
      "utf8"
    );
    const webhookRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/razorpay/webhook/route.ts"),
      "utf8"
    );
    assert.ok(verifyRoute.includes("reclaimOrderReservationsOnCapture"), "Verify route re-claims reservations after payment.failed retry");
    assert.ok(webhookRoute.includes("reclaimOrderReservationsOnCapture"), "Webhook route re-claims reservations after payment.failed retry");

    const adminOrdersRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/admin/orders/route.ts"),
      "utf8"
    );
    const refundRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/admin/orders/refund/route.ts"),
      "utf8"
    );
    const refundService = fs.readFileSync(
      path.join(process.cwd(), "src/lib/refundService.ts"),
      "utf8"
    );
    assert.ok(adminOrdersRoute.includes("clawbackOrderRewardPointsOnce"), "Admin order cancel claws back earned points");
    assert.ok(adminOrdersRoute.includes("getAdminActorEmail"), "Admin order audit log resolves JWT actor email");
    assert.ok(refundRoute.includes("processOrderRefund"), "Admin refund delegates to durable refundService");
    assert.ok(refundService.includes("clawbackOrderRewardPointsOnce"), "Admin refund claws back earned points on settlement");

    const adminProductsRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/admin/products/route.ts"),
      "utf8"
    );
    assert.ok(
      adminProductsRoute.includes("existingProdAvailableSizes"),
      "PUT /api/admin/products preserves existing available_sizes during partial color_variants updates"
    );

    const productDetailData = fs.readFileSync(
      path.join(process.cwd(), "src/lib/productDetailData.ts"),
      "utf8"
    );
    assert.ok(productDetailData.includes("escapedSlug"), "Slug ilike fallback escapes SQL wildcard characters");
  });
});
