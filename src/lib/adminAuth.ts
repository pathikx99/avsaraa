import { headers } from "next/headers";
import crypto from "crypto";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import type { User } from "@supabase/supabase-js";
import { AdminUser } from "@/types/admin";
import { ADMIN_EMAIL, ADMIN_DEFAULT_PASSWORD, isSuperAdminUser } from "@/lib/adminConstants";
import { verifyAdminSession, verifyAdminToken, AdminJwtPayload } from "@/lib/jwtAdmin";

export interface AdminAuthResult {
  authorized: boolean;
  status: number;
  error?: string;
  user?: User;
  adminProfile?: AdminUser;
  adminJwt?: AdminJwtPayload;
}

/**
 * Resolves the best available actor email from an authenticated admin result
 * (supporting Supabase user sessions, standalone admin JWT cookies, and admin profiles).
 */
export function getAdminActorEmail(auth: AdminAuthResult): string {
  return auth.user?.email || auth.adminJwt?.email || auth.adminProfile?.email || "super-admin";
}

function safeTimingCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) {
    // Length mismatch: still run a constant-time operation to avoid leaking
    // length information via timing side channels.
    crypto.timingSafeEqual(Buffer.alloc(32, 0), Buffer.alloc(32, 0));
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Returns server-side admin credentials configured from environment variables.
 */
export function getAdminServerCredentials() {
  const isLiveProduction =
    process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  const password = process.env.ADMIN_PASSWORD;
  if (
    isLiveProduction &&
    (!password || password === ADMIN_DEFAULT_PASSWORD)
  ) {
    console.error(
      "Critical Security Warning: Insecure default ADMIN_PASSWORD detected in live production deployment."
    );
  }

  return {
    email: (process.env.ADMIN_EMAIL || ADMIN_EMAIL).toLowerCase().trim(),
    password: password || ADMIN_DEFAULT_PASSWORD,
  };
}

/**
 * Validates incoming administrative requests by verifying:
 * 1. Primary: Standalone HttpOnly JWT cookie (`admin-auth`) verified with `jose` with `role === "admin"`.
 * 2. Secondary: Direct Secret / API Key (`x-admin-key`).
 * 3. Fallback: Authenticated Supabase session asserting Super Admin privileges.
 */
export async function authenticateAdminRequest(): Promise<AdminAuthResult> {
  try {
    const headerList = await headers();
    const adminKeyHeader = headerList.get("x-admin-key");
    const authHeader = headerList.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : undefined;

    // 1. Direct Secret / API Key bypass (dedicated ADMIN_API_KEY only — do not reuse DB service key over HTTP)
    const dedicatedApiKey = process.env.ADMIN_API_KEY?.trim();
    if (
      adminKeyHeader &&
      dedicatedApiKey &&
      !dedicatedApiKey.includes("•") &&
      dedicatedApiKey.length > 20 &&
      safeTimingCompare(adminKeyHeader, dedicatedApiKey)
    ) {
      return { authorized: true, status: 200 };
    }

    // 2. Primary: Cryptographic JWT session check ('admin-auth' cookie or Bearer admin JWT via jose)
    const jwtResult = await verifyAdminSession();
    if (jwtResult.authorized && jwtResult.admin && jwtResult.admin.role === "admin") {
      return {
        authorized: true,
        status: 200,
        adminJwt: jwtResult.admin,
      };
    }

    if (bearerToken) {
      const bearerJwtResult = await verifyAdminToken(bearerToken);
      if (bearerJwtResult.valid && bearerJwtResult.payload && bearerJwtResult.payload.role === "admin") {
        return {
          authorized: true,
          status: 200,
          adminJwt: bearerJwtResult.payload,
        };
      }
    }

    // 3. Fallback: Supabase Auth session (@supabase/ssr cookies or verified Bearer token)
    let user: User | null = null;
    try {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.getUser();
      if (!error && data?.user) {
        user = data.user;
      } else if (bearerToken) {
        const { data: tokenData, error: tokenError } = await supabase.auth.getUser(bearerToken);
        if (!tokenError && tokenData?.user) {
          user = tokenData.user;
        }
      }
    } catch {
      if (bearerToken) {
        try {
          const { data: tokenData, error: tokenError } = await getAdminSupabaseClient().auth.getUser(bearerToken);
          if (!tokenError && tokenData?.user) {
            user = tokenData.user;
          }
        } catch {
          // Token verification fallback
        }
      }
    }

    if (user) {
      const isGoogleOAuth = user.app_metadata?.provider === "google";
      const appRole = typeof user.app_metadata?.role === "string" ? user.app_metadata.role.toLowerCase() : "";
      const hasAdminAppRole = appRole === "super_admin" || appRole === "admin";
      const hasConfirmedEmail = Boolean(user.email_confirmed_at) || isGoogleOAuth || hasAdminAppRole;

      if (!hasConfirmedEmail) {
        return {
          authorized: false,
          status: 401,
          error: "Unauthorized: Verified email confirmation is required for administrative access.",
        };
      }

      const userEmail = user.email?.toLowerCase().trim() || "";
      const adminClient = getAdminSupabaseClient();

      // Check admin_users table first without status filter so suspended/inactive admins cannot fall back to isSuperAdminUser
      let adminRecord: AdminUser | null = null;
      const { data: byUserId } = await adminClient
        .from("admin_users")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

      if (byUserId) {
        adminRecord = byUserId as AdminUser;
      } else if (userEmail) {
        const { data: byEmail } = await adminClient
          .from("admin_users")
          .select("*")
          .eq("email", userEmail)
          .maybeSingle();
        if (byEmail) {
          adminRecord = byEmail as AdminUser;
        }
      }

      if (adminRecord) {
        if (adminRecord.status !== "Active" || adminRecord.role !== "Super Admin") {
          return {
            authorized: false,
            status: 403,
            error: "Forbidden: Administrator account is inactive or suspended.",
          };
        }
        return {
          authorized: true,
          status: 200,
          user,
          adminProfile: adminRecord,
        };
      }

      if (isSuperAdminUser(user)) {
        return {
          authorized: true,
          status: 200,
          user,
        };
      }
    }

    return {
      authorized: false,
      status: 401,
      error: "Unauthorized: Standalone Admin session or Super Admin credentials required.",
    };
  } catch (err: unknown) {
    console.error("Administrative authentication error:", err);
    return {
      authorized: false,
      status: 500,
      error: "Authentication verification service error.",
    };
  }
}
