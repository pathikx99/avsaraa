export interface ExchangeAdjustmentInput {
  paidUnitPrice: number;
  replacementUnitPrice: number;
  quantity?: number;
  orderSubtotal?: number;
  orderDiscountAmount?: number;
  giftCardAmount?: number;
}

export interface ExchangeAdjustmentResult {
  paidUnitPrice: number;
  effectivePaidUnitPrice: number;
  replacementUnitPrice: number;
  quantity: number;
  direction: "equal" | "lower" | "higher";
  storeCreditPerUnit: number;
  storeCreditTotal: number;
  topUpPerUnit: number;
  topUpTotal: number;
  topUpPaise: number;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Shared exchange price-adjustment calculator used identically by:
 * - Customer preview UI (OrdersAccountTab)
 * - Exchange initiation API (POST /api/orders/[id]/exchange)
 * - Top-up payment verification API (POST /api/orders/[id]/exchange/verify-topup)
 *
 * Rules:
 * - Non-gift-card discounts/coupons are prorated across items so customers cannot
 *   profit from a coupon via a lower-price store credit or underpay a higher-price top-up.
 * - Gift card payments preserve full face value (treated as cash paid).
 * - Differences under ₹1 (100 paise) are normalized to "equal" to satisfy Razorpay minimums.
 */
export function calculateExchangeAdjustment(
  input: ExchangeAdjustmentInput
): ExchangeAdjustmentResult {
  const paidUnitPrice = Math.max(0, round2(Number(input.paidUnitPrice) || 0));
  const replacementUnitPrice = Math.max(0, round2(Number(input.replacementUnitPrice) || 0));
  const quantity = Math.max(1, Math.floor(Number(input.quantity) || 1));

  const orderSubtotal = Math.max(0, Number(input.orderSubtotal) || 0);
  const orderDiscountAmount = Math.max(0, Number(input.orderDiscountAmount) || 0);
  const giftCardAmount = Math.max(0, Number(input.giftCardAmount) || 0);

  const nonGiftCardDiscount = Math.max(0, orderDiscountAmount - giftCardAmount);
  const netPaidRatio =
    orderSubtotal > 0
      ? Math.max(0, Math.min(1, (orderSubtotal - nonGiftCardDiscount) / orderSubtotal))
      : 1;

  const effectivePaidUnitPrice = round2(paidUnitPrice * netPaidRatio);

  if (effectivePaidUnitPrice <= 0 || replacementUnitPrice <= 0) {
    return {
      paidUnitPrice,
      effectivePaidUnitPrice,
      replacementUnitPrice,
      quantity,
      direction: "equal",
      storeCreditPerUnit: 0,
      storeCreditTotal: 0,
      topUpPerUnit: 0,
      topUpTotal: 0,
      topUpPaise: 0,
    };
  }

  const rawDiffPerUnit = round2(replacementUnitPrice - effectivePaidUnitPrice);

  if (rawDiffPerUnit < 0) {
    const storeCreditPerUnit = round2(Math.abs(rawDiffPerUnit));
    const storeCreditTotal = round2(storeCreditPerUnit * quantity);
    return {
      paidUnitPrice,
      effectivePaidUnitPrice,
      replacementUnitPrice,
      quantity,
      direction: "lower",
      storeCreditPerUnit,
      storeCreditTotal,
      topUpPerUnit: 0,
      topUpTotal: 0,
      topUpPaise: 0,
    };
  }

  if (rawDiffPerUnit > 0) {
    const topUpPerUnit = rawDiffPerUnit;
    const topUpTotal = round2(topUpPerUnit * quantity);
    const topUpPaise = Math.round(topUpTotal * 100);
    if (topUpPaise < 100) {
      return {
        paidUnitPrice,
        effectivePaidUnitPrice,
        replacementUnitPrice,
        quantity,
        direction: "equal",
        storeCreditPerUnit: 0,
        storeCreditTotal: 0,
        topUpPerUnit: 0,
        topUpTotal: 0,
        topUpPaise: 0,
      };
    }
    return {
      paidUnitPrice,
      effectivePaidUnitPrice,
      replacementUnitPrice,
      quantity,
      direction: "higher",
      storeCreditPerUnit: 0,
      storeCreditTotal: 0,
      topUpPerUnit,
      topUpTotal,
      topUpPaise,
    };
  }

  return {
    paidUnitPrice,
    effectivePaidUnitPrice,
    replacementUnitPrice,
    quantity,
    direction: "equal",
    storeCreditPerUnit: 0,
    storeCreditTotal: 0,
    topUpPerUnit: 0,
    topUpTotal: 0,
    topUpPaise: 0,
  };
}
