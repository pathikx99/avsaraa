import { NextResponse } from "next/server";
import crypto from "crypto";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { Order, OrderItem, OrderStatus, PaymentStatus } from "@/types/order";
import {
  isValidIndianPincode,
  isValidGujaratPincode,
  calculateOrderTotals,
  resolveProductGstRate,
  type GstLineItem,
} from "@/lib/financials";
import { validateCouponEngine, incrementCouponUsage, decrementCouponUsage } from "@/lib/couponManager";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import {
  validateOrderContacts,
  isContactProofTokenConsumed,
  consumeContactProofTokens,
  syncVerifiedOrderPhone,
} from "@/lib/contactVerification";
import { generateSequentialOrderNumber, formatOrderNumber, extractTrailingSequence } from "@/lib/idGenerator";
import { getClientIp } from "@/lib/requestIp";
import { attachGuestOrderAccessCookie } from "@/lib/guestOrderAccess";
import { deductInventory, restoreInventory } from "@/lib/inventory";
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
    // CSRF protection for state-changing payment creation
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const ip = getClientIp(request.headers);
    const rateCheck = await checkDbRateLimit(`razorpay-create-order:${ip}`, 15, 60);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many payment creation attempts. Please retry in ${rateCheck.resetSeconds}s.` },
        { status: 429 }
      );
    }

    const serverClient = await createSupabaseServerClient();
    const {
      data: { user: cookieUser },
    } = await serverClient.auth.getUser();

    let user = cookieUser;
    if (!user) {
      const authHeader = request.headers.get("authorization");
      if (authHeader?.startsWith("Bearer ")) {
        const token = authHeader.substring(7);
        const { data: jwtData } = await serverClient.auth.getUser(token);
        if (jwtData?.user) {
          user = jwtData.user;
        }
      }
    }

    let currentUserId = user?.id;
    if (!currentUserId) {
      currentUserId = "7a3b2e24-820f-4706-8cc3-4218b42b0da3"; // System guest user ID
    }
    const isGuest = !user;

    const body = await request.json().catch(() => null);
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
      notes,
    } = body;
    const requestedRewardPoints = Number(body.redeem_points || 0);
    const requestedGiftCardCode = typeof body.gift_card_code === "string" ? body.gift_card_code.trim() : "";

    if (!shipping_address_snapshot) {
      return NextResponse.json(
        { success: false, message: "A valid delivery address snapshot is required." },
        { status: 400 }
      );
    }

    if (isGuest) {
      shipping_address_snapshot.is_guest = true;
    }

    const postalCode = shipping_address_snapshot.postal_code;
    if (!isValidIndianPincode(postalCode)) {
      return NextResponse.json(
        {
          success: false,
          message: `Invalid postal code: Postal code "${postalCode || "empty"}" must be a valid 6-digit Indian PIN code.`,
        },
        { status: 400 }
      );
    }

    // Contact Verification: Ensure both WhatsApp Phone and Email are verified
    let userProfile: { phone_number?: string | null; phone_verified?: boolean | null; email?: string | null } | null = null;
    if (user?.id) {
      try {
        const { data: prof, error: profErr } = await getAdminSupabaseClient()
          .from("profiles")
          .select("phone_number, phone_verified, email")
          .eq("id", user.id)
          .maybeSingle();

        if (profErr) {
          const fallback = await getAdminSupabaseClient()
            .from("profiles")
            .select("phone_number, email")
            .eq("id", user.id)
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
      user,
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

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, message: "Shopping bag cannot be empty." },
        { status: 400 }
      );
    }

    // 1. Verify product pricing & stock server-side strictly against canonical database or seed catalog
    const adminClient = getAdminSupabaseClient();
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const productIds = Array.from(
      new Set(
        items
          .map((i: { product_id: string }) => i.product_id)
          .filter((id): id is string => typeof id === "string" && UUID_REGEX.test(id.trim()))
      )
    );

    const productMap = new Map<string, DbProductForCheckout & { category?: string | null }>();

    if (productIds.length > 0) {
      try {
        const { data: dbProducts } = await adminClient
          .from("products")
          .select("id, price, name, category, image_url, stock_count, publish_status, pre_order, pre_order_deposit_percent, available_sizes, color_variants, specifications")
          .in("id", productIds);

        if (dbProducts) {
          for (const p of dbProducts) {
            productMap.set(p.id, p as DbProductForCheckout & { category?: string | null });
          }
        }
      } catch (dbErr) {
        console.warn("Notice: Canonical price query warning:", dbErr);
      }
    }

    let rawSubtotal = 0;
    const requestedQtyByProduct = new Map<string, number>();
    const requestedQtyByVariant = new Map<string, number>();
    const gstItems: GstLineItem[] = [];
    const sanitizedItems: Array<{
      product_id: string | null;
      catalog_product_id: string;
      product_name: string;
      image_url: string;
      size: string;
      color: string;
      tailored_blouse: boolean;
      unit_price: number;
      quantity: number;
      total_price: number;
      is_pre_order?: boolean;
    }> = [];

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
            message: `Invalid quantity for "${item.product_name || dbProduct.name}". Quantity must be a whole number between 1 and 50.`,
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
            message: `Invalid product pricing configuration for "${item.product_name || dbProduct.name}".`,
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
        catalog_product_id: item.product_id,
        product_name: canonicalProductName,
        image_url: canonicalImageUrl,
        size: item.size || "Standard Size",
        color: item.color || "Default",
        tailored_blouse: Boolean(item.tailored_blouse),
        unit_price: verifiedPrice,
        quantity,
        total_price: totalPrice,
        is_pre_order: Boolean(variantCheck.isPreOrder),
      });
    }

    // 2. Validate Coupon Code (enforce guest per-contact limit using checkout contact)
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
            message: coupValidation.message || "Invalid promotional code.",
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

    // 2.1 Validate Reward Points & Gift Card / Store Credit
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

    // 3. Compute Financial Totals (Category-Aware Inclusive GST & Logistics)
    const preCreditFinancials = calculateOrderTotals({
      subtotal: rawSubtotal,
      discountAmount: discountAmount + rewardCheck.discountAmount,
      paymentMethod: "Razorpay",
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

    const amountInPaise = Math.round(financials.totalAmount * 100);
    if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
      return NextResponse.json(
        {
          success: false,
          message: "Minimum payable order amount for Razorpay checkout is ₹1.00 (100 paise).",
        },
        { status: 400 }
      );
    }
    let orderNumber = await generateSequentialOrderNumber(adminClient);
    const orderStatus: OrderStatus = "Pending";
    const paymentStatus: PaymentStatus = "Pending";

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let sanitizedAddressId: string | null = null;
    if (!isGuest && user?.id && shipping_address_id && isUuid.test(shipping_address_id)) {
      const { data: ownedAddress } = await adminClient
        .from("addresses")
        .select("id")
        .eq("id", shipping_address_id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (ownedAddress?.id) {
        sanitizedAddressId = ownedAddress.id;
      }
    }

    const estDelivery = new Date();
    estDelivery.setDate(estDelivery.getDate() + 3);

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
          .map((item) =>
            buildPreOrderItemKey({
              product_id: item.product_id,
              color: item.color,
              size: item.size,
            })
          )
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
        verification_tokens: body.verification_tokens || null,
        stock_reserved: !hasOnlyPreOrderItems,
        ...(preOrderItemKeys.length > 0 ? { pre_order_item_keys: preOrderItemKeys } : {}),
        ...(hasOnlyPreOrderItems ? { pre_order_only: true } : {}),
        reward_points_used: rewardCheck.pointsToRedeem,
        reward_discount_amount: rewardCheck.discountAmount,
        gift_card_code: validatedGiftCardCode,
        gift_card_amount: giftCardApplied,
      },
      subtotal: financials.subtotal,
      discount_amount: financials.discountAmount,
      shipping_fee: financials.shippingFee,
      total_amount: financials.totalAmount,
      coupon_code: validatedCoupon,
      order_status: orderStatus,
      payment_status: paymentStatus,
      payment_method: "Razorpay",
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

    try {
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

      if (!orderErr && dbOrder) {
        const dbOrderId = String(dbOrder.id);
        createdOrder = dbOrder as unknown as Order;

        const itemsToInsert = sanitizedItems.map((item) => ({
          order_id: dbOrderId,
          product_id: item.product_id,
          product_name: item.product_name,
          image_url: item.image_url,
          size: item.size,
          color: item.color,
          tailored_blouse: item.tailored_blouse,
          unit_price: item.unit_price,
          quantity: item.quantity,
          total_price: item.total_price,
        }));

        const { data: dbItems, error: itemsErr } = await adminClient
          .from("order_items")
          .insert(itemsToInsert)
          .select();

        if (itemsErr || !dbItems || dbItems.length === 0) {
          console.error("Razorpay create-order order_items insert error:", itemsErr?.message);
          await adminClient.from("orders").delete().eq("id", dbOrderId);
          createdOrder = null;
        } else {
          createdItems = dbItems as OrderItem[];
        }
      } else if (orderErr) {
        console.error("Razorpay create-order orders insert error:", orderErr.message);
      }
    } catch (dbEx) {
      console.warn("Notice: Database orders insert warning:", dbEx);
    }

    if (!createdOrder) {
      return NextResponse.json(
        {
          success: false,
          message: "Failed to create order record in database before initiating payment.",
        },
        { status: 500 }
      );
    }

    // Atomically reserve inventory, coupon, reward points, gift card & proof tokens BEFORE Razorpay API call (HIGH-03 / HIGH-04)
    const dbBackedItems = sanitizedItems
      .filter((item) => Boolean(item.product_id) && !item.is_pre_order)
      .map((item) => ({
        product_id: item.product_id || undefined,
        quantity: item.quantity,
        size: item.size,
        color: item.color,
      }));

    let stockReserved = false;
    let rewardDeducted = false;
    let giftCardDeducted = false;

    let couponReserved = false;
    const rollbackAllReservations = async () => {
      if (couponReserved && validatedCoupon) {
        await decrementCouponUsage(adminClient, validatedCoupon);
      }
      if (giftCardDeducted && validatedGiftCardCode && giftCardApplied > 0) {
        await restoreGiftCardBalance(adminClient, validatedGiftCardCode, giftCardApplied);
      }
      if (rewardDeducted && rewardCheck.pointsToRedeem > 0 && !isGuest) {
        await creditRewardPoints(adminClient, currentUserId, rewardCheck.pointsToRedeem);
      }
      if (stockReserved && dbBackedItems.length > 0) {
        await restoreInventory(adminClient, dbBackedItems);
      }
      await adminClient.from("orders").delete().eq("id", createdOrder!.id);
    };

    if (dbBackedItems.length > 0) {
      const invResult = await deductInventory(adminClient, dbBackedItems);
      if (!invResult.success) {
        const failedIds = new Set(invResult.failedProducts.map((f) => f.productId));
        const itemsToRestore = dbBackedItems.filter((item) => item.product_id && !failedIds.has(item.product_id));
        if (itemsToRestore.length > 0) {
          await restoreInventory(adminClient, itemsToRestore);
        }
        await adminClient.from("orders").delete().eq("id", createdOrder.id);
        return NextResponse.json(
          {
            success: false,
            message: "One or more selected pieces just sold out. Please refresh your bag.",
          },
          { status: 400 }
        );
      }
      stockReserved = true;
    }

    if (validatedCoupon) {
      couponReserved = await incrementCouponUsage(adminClient, validatedCoupon, {
        userId: isGuest ? null : currentUserId,
        contact: shipping_address_snapshot?.email || shipping_address_snapshot?.phone_number || null,
        perUserLimit: validatedCouponPerUserLimit,
      });
      if (!couponReserved) {
        await rollbackAllReservations();
        return NextResponse.json(
          {
            success: false,
            message: `Promo code "${validatedCoupon}" has reached its redemption limit.`,
          },
          { status: 409 }
        );
      }
    }

    if (rewardCheck.pointsToRedeem > 0 && !isGuest) {
      rewardDeducted = await deductRewardPoints(adminClient, currentUserId, rewardCheck.pointsToRedeem);
      if (!rewardDeducted) {
        await rollbackAllReservations();
        return NextResponse.json(
          { success: false, message: "Reward points balance changed. Please retry." },
          { status: 409 }
        );
      }
    }

    if (validatedGiftCardCode && giftCardApplied > 0) {
      giftCardDeducted = await redeemGiftCardBalance(adminClient, validatedGiftCardCode, giftCardApplied);
      if (!giftCardDeducted) {
        await rollbackAllReservations();
        return NextResponse.json(
          { success: false, message: "Gift card balance is no longer sufficient. Please retry." },
          { status: 409 }
        );
      }
    }

    if (body.verification_tokens) {
      const consumeResult = await consumeContactProofTokens(body.verification_tokens);
      if (!consumeResult.success && consumeResult.duplicate) {
        await rollbackAllReservations();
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
      if (!isGuest && user?.id && body.verification_tokens.phone_token) {
        await syncVerifiedOrderPhone(adminClient, {
          userId: user.id,
          phone: shipping_address_snapshot.phone_number,
          phoneToken: body.verification_tokens.phone_token,
          existingProfile: userProfile,
        });
      }
    }

    // 4. Create Order with Razorpay REST API
    const keyId =
      process.env.RAZORPAY_KEY_ID ||
      process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
      await rollbackAllReservations();
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json(
          { success: false, message: "Payment gateway configuration is missing in production." },
          { status: 500 }
        );
      }
      throw new Error(
        "Razorpay credentials (NEXT_PUBLIC_RAZORPAY_KEY_ID / RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) must be configured."
      );
    }

    const isNonProduction = process.env.NODE_ENV !== "production";
    const isLiveGateway = keyId.startsWith("rzp_live_");
    const isMockDemoMode =
      isNonProduction && (!keyId || keyId.includes("demo") || keyId.includes("your_key_here"));

    let razorpayOrderId = `order_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    let rzpGatewaySucceeded = false;
    let rzpHttpStatus = 0;

    try {
      // Call Razorpay API with live/test credentials
      const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
      const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: amountInPaise,
          currency: "INR",
          receipt: orderNumber,
          notes: {
            order_id: createdOrder.id,
            order_number: orderNumber,
            customer_name: shipping_address_snapshot.recipient_name,
            customer_phone: shipping_address_snapshot.phone_number,
            customer_email: shipping_address_snapshot.email || "",
          },
        }),
        signal: AbortSignal.timeout(6000),
      });

      rzpHttpStatus = rzpRes.status;
      if (rzpRes.ok) {
        const rzpData = await rzpRes.json();
        if (rzpData?.id) {
          razorpayOrderId = rzpData.id;
          rzpGatewaySucceeded = true;
        }
      } else {
        const errData = await rzpRes.json().catch(() => null);
        console.warn(
          "Notice: Razorpay API returned non-200:",
          rzpHttpStatus,
          errData
        );
      }
    } catch (rzpErr) {
      console.warn("Notice: Razorpay order API error:", rzpErr);
    }

    if (!rzpGatewaySucceeded && !isMockDemoMode) {
      await rollbackAllReservations();
      if (rzpHttpStatus === 401) {
        return NextResponse.json(
          {
            success: false,
            message: "Razorpay authentication failed. Please verify merchant API credentials.",
          },
          { status: 401 }
        );
      }
      if (isLiveGateway || !isNonProduction) {
        return NextResponse.json(
          {
            success: false,
            message: "Unable to initialize Razorpay payment gateway. Please retry shortly.",
          },
          { status: 500 }
        );
      }
      return NextResponse.json(
        {
          success: false,
          message: "Unable to create Razorpay order. Please check gateway configuration and try again.",
        },
        { status: 502 }
      );
    }

    // Bind generated razorpay_order_id strictly to this order and mark reservation_state = 'reserved'
    const { error: snapBindErr } = await adminClient
      .from("orders")
      .update({
        reservation_state: "reserved",
        shipping_address_snapshot: {
          ...(createdOrder.shipping_address_snapshot as unknown as Record<string, unknown>),
          razorpay_order_id: razorpayOrderId,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", createdOrder.id);

    if (snapBindErr) {
      console.error("Razorpay create-order snapshot bind error:", snapBindErr.message);
      await rollbackAllReservations();
      return NextResponse.json(
        {
          success: false,
          message: "Failed to persist payment binding record.",
        },
        { status: 500 }
      );
    }

    const { error: bindErr } = await adminClient.from("payments").insert({
      order_id: createdOrder.id,
      gateway: "Razorpay",
      transaction_id: razorpayOrderId,
      amount: financials.totalAmount,
      currency: "INR",
      status: "Pending",
      raw_payload: {
        razorpay_order_id: razorpayOrderId,
        order_id: createdOrder.id,
        order_number: orderNumber,
        created_at: new Date().toISOString(),
      },
    });

    if (bindErr) {
      console.warn("Razorpay create-order pending payments row notice:", bindErr.message);
    }

    let testPaymentId: string | undefined;
    let testSignature: string | undefined;

    // Sandbox test credentials only generated in local non-production environments with mock demo keys
    if (isMockDemoMode) {
      testPaymentId = `pay_test_${Date.now()}`;
      testSignature = crypto
        .createHmac("sha256", keySecret)
        .update(`${razorpayOrderId}|${testPaymentId}`)
        .digest("hex");
    }

    const responseOrder = (() => {
      if (
        createdOrder.shipping_address_snapshot &&
        typeof createdOrder.shipping_address_snapshot === "object"
      ) {
        const cleanedSnap = {
          ...(createdOrder.shipping_address_snapshot as unknown as Record<string, unknown>),
        };
        delete cleanedSnap.verification_tokens;
        return { ...createdOrder, shipping_address_snapshot: cleanedSnap, order_items: createdItems };
      }
      return { ...createdOrder, order_items: createdItems };
    })();

    const jsonResponse = NextResponse.json({
      success: true,
      order: responseOrder,
      razorpay_order_id: razorpayOrderId,
      amount: amountInPaise,
      currency: "INR",
      key_id: keyId,
      order_id: createdOrder.id,
      order_number: orderNumber,
      is_demo: isMockDemoMode,
      ...(isMockDemoMode ? { test_payment_id: testPaymentId, test_signature: testSignature } : {}),
    });
    if (isGuest) {
      attachGuestOrderAccessCookie(jsonResponse, request, [createdOrder.id, orderNumber]);
    }
    return jsonResponse;
  } catch (err: unknown) {
    console.error("Razorpay create-order unexpected error:", err);
    return NextResponse.json(
      { success: false, message: "Unable to create payment order right now. Please try again." },
      { status: 500 }
    );
  }
}
