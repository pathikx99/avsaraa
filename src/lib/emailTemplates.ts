import type { Order } from "../types/order.ts";
import { formatINR } from "./productUtils.ts";
import {
  computeInclusiveGst,
  computeOrderCodHandlingFee,
  formatAmountInWordsINR,
} from "./financials.ts";
import { formatInvoiceNumber } from "./idGenerator.ts";

export const EMAIL_LOGO_CID = "avsaraa-logo";
export const EMAIL_LOGO_RELATIVE_PATH = "/images/avsaraa_logo_email.png";

export function getEmailSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://avsaraa.in").replace(/\/+$/, "");
}

export function getEmailLogoUrl(customLogoSrc?: string): string {
  if (customLogoSrc && customLogoSrc.trim()) {
    return customLogoSrc.trim();
  }
  return `${getEmailSiteUrl()}${EMAIL_LOGO_RELATIVE_PATH}`;
}

/**
 * Escapes unsafe characters for HTML interpolation to prevent Email Injection and XSS.
 */
export function escapeHtml(unsafe: unknown): string {
  if (unsafe === null || unsafe === undefined) return "";
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Renders the shared ivory brand wordmark banner + atelier ribbon for transactional emails.
 */
export function renderBrandedEmailHeader(params: {
  logoUrl?: string;
  eyebrow: string;
  title: string;
  ribbonBg?: string;
  eyebrowColor?: string;
}): string {
  const logoSrc = escapeHtml(getEmailLogoUrl(params.logoUrl));
  const safeEyebrow = escapeHtml(params.eyebrow);
  const safeTitle = escapeHtml(params.title);
  const ribbonBg = params.ribbonBg || "#261B13";
  const eyebrowColor = params.eyebrowColor || "#ECC880";

  return `
    <!-- Brand Logo Header -->
    <tr>
      <td style="background-color: #FAF7F2; padding: 26px 32px 20px; text-align: center; border-bottom: 2px solid #C5A265;">
        <a href="${escapeHtml(getEmailSiteUrl())}" target="_blank" style="text-decoration: none; display: inline-block;">
          <img
            src="${logoSrc}"
            alt="AVSARAA — Wear The Moment"
            width="184"
            height="48"
            style="display: block; margin: 0 auto; width: 184px; max-width: 100%; height: auto; border: 0; font-family: Georgia, serif; font-size: 24px; font-weight: 700; letter-spacing: 0.2em; color: #261B13;"
          />
        </a>
        <p style="margin: 8px 0 0 0; font-size: 10.5px; letter-spacing: 0.2em; text-transform: uppercase; color: #866951;">
          Handloom Silk &amp; Artisanal Atelier · Gujarat, India
        </p>
      </td>
    </tr>
    <!-- Section Title Ribbon -->
    <tr>
      <td style="background-color: ${ribbonBg}; padding: 14px 32px; text-align: center;">
        <span style="display: block; font-size: 10px; letter-spacing: 0.18em; text-transform: uppercase; color: ${eyebrowColor}; font-weight: 700;">
          ${safeEyebrow}
        </span>
        <h1 style="margin: 4px 0 0 0; font-family: Georgia, serif; font-size: 20px; font-weight: 500; color: #FAF7F2; line-height: 1.3;">
          ${safeTitle}
        </h1>
      </td>
    </tr>
  `;
}

/**
 * Determines whether the shipping destination is within Gujarat (Intra-state)
 * or Outside Gujarat (Inter-state) for Indian GST calculation.
 */
export function isGujaratSupply(order: Order): boolean {
  const state = (order.shipping_address_snapshot?.state || "").toLowerCase().trim();
  const pin = (order.shipping_address_snapshot?.postal_code || "").trim();
  if (state.includes("gujarat")) return true;
  if (/^3[6-9]\d{4}$/.test(pin)) return true;
  return false;
}

/**
 * Formats an official statutory Indian GST Tax Invoice HTML email for customer orders.
 * Compliant with Rule 46 of CGST Rules, 2017 and branded with the official Avsaraa wordmark.
 */
export function generateCustomerTaxInvoiceEmailHtml(
  order: Order,
  options?: { logoUrl?: string; siteUrl?: string }
): string {
  const siteUrl = (options?.siteUrl || getEmailSiteUrl()).replace(/\/+$/, "");
  const logoUrl = getEmailLogoUrl(options?.logoUrl);

  const safeOrderNumber = escapeHtml(order.order_number);
  const safeRecipient = escapeHtml(order.shipping_address_snapshot?.recipient_name || "Patron");
  const safePhone = escapeHtml(order.shipping_address_snapshot?.phone_number || "");
  const safeEmail = escapeHtml(order.shipping_address_snapshot?.email || "");
  const safeAddress1 = escapeHtml(order.shipping_address_snapshot?.address_line1 || "");
  const safeAddress2 = escapeHtml(order.shipping_address_snapshot?.address_line2 || "");
  const safeLandmark = escapeHtml(order.shipping_address_snapshot?.landmark || "");
  const safeCity = escapeHtml(order.shipping_address_snapshot?.city || "");
  const safeState = escapeHtml(order.shipping_address_snapshot?.state || "");
  const safePin = escapeHtml(order.shipping_address_snapshot?.postal_code || "");
  const safeMethod = escapeHtml(order.payment_method);
  const safeStatus = escapeHtml(order.payment_status);
  const safeOrderStatus = escapeHtml(order.order_status || "Confirmed");
  const safeNotes = escapeHtml(order.notes || "None");
  const safeCourier = escapeHtml(order.courier_partner || "Standard Insured Courier");
  const safeTracking = escapeHtml(order.tracking_number || "");

  const orderDate = new Date(order.created_at || Date.now()).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

  const invoiceNo = formatInvoiceNumber(order.order_number, order.created_at);
  const isPaid = String(order.payment_status || "").toLowerCase() === "paid";
  const statusPillBg = isPaid ? "#E8F5E9" : "#FFF8E1";
  const statusPillBorder = isPaid ? "#A5D6A7" : "#FFE082";
  const statusPillColor = isPaid ? "#1B5E20" : "#8D5B00";

  const isIntraState = isGujaratSupply(order);
  const netDiscounted = Math.max(0, (Number(order.subtotal) || 0) - (Number(order.discount_amount) || 0));
  const { gstAmount, taxableAmount } = computeInclusiveGst(netDiscounted);
  const codHandlingFee = computeOrderCodHandlingFee(order);
  const amountInWords = formatAmountInWordsINR(order.total_amount);

  const cgstAmount = isIntraState ? Math.round((gstAmount / 2) * 100) / 100 : 0;
  const sgstAmount = isIntraState ? Math.round((gstAmount - cgstAmount) * 100) / 100 : 0;
  const igstAmount = !isIntraState ? gstAmount : 0;

  const trackUrl = `${siteUrl}/track?order=${encodeURIComponent(order.order_number)}`;
  const invoiceViewUrl = `${siteUrl}/order-success/${encodeURIComponent(order.id)}`;

  const itemsHtml = (order.order_items || [])
    .map((item, idx) => {
      const name = escapeHtml(item.product_name);
      const size = escapeHtml(item.size || "Standard Size");
      const color = escapeHtml(item.color || "Default");
      const qty = Number(item.quantity) || 1;
      const unit = formatINR(item.unit_price);
      const lineTotalNum = Number(item.total_price) || Number(item.unit_price) * qty;
      const total = formatINR(lineTotalNum);
      return `
        <tr style="border-bottom: 1px solid #EAE3D9;">
          <td style="padding: 12px 8px; font-size: 12.5px; color: #55504A; text-align: center; vertical-align: top;">${idx + 1}</td>
          <td style="padding: 12px 12px; font-size: 13px; color: #261B13; vertical-align: top;">
            <strong style="color: #261B13;">${name}</strong><br />
            <span style="font-size: 11px; color: #866951;">Size: ${size} · Colour: ${color}${
              item.tailored_blouse ? " · Tailored Blouse Included" : ""
            }</span>
          </td>
          <td style="padding: 12px 8px; font-size: 12px; color: #6E5B4E; text-align: center; vertical-align: top;">5208</td>
          <td style="padding: 12px 8px; font-size: 13px; text-align: center; color: #261B13; vertical-align: top;">${qty}</td>
          <td style="padding: 12px 10px; font-size: 12.5px; text-align: right; color: #55504A; vertical-align: top;">${unit}</td>
          <td style="padding: 12px 12px; font-size: 13px; text-align: right; color: #261B13; font-weight: 600; vertical-align: top;">${total}</td>
        </tr>
      `;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Avsaraa Tax Invoice - ${safeOrderNumber}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F5F1EA; margin: 0; padding: 24px 12px; color: #261B13; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 680px; margin: 0 auto; background-color: #FFFFFF; border-radius: 12px; overflow: hidden; box-shadow: 0 6px 28px rgba(38,27,19,0.08); border: 1px solid #E5DDD2;">
    
    <!-- Gold Top Accent Line -->
    <tr>
      <td style="height: 4px; background-color: #C5A265; font-size: 0; line-height: 0;">&nbsp;</td>
    </tr>

    <!-- Invoice Header & Logo Identity -->
    <tr>
      <td style="background-color: #FAF7F2; padding: 26px 32px 22px; border-bottom: 2px solid #C5A265;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td valign="top" style="width: 56%; padding-right: 14px;">
              <a href="${escapeHtml(siteUrl)}" target="_blank" style="text-decoration: none; display: inline-block; margin-bottom: 10px;">
                <img
                  src="${escapeHtml(logoUrl)}"
                  alt="AVSARAA — Wear The Moment"
                  width="176"
                  height="46"
                  style="display: block; width: 176px; max-width: 100%; height: auto; border: 0; font-family: Georgia, serif; font-size: 22px; font-weight: 700; letter-spacing: 0.18em; color: #261B13;"
                />
              </a>
              <div style="font-size: 11.5px; line-height: 1.55; color: #5A483A;">
                <strong style="color: #261B13; font-size: 12px;">AVSARAA LOOMS &amp; ATELIER PVT. LTD.</strong><br />
                Registered Atelier: Surat, Gujarat — 395002, India<br />
                <strong>GSTIN:</strong> <span style="color: #261B13; font-weight: 600;">24AAACA0000A1Z5</span> · <strong>State Code:</strong> 24 (Gujarat)<br />
                <strong>CIN / UDYAM:</strong> GJ-24-TEXT-2026-00918
              </div>
            </td>
            <td valign="top" style="width: 44%; text-align: right;">
              <div style="display: inline-block; text-align: right; background-color: #FFFFFF; padding: 12px 16px; border-radius: 8px; border: 1px solid #E2D7C8;">
                <span style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.12em; color: #866951; font-weight: 700; display: block;">TAX INVOICE · ORIGINAL FOR RECIPIENT</span>
                <strong style="font-family: Georgia, serif; font-size: 16px; color: #261B13; display: block; margin-top: 3px;">${escapeHtml(invoiceNo)}</strong>
                <span style="font-size: 11.5px; color: #5A483A; display: block; margin-top: 3px;">Order: <strong>#${safeOrderNumber}</strong></span>
                <span style="font-size: 11px; color: #7C695A; display: block; margin-top: 2px;">Date: ${escapeHtml(orderDate)} IST</span>
                <span style="display: inline-block; margin-top: 8px; padding: 3px 10px; border-radius: 999px; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; background-color: ${statusPillBg}; border: 1px solid ${statusPillBorder}; color: ${statusPillColor};">
                  ● ${safeMethod} · ${safeStatus}
                </span>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- Order Greeting Strip -->
    <tr>
      <td style="padding: 18px 32px 14px; background-color: #FFFFFF; border-bottom: 1px solid #EFEAE3;">
        <p style="margin: 0; font-size: 13.5px; line-height: 1.6; color: #4A392C;">
          Dear <strong>${safeRecipient}</strong>, thank you for choosing Avsaraa. Your order <strong>#${safeOrderNumber}</strong> is currently <strong>${safeOrderStatus}</strong>. Below is your official statutory GST Tax Invoice for your records.
        </p>
      </td>
    </tr>

    <!-- Customer & Shipping Information -->
    <tr>
      <td style="padding: 18px 32px; background-color: #FCFAF8; border-bottom: 1px solid #EAE3D9;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td valign="top" style="width: 50%; font-size: 12px; line-height: 1.6; color: #55504A; padding-right: 14px;">
              <strong style="font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.09em; color: #866951; display: block; margin-bottom: 4px;">BILL TO / BUYER</strong>
              <strong style="font-size: 14px; color: #261B13;">${safeRecipient}</strong><br />
              ${safeEmail ? `Email: ${safeEmail}<br />` : ""}
              Phone: ${safePhone}<br />
              Place of Supply: ${safeState} (${safePin})
            </td>
            <td valign="top" style="width: 50%; font-size: 12px; line-height: 1.6; color: #55504A; padding-left: 14px; border-left: 1px solid #EAE3D9;">
              <strong style="font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.09em; color: #866951; display: block; margin-bottom: 4px;">SHIP TO &amp; DISPATCH</strong>
              ${safeAddress1}${safeAddress2 ? `, ${safeAddress2}` : ""}<br />
              ${safeLandmark ? `Landmark: ${safeLandmark}<br />` : ""}
              ${safeCity}, ${safeState} — ${safePin}, India<br />
              <strong>Courier:</strong> ${safeCourier}${safeTracking ? `<br /><strong>AWB / Tracking:</strong> ${safeTracking}` : ""}
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- Line Items Table -->
    <tr>
      <td style="padding: 18px 32px;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse: collapse; border: 1px solid #EAE3D9;">
          <thead>
            <tr style="background-color: #261B13; color: #FAF7F2;">
              <th style="padding: 10px 8px; text-align: center; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;">#</th>
              <th style="padding: 10px 12px; text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;">Item Description</th>
              <th style="padding: 10px 8px; text-align: center; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;">HSN</th>
              <th style="padding: 10px 8px; text-align: center; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;">Qty</th>
              <th style="padding: 10px 10px; text-align: right; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;">Unit Rate</th>
              <th style="padding: 10px 12px; text-align: right; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;">Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>
      </td>
    </tr>

    <!-- Financial Breakdown & GST Split -->
    <tr>
      <td style="padding: 0 32px 22px;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td valign="top" style="width: 48%; padding-right: 16px; padding-top: 6px; font-size: 11.5px; color: #6E5B4E; line-height: 1.6;">
              <div style="background-color: #FAF7F2; border: 1px solid #EAE3D9; border-radius: 8px; padding: 12px 14px;">
                <strong style="color: #261B13; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em;">Statutory Tax Declaration</strong><br />
                Prices include statutory 5% GST under Indian Tariff HSN 5208 (Woven Handloom Silk).<br /><br />
                <strong style="color: #261B13; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em;">Amount in Words</strong><br />
                <span style="color: #261B13; font-weight: 600;">${escapeHtml(amountInWords)}</span>
              </div>
              ${
                order.notes && order.notes !== "None"
                  ? `<div style="margin-top: 10px; padding: 10px 12px; background-color: #FFFBF0; border: 1px solid #EFE2BE; border-radius: 6px;">
                      <strong style="color: #261B13;">Order Instructions:</strong><br />${safeNotes}
                    </div>`
                  : ""
              }
            </td>
            <td valign="top" style="width: 52%;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size: 12.5px; background-color: #FCFAF8; border: 1px solid #EAE3D9; border-radius: 8px; padding: 12px 16px;">
                <tr>
                  <td style="padding: 5px 0; color: #55504A;">Gross Item Subtotal:</td>
                  <td style="padding: 5px 0; text-align: right; color: #261B13;">${formatINR(order.subtotal)}</td>
                </tr>
                ${
                  order.discount_amount > 0
                    ? `<tr>
                        <td style="padding: 5px 0; color: #2E7D32;">Promotional Coupon (${escapeHtml(order.coupon_code || "DISCOUNT")}):</td>
                        <td style="padding: 5px 0; text-align: right; color: #2E7D32; font-weight: 600;">- ${formatINR(order.discount_amount)}</td>
                      </tr>`
                    : ""
                }
                <tr>
                  <td style="padding: 5px 0; color: #55504A;">Taxable Value (Ex-GST):</td>
                  <td style="padding: 5px 0; text-align: right; color: #261B13;">${formatINR(taxableAmount)}</td>
                </tr>
                ${
                  isIntraState
                    ? `
                    <tr>
                      <td style="padding: 4px 0; color: #866951; font-size: 12px;">CGST (2.5%):</td>
                      <td style="padding: 4px 0; text-align: right; color: #866951; font-size: 12px;">${formatINR(cgstAmount)}</td>
                    </tr>
                    <tr>
                      <td style="padding: 4px 0; color: #866951; font-size: 12px;">SGST (2.5%):</td>
                      <td style="padding: 4px 0; text-align: right; color: #866951; font-size: 12px;">${formatINR(sgstAmount)}</td>
                    </tr>
                    `
                    : `
                    <tr>
                      <td style="padding: 4px 0; color: #866951; font-size: 12px;">IGST (5.0%):</td>
                      <td style="padding: 4px 0; text-align: right; color: #866951; font-size: 12px;">${formatINR(igstAmount)}</td>
                    </tr>
                    `
                }
                <tr>
                  <td style="padding: 5px 0; color: #55504A;">Insured Courier Logistics:</td>
                  <td style="padding: 5px 0; text-align: right; color: #261B13;">${order.shipping_fee === 0 ? "Complimentary" : formatINR(order.shipping_fee)}</td>
                </tr>
                ${
                  codHandlingFee > 0
                    ? `<tr>
                        <td style="padding: 5px 0; color: #55504A;">COD Handling Fee:</td>
                        <td style="padding: 5px 0; text-align: right; color: #261B13;">${formatINR(codHandlingFee)}</td>
                      </tr>`
                    : ""
                }
                <tr>
                  <td colspan="2" style="padding: 6px 0 0 0; border-top: 2px solid #261B13;"></td>
                </tr>
                <tr>
                  <td style="padding: 6px 0 2px 0; font-size: 14.5px; font-weight: 700; color: #261B13;">Grand Total:</td>
                  <td style="padding: 6px 0 2px 0; font-size: 16px; font-weight: 700; text-align: right; color: #261B13;">${formatINR(order.total_amount)}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- Quick Order Actions -->
    <tr>
      <td style="padding: 4px 32px 24px; text-align: center;">
        <a href="${escapeHtml(trackUrl)}" target="_blank" style="display: inline-block; background-color: #261B13; color: #FAF7F2; text-decoration: none; padding: 12px 24px; border-radius: 999px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; margin: 4px 6px;">
          Track Your Order →
        </a>
        <a href="${escapeHtml(invoiceViewUrl)}" target="_blank" style="display: inline-block; background-color: #FAF7F2; color: #261B13; border: 1px solid #C5A265; text-decoration: none; padding: 11px 22px; border-radius: 999px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; margin: 4px 6px;">
          View &amp; Print Invoice
        </a>
      </td>
    </tr>

    <!-- Authentication & Signatory Seal -->
    <tr>
      <td style="padding: 18px 32px; background-color: #FAF7F2; border-top: 1px solid #EAE3D9;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td valign="middle" style="font-size: 11px; color: #7C695A; line-height: 1.55;">
              ✓ Handcrafted in India with certified silk mark authenticity.<br />
              ✓ 7-Day Exchange guarantee (Exchanges only, no refunds).<br />
              <em>Computer-generated tax invoice issued in accordance with Rule 46 of CGST Rules, 2017.</em>
            </td>
            <td valign="middle" style="text-align: right; white-space: nowrap;">
              <div style="display: inline-block; text-align: center;">
                <span style="font-size: 10.5px; color: #866951; display: block; margin-bottom: 4px; font-weight: 600;">For AVSARAA LOOMS &amp; ATELIER</span>
                <div style="display: inline-block; padding: 5px 12px; border: 1px dashed #A97C50; border-radius: 4px; font-size: 10px; font-weight: 700; color: #A97C50; letter-spacing: 0.1em; text-transform: uppercase;">
                  [AUTHORIZED SIGNATORY]
                </div>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="padding: 18px 32px; text-align: center; font-size: 12px; color: #866951; border-top: 1px solid #EAE3D9; background-color: #FFFFFF;">
        <p style="margin: 0 0 4px 0;">
          Concierge Support: <a href="mailto:support@avsaraa.in" style="color: #261B13; font-weight: 600; text-decoration: none;">support@avsaraa.in</a> · Order Inquiries: <a href="mailto:order@avsaraa.in" style="color: #261B13; font-weight: 600; text-decoration: none;">order@avsaraa.in</a>
        </p>
        <p style="margin: 0; font-size: 11px; color: #A89887;">
          © ${new Date().getFullYear()} AVSARAA Looms &amp; Atelier Pvt. Ltd. All rights reserved.
        </p>
      </td>
    </tr>

  </table>
</body>
</html>`;
}

/**
 * Generates plain-text tax invoice summary for multipart MIME email delivery.
 */
export function generateCustomerTaxInvoiceText(order: Order): string {
  const siteUrl = getEmailSiteUrl();
  const invoiceNo = formatInvoiceNumber(order.order_number, order.created_at);
  const netDiscounted = Math.max(0, (Number(order.subtotal) || 0) - (Number(order.discount_amount) || 0));
  const { gstAmount, taxableAmount } = computeInclusiveGst(netDiscounted);
  const codFee = computeOrderCodHandlingFee(order);
  const isIntra = isGujaratSupply(order);
  const lines = (order.order_items || [])
    .map(
      (item, idx) =>
        `  ${idx + 1}. ${item.product_name} (${item.size || "Standard"}, ${item.color || "Default"}) x ${item.quantity} — ${formatINR(item.total_price || item.unit_price * item.quantity)}`
    )
    .join("\n");

  return [
    "AVSARAA — WEAR THE MOMENT",
    "OFFICIAL STATUTORY TAX INVOICE",
    "--------------------------------------------------",
    `Invoice No: ${invoiceNo}`,
    `Order No:   #${order.order_number}`,
    `Payment:    ${order.payment_method} (${order.payment_status})`,
    `Seller:     AVSARAA LOOMS & ATELIER PVT. LTD. (GSTIN: 24AAACA0000A1Z5)`,
    "",
    `Bill To:    ${order.shipping_address_snapshot?.recipient_name || "Patron"}`,
    `Phone:      ${order.shipping_address_snapshot?.phone_number || ""}`,
    `Ship To:    ${order.shipping_address_snapshot?.address_line1 || ""}, ${order.shipping_address_snapshot?.city || ""}, ${order.shipping_address_snapshot?.state || ""} - ${order.shipping_address_snapshot?.postal_code || ""}`,
    "",
    "Items:",
    lines,
    "",
    `Gross Subtotal:   ${formatINR(order.subtotal)}`,
    order.discount_amount > 0 ? `Discount:         -${formatINR(order.discount_amount)}` : "",
    `Taxable Value:    ${formatINR(taxableAmount)}`,
    isIntra
      ? `CGST (2.5%) + SGST (2.5%): ${formatINR(gstAmount)}`
      : `IGST (5.0%):      ${formatINR(gstAmount)}`,
    `Courier Shipping: ${order.shipping_fee === 0 ? "Complimentary" : formatINR(order.shipping_fee)}`,
    codFee > 0 ? `COD Handling Fee: ${formatINR(codFee)}` : "",
    `Grand Total:      ${formatINR(order.total_amount)}`,
    `Amount in Words:  ${formatAmountInWordsINR(order.total_amount)}`,
    "",
    `Track Order: ${siteUrl}/track?order=${encodeURIComponent(order.order_number)}`,
    `Support:     support@avsaraa.in | Orders: order@avsaraa.in`,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

/**
 * Backward-compatible alias for customer order confirmation email.
 */
export function generateOrderConfirmationEmailHtml(order: Order): string {
  return generateCustomerTaxInvoiceEmailHtml(order);
}

/**
 * Generates an urgent, actionable HTML notification email for the Store Admin.
 * Sent immediately upon order placement or payment capture.
 */
export function generateAdminOrderAlertEmailHtml(
  order: Order,
  options?: { logoUrl?: string; siteUrl?: string }
): string {
  const siteUrl = (options?.siteUrl || getEmailSiteUrl()).replace(/\/+$/, "");
  const safeOrderNumber = escapeHtml(order.order_number);
  const safeRecipient = escapeHtml(order.shipping_address_snapshot?.recipient_name || "Customer");
  const rawPhone = String(order.shipping_address_snapshot?.phone_number || "").replace(/[^0-9]/g, "");
  const safePhone = escapeHtml(order.shipping_address_snapshot?.phone_number || "");
  const safeEmail = escapeHtml(order.shipping_address_snapshot?.email || "Not provided");
  const safeAddress1 = escapeHtml(order.shipping_address_snapshot?.address_line1 || "");
  const safeAddress2 = escapeHtml(order.shipping_address_snapshot?.address_line2 || "");
  const safeLandmark = escapeHtml(order.shipping_address_snapshot?.landmark || "");
  const safeCity = escapeHtml(order.shipping_address_snapshot?.city || "");
  const safeState = escapeHtml(order.shipping_address_snapshot?.state || "");
  const safePin = escapeHtml(order.shipping_address_snapshot?.postal_code || "");
  const safeMethod = escapeHtml(order.payment_method);
  const safeStatus = escapeHtml(order.payment_status);
  const safeNotes = escapeHtml(order.notes || "None");
  const isGuest = Boolean(order.shipping_address_snapshot?.is_guest);

  const courierAdvice = safePin.startsWith("395")
    ? "Avsaraa Local Atelier Hand-Delivery"
    : "Blue Dart Express Gujarat";

  const itemsList = (order.order_items || [])
    .map(
      (item) => `
      <li style="margin-bottom: 8px;">
        <strong>${escapeHtml(item.product_name)}</strong> &times; ${item.quantity}
        — <span style="color: #6E5B4E;">Variant: ${escapeHtml(item.size || "Standard")} | Color: ${escapeHtml(item.color || "Default")}${
          item.tailored_blouse ? " | Tailored Blouse" : ""
        }</span>
        <br /><span style="font-size: 12px; color: #261B13; font-weight: 600;">Total: ${formatINR(item.total_price)}</span>
      </li>
    `
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Admin Order Alert - ${safeOrderNumber}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F4F0EB; margin: 0; padding: 24px 12px; color: #261B13;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 620px; margin: 0 auto; background-color: #FFFFFF; border-radius: 10px; overflow: hidden; border: 1px solid #DCD4CA;">
    
    ${renderBrandedEmailHeader({
      logoUrl: options?.logoUrl,
      eyebrow: "Avsaraa Dispatch System · Urgent Action",
      title: `🚨 New Order Received: #${order.order_number}`,
      ribbonBg: "#8B2500",
      eyebrowColor: "#FFE2C8",
    })}

    <!-- Core Metrics -->
    <tr>
      <td style="padding: 22px 28px 14px; border-bottom: 1px solid #EFEAE3;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td style="font-size: 13px; color: #6E5B4E; line-height: 1.7;">
              <strong>Order Value:</strong> <span style="font-size: 18px; font-weight: 700; color: #261B13;">${formatINR(order.total_amount)}</span><br />
              <strong>Payment Gateway:</strong> ${safeMethod}<br />
              <strong>Payment Status:</strong> <span style="color: ${safeStatus === "Paid" ? "#2E7D32" : "#B26A00"}; font-weight: 700;">● ${safeStatus}</span><br />
              <strong>Customer Tier:</strong> ${isGuest ? "Guest Checkout" : "Registered Member"}
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- Customer & Destination Details -->
    <tr>
      <td style="padding: 16px 28px; background-color: #FAF7F2; border-bottom: 1px solid #EFEAE3; font-size: 13px; line-height: 1.6;">
        <strong style="color: #866951; text-transform: uppercase; letter-spacing: 0.05em; font-size: 11px;">Customer Information</strong><br />
        <strong>Recipient:</strong> ${safeRecipient}<br />
        <strong>Phone:</strong> <a href="tel:${rawPhone}" style="color: #261B13; font-weight: 600;">${safePhone}</a><br />
        <strong>Email:</strong> ${safeEmail}<br />
        <br />
        <strong style="color: #866951; text-transform: uppercase; letter-spacing: 0.05em; font-size: 11px;">Delivery Address</strong><br />
        ${safeAddress1}${safeAddress2 ? `, ${safeAddress2}` : ""}<br />
        ${safeLandmark ? `Landmark: ${safeLandmark}<br />` : ""}
        ${safeCity}, ${safeState} — <strong>${safePin}</strong><br />
        <strong>Recommended Courier:</strong> ${courierAdvice}
      </td>
    </tr>

    <!-- Ordered Items Checklist -->
    <tr>
      <td style="padding: 16px 28px; border-bottom: 1px solid #EFEAE3;">
        <strong style="color: #866951; text-transform: uppercase; letter-spacing: 0.05em; font-size: 11px;">Packing Slip Items</strong>
        <ul style="padding-left: 20px; margin: 8px 0 0; font-size: 13px; line-height: 1.6;">
          ${itemsList}
        </ul>
        ${
          order.notes && order.notes !== "None"
            ? `<div style="margin-top: 12px; padding: 10px; background-color: #FFF9E6; border: 1px solid #FFE082; border-radius: 6px; font-size: 12px; color: #795548;">
                <strong>Special Customer Note:</strong> ${safeNotes}
               </div>`
            : ""
        }
      </td>
    </tr>

    <!-- Admin Actions -->
    <tr>
      <td style="padding: 20px 28px; text-align: center; background-color: #FFFFFF;">
        <p style="margin: 0 0 12px; font-size: 12px; color: #6E5B4E;">
          Please prepare and dispatch within 24 hours to meet estimated delivery targets.
        </p>
        <a href="${escapeHtml(`${siteUrl}/admin`)}" target="_blank" style="display: inline-block; background-color: #261B13; color: #FAF7F2; text-decoration: none; padding: 12px 24px; border-radius: 24px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em;">
          Open Order in Admin Portal →
        </a>
      </td>
    </tr>

  </table>
</body>
</html>`;
}

export interface InquiryAcknowledgementDetails {
  customerName: string;
  customerEmail?: string;
  subject?: string;
  message: string;
  inquiryId?: string;
  logoUrl?: string;
  siteUrl?: string;
}

/**
 * Generates brand-aligned enquiry acknowledgement HTML email for customers.
 * Sent from support@avsaraa.in when a customer submits a contact inquiry or bespoke question.
 */
export function generateInquiryAcknowledgementEmailHtml(details: InquiryAcknowledgementDetails): string {
  const siteUrl = (details.siteUrl || getEmailSiteUrl()).replace(/\/+$/, "");
  const safeName = escapeHtml(details.customerName || "Valued Customer");
  const safeSubject = escapeHtml(details.subject || "Customer Inquiry");
  const safeMessage = escapeHtml(details.message || "").replace(/\n/g, "<br />");
  const safeRef = details.inquiryId ? escapeHtml(details.inquiryId.slice(0, 8).toUpperCase()) : null;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Inquiry Received · AVSARAA Support</title>
</head>
<body style="margin: 0; padding: 24px 12px; background-color: #F5F2EB; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #261B13; -webkit-font-smoothing: antialiased;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width: 620px; margin: 0 auto; background-color: #FAF7F2; border-radius: 10px; border: 1px solid #EAE3D9; overflow: hidden; box-shadow: 0 4px 18px rgba(38, 27, 19, 0.06);">
    
    ${renderBrandedEmailHeader({
      logoUrl: details.logoUrl,
      eyebrow: "Atelier & Concierge Support",
      title: "We Have Received Your Inquiry",
    })}

    <!-- Badge & Hero Greeting -->
    <tr>
      <td style="padding: 26px 32px 14px; text-align: center;">
        <div style="display: inline-block; padding: 4px 12px; background-color: #F3EBDD; border: 1px solid #DFD2C0; border-radius: 16px; font-size: 11px; font-weight: 600; color: #866951; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 12px;">
          ✦ Inquiry Acknowledged ✦
        </div>
        <p style="font-size: 14px; color: #6E5C4E; line-height: 1.6; margin: 0 auto; max-width: 500px;">
          Dear <strong>${safeName}</strong>, thank you for reaching out to Avsaraa. Our concierge support team has received your message and will review it promptly.
        </p>
      </td>
    </tr>

    <!-- Inquiry Details Box -->
    <tr>
      <td style="padding: 10px 32px 22px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: #FFFFFF; border: 1px solid #EAE3D9; border-radius: 8px; padding: 20px;">
          ${
            safeRef
              ? `<tr>
            <td style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #866951; font-weight: 700; padding-bottom: 6px;">Reference Number:</td>
            <td style="font-size: 13px; font-weight: 600; color: #261B13; text-align: right; padding-bottom: 6px;">#INQ-${safeRef}</td>
          </tr>`
              : ""
          }
          <tr>
            <td style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #866951; font-weight: 700; padding-bottom: 6px;">Subject:</td>
            <td style="font-size: 13px; font-weight: 600; color: #261B13; text-align: right; padding-bottom: 6px;">${safeSubject}</td>
          </tr>
          <tr>
            <td colspan="2" style="padding-top: 12px; border-top: 1px solid #F5F2EB;">
              <span style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #866951; font-weight: 700; display: block; margin-bottom: 6px;">Your Message:</span>
              <div style="font-size: 13px; color: #4A3A2F; background-color: #FAF7F2; border-left: 3px solid #C5A265; padding: 12px 14px; line-height: 1.6; font-style: italic;">
                ${safeMessage}
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- Resolution Commitment Note -->
    <tr>
      <td style="padding: 0 32px 22px;">
        <div style="background-color: #F8F5EE; border: 1px dashed #D6C7B8; border-radius: 8px; padding: 16px; font-size: 13px; color: #5C4B3E; line-height: 1.6;">
          <strong style="color: #261B13;">What to expect next:</strong>
          <p style="margin: 6px 0 0 0;">
            A dedicated concierge representative will review your enquiry and respond within <strong>24 to 48 business hours</strong> (Mon–Sat, 10:00 AM – 7:30 PM IST). If you have additional details or photos to share, simply reply directly to <a href="mailto:support@avsaraa.in" style="color: #261B13; font-weight: 600; text-decoration: underline;">support@avsaraa.in</a>.
          </p>
        </div>
      </td>
    </tr>

    <!-- Storefront CTA -->
    <tr>
      <td style="padding: 0 32px 24px; text-align: center;">
        <a href="${escapeHtml(`${siteUrl}/products`)}" target="_blank" style="display: inline-block; background-color: #261B13; color: #FAF7F2; text-decoration: none; padding: 11px 24px; border-radius: 999px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em;">
          Explore Avsaraa Collection →
        </a>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="padding: 18px 32px; text-align: center; font-size: 12px; color: #866951; border-top: 1px solid #EAE3D9; background-color: #FFFFFF;">
        <p style="margin: 0 0 4px 0;">Customer Care &amp; Support: <a href="mailto:support@avsaraa.in" style="color: #261B13; font-weight: 600; text-decoration: none;">support@avsaraa.in</a> · Phone: +91 98250 12345</p>
        <p style="margin: 0; font-size: 11px; color: #A89887;">© ${new Date().getFullYear()} AVSARAA Atelier. All rights reserved.</p>
      </td>
    </tr>

  </table>
</body>
</html>`;
}

export interface EmailVerificationDetails {
  to?: string;
  otp?: string;
  verificationUrl?: string;
  name?: string;
  logoUrl?: string;
}

/**
 * Generates brand-aligned email verification HTML email.
 * Sent from support@avsaraa.in when verifying customer email addresses or login OTPs.
 */
export function generateEmailVerificationHtml(details: EmailVerificationDetails): string {
  const safeName = escapeHtml(details.name || "Valued Patron");
  const safeOtp = details.otp ? escapeHtml(details.otp) : null;
  const safeUrl = details.verificationUrl ? escapeHtml(details.verificationUrl) : null;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify Your Email · AVSARAA Support</title>
</head>
<body style="margin: 0; padding: 24px 12px; background-color: #F5F2EB; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #261B13; -webkit-font-smoothing: antialiased;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width: 620px; margin: 0 auto; background-color: #FAF7F2; border-radius: 10px; border: 1px solid #EAE3D9; overflow: hidden; box-shadow: 0 4px 18px rgba(38, 27, 19, 0.06);">
    
    ${renderBrandedEmailHeader({
      logoUrl: details.logoUrl,
      eyebrow: "Atelier Security & Concierge",
      title: "Verify Your Email Address",
    })}

    <!-- Badge & Hero Title -->
    <tr>
      <td style="padding: 26px 32px 14px; text-align: center;">
        <div style="display: inline-block; padding: 4px 12px; background-color: #F3EBDD; border: 1px solid #DFD2C0; border-radius: 16px; font-size: 11px; font-weight: 600; color: #866951; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 12px;">
          ✦ EMAIL VERIFICATION ✦
        </div>
        <p style="font-size: 14px; color: #6E5C4E; line-height: 1.6; margin: 0 auto; max-width: 500px;">
          Dear <strong>${safeName}</strong>, please use the one-time verification code below to confirm your email address with Avsaraa Atelier.
        </p>
      </td>
    </tr>

    <!-- OTP Code Display Card -->
    ${
      safeOtp
        ? `<tr>
      <td style="padding: 12px 32px 20px; text-align: center;">
        <div style="background-color: #FFFFFF; border: 2px dashed #C5A265; border-radius: 10px; padding: 22px 24px; max-width: 380px; margin: 0 auto;">
          <span style="display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: #866951; font-weight: 700; margin-bottom: 8px;">Your 6-Digit Verification Code</span>
          <div style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 700; letter-spacing: 10px; color: #261B13; padding: 6px 0;">
            ${safeOtp}
          </div>
          <span style="display: block; font-size: 12px; color: #8E7D70; margin-top: 8px;">Valid for 5 minutes · Do not share with anyone</span>
        </div>
      </td>
    </tr>`
        : ""
    }

    <!-- Verification Button (if link provided) -->
    ${
      safeUrl
        ? `<tr>
      <td style="padding: 12px 32px 20px; text-align: center;">
        <a href="${safeUrl}" target="_blank" style="display: inline-block; background-color: #261B13; color: #FAF7F2; text-decoration: none; padding: 14px 28px; border-radius: 28px; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em;">
          Verify Email Address →
        </a>
      </td>
    </tr>`
        : ""
    }

    <!-- Security Notice -->
    <tr>
      <td style="padding: 0 32px 26px;">
        <div style="background-color: #F8F5EE; border: 1px solid #E8DED3; border-radius: 8px; padding: 14px 18px; font-size: 12.5px; color: #6E5C4E; line-height: 1.6;">
          <strong>Security Notice:</strong>
          <p style="margin: 4px 0 0 0;">
            This verification code was requested for your Avsaraa checkout or account session. If you did not initiate this request, please disregard this email or contact concierge support at <a href="mailto:support@avsaraa.in" style="color: #261B13; font-weight: 600; text-decoration: underline;">support@avsaraa.in</a>.
          </p>
        </div>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="padding: 18px 32px; text-align: center; font-size: 12px; color: #866951; border-top: 1px solid #EAE3D9; background-color: #FFFFFF;">
        <p style="margin: 0 0 4px 0;">Concierge Support: <a href="mailto:support@avsaraa.in" style="color: #261B13; font-weight: 600; text-decoration: none;">support@avsaraa.in</a></p>
        <p style="margin: 0; font-size: 11px; color: #A89887;">© ${new Date().getFullYear()} AVSARAA Atelier. All rights reserved.</p>
      </td>
    </tr>

  </table>
</body>
</html>`;
}
