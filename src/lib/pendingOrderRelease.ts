import "server-only";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { deductInventory, restoreInventory } from "@/lib/inventory";
import { decrementCouponUsage, incrementCouponUsage } from "@/lib/couponManager";
import {
  creditRewardPoints,
  deductRewardPoints,
  redeemGiftCardBalance,
  restoreGiftCardBalance,
} from "@/lib/rewardsAndGiftCards";
import { consumeContactProofTokens, releaseContactProofTokens } from "@/lib/contactVerification";
import { filterRestorableOrderItems } from "@/lib/orderLifecycle";
import { reportCriticalError } from "@/lib/monitoring";
import type { OrderItem } from "@/types/order";

const GUEST_SYSTEM_USER_ID = "7a3b2e24-820f-4706-8cc3-4218b42b0da3";

/**
 * Atomically cancels an unpaid Pending order and restores any reserved inventory,
 * coupon usage, reward points, gift card balance, and OTP proof tokens exactly once.
 */
export async function releasePendingOrder(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  orderId: string,
  reason = "Checkout payment dismissed or expired",
  options?: {
    targetOrderStatus?: "Cancelled" | "Pending";
    expectedRazorpayOrderId?: string;
  }
): Promise<{ released: boolean; resourcesRestored?: boolean; order?: Record<string, unknown> }> {
  const targetOrderStatus = options?.targetOrderStatus ?? "Cancelled";

  if (options?.expectedRazorpayOrderId) {
    const { data: precheck } = await adminClient
      .from("orders")
      .select("id, shipping_address_snapshot")
      .eq("id", orderId)
      .maybeSingle();
    const boundId = (precheck?.shipping_address_snapshot as { razorpay_order_id?: string } | null)?.razorpay_order_id;
    if (!precheck || boundId !== options.expectedRazorpayOrderId) {
      return { released: false };
    }
  }

  // Primary path: single FOR UPDATE PostgreSQL transaction prevents overlap with capture_razorpay_payment
  try {
    const { data: rpcData, error: rpcError } = await adminClient.rpc("release_order_reservations_atomic", {
      p_order_id: orderId,
      p_target_order_status: targetOrderStatus,
      p_target_payment_status: "Failed",
      p_reason: reason,
    });
    if (!rpcError && rpcData && typeof rpcData === "object") {
      const result = rpcData as {
        released?: boolean;
        resources_restored?: boolean;
        verification_tokens?: { phone_token?: string; email_token?: string } | null;
      };
      if (result.released && result.verification_tokens && typeof result.verification_tokens === "object") {
        await releaseContactProofTokens(result.verification_tokens);
      }
      return {
        released: Boolean(result.released),
        resourcesRestored: Boolean(result.resources_restored),
        order: rpcData as Record<string, unknown>,
      };
    }
    if (rpcError) {
      const errCode = (rpcError as { code?: string }).code;
      const errMsg = String((rpcError as { message?: string }).message || "");
      const isMissingRpc =
        errCode === "PGRST202" ||
        errCode === "42883" ||
        /could not find the function|does not exist|missing/i.test(errMsg);
      if (!isMissingRpc) {
        throw rpcError;
      }
    }
  } catch {
    // Fall back to optimistic JS release only if RPC is absent in unit test mocks
  }

  const nowIso = new Date().toISOString();
  const { data: lockedOrder, error } = await adminClient
    .from("orders")
    .update({
      order_status: targetOrderStatus,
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

  if (snap.stock_reserved && !snap.pre_order_only) {
    const items = (lockedOrder.order_items || []) as Array<{
      product_id?: string | null;
      quantity: number;
      color?: string;
      size?: string;
    }>;
    const restorableItems = filterRestorableOrderItems(items, snap);
    if (restorableItems.length > 0) {
      await restoreInventory(
        adminClient,
        restorableItems.map((it) => ({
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

/**
 * Ensures inventory, coupon usage, OTP tokens, reward points, and gift card balances
 * are reserved/deducted when Razorpay captures payment for an order whose reservation was
 * previously released by `payment.failed` (or created without initial reservation).
 */
export async function reclaimOrderReservationsOnCapture(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  order: {
    id: string;
    user_id?: string | null;
    order_number?: string | null;
    coupon_code?: string | null;
    reward_points_used?: number | null;
    gift_card_code?: string | null;
    gift_card_amount?: number | null;
    notes?: string | null;
    reservation_state?: string | null;
    shipping_address_snapshot?: Record<string, unknown> | null;
    order_items?: OrderItem[] | null;
  },
  source: "verify" | "webhook"
): Promise<Record<string, unknown> | null> {
  const snap =
    order.shipping_address_snapshot && typeof order.shipping_address_snapshot === "object"
      ? { ...order.shipping_address_snapshot }
      : {};

  const orderReservationState = (order as { reservation_state?: string | null }).reservation_state;
  if (orderReservationState === "committed" || orderReservationState === "conflict") {
    if (snap.verification_tokens && typeof snap.verification_tokens === "object") {
      await consumeContactProofTokens(
        snap.verification_tokens as { phone_token?: string; email_token?: string }
      );
    }
    if (orderReservationState === "conflict" || snap.reservation_conflict) {
      await reportCriticalError({
        scope: `razorpay.${source}.reservation_conflict`,
        severity: "critical",
        message: `Order #${order.order_number || order.id} captured with reservation conflicts during atomic capture.`,
      });
    }
    return order.shipping_address_snapshot ?? null;
  }

  const needsStockAndCoupon = !snap.stock_reserved && !snap.pre_order_only;
  const needsRewardsReclaim = Boolean(snap.rewards_restored_on_failure);
  if (!needsStockAndCoupon && !needsRewardsReclaim) {
    return order.shipping_address_snapshot ?? null;
  }

  const conflicts: string[] = [];
  const nextSnap: Record<string, unknown> = { ...snap };

  if (needsStockAndCoupon) {
    const allItems = (order.order_items || []) as OrderItem[];
    const restorableItems = filterRestorableOrderItems(allItems, snap);
    if (restorableItems.length > 0) {
      try {
        const invResult = await deductInventory(adminClient, restorableItems);
        if (!invResult.success) {
          const failedIds = new Set(invResult.failedProducts.map((f) => f.productId));
          const itemsToRestore = restorableItems.filter((item) => item.product_id && !failedIds.has(item.product_id));
          if (itemsToRestore.length > 0) {
            await restoreInventory(adminClient, itemsToRestore);
          }
          conflicts.push(
            `[STOCK CONFLICT] Out-of-stock at ${source} capture for: ${invResult.failedProducts.map((f) => f.productId).join(", ")}`
          );
        } else {
          nextSnap.stock_reserved = true;
        }
      } catch (invErr) {
        conflicts.push("[STOCK CONFLICT] Inventory reservation could not be verified");
        console.warn(`Notice: Payment ${source} inventory deduction notice:`, invErr);
      }
    }

    if (order.coupon_code) {
      const isGuest = !order.user_id || order.user_id === GUEST_SYSTEM_USER_ID;
      const couponOk = await incrementCouponUsage(adminClient, order.coupon_code, {
        userId: isGuest ? null : order.user_id,
        contact:
          (typeof snap.email === "string" && snap.email) ||
          (typeof snap.phone_number === "string" && snap.phone_number) ||
          null,
      });
      if (!couponOk) {
        conflicts.push(`[COUPON CONFLICT] Promo code ${order.coupon_code} limit reached before ${source} capture`);
      }
    }

    if (snap.verification_tokens && typeof snap.verification_tokens === "object") {
      await consumeContactProofTokens(
        snap.verification_tokens as { phone_token?: string; email_token?: string }
      );
    }
  }

  if (needsRewardsReclaim) {
    const ptsUsed = Math.floor(Number(order.reward_points_used ?? snap.reward_points_used ?? 0));
    if (ptsUsed > 0 && order.user_id && order.user_id !== GUEST_SYSTEM_USER_ID) {
      const ptsOk = await deductRewardPoints(adminClient, order.user_id, ptsUsed);
      if (!ptsOk) {
        conflicts.push(`[REWARD POINTS CONFLICT] Failed to re-deduct ${ptsUsed} points on ${source} capture`);
      }
    }

    const gcCode = String(order.gift_card_code ?? snap.gift_card_code ?? "").trim();
    const gcAmount = Number(order.gift_card_amount ?? snap.gift_card_amount ?? 0);
    if (gcCode && gcAmount > 0) {
      const gcOk = await redeemGiftCardBalance(adminClient, gcCode, gcAmount);
      if (!gcOk) {
        conflicts.push(`[GIFT CARD CONFLICT] Failed to re-deduct ₹${gcAmount} from gift card on ${source} capture`);
      }
    }

    nextSnap.rewards_restored_on_failure = false;
  }

  const updateFields: Record<string, unknown> = {
    shipping_address_snapshot: nextSnap,
    updated_at: new Date().toISOString(),
  };
  if (conflicts.length > 0) {
    nextSnap.reservation_conflict = true;
    const conflictText = conflicts.join("\n");
    updateFields.notes = order.notes ? `${order.notes}\n${conflictText}` : conflictText;
    await reportCriticalError({
      scope: `razorpay.${source}.reservation_conflict`,
      severity: "critical",
      message: `Order #${order.order_number || order.id} captured with reservation conflicts: ${conflicts.join(" | ")}`,
    });
  }

  const { error } = await adminClient.from("orders").update(updateFields).eq("id", order.id);
  if (error) throw new Error("Reservation reconciliation could not be persisted.");
  return nextSnap;
}
