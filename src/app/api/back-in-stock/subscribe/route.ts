import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { sendEmail } from "@/lib/emailService";
import { escapeHtml } from "@/lib/emailTemplates";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { normalizePhoneNumber } from "@/lib/phoneUtils";
import { buildSyntheticWhatsAppEmail, isSyntheticWhatsAppEmail } from "@/lib/backInStockNotifier";

export async function POST(request: Request) {
  try {
    // CSRF protection for state-changing subscription
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, message: "Invalid request payload." },
        { status: 400 }
      );
    }

    const { productId, email, phoneNumber, variantName, size } = body;
    const rawEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const rawPhone = typeof phoneNumber === "string" ? phoneNumber.trim() : "";

    const hasValidEmail = Boolean(rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail));
    if (rawEmail && !hasValidEmail) {
      return NextResponse.json(
        { success: false, message: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    let normalizedPhone: string | null = null;
    if (rawPhone) {
      const phoneCheck = normalizePhoneNumber(rawPhone);
      if (!phoneCheck.isValid) {
        return NextResponse.json(
          { success: false, message: phoneCheck.error || "Please enter a valid WhatsApp mobile number." },
          { status: 400 }
        );
      }
      normalizedPhone = phoneCheck.normalized;
    }

    if (!productId || (!hasValidEmail && !normalizedPhone)) {
      return NextResponse.json(
        { success: false, message: "Product ID and a valid email or WhatsApp number are required." },
        { status: 400 }
      );
    }

    const cleanEmail = hasValidEmail ? rawEmail : buildSyntheticWhatsAppEmail(normalizedPhone!);
    const rateKey = hasValidEmail ? cleanEmail : normalizedPhone!;
    const rateCheck = await checkDbRateLimit(`back-in-stock:${rateKey}`, 5, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          message: `Too many alert requests. Please wait ${rateCheck.resetSeconds}s.`,
        },
        { status: 429 }
      );
    }

    const serverClient = await createSupabaseServerClient();
    const { data: { user } } = await serverClient.auth.getUser();

    const adminClient = getAdminSupabaseClient();

    // Verify product exists
    const { data: product } = await adminClient
      .from("products")
      .select("id, name, stock_count, back_in_stock_notify")
      .eq("id", productId)
      .maybeSingle();

    if (!product) {
      return NextResponse.json(
        { success: false, message: "Product not found." },
        { status: 404 }
      );
    }

    const cleanVariant = typeof variantName === "string" && variantName.trim() ? variantName.trim() : null;
    const cleanSize = typeof size === "string" && size.trim() ? size.trim() : null;

    // Check if already subscribed for this product + variant/size
    let existingQuery = adminClient
      .from("subscriptions")
      .select("id, email, phone_number")
      .eq("subscription_type", "back_in_stock")
      .eq("product_id", productId)
      .eq("notified", false);

    if (hasValidEmail) {
      existingQuery = existingQuery.eq("email", cleanEmail);
    } else if (normalizedPhone) {
      existingQuery = existingQuery.eq("phone_number", normalizedPhone);
    }

    const { data: existingRows } = await existingQuery;
    const existing = Array.isArray(existingRows)
      ? existingRows.find(
          (r) =>
            ((r as { variant_name?: string | null }).variant_name || null) === cleanVariant &&
            ((r as { size?: string | null }).size || null) === cleanSize
        ) || (existingRows.length > 0 && !cleanVariant && !cleanSize ? existingRows[0] : null)
      : null;

    if (existing) {
      return NextResponse.json({
        success: true,
        message: "You're already subscribed for restock alerts on this item.",
        alreadySubscribed: true,
      });
    }

    const { data: subscription, error } = await adminClient
      .from("subscriptions")
      .insert({
        subscription_type: "back_in_stock",
        product_id: productId,
        user_id: user?.id ?? null,
        email: cleanEmail,
        phone_number: normalizedPhone,
        variant_name: cleanVariant,
        size: cleanSize,
        status: "Subscribed",
        source: "Back in Stock Alert",
        notified: false,
      })
      .select()
      .single();

    if (error || !subscription) {
      throw new Error(error?.message || "Failed to subscribe to restock alert.");
    }

    // Send confirmation email if a real email address was provided
    if (!isSyntheticWhatsAppEmail(cleanEmail)) {
      const safeProductName = escapeHtml(product.name);
      const safeVariant = cleanVariant ? escapeHtml(cleanVariant) : "";
      const safeSize = cleanSize ? escapeHtml(cleanSize) : "";
      const safeEmail = escapeHtml(cleanEmail);

      sendEmail({
        to: cleanEmail,
        subject: `Restock Alert Subscribed · ${String(product.name).replace(/[\r\n]+/g, " ")} · AVSARAA`,
        html: `
          <div style="font-family:Georgia,serif;max-width:600px;margin:0 auto;color:#261B13;">
            <h2 style="color:#866951;font-family:'Cinzel',Georgia,serif;">AVSARAA · Wear The Moment</h2>
            <p>Thank you for subscribing to restock alerts for <strong>${safeProductName}</strong>.</p>
            <p>${safeVariant ? `Variant: <strong>${safeVariant}</strong><br/>` : ""}${safeSize ? `Size: <strong>${safeSize}</strong><br/>` : ""}</p>
            <p>We'll notify you at ${safeEmail}${normalizedPhone ? ` and via WhatsApp (${escapeHtml(normalizedPhone)})` : ""} as soon as it's back in stock.</p>
            <p style="color:#6E5B4E;font-size:12px;">- The AVSARAA Concierge, India</p>
          </div>
        `,
      }).catch(() => {});
    }

    const channels = [
      !isSyntheticWhatsAppEmail(cleanEmail) ? "Email" : null,
      normalizedPhone ? "WhatsApp" : null,
    ]
      .filter(Boolean)
      .join(" & ");

    return NextResponse.json({
      success: true,
      message: `Subscribed! We'll notify you via ${channels || "Email"} when this item is back in stock.`,
      subscription,
    });
  } catch (err: unknown) {
    console.error("Back-in-stock subscribe error:", err);
    return NextResponse.json({ success: false, message: "Unable to subscribe to restock alert right now." }, { status: 500 });
  }
}
