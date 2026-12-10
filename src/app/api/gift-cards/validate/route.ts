import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { getClientIp } from "@/lib/requestIp";
import { validateGiftCardCode } from "@/lib/rewardsAndGiftCards";

export async function POST(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { valid: false, message: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const ip = getClientIp(await headers());
    const rateCheck = await checkDbRateLimit(`giftcard-validate:${ip}`, 15, 60);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { valid: false, message: `Too many gift card checks. Retry in ${rateCheck.resetSeconds}s.` },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    const payableTotal = Math.max(0, Number(body?.payableTotal || 0));

    if (!code) {
      return NextResponse.json({ valid: false, message: "Please enter a gift card or store credit code." }, { status: 400 });
    }

    const adminClient = getAdminSupabaseClient();
    const res = await validateGiftCardCode(adminClient, code, payableTotal);
    if (!res.valid) {
      return NextResponse.json(
        { valid: false, message: res.message || "Invalid gift card code." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      valid: true,
      code: res.code,
      availableBalance: res.availableBalance,
      appliedAmount: res.appliedAmount,
    });
  } catch (err: unknown) {
    console.error("Gift card validate error:", err);
    return NextResponse.json({ valid: false, message: "Unable to verify gift card right now." }, { status: 500 });
  }
}
