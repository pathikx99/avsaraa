import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { validateCsrfOrigin } from "@/lib/csrf";
import { parseCartItemDisplay } from "@/lib/cartUtils";
import type { Product } from "@/types/product";

// Fallback in-memory store for server-side cart sync
const fallbackUserCarts = new Map<string, { items: unknown[]; updatedAt: string }>();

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
        .select("cart_items, cart_updated_at")
        .eq("id", user.id)
        .maybeSingle();

      if (!error && Array.isArray(profileData?.cart_items)) {
        const storedItems = profileData.cart_items as Array<{
          product?: Record<string, unknown>;
          quantity?: number;
          size?: string;
        }>;
        const prodIds = Array.from(
          new Set(
            storedItems
              .map((it) => (typeof it.product?.id === "string" ? it.product.id.trim() : ""))
              .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
          )
        );
        if (prodIds.length > 0) {
          const { data: liveProds } = await adminClient
            .from("products")
            .select("id, name, price, image_url, category, stock_count, available_sizes, color_variants, publish_status")
            .in("id", prodIds);
          const liveMap = new Map((liveProds || []).map((p) => [p.id, p]));
          const hydrated = storedItems
            .filter((it) => {
              const pid = typeof it.product?.id === "string" ? it.product.id.trim() : "";
              const live = liveMap.get(pid);
              return !live || !live.publish_status || live.publish_status === "published";
            })
            .map((it) => {
              const pid = typeof it.product?.id === "string" ? it.product.id.trim() : "";
              const live = liveMap.get(pid);
              if (!live) return it;

              // Resolve variant/size-specific price when applicable so base price doesn't clobber variant pricing
              let resolvedPrice = Number(live.price ?? it.product?.price ?? 0);
              const parsed = parseCartItemDisplay((it.product || {}) as unknown as Product);
              if (Array.isArray(live.color_variants) && parsed.color) {
                const variantMatch = live.color_variants.find(
                  (v: { name?: string }) =>
                    String(v.name || "").trim().toLowerCase() === parsed.color?.toLowerCase()
                );
                if (variantMatch && Array.isArray(variantMatch.sizes) && parsed.size) {
                  const sizeMatch = variantMatch.sizes.find(
                    (s: { size?: string; price?: number }) =>
                      String(s.size || "").trim().toLowerCase() === parsed.size?.toLowerCase()
                  );
                  if (sizeMatch && typeof sizeMatch.price === "number" && sizeMatch.price > 0) {
                    resolvedPrice = sizeMatch.price;
                  }
                }
              }

              return {
                ...it,
                product: {
                  ...it.product,
                  price: resolvedPrice,
                  stock_count: live.stock_count,
                  available_sizes: live.available_sizes,
                  color_variants: live.color_variants,
                },
              };
            });
          return NextResponse.json({
            success: true,
            items: hydrated,
            updatedAt: profileData.cart_updated_at || null,
          });
        }
        return NextResponse.json({
          success: true,
          items: storedItems,
          updatedAt: profileData.cart_updated_at || null,
        });
      }
    } catch {
      // Fallback
    }

    const fallback = fallbackUserCarts.get(user.id);
    return NextResponse.json({
      success: true,
      items: fallback?.items || [],
      updatedAt: fallback?.updatedAt || null,
    });
  } catch (err: unknown) {
    console.error("Customer cart GET error:", err);
    return NextResponse.json({ success: false, error: "Failed to load cart." }, { status: 500 });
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

    const body = await request.json().catch(() => null);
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
            ...(typeof prod.stock_count === "number" && Number.isFinite(prod.stock_count)
              ? { stock_count: Math.max(0, Math.floor(prod.stock_count)) }
              : {}),
            ...(typeof prod.selectedSize === "string" && prod.selectedSize.trim()
              ? { selectedSize: prod.selectedSize.trim().slice(0, 48) }
              : {}),
            ...(typeof prod.selectedColor === "string" && prod.selectedColor.trim()
              ? { selectedColor: prod.selectedColor.trim().slice(0, 48) }
              : {}),
            ...(prod.tailored_blouse === true ? { tailored_blouse: true } : {}),
            ...(Array.isArray(prod.available_sizes)
              ? { available_sizes: prod.available_sizes.slice(0, 20) }
              : {}),
          },
          quantity: Number(entry.quantity),
          ...(sizeVal ? { size: sizeVal } : {}),
        };
      });

    if (JSON.stringify(sanitizedItems).length > 65536) {
      return NextResponse.json({ success: false, error: "Cart payload exceeds maximum size." }, { status: 413 });
    }

    // Store in-memory
    const nowIso = new Date().toISOString();
    fallbackUserCarts.set(user.id, { items: sanitizedItems, updatedAt: nowIso });

    // Persist cart items directly on user profile in database
    const adminClient = getAdminSupabaseClient();
    try {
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
    console.error("Customer cart PUT error:", err);
    return NextResponse.json({ success: false, error: "Failed to synchronize cart." }, { status: 500 });
  }
}
