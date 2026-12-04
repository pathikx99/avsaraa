/**
 * Financials, Taxation, Logistics & Geography Utilities for Avsaraa E-Commerce
 */

export const FREE_DELIVERY_THRESHOLD = Number.POSITIVE_INFINITY; // Automatic free shipping disabled; requires free-shipping promo code
export const STANDARD_COURIER_FEE = 250;
export const COD_SURCHARGE = 20;
export const GST_RATE = 0.05; // 5% inclusive GST
export const VALID_GST_RATES = [0, 2.5, 5, 9, 18] as const;

/**
 * Validates Indian 6-digit pincode format (100000 to 999999, Pan-India delivery).
 */
export function isValidIndianPincode(pincode: string | number | undefined | null): boolean {
  if (pincode === undefined || pincode === null) return false;
  const clean = String(pincode).trim();
  return /^[1-9]\d{5}$/.test(clean);
}

/**
 * Validates Gujarat pincode range (360000 to 399999) for intra-state GST & local dispatch.
 */
export function isValidGujaratPincode(pincode: string | number | undefined | null): boolean {
  if (!pincode) return false;
  const clean = String(pincode).trim();
  if (!/^\d{6}$/.test(clean)) return false;
  const numeric = parseInt(clean, 10);
  return numeric >= 360000 && numeric <= 399999;
}

/**
 * Calculates server-side inclusive GST without rounding drift (defaults to 5%).
 * Tax = (Amount * Rate) / (1 + Rate)
 */
export function computeInclusiveGst(amount: number, gstPercent = 5): {
  taxableAmount: number;
  gstAmount: number;
  rate: number;
} {
  const safePercent = Number.isFinite(gstPercent) && gstPercent >= 0 ? gstPercent : 5;
  const effectiveRate = safePercent / 100;
  const safeAmount = Math.max(0, Number(amount) || 0);
  if (safeAmount === 0) {
    return { taxableAmount: 0, gstAmount: 0, rate: effectiveRate };
  }
  const gstRaw = (safeAmount * effectiveRate) / (1 + effectiveRate);
  const gstAmount = Math.round(gstRaw * 100) / 100;
  const taxableAmount = Math.round((safeAmount - gstAmount) * 100) / 100;
  return {
    taxableAmount,
    gstAmount,
    rate: effectiveRate,
  };
}

/**
 * Computes courier delivery fee.
 * Shipping never becomes free automatically; only a free-shipping promo waives it.
 */
export function computeCourierFee(
  _subtotal: number,
  baseFee: number = STANDARD_COURIER_FEE,
  hasFreeShippingPromo = false
): number {
  if (hasFreeShippingPromo) {
    return 0;
  }
  return Math.max(0, Number(baseFee) || 0);
}

/**
 * Computes COD surcharge: ₹20 for Cash on Delivery, ₹0 for prepaid
 */
export function computeCodSurcharge(paymentMethod: string): number {
  return paymentMethod === "COD" ? COD_SURCHARGE : 0;
}

/**
 * Calculates 3D Volumetric Weight in Kilograms.
 * Standard domestic courier formula: (Length cm * Breadth cm * Height cm) / 5000
 */
export function computeVolumetricWeight(
  lengthCm: number,
  breadthCm: number,
  heightCm: number
): number {
  const l = Math.max(0, Number(lengthCm) || 0);
  const b = Math.max(0, Number(breadthCm) || 0);
  const h = Math.max(0, Number(heightCm) || 0);
  const volumetricKg = (l * b * h) / 5000;
  return Math.round(volumetricKg * 1000) / 1000;
}

/**
 * Calculates chargeable weight: Greater of actual dead weight vs volumetric weight
 */
export function computeChargeableWeight(
  deadWeightKg: number,
  lengthCm: number,
  breadthCm: number,
  heightCm: number
): number {
  const dead = Math.max(0, Number(deadWeightKg) || 0);
  const vol = computeVolumetricWeight(lengthCm, breadthCm, heightCm);
  return Math.max(dead, vol);
}

