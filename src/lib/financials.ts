/**
 * Financials, Taxation, Logistics & Geography Utilities for Avsaraa E-Commerce
 */

export const FREE_DELIVERY_THRESHOLD = Number.POSITIVE_INFINITY; // Automatic free shipping disabled; requires free-shipping promo code
export const STANDARD_COURIER_FEE = 250;
export const COD_SURCHARGE = 20;
export const GST_RATE = 0.05; // Default 5% inclusive GST for apparel
export const VALID_GST_RATES = [0, 2.5, 3, 5, 9, 12, 18] as const;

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

export interface GstLineItem {
  lineTotal: number;
  gstRate?: number | null;
}

/**
 * Resolves the applicable GST percentage for a product based on explicit gst_rate,
 * specifications.gst_rate, or category default (18% Perfumes, 3% Jewelry, 5% Apparel).
 */
export function resolveProductGstRate(product?: {
  category?: string | null;
  gst_rate?: number | null;
  specifications?: Record<string, unknown> | null;
}): number {
  if (product && typeof product.gst_rate === "number" && Number.isFinite(product.gst_rate) && product.gst_rate >= 0) {
    return product.gst_rate;
  }
  const specRate = product?.specifications && typeof product.specifications === "object"
    ? (product.specifications as Record<string, unknown>).gst_rate
    : undefined;
  if (typeof specRate === "number" && Number.isFinite(specRate) && specRate >= 0) {
    return specRate;
  }
  if (product?.category === "Perfumes") return 18;
  if (product?.category === "Jewelry") return 3;
  return 5;
}

/**
 * Computes inclusive GST across a potentially mixed-rate cart (e.g., 5% apparel, 18% perfumes, 3% jewelry),
 * allocating order-level discounts proportionally across item subtotals before calculating tax.
 */
export function calculateMixedCartInclusiveGst(
  items: GstLineItem[],
  discountAmount = 0
): {
  taxableAmount: number;
  gstAmount: number;
  effectiveRateLabel: string;
} {
  const validItems = items
    .map((item) => ({
      lineTotal: Math.max(0, Number(item.lineTotal) || 0),
      gstRate:
        typeof item.gstRate === "number" && Number.isFinite(item.gstRate) && item.gstRate >= 0
          ? item.gstRate
          : 5,
    }))
    .filter((item) => item.lineTotal > 0);

  if (validItems.length === 0) {
    return { taxableAmount: 0, gstAmount: 0, effectiveRateLabel: "5%" };
  }

  const grossSubtotal = validItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const cappedDiscount = Math.min(grossSubtotal, Math.max(0, Number(discountAmount) || 0));
  const netRatio = grossSubtotal > 0 ? Math.max(0, (grossSubtotal - cappedDiscount) / grossSubtotal) : 1;

  let totalGst = 0;
  let totalTaxable = 0;
  const distinctRates = new Set<number>();

  for (const item of validItems) {
    distinctRates.add(item.gstRate);
    const netLineAmount = item.lineTotal * netRatio;
    const { gstAmount, taxableAmount } = computeInclusiveGst(netLineAmount, item.gstRate);
    totalGst += gstAmount;
    totalTaxable += taxableAmount;
  }

  totalGst = Math.round(totalGst * 100) / 100;
  totalTaxable = Math.round((grossSubtotal - cappedDiscount - totalGst) * 100) / 100;
  const rateArray = Array.from(distinctRates).sort((a, b) => a - b);
  const effectiveRateLabel =
    rateArray.length === 1 ? `${rateArray[0]}%` : "Mixed (Category GST)";

  return {
    taxableAmount: Math.max(0, totalTaxable),
    gstAmount: totalGst,
    effectiveRateLabel,
  };
}

/**
 * Comprehensive Order Financial Calculation
 */
export function calculateOrderTotals(params: {
  subtotal: number;
  discountAmount?: number;
  paymentMethod: string;
  customShippingFee?: number;
  gstItems?: GstLineItem[];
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
  effectiveGstLabel?: string;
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

  const gstCalc =
    params.gstItems && params.gstItems.length > 0
      ? calculateMixedCartInclusiveGst(params.gstItems, discountAmount)
      : { ...computeInclusiveGst(discountedSubtotal), effectiveRateLabel: "5%" };

  return {
    subtotal,
    discountAmount,
    baseShippingFee,
    shippingDiscount,
    shippingFee,
    codSurcharge,
    totalAmount,
    gstAmount: gstCalc.gstAmount,
    taxableAmount: gstCalc.taxableAmount,
    effectiveGstLabel: gstCalc.effectiveRateLabel,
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
