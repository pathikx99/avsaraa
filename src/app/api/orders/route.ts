import { NextResponse } from "next/server";
import crypto from "crypto";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { Order, OrderItem, CreateOrderPayload, PaymentStatus, OrderStatus } from "@/types/order";
import {
  isValidIndianPincode,
  isValidGujaratPincode,
  calculateOrderTotals,
  resolveProductGstRate,
  type GstLineItem,
} from "@/lib/financials";
import { validateCouponEngine, incrementCouponUsage, decrementCouponUsage } from "@/lib/couponManager";
import { dispatchOrderSuccessEmails } from "@/lib/emailService";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { syncConfirmedOrderToShiprocket } from "@/lib/shiprocketService";
import { enqueueAndRunPostCommitJobs } from "@/lib/jobQueue";
import { deductInventory, restoreInventory } from "@/lib/inventory";
import { invalidateProductsCache } from "@/app/api/products/route";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { generateSequentialOrderNumber, formatOrderNumber, extractTrailingSequence } from "@/lib/idGenerator";
import { headers } from "next/headers";
import {
  validateOrderContacts,
  isContactProofTokenConsumed,
  consumeContactProofTokens,
  syncVerifiedOrderPhone,
} from "@/lib/contactVerification";
import { getClientIp } from "@/lib/requestIp";
import { attachGuestOrderAccessCookie } from "@/lib/guestOrderAccess";
import { buildPreOrderItemKey } from "@/lib/orderLifecycle";
import { validateProductVariantForCheckout, type DbProductForCheckout } from "@/lib/variantValidation";
import {
  validateRewardPointsRedemption,
  deductRewardPoints,
  creditRewardPoints,
  validateGiftCardCode,
  redeemGiftCardBalance,
  restoreGiftCardBalance,
} from "@/lib/rewardsAndGiftCards";