/**
 * Comprehensive Order Financial Calculation
 */
export function calculateOrderTotals(params: {
  subtotal: number;
  discountAmount?: number;
  paymentMethod: string;
  customShippingFee?: number;
}): {
  subtotal: number;
  discountAmount: number;
  baseShippingFee: number;
  shippingDiscount: number;
  shippingFee: number;
  codSurcharge: number;
  totalAmount: number;
  gstAmount: number;
  taxableAmount: number;
} {
  const subtotal = Math.max(0, Number(params.subtotal) || 0);
  const discountAmount = Math.min(subtotal, Math.max(0, Number(params.discountAmount) || 0));
  const discountedSubtotal = subtotal - discountAmount;

  const baseShippingFee = STANDARD_COURIER_FEE;
  const shippingFee =
    params.customShippingFee !== undefined
      ? Math.max(0, params.customShippingFee)
      : computeCourierFee(discountedSubtotal);
  const shippingDiscount = Math.max(0, baseShippingFee - shippingFee);

  const codSurcharge = computeCodSurcharge(params.paymentMethod);
  const totalAmount = Math.max(0, discountedSubtotal + shippingFee + codSurcharge);

  const { gstAmount, taxableAmount } = computeInclusiveGst(discountedSubtotal);

  return {
    subtotal,
    discountAmount,
    baseShippingFee,
    shippingDiscount,
    shippingFee,
    codSurcharge,
    totalAmount,
    gstAmount,
    taxableAmount,
  };
}

/**
 * Derives the Cash-on-Delivery handling fee included in an order's grand total.
 */
export function computeOrderCodHandlingFee(order: {
  payment_method?: string | null;
  subtotal?: number | null;
  discount_amount?: number | null;
  shipping_fee?: number | null;
  total_amount?: number | null;
}): number {
  const subtotal = Math.max(0, Number(order.subtotal) || 0);
  const discount = Math.min(subtotal, Math.max(0, Number(order.discount_amount) || 0));
  const shipping = Math.max(0, Number(order.shipping_fee) || 0);
  const total = Math.max(0, Number(order.total_amount) || 0);
  const expectedWithoutCod = subtotal - discount + shipping;
  const diff = Math.round((total - expectedWithoutCod) * 100) / 100;
  return diff > 0 ? diff : 0;
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigitWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigitWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(`${ONES[h]} Hundred`);
  if (rem > 0) parts.push(twoDigitWords(rem));
  return parts.join(" ");
}

/**
 * Formats a numeric INR amount into formal Indian English words for statutory tax invoices.
 */
export function formatAmountInWordsINR(amount: number): string {
  const safe = Math.max(0, Number(amount) || 0);
  const whole = Math.floor(safe);
  const paise = Math.round((safe - whole) * 100);

  if (whole === 0 && paise === 0) {
    return "Indian Rupees Zero Only";
  }

  const parts: string[] = [];
  const crores = Math.floor(whole / 10000000);
  const lakhs = Math.floor((whole % 10000000) / 100000);
  const thousands = Math.floor((whole % 100000) / 1000);
  const hundreds = whole % 1000;

  if (crores > 0) parts.push(`${threeDigitWords(crores)} Crore`);
  if (lakhs > 0) parts.push(`${twoDigitWords(lakhs)} Lakh`);
  if (thousands > 0) parts.push(`${twoDigitWords(thousands)} Thousand`);
  if (hundreds > 0) parts.push(threeDigitWords(hundreds));

  const rupeeText = parts.length > 0 ? `Indian Rupees ${parts.join(" ")}` : "Indian Rupees Zero";
  if (paise > 0) {
    return `${rupeeText} and ${twoDigitWords(paise)} Paise Only`;
  }
  return `${rupeeText} Only`;
}
