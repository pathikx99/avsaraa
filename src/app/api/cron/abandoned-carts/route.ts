import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { sendEmail } from "@/lib/emailService";
import { escapeHtml } from "@/lib/emailTemplates";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { isSyntheticWhatsAppEmail } from "@/lib/backInStockNotifier";

function timingSafeBearerMatch(authHeader: string | null, secret: string | undefined): boolean {
  if (!authHeader || !secret) return false;
  const expected = `Bearer ${secret}`;
  const hashA = crypto.createHash("sha256").update(authHeader, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function authorizeCronOrAdmin(request: Request, enforceCsrfOnAdminPost = false): Promise<{ authorized: boolean; status: number }> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (timingSafeBearerMatch(authHeader, cronSecret)) {
    return { authorized: true, status: 200 };
  }
  if (enforceCsrfOnAdminPost) {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return { authorized: false, status: 403 };
    }
  }
  const adminAuth = await authenticateAdminRequest();
  return { authorized: adminAuth.authorized, status: adminAuth.authorized ? 200 : 401 };
}

async function runAbandonedCartRecovery() {
  const supabase = getAdminSupabaseClient();
  const now = Date.now();
  const twoHoursAgoIso = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  const twentyFourHoursAgoIso = new Date(now - 24 * 60 * 60 * 1000).toISOString();

  // Fetch profiles with non-empty server cart_items using cart_updated_at (bounded)
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone_number, cart_items, cart_updated_at")
    .not("cart_items", "is", null)
    .lte("cart_updated_at", twoHoursAgoIso)
    .gte("cart_updated_at", twentyFourHoursAgoIso)
    .limit(100);

  if (error || !profiles || profiles.length === 0) {
    return { checked: 0, remindersSent: 0, emailSent: 0, whatsappSent: 0 };
  }

  const candidateProfiles = profiles.filter(
    (p) => Array.isArray(p.cart_items) && p.cart_items.length > 0
  );
  if (candidateProfiles.length === 0) {
    return { checked: profiles.length, remindersSent: 0, emailSent: 0, whatsappSent: 0 };
  }

  const candidateIds = candidateProfiles.map((p) => p.id);
  const [{ data: recentOrders }, { data: existingReminders }] = await Promise.all([
    supabase
      .from("orders")
      .select("user_id")
      .in("user_id", candidateIds)
      .gte("created_at", twentyFourHoursAgoIso),
    supabase
      .from("abandoned_cart_reminders")
      .select("user_id")
      .in("user_id", candidateIds)
      .gte("sent_at", twentyFourHoursAgoIso),
  ]);

  const recentOrderUserIds = new Set((recentOrders || []).map((o) => o.user_id).filter(Boolean));
  const remindedUserIds = new Set((existingReminders || []).map((r) => r.user_id).filter(Boolean));

  let remindersSent = 0;
  let emailSent = 0;
  let whatsappSent = 0;

  for (const prof of candidateProfiles) {
    const items = Array.isArray(prof.cart_items) ? prof.cart_items : [];
    if (items.length === 0) continue;

    // Skip if customer placed an order or received a reminder within last 24h
    if (recentOrderUserIds.has(prof.id) || remindedUserIds.has(prof.id)) continue;

    const total = items.reduce((sum: number, entry: unknown) => {
      const e = entry as { product?: { price?: number }; quantity?: number };
      return sum + Number(e?.product?.price || 0) * Number(e?.quantity || 1);
    }, 0);

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://avsaraa.in").replace(/\/+$/, "");
    const customerName = prof.full_name || "Patron";
    let dispatchedChannel: "email" | "whatsapp" | null = null;

    if (prof.email && !isSyntheticWhatsAppEmail(prof.email)) {
      const itemsHtml = items
        .slice(0, 4)
        .map((entry: unknown) => {
          const e = entry as { product?: { name?: string; price?: number }; quantity?: number };
          return `<li><strong>${escapeHtml(String(e?.product?.name || "Handloom Piece"))}</strong> × ${Number(e?.quantity || 1)}</li>`;
        })
        .join("");

      const mailRes = await sendEmail({
        to: prof.email,
        subject: "Your selected AVSARAA pieces are waiting in your bag",
        html: `<div style="font-family:Georgia,serif;color:#261B13;max-width:600px;margin:0 auto;padding:24px;background:#FAF7F2;border:1px solid #E8DED3;border-radius:12px;">
          <h2 style="margin:0 0 12px;">Complete Your AVSARAA Order</h2>
          <p>Namaste ${escapeHtml(customerName)},</p>
          <p>You left handcrafted pieces worth <strong>₹${total.toLocaleString("en-IN")}</strong> in your shopping bag:</p>
          <ul>${itemsHtml}</ul>
          <p><a href="${siteUrl}/checkout" style="display:inline-block;padding:10px 20px;background:#261B13;color:#FAF7F2;text-decoration:none;border-radius:8px;">Return to Checkout</a></p>
        </div>`,
      });
      if (mailRes.success) {
        emailSent += 1;
        dispatchedChannel = "email";
      }
    }

    if (prof.phone_number) {
      const waRes = await sendWhatsAppOrderUpdate({
        to: prof.phone_number,
        orderNumber: "BAG",
        statusLabel: "Cart Reminder",
        messageText: `Namaste ${customerName}! Your selected AVSARAA pieces (₹${total.toLocaleString("en-IN")}) are waiting in your bag. Complete checkout here: ${siteUrl}/checkout`,
      });
      if (waRes.success) {
        whatsappSent += 1;
        dispatchedChannel = dispatchedChannel || "whatsapp";
      }
    }

    if (dispatchedChannel) {
      remindersSent += 1;
      await supabase
        .from("abandoned_cart_reminders")
        .insert({
          user_id: prof.id,
          email: prof.email && !isSyntheticWhatsAppEmail(prof.email) ? prof.email : null,
          phone_number: prof.phone_number || null,
          cart_snapshot: items,
          cart_total: total,
          channel: dispatchedChannel,
          status: "sent",
        });
    }
  }

  // Best-effort retention purge to bound table growth cleanly
  try {
    const thirtyDaysAgoIso = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
    const ninetyDaysAgoIso = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
    await Promise.all([
      supabase.from("processed_webhooks").delete().lt("processed_at", thirtyDaysAgoIso),
      supabase.from("abandoned_cart_reminders").delete().lt("sent_at", ninetyDaysAgoIso),
    ]);
  } catch {
    // non-blocking cleanup
  }

  return {
    checked: profiles.length,
    remindersSent,
    emailSent,
    whatsappSent,
  };
}

export async function GET(request: Request) {
  const auth = await authorizeCronOrAdmin(request, false);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: auth.status });
  }
  const summary = await runAbandonedCartRecovery();
  return NextResponse.json({ success: true, ...summary });
}

export async function POST(request: Request) {
  const auth = await authorizeCronOrAdmin(request, true);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.status === 403 ? "CSRF validation failed" : "Unauthorized" }, { status: auth.status });
  }
  const summary = await runAbandonedCartRecovery();
  return NextResponse.json({ success: true, ...summary });
}
