import "server-only";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";

export const REWARD_POINT_VALUE_INR = 1; // 1 reward point = ₹1 discount
export const MAX_REWARD_DISCOUNT_PERCENT = 50; // Up to 50% of merchandise value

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

    const { data: profile } = await adminClient
      .from("profiles")
      .select("reward_points")
      .eq("id", userId)
      .maybeSingle();
    const current = Number(profile?.reward_points || 0);
    const { error: upErr } = await adminClient
      .from("profiles")
      .update({ reward_points: current + cleanPoints, updated_at: new Date().toISOString() })
      .eq("id", userId);
    return !upErr;
  } catch {
    return false;
  }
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

  try {
    const { data, error } = await adminClient
      .from("gift_cards")
      .select("*")
      .ilike("code", cleanCode)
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

    const appliedAmount = Math.max(0, Math.min(availableBalance, Math.floor(Math.max(0, remainingPayable))));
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
  if (!code || !amount || amount <= 0) return true;
  try {
    const { data, error } = await adminClient.rpc("redeem_gift_card_atomic", {
      p_code: code.trim().toUpperCase(),
      p_amount: amount,
    });
    if (!error) {
      return Number(data) >= 0;
    }

    // Fallback optimistic balance deduction
    const { data: row } = await adminClient
      .from("gift_cards")
      .select("id, balance")
      .ilike("code", code.trim())
      .eq("is_active", true)
      .maybeSingle();
    if (!row) return false;
    const currentBal = Number(row.balance || 0);
    if (currentBal < amount) return false;
    const { data: updated } = await adminClient
      .from("gift_cards")
      .update({ balance: currentBal - amount, updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("balance", currentBal)
      .select("id")
      .maybeSingle();
    return Boolean(updated);
  } catch {
    return false;
  }
}

/**
 * Restores deducted amount to a gift card balance (rollback).
 */
export async function restoreGiftCardBalance(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  code: string,
  amount: number
): Promise<void> {
  if (!code || !amount || amount <= 0) return;
  try {
    const { data: row } = await adminClient
      .from("gift_cards")
      .select("id, balance")
      .ilike("code", code.trim())
      .maybeSingle();
    if (!row) return;
    await adminClient
      .from("gift_cards")
      .update({ balance: Number(row.balance || 0) + amount, updated_at: new Date().toISOString() })
      .eq("id", row.id);
  } catch {
    // ignore
  }
}
