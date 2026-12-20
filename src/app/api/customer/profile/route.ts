import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { normalizePhoneNumber } from "@/lib/phoneUtils";
import { validateCsrfOrigin } from "@/lib/csrf";
import {
  verifyContactProofToken,
  isContactProofTokenConsumed,
  consumeContactProofTokens,
} from "@/lib/contactVerification";
import type { BodyProfile } from "@/types/bodyProfile";

function sanitizeBodyProfiles(rawList: unknown): BodyProfile[] {
  if (!Array.isArray(rawList)) return [];
  const toOptNum = (v: unknown, min: number, max: number): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return Math.round(n * 10) / 10;
  };

  return rawList.slice(0, 10).map((item, idx) => {
    const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const rawGender = String(rec.gender || "female").toLowerCase();
    const gender: BodyProfile["gender"] =
      rawGender === "male" ? "male" : rawGender === "other" ? "other" : "female";
    const rawFit = String(rec.fit_preference || "regular").toLowerCase();
    const fit_preference: BodyProfile["fit_preference"] =
      rawFit === "snug" ? "snug" : rawFit === "relaxed" ? "relaxed" : "regular";

    return {
      id: String(rec.id || `bp-${Date.now()}-${idx}`).slice(0, 64),
      profile_name: String(rec.profile_name || (idx === 0 ? "My Profile" : `Family ${idx + 1}`))
        .trim()
        .slice(0, 60),
      gender,
      height_cm: toOptNum(rec.height_cm, 90, 240),
      weight_kg: toOptNum(rec.weight_kg, 25, 220),
      bust_chest_in: toOptNum(rec.bust_chest_in, 24, 65),
      waist_in: toOptNum(rec.waist_in, 20, 60),
      hip_in: toOptNum(rec.hip_in, 24, 70),
      shoulder_in: toOptNum(rec.shoulder_in, 10, 30),
      fit_preference,
      preferred_size: rec.preferred_size ? String(rec.preferred_size).trim().slice(0, 12) : undefined,
      is_default: Boolean(rec.is_default),
      updated_at: new Date().toISOString(),
    };
  });
}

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
    const { data: profile, error } = await adminClient
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (error) {
      console.error("Profile query error:", error);
      return NextResponse.json({ success: false, error: "Failed to retrieve profile." }, { status: 500 });
    }

    const bodyProfiles = Array.isArray(user.user_metadata?.body_profiles)
      ? sanitizeBodyProfiles(user.user_metadata.body_profiles)
      : [];

    return NextResponse.json({
      success: true,
      profile: profile || {
        id: user.id,
        email: user.email,
        full_name: user.user_metadata?.full_name || "",
      },
      body_profiles: bodyProfiles,
    });
  } catch (err: unknown) {
    console.error("Customer profile GET error:", err);
    return NextResponse.json({ success: false, error: "Failed to load profile." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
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
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON request body." }, { status: 400 });
    }
    const {
      full_name,
      phone_number,
      phone_token,
      email,
      email_token,
      preferred_currency,
      body_profiles,
    } = body as {
      full_name?: unknown;
      phone_number?: unknown;
      phone_token?: unknown;
      email?: unknown;
      email_token?: unknown;
      preferred_currency?: unknown;
      body_profiles?: unknown;
    };

    const adminClient = getAdminSupabaseClient();
    const hasProfileUpdates =
      full_name !== undefined ||
      phone_number !== undefined ||
      email !== undefined ||
      preferred_currency !== undefined;

    let updatedProfile: unknown = null;
    if (hasProfileUpdates) {
      const updates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      const { data: currentProfile } = await adminClient
        .from("profiles")
        .select("phone_number, phone_verified, email")
        .eq("id", user.id)
        .maybeSingle();

      if (full_name !== undefined) updates.full_name = String(full_name).trim().slice(0, 100);
      if (phone_number !== undefined) {
        let nextPhone: string | null = null;
        if (phone_number && String(phone_number).trim()) {
          const phoneValidation = normalizePhoneNumber(String(phone_number));
          if (!phoneValidation.isValid) {
            return NextResponse.json(
              { success: false, error: phoneValidation.error || "Invalid mobile number format." },
              { status: 400 }
            );
          }
          nextPhone = phoneValidation.normalized;
        }
        updates.phone_number = nextPhone;
        if (nextPhone && typeof phone_token === "string" && phone_token.trim()) {
          const cleanPhoneToken = phone_token.trim();
          const consumed = await isContactProofTokenConsumed(cleanPhoneToken);
          if (consumed) {
            return NextResponse.json(
              { success: false, error: "This WhatsApp verification code has already been used. Please request a new code." },
              { status: 400 }
            );
          }
          const phoneCheckA = verifyContactProofToken(cleanPhoneToken, nextPhone, "phone");
          const phoneCheckB = phoneCheckA.valid
            ? phoneCheckA
            : verifyContactProofToken(cleanPhoneToken, nextPhone, "order_phone");
          if (!phoneCheckB.valid) {
            return NextResponse.json(
              { success: false, error: phoneCheckB.error || "Invalid or expired WhatsApp verification token." },
              { status: 400 }
            );
          }

          // Check whether another account already holds this phone (only verified owners block takeover)
          const { data: conflicting } = await adminClient
            .from("profiles")
            .select("id, phone_verified")
            .eq("phone_number", nextPhone)
            .neq("id", user.id)
            .limit(1);

          const conflictRow = conflicting?.[0];
          if (conflictRow && conflictRow.phone_verified) {
            return NextResponse.json(
              { success: false, error: "This mobile number is already verified on another account." },
              { status: 409 }
            );
          }
          if (conflictRow && !conflictRow.phone_verified) {
            await adminClient
              .from("profiles")
              .update({ phone_number: null, phone_verified: false, phone_verified_at: null, updated_at: new Date().toISOString() })
              .eq("id", conflictRow.id)
              .eq("phone_verified", false);
          }

          const consumedPhoneRes = await consumeContactProofTokens({ phone_token: cleanPhoneToken });
          if (!consumedPhoneRes.success && consumedPhoneRes.duplicate) {
            return NextResponse.json(
              { success: false, error: "This WhatsApp verification code has already been used. Please request a new code." },
              { status: 400 }
            );
          }
          updates.phone_verified = true;
          updates.phone_verified_at = new Date().toISOString();

          try {
            await adminClient.auth.admin.updateUserById(user.id, {
              phone: nextPhone,
              phone_confirm: true,
            });
          } catch {
            // Best-effort sync to auth.users
          }
        } else if (nextPhone !== (currentProfile?.phone_number ?? null)) {
          updates.phone_verified = false;
          updates.phone_verified_at = null;
        }
      }

      let resolvedEmailForUpsert = currentProfile?.email || user.email || "";
      if (email !== undefined && email !== null && String(email).trim() !== "") {
        const nextEmail = String(email).trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail) || nextEmail.endsWith("@phone.avsaraa.in")) {
          return NextResponse.json(
            { success: false, error: "Please enter a valid personal email address." },
            { status: 400 }
          );
        }

        const currentRealEmail = (currentProfile?.email || user.email || "").trim().toLowerCase();
        if (nextEmail !== currentRealEmail) {
          const cleanEmailToken = typeof email_token === "string" ? email_token.trim() : "";
          if (!cleanEmailToken) {
            return NextResponse.json(
              { success: false, error: "Please verify your new email address with the 6-digit OTP first." },
              { status: 400 }
            );
          }
          const consumed = await isContactProofTokenConsumed(cleanEmailToken);
          if (consumed) {
            return NextResponse.json(
              { success: false, error: "This email verification code has already been used. Please request a new code." },
              { status: 400 }
            );
          }
          const emailCheckA = verifyContactProofToken(cleanEmailToken, nextEmail, "email");
          const emailCheckB = emailCheckA.valid
            ? emailCheckA
            : verifyContactProofToken(cleanEmailToken, nextEmail, "order_email");
          if (!emailCheckB.valid) {
            return NextResponse.json(
              { success: false, error: emailCheckB.error || "Invalid or expired email verification token." },
              { status: 400 }
            );
          }

          const { data: emailConflict } = await adminClient
            .from("profiles")
            .select("id")
            .eq("email", nextEmail)
            .neq("id", user.id)
            .limit(1);
          if (emailConflict && emailConflict.length > 0) {
            return NextResponse.json(
              { success: false, error: "This email address is already linked to another Avsaraa account." },
              { status: 409 }
            );
          }

          const { error: authEmailErr } = await adminClient.auth.admin.updateUserById(user.id, {
            email: nextEmail,
            email_confirm: true,
          });
          if (authEmailErr) {
            return NextResponse.json(
              {
                success: false,
                error: "This email address is already associated with another account.",
              },
              { status: 409 }
            );
          }

          const consumedEmailRes = await consumeContactProofTokens({ email_token: cleanEmailToken });
          if (!consumedEmailRes.success && consumedEmailRes.duplicate) {
            return NextResponse.json(
              { success: false, error: "This email verification code has already been used. Please request a new code." },
              { status: 400 }
            );
          }
          updates.email = nextEmail;
          resolvedEmailForUpsert = nextEmail;
        }
      }

      if (preferred_currency !== undefined) {
        const ALLOWED_CURRENCIES = new Set(["INR", "USD", "GBP", "EUR", "AED"]);
        const cleanCurrency = String(preferred_currency).trim().toUpperCase();
        if (!ALLOWED_CURRENCIES.has(cleanCurrency)) {
          return NextResponse.json(
            { success: false, error: "Unsupported preferred currency." },
            { status: 400 }
          );
        }
        updates.preferred_currency = cleanCurrency;
      }

      const { data: updated, error } = await adminClient
        .from("profiles")
        .upsert({
          id: user.id,
          email: resolvedEmailForUpsert,
          ...updates,
        })
        .select()
        .single();

      if (error) {
        console.error("Profile update error:", error);
        if (error.code === "23505") {
          return NextResponse.json(
            { success: false, error: "This mobile number is already linked to another account." },
            { status: 409 }
          );
        }
        return NextResponse.json({ success: false, error: "Failed to update profile details." }, { status: 500 });
      }
      updatedProfile = updated;
    }

    let updatedBodyProfiles: BodyProfile[] | undefined;

    if (body_profiles !== undefined) {
      updatedBodyProfiles = sanitizeBodyProfiles(body_profiles);
      if (updatedBodyProfiles.length > 0 && !updatedBodyProfiles.some((p) => p.is_default)) {
        updatedBodyProfiles[0].is_default = true;
      }

      const { error: metaErr } = await adminClient.auth.admin.updateUserById(user.id, {
        user_metadata: {
          ...(user.user_metadata || {}),
          body_profiles: updatedBodyProfiles,
        },
      });
      if (metaErr) {
        console.error("Body profiles save error:", metaErr);
        return NextResponse.json({ success: false, error: "Failed to save body profiles." }, { status: 500 });
      }
    }

    return NextResponse.json({
      success: true,
      ...(updatedProfile ? { profile: updatedProfile } : {}),
      ...(updatedBodyProfiles !== undefined ? { body_profiles: updatedBodyProfiles } : {}),
    });
  } catch (err: unknown) {
    console.error("Customer profile PUT error:", err);
    return NextResponse.json({ success: false, error: "Failed to update profile." }, { status: 500 });
  }
}
