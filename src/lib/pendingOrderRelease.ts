import "server-only";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { restoreInventory } from "@/lib/inventory";
import { decrementCouponUsage } from "@/lib/couponManager";
import { creditRewardPoints, restoreGiftCardBalance } from "@/lib/rewardsAndGiftCards";
import { releaseContactProofTokens } from "@/lib/contactVerification";

const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";

/**
 * Atomically cancels an unpaid Pending order and restores any reserved inventory,
 * coupon usage, reward points, gift card balance, and OTP proof tokens exactly once.
 */
export async function releasePendingOrder(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  orderId: string,
  reason = "Checkout payment dismissed or expired"
): Promise<{ released: boolean; order?: Record<string, unknown> }> {
  const nowIso = new Date().toISOString();
  const { data: lockedOrder, error } = await adminClient
    .from("orders")
    .update({
      order_status: "Cancelled",
      payment_status: "Failed",
      updated_at: nowIso,
    })
    .eq("id", orderId)
    .eq("order_status", "Pending")
    .neq("payment_status", "Paid")
    .select(
      "id, user_id, order_number, coupon_code, reward_points_used, gift_card_code, gift_card_amount, notes, shipping_address_snapshot, order_items (product_id, quantity, color, size)"
    )
    .maybeSingle();

  if (error || !lockedOrder) {
    return { released: false };
  }

  const snap = ((lockedOrder.shipping_address_snapshot || {}) as Record<string, unknown>);
  const alreadyRestoredOnFail = Boolean(snap.rewards_restored_on_failure);

  if (snap.stock_reserved) {
    const items = (lockedOrder.order_items || []) as Array<{
      product_id?: string | null;
      quantity: number;
      color?: string;
      size?: string;
    }>;
    if (items.length > 0) {
      await restoreInventory(
        adminClient,
        items.map((it) => ({
          product_id: it.product_id || undefined,
          quantity: it.quantity,
          color: it.color,
          size: it.size,
        }))
      ).catch(() => {});
    }
  }

  if (!alreadyRestoredOnFail) {
    if (lockedOrder.coupon_code) {
      await decrementCouponUsage(adminClient, lockedOrder.coupon_code).catch(() => {});
    }
    const ptsUsed = Math.floor(
      Number((lockedOrder as { reward_points_used?: number }).reward_points_used ?? snap.reward_points_used ?? 0)
    );
    if (ptsUsed > 0 && lockedOrder.user_id && lockedOrder.user_id !== GUEST_SYSTEM_USER_ID) {
      await creditRewardPoints(adminClient, lockedOrder.user_id, ptsUsed).catch(() => {});
    }
    const gcCode = String(
      (lockedOrder as { gift_card_code?: string }).gift_card_code ?? snap.gift_card_code ?? ""
    ).trim();
    const gcAmount = Number(
      (lockedOrder as { gift_card_amount?: number }).gift_card_amount ?? snap.gift_card_amount ?? 0
    );
    if (gcCode && gcAmount > 0) {
      await restoreGiftCardBalance(adminClient, gcCode, gcAmount).catch(() => {});
    }
  }

  if (snap.verification_tokens && typeof snap.verification_tokens === "object") {
    await releaseContactProofTokens(
      snap.verification_tokens as { phone_token?: string; email_token?: string }
    );
  }

  const nextSnap = {
    ...snap,
    stock_reserved: false,
    rewards_restored_on_failure: true,
  };
  const noteLine = `[Auto-Released] ${reason} on ${new Date().toLocaleDateString("en-IN")}`;
  await adminClient
    .from("orders")
    .update({
      shipping_address_snapshot: nextSnap,
      notes: lockedOrder.notes ? `${lockedOrder.notes}\n${noteLine}` : noteLine,
      updated_at: nowIso,
    })
    .eq("id", lockedOrder.id);

  await adminClient
    .from("payments")
    .update({ status: "Failed" })
    .eq("order_id", lockedOrder.id)
    .eq("status", "Pending");

  return { released: true, order: lockedOrder as Record<string, unknown> };
}
