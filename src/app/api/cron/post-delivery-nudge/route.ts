import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { sendEmail } from "@/lib/emailService";
import { sendWhatsAppOrderUpdate } from "@/lib/whatsappService";
import { escapeHtml } from "@/lib/emailTemplates";
import { recordAdminAuditLog } from "@/lib/auditLogger";

function timingSafeBearerMatch(authHeader: string, secret: string | undefined): boolean {
  if (!authHeader || !secret) return false;
  const expected = `Bearer ${secret}`;
  const hashA = crypto.createHash("sha256").update(authHeader, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Manual/Opt-in Post-Delivery 7-Day Exchange & Photo Review Nudge.
 * Remains manual by default (not scheduled in vercel.json) unless ENABLE_POST_DELIVERY_NUDGE_CRON=true.
 */
export async function GET(request: Request) {
  if (process.env.ENABLE_POST_DELIVERY_NUDGE_CRON !== "true") {
    return NextResponse.json(
      {
        success: false,
        manualOnly: true,
        message: "Post-delivery outreach is configured for manual admin execution (POST). Set ENABLE_POST_DELIVERY_NUDGE_CRON=true to enable automated GET cron.",
      },
      { status: 200 }
    );
  }
  return POST(request);
}

/**
 * Automated / Admin-Triggered Post-Delivery 7-Day Exchange & Photo Review Nudge.
 * Finds Delivered orders (1-6 days post-delivery) that have not received a post-delivery
 * nudge yet and sends an Email + WhatsApp message reminding customers of their
 * 7-day colour/size exchange window and inviting a photo review.
 */
export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization") || "";
    const cronSecret = process.env.CRON_SECRET?.trim();
    const isCronAuthorized = timingSafeBearerMatch(authHeader, cronSecret);

    let actorEmail = "system-cron";
    if (!isCronAuthorized) {
      const csrfCheck = validateCsrfOrigin(request);
      if (!csrfCheck.allowed) {
        return NextResponse.json(
          { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
          { status: 403 }
        );
      }
      const adminAuth = await authenticateAdminRequest();
      if (!adminAuth.authorized) {
        return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
      }
      actorEmail = getAdminActorEmail(adminAuth);
    }

    const adminClient = getAdminSupabaseClient();
    const now = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;
    const sevenDaysAgo = new Date(now - 7 * oneDayMs).toISOString();

    const { data: deliveredOrders, error } = await adminClient
      .from("orders")
      .select("id, order_number, updated_at, created_at, delivered_at, shipping_address_snapshot, order_items (product_id, product_name)")
      .eq("order_status", "Delivered")
      .gte("updated_at", sevenDaysAgo)
      .order("updated_at", { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://avsaraa.in").replace(/\/+$/, "");
    let nudgedCount = 0;
    let emailSent = 0;
    let whatsappSent = 0;

    for (const ord of deliveredOrders || []) {
      const snap = ((ord.shipping_address_snapshot as Record<string, unknown>) || {});
      if (snap.post_delivery_nudge_sent) continue;

      const deliveredAtRaw =
        (typeof snap.delivered_at === "string" && snap.delivered_at) ||
        (ord.delivered_at ? String(ord.delivered_at) : null) ||
        ord.updated_at ||
        ord.created_at;
      const elapsedDays = (now - new Date(deliveredAtRaw).getTime()) / oneDayMs;

      // Target sweet spot: 1 to 6 days after delivery (still inside 7-day exchange window)
      if (elapsedDays < 1 || elapsedDays > 6.5) continue;

      const customerName = typeof snap.recipient_name === "string" && snap.recipient_name.trim()
        ? snap.recipient_name.trim()
        : "Patron";
      const email = typeof snap.email === "string" ? snap.email.trim() : "";
      const phone = typeof snap.phone_number === "string" ? snap.phone_number.trim() : "";
      const items = Array.isArray(ord.order_items) ? ord.order_items : [];
      const firstProductId = items[0]?.product_id || "";
      const reviewLink = firstProductId ? `${siteUrl}/products/${firstProductId}` : `${siteUrl}/account?tab=orders`;
      const daysLeft = Math.max(1, Math.ceil(7 - elapsedDays));

      let sentAny = false;
      if (email && email.includes("@")) {
        const res = await sendEmail({
          to: email,
          subject: `How was your Avsaraa drape? (#${ord.order_number} · ${daysLeft}d left for 7-day exchange)`,
          html: `<div style="font-family:Georgia,serif;color:#261B13;max-width:580px;margin:0 auto;padding:24px;background:#FAF7F2;border:1px solid #E8DED3;border-radius:12px;">
            <h2 style="margin:0 0 12px;">Namaste ${escapeHtml(customerName)}!</h2>
            <p>We hope your Avsaraa piece from order <strong>#${escapeHtml(ord.order_number)}</strong> arrived safely.</p>
            <p><strong>Need a different colour or size?</strong> You have <strong>${daysLeft} day${daysLeft === 1 ? "" : "s"} left</strong> in your 7-day exchange window (Exchanges only · No returns) via <a href="${siteUrl}/account?tab=orders" style="color:#866951;">My Orders</a>.</p>
            <p>Love your look? Share a quick review or customer photo on our product page:</p>
            <p><a href="${reviewLink}" style="display:inline-block;padding:10px 18px;background:#261B13;color:#FAF7F2;text-decoration:none;border-radius:8px;font-weight:bold;">Leave a Photo Review →</a></p>
          </div>`,
        });
        if (res.success) {
          emailSent++;
          sentAny = true;
        }
      }

      if (phone) {
        const wa = await sendWhatsAppOrderUpdate({
          to: phone,
          orderNumber: ord.order_number,
          statusLabel: "Post-Delivery Check-in",
          messageText: `Namaste ${customerName}! Hope you love your Avsaraa order #${ord.order_number}. You have ${daysLeft} day${daysLeft === 1 ? "" : "s"} left if you need a colour/size exchange (${siteUrl}/account?tab=orders), or share a photo review here: ${reviewLink}`,
        });
        if (wa.success) {
          whatsappSent++;
          sentAny = true;
        }
      }

      if (sentAny) {
        nudgedCount++;
        await adminClient
          .from("orders")
          .update({
            shipping_address_snapshot: {
              ...snap,
              post_delivery_nudge_sent: true,
              post_delivery_nudge_at: new Date().toISOString(),
            },
          })
          .eq("id", ord.id);
      }
    }

    await recordAdminAuditLog(adminClient, {
      actorEmail,
      action: "cron.post_delivery_nudge",
      entityType: "system",
      summary: `Dispatched ${nudgedCount} post-delivery exchange/review nudge(s) (${emailSent} email, ${whatsappSent} WhatsApp)`,
    });

    return NextResponse.json({
      success: true,
      checked: (deliveredOrders || []).length,
      nudgedCount,
      emailSent,
      whatsappSent,
    });
  } catch (err) {
    console.error("Post-delivery nudge cron error:", err);
    return NextResponse.json({ success: false, error: "Post-delivery nudge job failed." }, { status: 500 });
  }
}
