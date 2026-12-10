import { sendEmail, SUPPORT_EMAIL } from "./emailService.ts";
import { escapeHtml, renderBrandedEmailHeader } from "./emailTemplates.ts";
import { formatINR } from "./productUtils.ts";
import { sendWhatsAppRestockAlert } from "./whatsappService.ts";
import type { Product } from "../types/product.ts";

export interface BackInStockSubscriptionRecord {
  id: string;
  product_id: string;
  email: string;
  phone_number?: string | null;
  variant_name?: string | null;
  size?: string | null;
  notified?: boolean;
}

export interface BackInStockDispatchSummary {
  checked: number;
  notifiedCount: number;
  emailSentCount: number;
  whatsappSentCount: number;
}

export const SYNTHETIC_WHATSAPP_EMAIL_DOMAIN = "@whatsapp.avsaraa.in";

export function isSyntheticWhatsAppEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(SYNTHETIC_WHATSAPP_EMAIL_DOMAIN);
}

export function buildSyntheticWhatsAppEmail(normalizedPhone: string): string {
  const digits = normalizedPhone.replace(/\D/g, "");
  return `${digits}${SYNTHETIC_WHATSAPP_EMAIL_DOMAIN}`;
}

/**
 * Checks whether a subscribed (variantName, size) combination is currently in stock.
 */
export function isSubscribedVariantInStock(
  product: Omit<Partial<Product>, "publish_status"> & { stock_count?: number; publish_status?: string | null },
  variantName?: string | null,
  size?: string | null
): boolean {
  if (product.publish_status === "draft" || product.publish_status === "archived") {
    return false;
  }

  const targetColor = (variantName || "").trim().toLowerCase();
  const targetSize = (size || "").trim().toLowerCase();

  if (Array.isArray(product.color_variants) && product.color_variants.length > 0) {
    const matchedVariant = targetColor
      ? product.color_variants.find((v) => (v.name || "").trim().toLowerCase() === targetColor)
      : product.color_variants[0];

    if (targetColor && !matchedVariant) {
      return false;
    }

    if (matchedVariant) {
      if (targetSize && Array.isArray(matchedVariant.sizes) && matchedVariant.sizes.length > 0) {
        const sizeMatch = matchedVariant.sizes.find(
          (s) => (s.size || "").trim().toLowerCase() === targetSize
        );
        if (sizeMatch) {
          return Number(sizeMatch.stock || 0) > 0;
        }
      }
      if (typeof matchedVariant.stock === "number") {
        return matchedVariant.stock > 0;
      }
    }
  }

  const specsSizeInv =
    product.size_inventory ||
    ((product.specifications as Record<string, unknown> | undefined)?.size_inventory as
      | Record<string, number>
      | undefined);

  if (targetSize && specsSizeInv && typeof specsSizeInv === "object") {
    const matchingKey = Object.keys(specsSizeInv).find(
      (k) => k.trim().toLowerCase() === targetSize
    );
    if (matchingKey !== undefined) {
      return Number(specsSizeInv[matchingKey] || 0) > 0;
    }
  }

  return Number(product.stock_count || 0) > 0;
}

