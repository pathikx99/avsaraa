import { NextResponse } from "next/server";
import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { recordAdminAuditLog } from "@/lib/auditLogger";

export async function GET() {
  try {
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabase = getAdminSupabaseClient();
    const { data, error } = await supabase
      .from("gift_cards")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({
        success: true,
        giftCards: [],
        notice: "Run supabase/schema.sql to enable persistent gift cards.",
      });
    }

    return NextResponse.json({ success: true, giftCards: data || [] });
  } catch (err: unknown) {
    console.error("Admin gift-cards GET error:", err);
    return NextResponse.json({ success: false, error: "Failed to load gift cards." }, { status: 500 });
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

    const body = await request.json().catch(() => null);
    const amount = Number(body?.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 500000) {
      return NextResponse.json({ success: false, error: "Gift card amount must be between ₹1 and ₹5,00,000." }, { status: 400 });
    }

    const rawCode = typeof body?.code === "string" && body.code.trim()
      ? body.code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "")
      : `AVS-GIFT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const supabase = getAdminSupabaseClient();
    const { data, error } = await supabase
      .from("gift_cards")
      .insert({
        code: rawCode,
        initial_balance: amount,
        balance: amount,
        recipient_email: typeof body?.recipient_email === "string" && body.recipient_email.trim() ? body.recipient_email.trim() : null,
        recipient_name: typeof body?.recipient_name === "string" && body.recipient_name.trim() ? body.recipient_name.trim() : null,
        is_active: true,
        expires_at: typeof body?.expires_at === "string" && body.expires_at ? body.expires_at : null,
        notes: typeof body?.notes === "string" ? body.notes.trim().slice(0, 300) : null,
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json(
        { success: false, error: error.code === "23505" ? `Gift card code "${rawCode}" already exists.` : error.message },
        { status: error.code === "23505" ? 409 : 500 }
      );
    }

    await recordAdminAuditLog(supabase, {
      actorEmail: getAdminActorEmail(auth),
      action: "gift_card.create",
      entityType: "gift_card",
      entityId: data?.id || null,
      summary: `Issued gift card ${rawCode} for ₹${amount}`,
      metadata: { code: rawCode, amount },
    });

    return NextResponse.json({ success: true, giftCard: data, message: `Gift card ${rawCode} created.` });
  } catch (err: unknown) {
    console.error("Admin gift-cards POST error:", err);
    return NextResponse.json({ success: false, error: "Failed to create gift card." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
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

    const body = await request.json().catch(() => null);
    const id = body?.id ? String(body.id).trim() : "";
    if (!id) {
      return NextResponse.json({ success: false, error: "Gift card ID is required." }, { status: 400 });
    }

    const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body?.is_active === "boolean") updatePayload.is_active = body.is_active;
    if (body?.balance !== undefined) {
      const bal = Number(body.balance);
      if (!Number.isFinite(bal) || bal < 0 || bal > 500000) {
        return NextResponse.json(
          { success: false, error: "Gift card balance must be a number between ₹0 and ₹5,00,000." },
          { status: 400 }
        );
      }
      updatePayload.balance = bal;
    }

    const supabase = getAdminSupabaseClient();
    const { data, error } = await supabase
      .from("gift_cards")
      .update(updatePayload)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ success: false, error: "Failed to update gift card." }, { status: 500 });
    }

    await recordAdminAuditLog(supabase, {
      actorEmail: getAdminActorEmail(auth),
      action: "gift_card.update",
      entityType: "gift_card",
      entityId: id,
      summary: `Updated gift card ${data?.code || id}`,
      metadata: updatePayload,
    });

    return NextResponse.json({ success: true, giftCard: data });
  } catch (err: unknown) {
    console.error("Admin gift-cards PATCH error:", err);
    return NextResponse.json({ success: false, error: "Failed to update gift card." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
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

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Gift card ID required." }, { status: 400 });
    }

    const supabase = getAdminSupabaseClient();
    const { error } = await supabase.from("gift_cards").delete().eq("id", id);
    if (error) {
      return NextResponse.json({ success: false, error: "Failed to delete gift card." }, { status: 500 });
    }

    await recordAdminAuditLog(supabase, {
      actorEmail: getAdminActorEmail(auth),
      action: "gift_card.delete",
      entityType: "gift_card",
      entityId: id,
      summary: `Deleted gift card ${id}`,
    });

    return NextResponse.json({ success: true, message: "Gift card deleted." });
  } catch (err: unknown) {
    console.error("Admin gift-cards DELETE error:", err);
    return NextResponse.json({ success: false, error: "Failed to delete gift card." }, { status: 500 });
  }
}
