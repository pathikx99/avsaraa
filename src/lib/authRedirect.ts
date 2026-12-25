const AUTH_ROUTE_PREFIXES = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/auth/callback",
];

/**
 * Returns true if the pathname belongs to an authentication flow page
 * where redirecting back after login would create a loop or poor UX.
 */
export function isAuthRoutePath(rawPath: string | null | undefined): boolean {
  if (!rawPath) return false;
  const pathOnly = rawPath.split("?")[0].split("#")[0].trim().toLowerCase();
  return AUTH_ROUTE_PREFIXES.some(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`)
  );
}

/**
 * Validates that a redirect target is a safe internal relative path
 * (preventing open redirects and auth-page redirect loops).
 */
export function sanitizeRedirectPath(
  raw: string | null | undefined,
  fallback = "/account"
): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("://") ||
    /[\r\n\t\\]/.test(trimmed) ||
    isAuthRoutePath(trimmed)
  ) {
    return fallback;
  }
  return trimmed;
}

/**
 * Extracts a safe relative path from a same-origin referrer URL string.
 */
export function extractSafeReferrerPath(
  referrer: string | null | undefined,
  currentOrigin: string | null | undefined
): string | null {
  if (!referrer || !currentOrigin) return null;
  try {
    const refUrl = new URL(referrer);
    if (refUrl.origin !== currentOrigin) return null;
    const candidate = `${refUrl.pathname}${refUrl.search}`;
    if (!candidate.startsWith("/") || isAuthRoutePath(candidate)) return null;
    return sanitizeRedirectPath(candidate, "");
  } catch {
    return null;
  }
}

/**
 * Resolves the post-login/register destination:
 * 1. Explicit `redirectTo` or `redirect` query param
 * 2. Safe same-origin referrer (if not an auth route)
 * 3. Fallback (defaults to `/account`)
 */
export function resolvePostAuthRedirect(
  explicitParam: string | null | undefined,
  referrer?: string | null,
  currentOrigin?: string | null,
  fallback = "/account"
): string {
  const explicitSafe = sanitizeRedirectPath(explicitParam, "");
  if (explicitSafe) return explicitSafe;

  const refSafe = extractSafeReferrerPath(referrer, currentOrigin);
  if (refSafe) return refSafe;

  return fallback;
}

/**
 * Builds a `/login` or `/register` link that preserves the current page
 * via `?redirectTo=...` so users return to the same page after signing in.
 */
export function buildAuthHref(
  basePath: "/login" | "/register",
  currentPathWithSearch: string | null | undefined
): string {
  const target = sanitizeRedirectPath(currentPathWithSearch, "");
  if (!target) return basePath;
  return `${basePath}?redirectTo=${encodeURIComponent(target)}`;
}