export async function POST(request: Request) {
  try {
    // CSRF protection for state-changing order creation
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const headerList = await headers();
    const ip = getClientIp(headerList);
    const rateCheck = await checkDbRateLimit(`order-place:${ip}`, 10, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many order attempts. Please retry in ${rateCheck.resetSeconds} seconds.` },
        { status: 429 }
      );
    }

    // 1. Authenticate Requester (or enable Guest Checkout)
    const serverClient = await createSupabaseServerClient();
    const {
      data: { user: cookieUser },
    } = await serverClient.auth.getUser();

    let authenticatedUser = cookieUser;
    if (!authenticatedUser) {
      const authHeader = request.headers.get("authorization");
      if (authHeader?.startsWith("Bearer ")) {
        const token = authHeader.substring(7);
        const { data: jwtData } = await serverClient.auth.getUser(token);
        if (jwtData?.user) {
          authenticatedUser = jwtData.user;
        }
      }
    }

    // Guest Checkout Support:
    // When unauthenticated, route through system guest account for seamless zero-friction purchase
    const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
    const isGuest = !authenticatedUser?.id;
    const currentUserId = authenticatedUser?.id || GUEST_SYSTEM_USER_ID;

    // 2. Parse and Validate Request Payload
    const body = (await request.json().catch(() => null)) as CreateOrderPayload | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, message: "Invalid JSON request body." },
        { status: 400 }
      );
    }
    const {
      shipping_address_id,
      shipping_address_snapshot,
      items,
      coupon_code,
      payment_method,
      notes,
    } = body;
    const rawBody = body as unknown as Record<string, unknown>;
    const requestedRewardPoints = Number(rawBody.redeem_points || 0);
    const requestedGiftCardCode = typeof rawBody.gift_card_code === "string" ? rawBody.gift_card_code.trim() : "";

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, message: "Your shopping bag is empty." },
        { status: 400 }
      );
    }

    if (
      !shipping_address_snapshot ||
      !shipping_address_snapshot.recipient_name ||
      !shipping_address_snapshot.phone_number ||
      !shipping_address_snapshot.address_line1 ||
      !shipping_address_snapshot.city ||
      !shipping_address_snapshot.postal_code
    ) {
      return NextResponse.json(
        { success: false, message: "A complete delivery address is required." },
        { status: 400 }
      );
    }

    if (isGuest) {
      shipping_address_snapshot.is_guest = true;
      if (!shipping_address_snapshot.email || !shipping_address_snapshot.email.includes("@")) {
        return NextResponse.json(
          { success: false, message: "A valid email address is required for guest checkout." },
          { status: 400 }
        );
      }
    }

    // 2.1 Contact Verification: Ensure both WhatsApp Phone and Email are verified
    let userProfile: { phone_number?: string | null; phone_verified?: boolean | null; email?: string | null } | null = null;
    if (authenticatedUser?.id) {
      try {
        const { data: prof, error: profErr } = await getAdminSupabaseClient()
          .from("profiles")
          .select("phone_number, phone_verified, email")
          .eq("id", authenticatedUser.id)
          .maybeSingle();

        if (profErr) {
          const fallback = await getAdminSupabaseClient()
            .from("profiles")
            .select("phone_number, email")
            .eq("id", authenticatedUser.id)
            .maybeSingle();
          userProfile = fallback.data;
        } else {
          userProfile = prof;
        }
      } catch {
        // Non-blocking fallback
      }
    }

    const contactCheck = validateOrderContacts({
      phone: shipping_address_snapshot.phone_number,
      email: shipping_address_snapshot.email,
      verificationTokens: body.verification_tokens,
      user: authenticatedUser,
      userProfile,
    });

    if (!contactCheck.valid) {
      return NextResponse.json(
        {
          success: false,
          code: "CONTACT_VERIFICATION_REQUIRED",
          message: contactCheck.error || "Contact verification required.",
          phoneVerified: contactCheck.phoneVerified,
          emailVerified: contactCheck.emailVerified,
        },
        { status: 400 }
      );
    }

    // Check single-use proof token replay prevention
    if (body.verification_tokens?.phone_token) {
      const isConsumed = await isContactProofTokenConsumed(body.verification_tokens.phone_token);
      if (isConsumed) {
        return NextResponse.json(
          {
            success: false,
            code: "TOKEN_ALREADY_USED",
            message:
              "This WhatsApp verification code has already been used for an order. Please verify again.",
          },
          { status: 400 }
        );
      }
    }
    if (body.verification_tokens?.email_token) {
      const isConsumed = await isContactProofTokenConsumed(body.verification_tokens.email_token);
      if (isConsumed) {
        return NextResponse.json(
          {
            success: false,
            code: "TOKEN_ALREADY_USED",
            message:
              "This Email verification code has already been used for an order. Please verify again.",
          },
          { status: 400 }
        );
      }
    }

    // 3. Pan-India 6-Digit PIN Code Validation
    const postalCode = shipping_address_snapshot.postal_code;
    if (!isValidIndianPincode(postalCode)) {
      return NextResponse.json(
        {
          success: false,
          message: `Invalid postal code: Pin code "${postalCode || "empty"}" must be a valid 6-digit Indian PIN code.`,
        },
        { status: 400 }
      );
    }

    // 4. Compute Financials & Validate Items with Canonical Database Prices
    const adminClient = getAdminSupabaseClient();
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const productIds = Array.from(
      new Set(
        items
          .map((item) => item.product_id)
          .filter((id): id is string => typeof id === "string" && UUID_REGEX.test(id.trim()))
      )
    );

    // Fetch verified prices, publish_status, and variant/size stock from database
    const productMap = new Map<string, DbProductForCheckout & { category?: string | null }>();
    if (productIds.length > 0) {
      try {
        const { data: dbProducts } = await adminClient
          .from("products")
          .select("id, name, category, price, image_url, stock_count, publish_status, pre_order, pre_order_deposit_percent, available_sizes, color_variants, specifications")
          .in("id", productIds);

        if (dbProducts) {
          for (const p of dbProducts) {
            productMap.set(p.id, p as DbProductForCheckout & { category?: string | null });
          }
        }
      } catch (err) {
        console.warn("Notice: Canonical price query notice:", err);
      }
    }

    let rawSubtotal = 0;
    const requestedQtyByProduct = new Map<string, number>();
    const requestedQtyByVariant = new Map<string, number>();
    const sanitizedItems: Array<OrderItem & { is_pre_order?: boolean }> = [];
    const gstItems: GstLineItem[] = [];

    for (const item of items) {
      if (!item.product_id || !productMap.has(item.product_id)) {
        return NextResponse.json(
          {
            success: false,
            message: `Unverified product: "${item.product_name || "Unknown item"}". Every piece in your shopping bag must be verified in our catalog.`,
          },
          { status: 400 }
        );
      }

      const dbProduct = productMap.get(item.product_id)!;
      const rawQty = Number(item.quantity);
      if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty < 1 || rawQty > 50) {
        return NextResponse.json(
          {
            success: false,
            message: `Invalid quantity for "${item.product_name}". Quantity must be a whole number between 1 and 50.`,
          },
          { status: 400 }
        );
      }
      const quantity = rawQty;
      const cumulativeProductQty = (requestedQtyByProduct.get(item.product_id) || 0) + quantity;
      requestedQtyByProduct.set(item.product_id, cumulativeProductQty);

      const variantKey = `${item.product_id}::${(item.color || "").trim().toLowerCase()}::${(item.size || "").trim().toLowerCase()}`;
      const cumulativeVariantQty = (requestedQtyByVariant.get(variantKey) || 0) + quantity;
      requestedQtyByVariant.set(variantKey, cumulativeVariantQty);

      const variantCheck = validateProductVariantForCheckout(dbProduct, {
        color: item.color,
        size: item.size,
        quantity: cumulativeVariantQty,
      });

      if (!variantCheck.valid) {
        return NextResponse.json(
          {
            success: false,
            message: variantCheck.error || `Product "${dbProduct.name}" is unavailable.`,
          },
          { status: 400 }
        );
      }

      const baseStockCount = dbProduct.stock_count == null ? null : Number(dbProduct.stock_count);
      if (baseStockCount !== null && baseStockCount < cumulativeProductQty && !variantCheck.isPreOrder && !dbProduct.pre_order) {
        return NextResponse.json(
          {
            success: false,
            message: `Insufficient stock for "${dbProduct.name}". Only ${baseStockCount} available.`,
          },
          { status: 400 }
        );
      }

      const verifiedPrice = variantCheck.unitPrice;
      if (typeof verifiedPrice !== "number" || verifiedPrice <= 0 || isNaN(verifiedPrice)) {
        return NextResponse.json(
          {
            success: false,
            message: `Invalid product pricing configuration for "${item.product_name}".`,
          },
          { status: 400 }
        );
      }

      const totalPrice = verifiedPrice * quantity;
      rawSubtotal += totalPrice;
      gstItems.push({
        lineTotal: totalPrice,
        gstRate: resolveProductGstRate({
          category: dbProduct.category,
          specifications: dbProduct.specifications as Record<string, unknown> | null,
        }),
      });

      const safeClientName =
        typeof item.product_name === "string" ? item.product_name.replace(/[<>]/g, "").trim().slice(0, 200) : "";
      const canonicalProductName =
        safeClientName && safeClientName.startsWith(dbProduct.name) ? safeClientName : dbProduct.name;
      const SAFE_IMAGE_URL_REGEX = /^(\/images\/|https:\/\/)/i;
      const clientImg = typeof item.image_url === "string" ? item.image_url.trim() : "";
      const dbImg = typeof dbProduct.image_url === "string" ? dbProduct.image_url : null;
      const canonicalImageUrl =
        dbImg && SAFE_IMAGE_URL_REGEX.test(dbImg)
          ? dbImg
          : clientImg && SAFE_IMAGE_URL_REGEX.test(clientImg) && !clientImg.toLowerCase().includes(".svg")
          ? clientImg
          : "/images/botanical_flowers.jpg";

      sanitizedItems.push({
        product_id: item.product_id,
        product_name: canonicalProductName,
        image_url: canonicalImageUrl,
        size: item.size || "Standard",
        color: item.color || "Default",
        tailored_blouse: Boolean(item.tailored_blouse),
        unit_price: verifiedPrice,
        quantity,
        total_price: totalPrice,
        is_pre_order: Boolean(variantCheck.isPreOrder),
      });
    }

    // 5. Validate Coupon Code
    let discountAmount = 0;
    let validatedCoupon: string | null = null;
    let validatedCouponPerUserLimit = 1;
    let isFreeShippingCoupon = false;

    if (coupon_code && coupon_code.trim()) {
      const coupValidation = await validateCouponEngine({
        code: coupon_code.trim(),
        subtotal: rawSubtotal,
        userId: isGuest ? null : currentUserId,
        contact: shipping_address_snapshot?.email || shipping_address_snapshot?.phone_number || null,
        contacts: [shipping_address_snapshot?.email, shipping_address_snapshot?.phone_number],
      });

      if (!coupValidation.valid) {
        return NextResponse.json(
          {
            success: false,
            message: coupValidation.message || "Invalid or ineligible promotion code.",
          },
          { status: 400 }
        );
      }

      discountAmount = coupValidation.discountAmount || 0;
      validatedCoupon = coupValidation.coupon?.code || coupon_code.trim().toUpperCase();
      validatedCouponPerUserLimit = Number(coupValidation.coupon?.per_user_limit || 1);
      if (coupValidation.coupon?.discount_type === "free_shipping") {
        isFreeShippingCoupon = true;
      }
    }

    // 5.1 Validate Optional Reward Points & Gift Card / Store Credit
    const rewardCheck = await validateRewardPointsRedemption(
      adminClient,
      isGuest ? null : currentUserId,
      requestedRewardPoints,
      Math.max(0, rawSubtotal - discountAmount)
    );
    if (!rewardCheck.valid) {
      return NextResponse.json(
        { success: false, message: rewardCheck.message || "Unable to redeem reward points." },
        { status: 400 }
      );
    }

    const ALLOWED_PAYMENT_METHODS = ["Online Card / UPI", "Razorpay", "Cashfree", "COD"];
    const resolvedPaymentMethod = payment_method || "Razorpay";
    if (!ALLOWED_PAYMENT_METHODS.includes(resolvedPaymentMethod)) {
      return NextResponse.json(
        { success: false, message: `Unsupported payment method "${resolvedPaymentMethod}".` },
        { status: 400 }
      );
    }

    // 6. Comprehensive Financial Breakdown (Courier fee, COD surcharge, category-aware inclusive GST)
    const preCreditFinancials = calculateOrderTotals({
      subtotal: rawSubtotal,
      discountAmount: discountAmount + rewardCheck.discountAmount,
      paymentMethod: resolvedPaymentMethod,
      customShippingFee: isFreeShippingCoupon ? 0 : undefined,
      gstItems,
    });

    let giftCardApplied = 0;
    let validatedGiftCardCode: string | null = null;
    if (requestedGiftCardCode) {
      const gcCheck = await validateGiftCardCode(
        adminClient,
        requestedGiftCardCode,
        preCreditFinancials.totalAmount
      );
      if (!gcCheck.valid) {
        return NextResponse.json(
          { success: false, message: gcCheck.message || "Invalid gift card code." },
          { status: 400 }
        );
      }
      giftCardApplied = gcCheck.appliedAmount;
      validatedGiftCardCode = gcCheck.code || requestedGiftCardCode.toUpperCase();
    }

    const financials = {
      ...preCreditFinancials,
      discountAmount: preCreditFinancials.discountAmount + giftCardApplied,
      totalAmount: Math.max(0, preCreditFinancials.totalAmount - giftCardApplied),
    };

    const isCOD = resolvedPaymentMethod === "COD";
    const isZeroPayable = financials.totalAmount === 0;
    if (!isCOD && !isZeroPayable) {
      return NextResponse.json(
        {
          success: false,
          message: "Prepaid orders must be initiated via the Razorpay checkout session.",
        },
        { status: 400 }
      );
    }
    const orderStatus: OrderStatus = isCOD || isZeroPayable ? "Confirmed" : "Pending";
    const paymentStatus: PaymentStatus = isZeroPayable ? "Paid" : "Pending";
    let orderNumber = await generateSequentialOrderNumber(adminClient);

    const estDelivery = new Date();
    estDelivery.setDate(estDelivery.getDate() + 3);

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let sanitizedAddressId: string | null = null;
    if (!isGuest && authenticatedUser?.id && shipping_address_id && isUuid.test(shipping_address_id)) {
      const { data: ownedAddress } = await adminClient
        .from("addresses")
        .select("id")
        .eq("id", shipping_address_id)
        .eq("user_id", authenticatedUser.id)
        .maybeSingle();
      if (ownedAddress?.id) {
        sanitizedAddressId = ownedAddress.id;
      }
    }

    const sanitizedAddressSnapshot = {
      recipient_name: String(shipping_address_snapshot.recipient_name || "").trim().slice(0, 120),
      phone_number: String(shipping_address_snapshot.phone_number || "").trim().slice(0, 30),
      email: shipping_address_snapshot.email
        ? String(shipping_address_snapshot.email).trim().toLowerCase().slice(0, 200)
        : null,
      is_guest: Boolean(isGuest || shipping_address_snapshot.is_guest),
      address_line1: String(shipping_address_snapshot.address_line1 || "").trim().slice(0, 250),
      address_line2: shipping_address_snapshot.address_line2
        ? String(shipping_address_snapshot.address_line2).trim().slice(0, 250)
        : null,
      landmark: shipping_address_snapshot.landmark
        ? String(shipping_address_snapshot.landmark).trim().slice(0, 150)
        : null,
      city: String(shipping_address_snapshot.city || "").trim().slice(0, 100),
      state: shipping_address_snapshot.state
        ? String(shipping_address_snapshot.state).trim().slice(0, 100)
        : "",
      postal_code: String(shipping_address_snapshot.postal_code || "").trim().slice(0, 12),
      country: shipping_address_snapshot.country
        ? String(shipping_address_snapshot.country).trim().slice(0, 60)
        : "India",
      address_type: shipping_address_snapshot.address_type
        ? String(shipping_address_snapshot.address_type).trim().slice(0, 40)
        : "Home",
    };

    const preOrderItemKeys = Array.from(
      new Set(
        sanitizedItems
          .filter((item) => Boolean(item.is_pre_order))
          .map((item) => buildPreOrderItemKey(item))
      )
    );
    const hasOnlyPreOrderItems = sanitizedItems.length > 0 && sanitizedItems.every((item) => Boolean(item.is_pre_order));

    const sanitizedNotes =
      typeof notes === "string" && notes.trim() ? notes.trim().slice(0, 1000) : null;

    const baseOrderPayload = {
      user_id: currentUserId,
      shipping_address_id: sanitizedAddressId,
      shipping_address_snapshot: {
        ...sanitizedAddressSnapshot,
        reward_points_used: rewardCheck.pointsToRedeem,
        reward_discount_amount: rewardCheck.discountAmount,
        gift_card_code: validatedGiftCardCode,
        gift_card_amount: giftCardApplied,
        ...(preOrderItemKeys.length > 0 ? { pre_order_item_keys: preOrderItemKeys } : {}),
        ...(hasOnlyPreOrderItems ? { pre_order_only: true } : {}),
      },
      subtotal: financials.subtotal,
      discount_amount: financials.discountAmount,
      shipping_fee: financials.shippingFee + financials.codSurcharge, // Total logistics fee
      total_amount: financials.totalAmount,
      coupon_code: validatedCoupon,
      order_status: orderStatus,
      payment_status: financials.totalAmount === 0 ? ("Paid" as PaymentStatus) : paymentStatus,
      payment_method: resolvedPaymentMethod,
      notes: sanitizedNotes,
      courier_partner: postalCode.startsWith("395")
        ? "Avsaraa Dedicated Express Courier"
        : isValidGujaratPincode(postalCode)
        ? "Blue Dart Express Gujarat"
        : "Shiprocket Air Express",
      tracking_number: `BLUEDART-${crypto.randomInt(100000000, 999999999)}`,
      estimated_delivery: estDelivery.toISOString(),
    };

    let createdOrder: Order | null = null;
    let createdItems: OrderItem[] = [];

    let dbOrder: Record<string, unknown> | null = null;
    let orderErr: { code?: string; message?: string } | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const insertAttempt = await adminClient
        .from("orders")
        .insert({ ...baseOrderPayload, order_number: orderNumber })
        .select()
        .single();
      dbOrder = insertAttempt.data as Record<string, unknown> | null;
      orderErr = insertAttempt.error;
      if (!orderErr && dbOrder) break;
      if (orderErr?.code === "23505" && orderErr.message?.includes("order_number")) {
        orderNumber = formatOrderNumber(extractTrailingSequence(orderNumber) + 1);
        continue;
      }
      break;
    }

    if (orderErr || !dbOrder) {
      throw new Error(
        `Failed to create order in database: ${orderErr?.message || "Insert returned no order record."}`
      );
    }

    createdOrder = dbOrder as unknown as Order;

    const dbOrderId = String(dbOrder.id);

    // Insert order items (rollback order row on failure so no orphaned orders remain)
    const itemsToInsert = sanitizedItems.map(({ is_pre_order, ...item }) => {
      void is_pre_order;
      return {
        order_id: dbOrderId,
        ...item,
      };
    });

    const { data: dbItems, error: itemsErr } = await adminClient
      .from("order_items")
      .insert(itemsToInsert)
      .select();

    if (itemsErr || !dbItems || dbItems.length === 0) {
      await adminClient.from("orders").delete().eq("id", dbOrderId);
      throw new Error(
        `Failed to create order items in database: ${itemsErr?.message || "Insert returned no order items."}`
      );
    }

    createdItems = dbItems as OrderItem[];

    // Atomically deduct inventory stock BEFORE consuming single-use tokens/coupons or sending emails (AVS-004 / AVS-005)
    const dbProductIds = new Set(Array.from(productMap.keys()));
    const dbBackedItems = sanitizedItems.filter(
      (item) => item.product_id && dbProductIds.has(item.product_id) && !item.is_pre_order
    );
    if (dbBackedItems.length > 0) {
      const invResult = await deductInventory(adminClient, dbBackedItems);
      if (!invResult.success) {
        // Restore any subset that succeeded before the failed product to maintain exact stock invariant
        const failedIds = new Set(invResult.failedProducts.map((f) => f.productId));
        const itemsToRestore = dbBackedItems.filter((item) => item.product_id && !failedIds.has(item.product_id));
        if (itemsToRestore.length > 0) {
          await restoreInventory(adminClient, itemsToRestore);
        }
        await adminClient.from("orders").delete().eq("id", dbOrder.id);
        return NextResponse.json(
          {
            success: false,
            message: "One or more selected pieces just sold out. Your order was not placed.",
          },
          { status: 400 }
        );
      }
    }

    let couponIncremented = false;
    const rollbackInventoryAndOrder = async () => {
      if (couponIncremented && validatedCoupon) {
        await decrementCouponUsage(adminClient, validatedCoupon);
      }
      await restoreInventory(adminClient, dbBackedItems);
      await adminClient.from("orders").delete().eq("id", dbOrder.id);
    };

    // Atomic coupon usage increment — fail order if limit was reached concurrently (HIGH-04)
    if (validatedCoupon) {
      couponIncremented = await incrementCouponUsage(adminClient, validatedCoupon, {
        userId: isGuest ? null : currentUserId,
        contact: shipping_address_snapshot?.email || shipping_address_snapshot?.phone_number || null,
        perUserLimit: validatedCouponPerUserLimit,
      });
      if (!couponIncremented) {
        await rollbackInventoryAndOrder();
        return NextResponse.json(
          {
            success: false,
            message: `Promo code "${validatedCoupon}" has reached its redemption limit.`,
          },
          { status: 409 }
        );
      }
    }

    // Atomic reward points & gift card balance deduction with rollback on failure
    if (rewardCheck.pointsToRedeem > 0 && !isGuest) {
      const deductedPts = await deductRewardPoints(adminClient, currentUserId, rewardCheck.pointsToRedeem);
      if (!deductedPts) {
        await rollbackInventoryAndOrder();
        return NextResponse.json(
          { success: false, message: "Reward points balance changed. Please retry checkout." },
          { status: 409 }
        );
      }
    }

    if (validatedGiftCardCode && giftCardApplied > 0) {
      const redeemedCard = await redeemGiftCardBalance(adminClient, validatedGiftCardCode, giftCardApplied);
      if (!redeemedCard) {
        if (rewardCheck.pointsToRedeem > 0 && !isGuest) {
          await creditRewardPoints(adminClient, currentUserId, rewardCheck.pointsToRedeem);
        }
        await rollbackInventoryAndOrder();
        return NextResponse.json(
          { success: false, message: "Gift card balance is no longer sufficient. Please retry checkout." },
          { status: 409 }
        );
      }
    }

    // Single-use proof token deduplication: atomically consume in Redis AFTER stock/coupon/credit checks succeed
    if (body.verification_tokens) {
      const consumeResult = await consumeContactProofTokens(body.verification_tokens);
      if (!consumeResult.success && consumeResult.duplicate) {
        if (validatedGiftCardCode && giftCardApplied > 0) {
          await restoreGiftCardBalance(adminClient, validatedGiftCardCode, giftCardApplied);
        }
        if (rewardCheck.pointsToRedeem > 0 && !isGuest) {
          await creditRewardPoints(adminClient, currentUserId, rewardCheck.pointsToRedeem);
        }
        await rollbackInventoryAndOrder();
        return NextResponse.json(
          {
            success: false,
            code: "TOKEN_ALREADY_USED",
            message:
              "This WhatsApp or Email verification code has already been used for an order. Please verify again.",
          },
          { status: 400 }
        );
      }
      if (!isGuest && authenticatedUser?.id && body.verification_tokens.phone_token) {
        await syncVerifiedOrderPhone(adminClient, {
          userId: authenticatedUser.id,
          phone: shipping_address_snapshot.phone_number,
          phoneToken: body.verification_tokens.phone_token,
          existingProfile: userProfile,
        });
      }
    }

    // Mark reservation state as committed/reserved once all resource locks succeed
    await adminClient
      .from("orders")
      .update({ reservation_state: isCOD || isZeroPayable ? "committed" : "reserved" })
      .eq("id", dbOrder.id);

    // Insert payment record
    const { error: paymentInsertErr } = await adminClient.from("payments").insert({
      order_id: dbOrder.id,
      gateway: isCOD ? "Cash on Delivery" : payment_method,
      transaction_id: isCOD
        ? `COD-${orderNumber}`
        : `TXN-${crypto.randomBytes(6).toString("hex").toUpperCase()}`,
      amount: financials.totalAmount,
      currency: "INR",
      status: financials.totalAmount === 0 ? "Paid" : paymentStatus,
      raw_payload: {
        method: payment_method,
        paid_at: new Date().toISOString(),
        cod_surcharge: financials.codSurcharge,
        gst_amount: financials.gstAmount,
        taxable_amount: financials.taxableAmount,
        reward_points_used: rewardCheck.pointsToRedeem,
        gift_card_code: validatedGiftCardCode,
        gift_card_amount: giftCardApplied,
        notes: sanitizedNotes,
      },
    });
    if (paymentInsertErr) {
      console.error("Order payment ledger insert error:", paymentInsertErr.message);
    }

    const finalOrderWithItems = {
      ...createdOrder,
      order_items: createdItems,
    };
    invalidateProductsCache();

    // If order is confirmed immediately (COD or 100% paid via Gift Card/Reward Points), enqueue durable post-commit jobs
    if (isCOD || isZeroPayable) {
      const confirmedWaText = `Namaste ${shipping_address_snapshot.recipient_name}! Your Avsaraa order #${orderNumber} (₹${financials.totalAmount.toLocaleString("en-IN")}) is confirmed. Thank you for shopping with AVSARAA.`;
      await enqueueAndRunPostCommitJobs(
        adminClient,
        {
          orderId: dbOrderId,
          orderNumber,
          totalAmount: financials.totalAmount,
          recipientName: shipping_address_snapshot.recipient_name || null,
          phoneNumber: shipping_address_snapshot.phone_number || null,
          includeRewards: false,
          whatsappMessageText: confirmedWaText,
        },
        {
          syncShiprocket: async () => {
            const res = await syncConfirmedOrderToShiprocket(adminClient, dbOrderId);
            if (res && res.configured && !res.success) throw new Error(res.message);
          },
          sendOrderEmails: async () => {
            await dispatchOrderSuccessEmails(finalOrderWithItems);
          },
          sendWhatsApp: async (waPayload) => {
            const wa = await sendWhatsAppOrderUpdate({
              ...waPayload,
              messageText: `Namaste ${shipping_address_snapshot.recipient_name}! Your Avsaraa order #${orderNumber} (₹${financials.totalAmount.toLocaleString("en-IN")}) is confirmed. Thank you for shopping with AVSARAA.`,
            });
            if (!wa.success && !wa.simulated) throw new Error(wa.error || "WhatsApp send failed");
          },
        }
      ).catch((e) => console.warn("Notice: Order post-commit job runner error:", e));
    }

    const responseOrder = (() => {
      if (
        finalOrderWithItems.shipping_address_snapshot &&
        typeof finalOrderWithItems.shipping_address_snapshot === "object"
      ) {
        const cleanedSnap = {
          ...(finalOrderWithItems.shipping_address_snapshot as unknown as Record<string, unknown>),
        };
        delete cleanedSnap.verification_tokens;
        return { ...finalOrderWithItems, shipping_address_snapshot: cleanedSnap };
      }
      return finalOrderWithItems;
    })();

    const jsonResponse = NextResponse.json({
      success: true,
      message: "Order placed successfully!",
      financials: {
        ...financials,
        inclusive_gst_rate: financials.effectiveGstLabel || "5%",
      },
      order: responseOrder,
    });
    if (isGuest) {
      attachGuestOrderAccessCookie(jsonResponse, request, [dbOrderId, orderNumber]);
    }
    return jsonResponse;
  } catch (err: unknown) {
    console.error("Order creation unexpected error:", err);
    return NextResponse.json(
      { success: false, message: "Unable to place order right now. Please try again." },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const serverClient = await createSupabaseServerClient();
    const {
      data: { user },
    } = await serverClient.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, message: "Unauthorized", orders: [] },
        { status: 401 }
      );
    }

    const adminClient = getAdminSupabaseClient();
    try {
      const { data: orders, error } = await adminClient
        .from("orders")
        .select(`
          *,
          order_items (*)
        `)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(200);

      if (error) {
        return NextResponse.json({ success: true, orders: [] });
      }

      const sanitizedOrders = (orders || []).map((ord) => {
        if (ord.shipping_address_snapshot && typeof ord.shipping_address_snapshot === "object") {
          const cleanedSnap = { ...(ord.shipping_address_snapshot as Record<string, unknown>) };
          delete cleanedSnap.verification_tokens;
          return { ...ord, shipping_address_snapshot: cleanedSnap };
        }
        return ord;
      });

      return NextResponse.json({ success: true, orders: sanitizedOrders });
    } catch {
      return NextResponse.json({ success: true, orders: [] });
    }
  } catch (err: unknown) {
    console.error("Orders GET error:", err);
    return NextResponse.json({ success: false, message: "Error fetching orders", orders: [] }, { status: 500 });
  }
}
