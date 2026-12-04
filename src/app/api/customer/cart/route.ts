import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { validateCsrfOrigin } from "@/lib/csrf";

// Fallback in-memory store for server-side cart sync
const fallbackUserCarts = new Map<string, unknown[]>();

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const adminClient = getAdminSupabaseClient();
    try {
      const { data: profileData, error } = await adminClient
        .from("profiles")
        .select("cart_items")
        .eq("id", user.id)
        .maybeSingle();

      if (!error && profileData?.cart_items) {
        return NextResponse.json({ success: true, items: profileData.cart_items });
      }
    } catch {
      // Fallback
    }

    const items = fallbackUserCarts.get(user.id) || [];
    return NextResponse.json({ success: true, items });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    // CSRF protection for cart synchronization
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    if (!body || !Array.isArray(body.items)) {
      return NextResponse.json({ success: false, error: "Invalid cart payload: items array is required." }, { status: 400 });
    }

    const sanitizedItems = body.items
      .slice(0, 50)
      .filter((entry: unknown): entry is Record<string, unknown> => {
        if (!entry || typeof entry !== "object") return false;
        const item = entry as Record<string, unknown>;
        const prod = item.product as Record<string, unknown> | undefined;
        if (!prod || typeof prod !== "object" || typeof prod.id !== "string" || !prod.id.trim()) return false;
        if (typeof prod.name !== "string" || !prod.name.trim()) return false;
        const price = Number(prod.price);
        if (!Number.isFinite(price) || price < 0) return false;
        const qty = Number(item.quantity);
        if (!Number.isInteger(qty) || qty < 1 || qty > 50) return false;
        return true;
      })
      .map((entry: Record<string, unknown>) => {
        const prod = entry.product as Record<string, unknown>;
        const sizeVal = typeof entry.size === "string" ? entry.size.trim().slice(0, 32) : "";
        return {
          product: {
            id: String(prod.id).trim().slice(0, 64),
            name: String(prod.name).trim().slice(0, 200),
            price: Number(prod.price),
            image_url: typeof prod.image_url === "string" ? prod.image_url.trim().slice(0, 500) : "",
            category: typeof prod.category === "string" ? prod.category.trim().slice(0, 80) : undefined,
          },
          quantity: Number(entry.quantity),
          ...(sizeVal ? { size: sizeVal } : {}),
        };
      });

    if (JSON.stringify(sanitizedItems).length > 65536) {
      return NextResponse.json({ success: false, error: "Cart payload exceeds maximum size." }, { status: 413 });
    }

    // Store in-memory
    fallbackUserCarts.set(user.id, sanitizedItems);

    // Persist cart items directly on user profile in database
    const adminClient = getAdminSupabaseClient();
    try {
      const nowIso = new Date().toISOString();
      await adminClient
        .from("profiles")
        .update({
          cart_items: sanitizedItems,
          cart_updated_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", user.id);
    } catch {
      // Profile cart column will be populated once migration is applied
    }

    return NextResponse.json({
      success: true,
      message: "Cart synchronized successfully",
      count: sanitizedItems.length,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
