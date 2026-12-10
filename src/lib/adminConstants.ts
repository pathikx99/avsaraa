/**
 * Administrator Constants & Security Configuration
 * Centralizes all admin credential environment configuration for Avsaraa.
 */

export const ADMIN_EMAIL: string = (
  (typeof process !== "undefined" && process.env?.ADMIN_EMAIL) ||
  ""
)
  .toLowerCase()
  .trim();

export const ADMIN_DEFAULT_PASSWORD: string | undefined =
  typeof process !== "undefined" && process.env?.ADMIN_PASSWORD
    ? process.env.ADMIN_PASSWORD
    : undefined;

export interface AdminUserLike {
  email?: string | null;
  email_confirmed_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
  user_metadata?: Record<string, unknown> | null;
}

/**
 * Validates whether an email string matches the configured Super Admin email.
 * This is primarily intended for server-side verification.
 */
export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.toLowerCase().trim();
  const configuredPrimary = ((typeof process !== "undefined" && process.env?.ADMIN_EMAIL) || ADMIN_EMAIL)
    .toLowerCase()
    .trim();
  if (configuredPrimary && normalized === configuredPrimary) {
    return true;
  }
  const extraAllowed = (typeof process !== "undefined" && process.env?.ADMIN_ALLOWED_EMAILS) || "";
  if (extraAllowed) {
    const allowedSet = extraAllowed
      .split(",")
      .map((item) => item.toLowerCase().trim())
      .filter(Boolean);
    if (allowedSet.includes(normalized)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates whether a Supabase user entity possesses Super Admin authority.
 * Checks against Supabase auth roles (app_metadata only) which are tamper-proof.
 * Falls back to verified server-side email verification with confirmed email check.
 */
export function isSuperAdminUser(user?: AdminUserLike | null): boolean {
  if (!user) return false;

  const appRole = user.app_metadata?.role;
  if (
    typeof appRole === "string" &&
    (appRole.toLowerCase() === "super_admin" || appRole.toLowerCase() === "admin")
  ) {
    return true;
  }

  // Reject unconfirmed accounts (null, "", or undefined) unless Google OAuth verified
  const isGoogleOAuth = user.app_metadata?.provider === "google";
  if (!user.email_confirmed_at && !isGoogleOAuth) {
    return false;
  }

  if (typeof window === "undefined" && isSuperAdminEmail(user.email)) {
    return true;
  }

  return false;
}
