import fs from "fs";
import path from "path";
import { Coupon } from "@/types/order";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";

export const FALLBACK_COUPONS: Coupon[] = [];

interface CouponsMetadata {
  [code: string]: {
    per_user_limit?: number;
    is_free_shipping?: boolean;
  };
}

const METADATA_FILE_PATH = path.join(process.cwd(), "src", "data", "couponsMetadata.json");
const memoryCouponMeta: CouponsMetadata = {};

/**
 * Reads local coupon metadata (per_user_limit, is_free_shipping).
 */
export function readCouponsMetadata(): CouponsMetadata {
  try {
    if (fs.existsSync(METADATA_FILE_PATH)) {
      const content = fs.readFileSync(METADATA_FILE_PATH, "utf-8");
      const parsed = JSON.parse(content);
      return { ...parsed, ...memoryCouponMeta };
    }
  } catch (err) {
    console.warn("Notice: could not read coupons metadata file (using memory store):", err);
  }
  return { ...memoryCouponMeta };
}

/**
 * Saves coupon metadata (per_user_limit, is_free_shipping).
 */
export function saveCouponMetadata(
  code: string,
  perUserLimit?: number | null,
  isFreeShipping?: boolean
) {
  const cleanCode = code.trim().toUpperCase();
  memoryCouponMeta[cleanCode] = {
    ...memoryCouponMeta[cleanCode],
    per_user_limit: perUserLimit && perUserLimit > 0 ? perUserLimit : (memoryCouponMeta[cleanCode]?.per_user_limit || 1),
    is_free_shipping: isFreeShipping !== undefined ? isFreeShipping : Boolean(memoryCouponMeta[cleanCode]?.is_free_shipping),
  };

  try {
    const meta = readCouponsMetadata();
    meta[cleanCode] = memoryCouponMeta[cleanCode];
    fs.mkdirSync(path.dirname(METADATA_FILE_PATH), { recursive: true });
    fs.writeFileSync(METADATA_FILE_PATH, JSON.stringify(meta, null, 2), "utf-8");
  } catch (err) {
    console.warn("Notice: could not persist coupon metadata to disk (preserved in memory):", err);
  }
}

/**
 * Removes coupon metadata if coupon deleted.
 */
export function removeCouponMetadata(code: string) {
  const cleanCode = code.trim().toUpperCase();
  delete memoryCouponMeta[cleanCode];

  try {
    const meta = readCouponsMetadata();
    if (meta[cleanCode]) {
      delete meta[cleanCode];
      fs.writeFileSync(METADATA_FILE_PATH, JSON.stringify(meta, null, 2), "utf-8");
    }
  } catch (err) {
    console.warn("Notice: could not delete coupon metadata from disk:", err);
  }
}

/**
 * Enriches raw coupon with per_user_limit and is_free_shipping.
 */
export function enrichCoupon(coupon: Coupon): Coupon {
  const meta = readCouponsMetadata();
  const cleanCode = (coupon.code || "").trim().toUpperCase();
  const perUserLimit =
    coupon.per_user_limit !== undefined && coupon.per_user_limit !== null
      ? coupon.per_user_limit
      : meta[cleanCode]?.per_user_limit !== undefined
      ? meta[cleanCode].per_user_limit
      : 1;

  const isFreeShipping = coupon.discount_type === "free_shipping" || Boolean(meta[cleanCode]?.is_free_shipping);

  return {
    ...coupon,
    discount_type: isFreeShipping ? "free_shipping" : coupon.discount_type,
    discount_value: isFreeShipping ? 0 : coupon.discount_value,
    per_user_limit: perUserLimit,
  };
}

export interface CouponValidationResult {
  valid: boolean;
  message?: string;
  discountAmount?: number;
  coupon?: {
    code: string;
    discount_amount: number;
    discount_type: "percentage" | "fixed" | "free_shipping";
    discount_value: number;
    max_discount_amount?: number | null;
    min_order_amount: number;
    usage_limit?: number | null;
    per_user_limit?: number | null;
    valid_until?: string | null;
  };
}

