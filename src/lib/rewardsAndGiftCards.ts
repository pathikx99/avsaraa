import "server-only";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";

export const REWARD_POINT_VALUE_INR = 1; // 1 reward point = ₹1 discount
export const MAX_REWARD_DISCOUNT_PERCENT = 50; // Up to 50% of merchandise value
export const REWARD_EARN_DIVISOR_INR = 100; // Earn 1 Reward Point per ₹100 paid

export function calculateRewardPointsEarned(totalAmount: number): number {
  return Math.max(0, Math.floor(Number(totalAmount || 0) / REWARD_EARN_DIVISOR_INR));
}

export function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const VALID_GIFT_CARD_CODE_REGEX = /^[A-Z0-9-]+$/;

export interface RewardValidationResult {
  valid: boolean;
  pointsToRedeem: number;
  discountAmount: number;
  availablePoints: number;
  message?: string;
}

export interface GiftCardRecord {
  id: string;
  code: string;
  initial_balance: number;
  balance: number;
  recipient_email?: string | null;
  recipient_name?: string | null;
  is_active: boolean;
  expires_at?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface GiftCardValidationResult {
  valid: boolean;
  code?: string;
  availableBalance: number;
  appliedAmount: number;
  giftCard?: GiftCardRecord;
  message?: string;
}

/**
 * Validates how many reward points a signed-in user may redeem on an order.
 */
export async function validateRewardPointsRedemption(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  userId: string | null,
  requestedPoints: number,
  payableAfterCoupon: number
): Promise<RewardValidationResult> {
  if (!requestedPoints || requestedPoints <= 0) {
    return { valid: true, pointsToRedeem: 0, discountAmount: 0, availablePoints: 0 };
  }
  if (!userId) {
    return {
      valid: false,
      pointsToRedeem: 0,
      discountAmount: 0,
      availablePoints: 0,
      message: "Please sign in to redeem Avsaraa Reward Points.",
    };
  }

  const cleanRequested = Math.floor(Number(requestedPoints) || 0);
  if (cleanRequested <= 0) {
    return { valid: true, pointsToRedeem: 0, discountAmount: 0, availablePoints: 0 };
  }

  const { data: profile, error } = await adminClient
    .from("profiles")
    .select("reward_points")
    .eq("id", userId)
    .maybeSingle();

  if (error || !profile) {
    return {
      valid: false,
      pointsToRedeem: 0,
      discountAmount: 0,
      availablePoints: 0,
      message: "Could not verify reward points balance.",
    };
  }

  const available = Math.max(0, Number(profile.reward_points || 0));
  if (cleanRequested > available) {
    return {
      valid: false,
      pointsToRedeem: 0,
      discountAmount: 0,
      availablePoints: available,
      message: `Insufficient reward points. You have ${available} points available.`,
    };
  }

  const maxRedeemableRupees = Math.max(
    0,
    Math.floor((Math.max(0, payableAfterCoupon) * MAX_REWARD_DISCOUNT_PERCENT) / 100)
  );
  const pointsToRedeem = Math.min(cleanRequested, available, maxRedeemableRupees);
  const discountAmount = pointsToRedeem * REWARD_POINT_VALUE_INR;

  return {
    valid: true,
    pointsToRedeem,
    discountAmount,
    availablePoints: available,
  };
}

/**
 * Atomically deducts reward points using Postgres RPC with optimistic fallback.
 */
export async function deductRewardPoints(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  userId: string,
  points: number
): Promise<boolean> {
  if (!userId || !points || points <= 0) return true;
  const cleanPoints = Math.floor(points);
  try {
    const { data, error } = await adminClient.rpc("deduct_reward_points_atomic", {
      p_user_id: userId,
      p_points: cleanPoints,
    });
    if (!error) return Boolean(data);

    // Fallback optimistic update if RPC is not yet installed
    const { data: profile } = await adminClient
      .from("profiles")
      .select("reward_points")
      .eq("id", userId)
      .maybeSingle();
    const current = Number(profile?.reward_points || 0);
    if (current < cleanPoints) return false;
    const { data: updated } = await adminClient
      .from("profiles")
      .update({ reward_points: current - cleanPoints, updated_at: new Date().toISOString() })
      .eq("id", userId)
      .eq("reward_points", current)
      .select("id")
      .maybeSingle();
    return Boolean(updated);
  } catch {
    return false;
  }
}

/**
 * Credits reward points back (e.g. rollback or order reward earning).
 */
export async function creditRewardPoints(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  userId: string,
  points: number
): Promise<boolean> {
  if (!userId || !points || points <= 0) return true;
  const cleanPoints = Math.floor(points);
  try {
    const { data, error } = await adminClient.rpc("credit_reward_points_atomic", {
      p_user_id: userId,
      p_points: cleanPoints,
    });
    if (!error) return Boolean(data);

    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: profile } = await adminClient
        .from("profiles")
        .select("reward_points")
        .eq("id", userId)
        .maybeSingle();
      if (!profile) return false;
      const current = Number(profile.reward_points || 0);
      const { data: updated, error: upErr } = await adminClient
        .from("profiles")
        .update({ reward_points: current + cleanPoints, updated_at: new Date().toISOString() })
        .eq("id", userId)
        .eq("reward_points", current)
        .select("id")
        .maybeSingle();
      if (!upErr && updated) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Idempotently awards loyalty reward points for a Paid order using
 * shipping_address_snapshot.reward_points_credited as a single-award marker.
 */
export async function awardOrderRewardPointsOnce(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  order: {
    id: string;
    user_id?: string | null;
    total_amount?: number | string | null;
    payment_status?: string | null;
    shipping_address_snapshot?: Record<string, unknown> | null;
  }
): Promise<number> {
  const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
  if (!order?.id || !order.user_id || order.user_id === GUEST_SYSTEM_USER_ID) {
    return 0;
  }
  if (String(order.payment_status || "") !== "Paid") {
    return 0;
  }
  const snap =
    order.shipping_address_snapshot && typeof order.shipping_address_snapshot === "object"
      ? { ...order.shipping_address_snapshot }
      : {};
  if (snap.reward_points_credited) {
    return 0;
  }
  const earned = calculateRewardPointsEarned(Number(order.total_amount || 0));
  if (earned <= 0) {
    return 0;
  }
  // Atomically claim the credit marker first via optimistic snapshot check
  const nextSnap = { ...snap, reward_points_credited: true, reward_points_earned: earned };
  const { data: claimed } = await adminClient
    .from("orders")
    .update({ shipping_address_snapshot: nextSnap })
    .eq("id", order.id)
    .is("shipping_address_snapshot->reward_points_credited", null)
    .select("id")
    .maybeSingle();
  if (!claimed) {
    return 0;
  }
  const credited = await creditRewardPoints(adminClient, order.user_id, earned);
  if (!credited) {
    await adminClient
      .from("orders")
      .update({ shipping_address_snapshot: snap })
      .eq("id", order.id);
    return 0;
  }
  return earned;
}

/**
 * Idempotently claws back previously earned loyalty reward points when a Paid order
 * is cancelled or refunded, clamping to the customer's available balance if partially spent.
 */
export async function clawbackOrderRewardPointsOnce(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  order: {
    id: string;
    user_id?: string | null;
    shipping_address_snapshot?: Record<string, unknown> | null;
  }
): Promise<number> {
  const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";
  if (!order?.id || !order.user_id || order.user_id === GUEST_SYSTEM_USER_ID) {
    return 0;
  }
  const snap =
    order.shipping_address_snapshot && typeof order.shipping_address_snapshot === "object"
      ? { ...order.shipping_address_snapshot }
      : {};
  if (!snap.reward_points_credited || snap.reward_points_clawed_back) {
    return 0;
  }
  const earned = Math.max(0, Math.floor(Number(snap.reward_points_earned || 0)));
  if (earned <= 0) {
    return 0;
  }

  const { data: profile } = await adminClient
    .from("profiles")
    .select("reward_points")
    .eq("id", order.user_id)
    .maybeSingle();
  const available = Math.max(0, Math.floor(Number(profile?.reward_points || 0)));
  const toDeduct = Math.min(earned, available);

  const nextSnap = {
    ...snap,
    reward_points_clawed_back: true,
    reward_points_clawed_back_amount: toDeduct,
  };
  const { data: claimed } = await adminClient
    .from("orders")
    .update({ shipping_address_snapshot: nextSnap })
    .eq("id", order.id)
    .is("shipping_address_snapshot->reward_points_clawed_back", null)
    .select("id")
    .maybeSingle();
  if (!claimed) {
    return 0;
  }

  if (toDeduct > 0) {
    const deducted = await deductRewardPoints(adminClient, order.user_id, toDeduct);
    if (!deducted) {
      await adminClient
        .from("orders")
        .update({ shipping_address_snapshot: snap })
        .eq("id", order.id);
      return 0;
    }
  }
  return toDeduct;
}

/**
 * Validates a Gift Card / Store Credit code and calculates applicable balance.
 */
export async function validateGiftCardCode(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  rawCode: string,
  remainingPayable: number
): Promise<GiftCardValidationResult> {
  const cleanCode = (rawCode || "").trim().toUpperCase();
  if (!cleanCode) {
    return { valid: false, availableBalance: 0, appliedAmount: 0, message: "Gift card code is required." };
  }
  if (!VALID_GIFT_CARD_CODE_REGEX.test(cleanCode)) {
    return {
      valid: false,
      availableBalance: 0,
      appliedAmount: 0,
      message: "Gift card code may only contain letters, numbers, and hyphens.",
    };
  }

  try {
    const { data, error } = await adminClient
      .from("gift_cards")
      .select("*")
      .ilike("code", escapeIlikePattern(cleanCode))
      .maybeSingle();

    if (error) {
      return {
        valid: false,
        availableBalance: 0,
        appliedAmount: 0,
        message: "Gift card service unavailable or code not found.",
      };
    }

    if (!data) {
      return {
        valid: false,
        availableBalance: 0,
        appliedAmount: 0,
        message: `Gift card or store credit "${cleanCode}" was not found.`,
      };
    }

    const card = data as GiftCardRecord;
    if (!card.is_active) {
      return {
        valid: false,
        availableBalance: Number(card.balance || 0),
        appliedAmount: 0,
        message: `Gift card "${cleanCode}" is inactive.`,
      };
    }

    if (card.expires_at && new Date(card.expires_at).getTime() < Date.now()) {
      return {
        valid: false,
        availableBalance: Number(card.balance || 0),
        appliedAmount: 0,
        message: `Gift card "${cleanCode}" has expired.`,
      };
    }

    const availableBalance = Math.max(0, Number(card.balance || 0));
    if (availableBalance <= 0) {
      return {
        valid: false,
        availableBalance: 0,
        appliedAmount: 0,
        message: `Gift card "${cleanCode}" has ₹0 remaining balance.`,
      };
    }

    const roundedPayable = Math.round(Math.max(0, remainingPayable) * 100) / 100;
    const appliedAmount = Math.round(Math.max(0, Math.min(availableBalance, roundedPayable)) * 100) / 100;
    return {
      valid: true,
      code: card.code,
      availableBalance,
      appliedAmount,
      giftCard: card,
    };
  } catch {
    return {
      valid: false,
      availableBalance: 0,
      appliedAmount: 0,
      message: "Could not validate gift card.",
    };
  }
}

/**
 * Atomically deducts applied amount from gift card balance.
 */
export async function redeemGiftCardBalance(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  code: string,
  amount: number
): Promise<boolean> {
  const cleanCode = (code || "").trim().toUpperCase();
  if (!cleanCode || !amount || amount <= 0) return true;
  if (!VALID_GIFT_CARD_CODE_REGEX.test(cleanCode)) return false;
  try {
    const { data, error } = await adminClient.rpc("redeem_gift_card_atomic", {
      p_code: cleanCode,
      p_amount: amount,
    });
    if (!error) {
      return Number(data) >= 0;
    }

    // Fallback optimistic balance deduction
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: row } = await adminClient
        .from("gift_cards")
        .select("id, balance")
        .ilike("code", escapeIlikePattern(cleanCode))
        .eq("is_active", true)
        .maybeSingle();
      if (!row) return false;
      const currentBal = Number(row.balance || 0);
      if (currentBal < amount) return false;
      const { data: updated } = await adminClient
        .from("gift_cards")
        .update({ balance: Math.round((currentBal - amount) * 100) / 100, updated_at: new Date().toISOString() })
        .eq("id", row.id)
        .eq("balance", currentBal)
        .select("id")
        .maybeSingle();
      if (updated) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Restores deducted amount to a gift card balance (rollback) using optimistic CAS.
 */
export async function restoreGiftCardBalance(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  code: string,
  amount: number
): Promise<void> {
  const cleanCode = (code || "").trim().toUpperCase();
  if (!cleanCode || !amount || amount <= 0) return;
  if (!VALID_GIFT_CARD_CODE_REGEX.test(cleanCode)) return;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: row } = await adminClient
        .from("gift_cards")
        .select("id, balance")
        .ilike("code", escapeIlikePattern(cleanCode))
        .maybeSingle();
      if (!row) return;
      const currentBal = Number(row.balance || 0);
      const { data: updated } = await adminClient
        .from("gift_cards")
        .update({
          balance: Math.round((currentBal + amount) * 100) / 100,
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .eq("balance", currentBal)
        .select("id")
        .maybeSingle();
      if (updated) return;
    }
  } catch {
    // ignore
  }
}