export function buildBackInStockEmailHtml(params: {
  productName: string;
  price: number;
  variantLabel?: string;
  productUrl: string;
}): string {
  const safeName = escapeHtml(params.productName);
  const safeVariant = params.variantLabel ? escapeHtml(params.variantLabel) : "";
  const safePrice = escapeHtml(formatINR(params.price));
  const safeUrl = escapeHtml(params.productUrl);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Back in Stock Alert · AVSARAA</title>
</head>
<body style="margin: 0; padding: 24px 12px; background-color: #F5F2EB; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #261B13;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background: #FAF7F2; border: 1px solid #E6DACF; border-radius: 12px; overflow: hidden;">
    ${renderBrandedEmailHeader({
      eyebrow: "Atelier Restock Concierge",
      title: "Back in Stock Alert",
    })}
    <tr>
      <td style="padding: 26px 28px;">
        <p style="font-size: 14.5px; line-height: 1.6; margin: 0 0 16px; color: #4A392C;">
          Good news! The handcrafted piece you requested is now available again at AVSARAA:
        </p>
        <div style="background: #FFFFFF; border: 1px solid #E6DACF; border-radius: 10px; padding: 16px 18px; margin-bottom: 22px;">
          <div style="font-family: Georgia, serif; font-size: 17px; font-weight: 600; color: #261B13; margin-bottom: 4px;">${safeName}</div>
          ${safeVariant ? `<div style="font-size: 13px; color: #6E5B4E; margin-bottom: 6px;">Edition: <strong>${safeVariant}</strong></div>` : ""}
          <div style="font-size: 15px; font-weight: 700; color: #866951;">${safePrice}</div>
        </div>
        <div style="text-align: center; margin: 22px 0;">
          <a href="${safeUrl}" target="_blank" style="display: inline-block; background: #261B13; color: #FAF7F2; text-decoration: none; padding: 12px 28px; border-radius: 999px; font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase;">
            Shop Now →
          </a>
        </div>
        <p style="font-size: 12px; color: #866951; line-height: 1.5; margin: 0; text-align: center;">
          Handcrafted editions restock in limited quantities. Need sizing help? Reply to <a href="mailto:${escapeHtml(SUPPORT_EMAIL)}" style="color: #261B13; font-weight: 600;">${escapeHtml(SUPPORT_EMAIL)}</a>.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Checks pending back-in-stock subscriptions for a product and dispatches Email and/or WhatsApp
 * notifications for every subscription whose requested variant/size is now available.
 */
export async function dispatchBackInStockAlerts(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  product: Omit<Partial<Product>, "publish_status"> & {
    id: string;
    name: string;
    price?: number;
    stock_count?: number;
    publish_status?: string | null;
  },
  deps?: {
    sendEmailFn?: typeof sendEmail;
    sendWhatsAppFn?: typeof sendWhatsAppRestockAlert;
  }
): Promise<BackInStockDispatchSummary> {
  const summary: BackInStockDispatchSummary = {
    checked: 0,
    notifiedCount: 0,
    emailSentCount: 0,
    whatsappSentCount: 0,
  };

  if (!product?.id || product.publish_status === "draft" || product.publish_status === "archived") {
    return summary;
  }

  const { data: pendingSubs, error } = await adminClient
    .from("subscriptions")
    .select("id, product_id, email, phone_number, variant_name, size, notified")
    .eq("subscription_type", "back_in_stock")
    .eq("product_id", product.id)
    .eq("notified", false)
    .limit(500);

  if (error || !Array.isArray(pendingSubs) || pendingSubs.length === 0) {
    return summary;
  }

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://avsaraa.in").replace(/\/+$/, "");
  const productUrl = `${siteUrl}/products/${product.id}`;
  const priceNumber = Number(product.price || 0);
  const priceText = priceNumber > 0 ? formatINR(priceNumber) : undefined;
  const emailFn = deps?.sendEmailFn || sendEmail;
  const whatsappFn = deps?.sendWhatsAppFn || sendWhatsAppRestockAlert;

  for (const sub of pendingSubs as BackInStockSubscriptionRecord[]) {
    summary.checked += 1;
    if (!isSubscribedVariantInStock(product, sub.variant_name, sub.size)) {
      continue;
    }

    const variantParts = [sub.variant_name, sub.size].filter(Boolean);
    const variantLabel = variantParts.length > 0 ? variantParts.join(" · ") : undefined;
    let deliveredAny = false;

    if (sub.email && !isSyntheticWhatsAppEmail(sub.email)) {
      const emailRes = await emailFn({
        to: sub.email,
        subject: `Back in Stock: ${String(product.name).replace(/[\r\n]+/g, " ")} · AVSARAA`,
        html: buildBackInStockEmailHtml({
          productName: product.name,
          price: priceNumber,
          variantLabel,
          productUrl,
        }),
      }).catch(() => ({ success: false }));

      if (emailRes?.success) {
        summary.emailSentCount += 1;
        deliveredAny = true;
      }
    }

    if (sub.phone_number) {
      const waRes = await whatsappFn({
        to: sub.phone_number,
        productName: product.name,
        variantLabel,
        priceText,
        productUrl,
      }).catch(() => ({ success: false }));

      if (waRes?.success) {
        summary.whatsappSentCount += 1;
        deliveredAny = true;
      }
    }

    if (deliveredAny) {
      summary.notifiedCount += 1;
      await adminClient
        .from("subscriptions")
        .update({
          notified: true,
          notified_at: new Date().toISOString(),
          status: "Notified",
        })
        .eq("id", sub.id);
    }
  }

  return summary;
}