/**
 * Full coupon validation engine:
 * - Active check
 * - Expiration date time constraint (valid_until)
 * - Start date constraint (valid_from)
 * - Total usage limit (usage_limit)
 * - Per-user usage limit (orders history query)
 * - Minimum order subtotal requirement (min_order_amount)
 * - Percentage discount with Money Cap (max_discount_amount) OR Fixed discount
 */
export async function validateCouponEngine({
  code,
  subtotal,
  userId,
  contact,
  contacts,
}: {
  code: string;
  subtotal: number;
  userId?: string | null;
  contact?: string | null;
  contacts?: Array<string | null | undefined> | null;
}): Promise<CouponValidationResult> {
  const rawCode = (code || "").trim().toUpperCase();
  if (!rawCode) {
    return { valid: false, message: "Please enter a promotion code." };
  }
  if (!/^[A-Z0-9_-]+$/.test(rawCode)) {
    return { valid: false, message: "Promotion code may only contain letters, numbers, hyphens, and underscores." };
  }

  const escapeIlike = (val: string) => val.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const escapedCode = escapeIlike(rawCode);
  const supabase = getAdminSupabaseClient();
  let couponData: Coupon | null = null;

  try {
    const { data, error } = await supabase
      .from("coupons")
      .select("*")
      .ilike("code", escapedCode)
      .maybeSingle();

    if (!error && data) {
      if (!data.is_active) {
        return {
          valid: false,
          message: `Promotion code "${rawCode}" is inactive or expired.`,
        };
      }
      couponData = enrichCoupon(data as Coupon);
    }
  } catch (err) {
    console.error("Coupon lookup error:", err);
  }

  if (!couponData) {
    return {
      valid: false,
      message: `Promotion code "${rawCode}" is invalid, inactive, or not found.`,
    };
  }

  const now = new Date();

  // 1. Time Constraint: Expiry Date (valid_until)
  if (couponData.valid_until && new Date(couponData.valid_until) < now) {
    const expiryDateFormatted = new Date(couponData.valid_until).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return {
      valid: false,
      message: `Promo code "${couponData.code}" expired on ${expiryDateFormatted}.`,
    };
  }

  // 2. Start Date Constraint (valid_from)
  if (couponData.valid_from && new Date(couponData.valid_from) > now) {
    return {
      valid: false,
      message: `Promo code "${couponData.code}" is not yet active.`,
    };
  }

  // 3. Total Usage Limit (across all customers)
  if (couponData.usage_limit && couponData.used_count >= couponData.usage_limit) {
    return {
      valid: false,
      message: `Promo code "${couponData.code}" has reached its maximum total redemptions (${couponData.usage_limit} uses).`,
    };
  }

  // 4. Per-User Usage Limit (exempt system guest account from shared user limit, check contact for guests)
  const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
  const userLimit = couponData.per_user_limit || 1;
  const escapedCouponCode = escapeIlike(couponData.code);
  if (userId && userId !== GUEST_SYSTEM_USER_ID) {
    try {
      const { data: rows } = await supabase
        .from("orders")
        .select("id, reservation_state")
        .eq("user_id", userId)
        .ilike("coupon_code", escapedCouponCode)
        .neq("order_status", "Cancelled")
        .limit(Math.max(10, userLimit + 5));

      const activeCount = (rows || []).filter(
        (r: { reservation_state?: string | null }) => r?.reservation_state !== "released"
      ).length;
      if (activeCount >= userLimit) {
        return {
          valid: false,
          message: `You have already redeemed promo code "${couponData.code}" the maximum allowed (${userLimit} time${userLimit > 1 ? "s" : ""}).`,
        };
      }
    } catch (err) {
      console.warn("Per-user limit order check notice:", err);
    }
  } else {
    const rawContacts = [contact, ...(Array.isArray(contacts) ? contacts : [])]
      .map((c) => (typeof c === "string" ? c.trim() : ""))
      .filter(Boolean);
    if (rawContacts.length > 0) {
      try {
        const matchedOrderIds = new Set<string>();
        const seenEmails = new Set<string>();
        const seenPhones = new Set<string>();

        for (const candidate of rawContacts) {
          const cleanContact = candidate.toLowerCase();
          const isEmail = cleanContact.includes("@");
          const last10Digits = cleanContact.replace(/\D/g, "").slice(-10);

          if (isEmail && !seenEmails.has(cleanContact)) {
            seenEmails.add(cleanContact);
            const { data: rows } = await supabase
              .from("orders")
              .select("id, reservation_state")
              .ilike("coupon_code", escapedCouponCode)
              .neq("order_status", "Cancelled")
              .ilike("shipping_address_snapshot->>email", escapeIlike(cleanContact))
              .limit(Math.max(10, userLimit + 5));
            for (const r of rows || []) {
              if (r?.id && (r as { reservation_state?: string | null }).reservation_state !== "released") {
                matchedOrderIds.add(String(r.id));
              }
            }
          } else if (!isEmail && last10Digits.length === 10 && !seenPhones.has(last10Digits)) {
            seenPhones.add(last10Digits);
            const { data: rows } = await supabase
              .from("orders")
              .select("id, reservation_state")
              .ilike("coupon_code", escapedCouponCode)
              .neq("order_status", "Cancelled")
              .ilike("shipping_address_snapshot->>phone_number", `%${last10Digits}`)
              .limit(Math.max(10, userLimit + 5));
            for (const r of rows || []) {
              if (r?.id && (r as { reservation_state?: string | null }).reservation_state !== "released") {
                matchedOrderIds.add(String(r.id));
              }
            }
          }
        }

        if (matchedOrderIds.size >= userLimit) {
          return {
            valid: false,
            message: `You have already redeemed promo code "${couponData.code}" the maximum allowed (${userLimit} time${userLimit > 1 ? "s" : ""}).`,
          };
        }
      } catch (cErr) {
        console.warn("Guest per-contact limit order check notice:", cErr);
      }
    }
  }

  // 5. Minimum Order Amount Requirement
  const minRequired = couponData.min_order_amount || 0;
  if (minRequired > 0 && subtotal < minRequired) {
    return {
      valid: false,
      message: `Promo code "${couponData.code}" requires a minimum bag value of ₹${minRequired.toLocaleString("en-IN")}. Add ₹${(minRequired - subtotal).toLocaleString("en-IN")} more to apply.`,
    };
  }

  // 6. Calculate Discount Amount
  let discountAmount = 0;
  if (couponData.discount_type === "percentage") {
    // Percentage with Money Cap
    discountAmount = Math.round((subtotal * couponData.discount_value) / 100);
    if (couponData.max_discount_amount && discountAmount > couponData.max_discount_amount) {
      discountAmount = couponData.max_discount_amount;
    }
  } else if (couponData.discount_type === "free_shipping") {
    // Free delivery: discount on garment subtotal is 0 (delivery fee waived to 0 at checkout)
    discountAmount = 0;
  } else {
    // Fixed Rupee Discount
    discountAmount = Math.min(couponData.discount_value, subtotal);
  }

  return {
    valid: true,
    discountAmount,
    coupon: {
      code: couponData.code,
      discount_amount: discountAmount,
      discount_type: couponData.discount_type,
      discount_value: couponData.discount_value,
      max_discount_amount: couponData.max_discount_amount || null,
      min_order_amount: couponData.min_order_amount || 0,
      usage_limit: couponData.usage_limit || null,
      per_user_limit: userLimit,
      valid_until: couponData.valid_until || null,
    },
  };
}

