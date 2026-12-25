import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { getSupabaseUrl, getSupabasePublishableKey } from "@/lib/env";
import { sanitizeRedirectPath } from "@/lib/authRedirect";

function buildLoginErrorUrl(origin: string, message: string, next: string): URL {
  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("error", message.slice(0, 180));
  if (next && next !== "/account") {
    loginUrl.searchParams.set("redirectTo", next);
  }
  return loginUrl;
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const oauthError = requestUrl.searchParams.get("error")?.trim();
  const oauthErrorDesc = requestUrl.searchParams.get("error_description")?.trim();
  const next = sanitizeRedirectPath(requestUrl.searchParams.get("next"), "/account");

  if (oauthError) {
    const cleanMessage =
      oauthError === "access_denied"
        ? "Google sign-in was cancelled. You can try again anytime."
        : (oauthErrorDesc || oauthError).replace(/[\r\n\t]+/g, " ").trim().slice(0, 180) ||
          "Authentication could not be completed. Please try again.";
    return NextResponse.redirect(buildLoginErrorUrl(requestUrl.origin, cleanMessage, next));
  }

  if (code) {
    const cookieStore = await cookies();
    const supabaseUrl = getSupabaseUrl();
    const publishableKey = getSupabasePublishableKey();

    const supabase = createServerClient(supabaseUrl, publishableKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Can be ignored if called from middleware
          }
        },
      },
    });

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error && data.user) {
      // If user came via Google OAuth, ensure profile exists (race-safe insert)
      try {
        const user = data.user;
        const adminClient = getAdminSupabaseClient();
        const { data: existingProfile } = await adminClient
          .from("profiles")
          .select("id")
          .eq("id", user.id)
          .maybeSingle();

        if (!existingProfile) {
          const fullName =
            user.user_metadata?.full_name ||
            user.user_metadata?.name ||
            user.email?.split("@")[0] ||
            "Avsaraa Member";

          const avatarUrl =
            user.user_metadata?.avatar_url ||
            user.user_metadata?.picture ||
            null;

          await adminClient.from("profiles").upsert(
            {
              id: user.id,
              full_name: fullName,
              email: user.email?.toLowerCase().trim() || null,
              avatar_url: avatarUrl,
              status: "Active",
              membership_tier: "Standard",
              reward_points: 100,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "id", ignoreDuplicates: true }
          );
        }
      } catch (profileErr) {
        console.warn("Auth callback profile check note:", profileErr);
      }

      return NextResponse.redirect(new URL(next, requestUrl.origin));
    }

    if (error) {
      console.error("Auth callback code exchange error:", error.message);
      return NextResponse.redirect(buildLoginErrorUrl(requestUrl.origin, error.message, next));
    }
  }

  // Fallback if no code present or token was invalid
  return NextResponse.redirect(
    buildLoginErrorUrl(requestUrl.origin, "Invalid or expired authentication link", next)
  );
}
