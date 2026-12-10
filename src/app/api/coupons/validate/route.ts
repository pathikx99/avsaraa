import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { validateCouponEngine } from "@/lib/couponManager";
import { validateCsrfOrigin } from "@/lib/csrf";
import { getClientIp } from "@/lib/requestIp";

export async function POST(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { valid: false, message: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const headerList = await headers();
    const ip = getClientIp(headerList);

    // 1. Rate Limiting Protection (15 attempts per minute) - distributed
    const rateCheck = await checkDbRateLimit(`coupon:${ip}`, 15, 60);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          valid: false,
          message: `Too many coupon validation attempts. Please retry in ${rateCheck.resetSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { valid: false, message: "Invalid JSON request body." },
        { status: 400 }
      );
    }
    const rawCode = (body.code || "").trim().toUpperCase();
    const orderSubtotal = Number(body.subtotal) || 0;

    if (!rawCode) {
      return NextResponse.json(
        { valid: false, message: "Please provide a promotion coupon code." },
        { status: 400 }
      );
    }

    // Check currently authenticated user for per-user limits
    let currentUserId: string | null = null;
    try {
      const serverClient = await createSupabaseServerClient();
      const { data: authData } = await serverClient.auth.getUser();
      currentUserId = authData?.user?.id || null;
    } catch {
      // Unauthenticated
    }

    const contactInput =
      typeof body.contact === "string"
        ? body.contact
        : typeof body.email === "string"
        ? body.email
        : typeof body.phone === "string"
        ? body.phone
        : null;

    // 2. Validate using the unified Promo Code Engine
    const result = await validateCouponEngine({
      code: rawCode,
      subtotal: orderSubtotal,
      userId: currentUserId,
      contact: contactInput,
    });

    if (!result.valid) {
      return NextResponse.json(
        {
          valid: false,
          message: result.message,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      valid: true,
      message: `Coupon "${result.coupon?.code}" applied successfully!`,
      coupon: result.coupon,
    });
  } catch (err: unknown) {
    console.error("Coupon validation error:", err);
    return NextResponse.json({ valid: false, message: "Unable to validate promotion code right now." }, { status: 500 });
  }
}
