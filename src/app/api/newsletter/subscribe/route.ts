import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { validateCsrfOrigin } from "@/lib/csrf";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { getClientIp } from "@/lib/requestIp";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const rawEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const rawSource = typeof body?.source === "string" ? body.source.trim().slice(0, 80) : "Website Footer";

    if (!rawEmail || rawEmail.length > 254 || !EMAIL_RE.test(rawEmail)) {
      return NextResponse.json(
        { success: false, message: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    const ip = getClientIp(request.headers);
    const rateCheck = await checkDbRateLimit(`newsletter:${ip}`, 10, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, message: `Too many attempts. Please wait ${rateCheck.resetSeconds}s.` },
        { status: 429 }
      );
    }

    const adminClient = getAdminSupabaseClient();
    const { error } = await adminClient.from("subscriptions").insert([
      {
        subscription_type: "newsletter",
        email: rawEmail,
        status: "Subscribed",
        source: rawSource || "Website Footer",
      },
    ]);

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { success: true, alreadySubscribed: true, message: "You are already subscribed!" },
          { status: 200 }
        );
      }
      console.error("Newsletter subscribe DB error:", error);
      return NextResponse.json(
        { success: false, message: "Unable to subscribe right now. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { success: true, alreadySubscribed: false, message: "Thank you for subscribing! Welcome to Avsaraa." },
      { status: 201 }
    );
  } catch (err) {
    console.error("Newsletter subscribe error:", err);
    return NextResponse.json(
      { success: false, message: "Unable to subscribe right now. Please try again." },
      { status: 500 }
    );
  }
}
