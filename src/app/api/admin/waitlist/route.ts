import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { dispatchBackInStockAlerts, isSyntheticWhatsAppEmail } from "@/lib/backInStockNotifier";
import { recordAdminAuditLog } from "@/lib/auditLogger";

export async function GET() {
  try {
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabase = getAdminSupabaseClient();
    const [{ data: subs, error }, { data: products }] = await Promise.all([
      supabase
        .from("subscriptions")
        .select("*")
        .eq("subscription_type", "back_in_stock")
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase
        .from("products")
        .select("id, name, price, stock_count, image_url, color_variants, publish_status")
        .limit(1000),
    ]);

    if (error) {
      return NextResponse.json({ success: true, waitlist: [], summaryByProduct: [] });
    }

    const productMap = new Map((products || []).map((p) => [p.id, p]));
    const enriched = (subs || []).map((row) => {
      const prod = row.product_id ? productMap.get(row.product_id) : null;
      return {
        ...row,
        display_email: row.email && !isSyntheticWhatsAppEmail(row.email) ? row.email : null,
        product_name: prod?.name || "Product",
        product_stock: prod?.stock_count ?? 0,
        product_image: prod?.image_url || null,
      };
    });

    const grouped = new Map<
      string,
      { product_id: string; product_name: string; stock_count: number; pending_count: number; notified_count: number }
    >();
    for (const item of enriched) {
      if (!item.product_id) continue;
      const cur = grouped.get(item.product_id) || {
        product_id: item.product_id,
        product_name: item.product_name,
        stock_count: Number(item.product_stock || 0),
        pending_count: 0,
        notified_count: 0,
      };
      if (item.notified) cur.notified_count += 1;
      else cur.pending_count += 1;
      grouped.set(item.product_id, cur);
    }

    return NextResponse.json({
      success: true,
      waitlist: enriched,
      summaryByProduct: Array.from(grouped.values()).sort((a, b) => b.pending_count - a.pending_count),
    });
  } catch (err: unknown) {
    console.error("Waitlist GET error:", err);
    return NextResponse.json({ success: false, error: "Failed to load waitlist." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const body = await request.json().catch(() => ({}));
    const productId = body?.productId ? String(body.productId).trim() : null;
    const supabase = getAdminSupabaseClient();

    let prodQuery = supabase.from("products").select("*");
    if (productId) {
      prodQuery = prodQuery.eq("id", productId);
    } else {
      prodQuery = prodQuery.gt("stock_count", 0);
    }

    const { data: products, error } = await prodQuery;
    if (error || !products || products.length === 0) {
      return NextResponse.json({
        success: true,
        checked: 0,
        notifiedCount: 0,
        message: "No matching in-stock products found.",
      });
    }

    let checked = 0;
    let notifiedCount = 0;
    let emailSentCount = 0;
    let whatsappSentCount = 0;

    for (const prod of products) {
      const res = await dispatchBackInStockAlerts(supabase, prod);
      checked += res.checked;
      notifiedCount += res.notifiedCount;
      emailSentCount += res.emailSentCount;
      whatsappSentCount += res.whatsappSentCount;
    }

    await recordAdminAuditLog(supabase, {
      actorEmail: getAdminActorEmail(auth),
      action: "waitlist.dispatch",
      entityType: "waitlist",
      entityId: productId,
      summary: `Dispatched ${notifiedCount} restock alert(s) across ${checked} waitlist entries`,
      metadata: { productId, checked, notifiedCount, emailSentCount, whatsappSentCount },
    });

    return NextResponse.json({
      success: true,
      checked,
      notifiedCount,
      emailSentCount,
      whatsappSentCount,
      message:
        notifiedCount > 0
          ? `Sent ${notifiedCount} restock alert(s) (${emailSentCount} email, ${whatsappSentCount} WhatsApp).`
          : "No pending waitlist subscribers matched currently in-stock variants.",
    });
  } catch (err: unknown) {
    console.error("Waitlist dispatch POST error:", err);
    return NextResponse.json({ success: false, error: "Failed to dispatch waitlist alerts." }, { status: 500 });
  }
}