/**
 * Concurrency-safe atomic increment for coupon used_count.
 * Strictly verifies and enforces usage_limit condition to prevent over-redemption races (AVS-006).
 */
export async function incrementCouponUsage(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  couponCode: string,
  options?: { userId?: string | null; contact?: string | null; perUserLimit?: number }
): Promise<boolean> {
  if (!couponCode || !couponCode.trim()) return false;
  try {
    const cleanCode = couponCode.trim();
    // 1. Prefer atomic user+global RPC when installed (prevents concurrent per_user_limit races)
    if (options?.userId || options?.contact) {
      const resolvedPerUserLimit =
        options.perUserLimit ||
        Number(readCouponsMetadata()[cleanCode.toUpperCase()]?.per_user_limit || 1);
      try {
        const { data: userRpcOk, error: userRpcErr } = await adminClient.rpc(
          "increment_coupon_usage_for_user_atomic",
          {
            p_code: cleanCode,
            p_user_id: options.userId || null,
            p_per_user_limit: resolvedPerUserLimit,
            p_contact: options.contact || null,
          }
        );
        if (!userRpcErr) {
          return Boolean(userRpcOk);
        }
        const errCode = (userRpcErr as { code?: string }).code;
        const errMsg = String((userRpcErr as { message?: string }).message || "");
        const isMissingRpc =
          errCode === "PGRST202" ||
          errCode === "42883" ||
          /could not find the function|does not exist|missing/i.test(errMsg);
        if (!isMissingRpc) {
          console.error("Coupon user-aware atomic RPC error:", userRpcErr);
          return false;
        }
      } catch {
        // Fallback to increment_coupon_usage_atomic if user-aware RPC not yet installed
      }
    }

    // 2. Atomic PostgreSQL RPC when installed (prevents concurrent over-redemption)
    try {
      const { data: rpcOk, error: rpcErr } = await adminClient.rpc(
        "increment_coupon_usage_atomic",
        { p_code: cleanCode }
      );
      if (!rpcErr) {
        return Boolean(rpcOk);
      }
    } catch {
      // Fallback to optimistic compare-and-swap loop if RPC not yet migrated
    }

    const escapedCleanCode = cleanCode.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: coupRow } = await adminClient
        .from("coupons")
        .select("id, used_count, usage_limit")
        .ilike("code", escapedCleanCode)
        .maybeSingle();

      if (!coupRow) return false;

      const used = Number(coupRow.used_count || 0);
      const limit = coupRow.usage_limit == null ? null : Number(coupRow.usage_limit);

      if (limit != null && used >= limit) {
        return false;
      }

      const updateQuery = adminClient
        .from("coupons")
        .update({ used_count: used + 1 })
        .eq("id", coupRow.id)
        .eq("used_count", used);

      if (limit != null) {
        updateQuery.lt("used_count", limit);
      }

      const { data: updatedRows, error } = await updateQuery.select("id");
      if (error) {
        return false;
      }
      if (updatedRows && updatedRows.length > 0) {
        return true;
      }
      // Concurrent writer updated used_count first; retry once
    }
    return false;
  } catch (err) {
    console.warn("Notice: coupon used_count increment notice:", err);
    return false;
  }
}

/**
 * Safely decrements coupon used_count when an order reservation rolls back or payment fails.
 */
export async function decrementCouponUsage(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  couponCode: string
): Promise<void> {
  if (!couponCode) return;
  const cleanCode = couponCode.trim().toUpperCase();
  if (!/^[A-Z0-9_-]+$/.test(cleanCode)) return;
  const escapedCleanCode = cleanCode.replace(/[\\%_]/g, (ch) => `\\${ch}`);

  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: coupRow } = await adminClient
        .from("coupons")
        .select("id, used_count")
        .ilike("code", escapedCleanCode)
        .maybeSingle();

      if (!coupRow) return;
      const used = Number(coupRow.used_count || 0);
      if (used <= 0) return;

      const { data: updatedRows } = await adminClient
        .from("coupons")
        .update({ used_count: Math.max(0, used - 1) })
        .eq("id", coupRow.id)
        .eq("used_count", used)
        .select("id");

      if (updatedRows && updatedRows.length > 0) return;
    }
  } catch {
    // Non-blocking rollback
  }
}

