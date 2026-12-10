/**
 * CSRF Protection Utility
 * Validates Origin/Referer headers on state-changing API requests to prevent
 * Cross-Site Request Forgery attacks.
 *
 * In production, requests originating from the same domain must include a
 * matching Origin header. Cross-origin requests are rejected unless an
 * explicit allowlist is configured.
 */

export interface CsrfCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Determines whether a request's origin is trustworthy.
 * Same-origin requests (Origin matches host) are allowed.
 * Cross-origin requests are denied unless explicitly allowlisted.
 */
export function validateCsrfOrigin(
  request: Request,
  options?: { allowedOrigins?: string[] }
): CsrfCheckResult {
  const allowedOrigins = options?.allowedOrigins || [];

  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");
  const hostHeader = request.headers.get("host");
  const forwardedHostHeader = request.headers.get("x-forwarded-host");
  const secFetchSite = request.headers.get("sec-fetch-site");
  const isProduction = process.env.NODE_ENV === "production";

  // Explicitly block browser-declared cross-site requests unless allowlisted
  if (secFetchSite === "cross-site") {
    if (originHeader && allowedOrigins.includes(originHeader)) {
      return { allowed: true, reason: "Allowlisted cross-site origin" };
    }
    return { allowed: false, reason: "Cross-site request blocked by Sec-Fetch-Site policy" };
  }

  // Require Origin or Referer in production unless authenticated via non-cookie API key
  if (!originHeader && !refererHeader) {
    const hasApiKey = Boolean(request.headers.get("x-admin-key") || request.headers.get("authorization"));
    if (isProduction && !hasApiKey) {
      return { allowed: false, reason: "Missing Origin/Referer header in production" };
    }
    return { allowed: true, reason: "No Origin/Referer header (non-production or API key client)" };
  }

  const origin = originHeader || refererHeader;

  // Build trusted expected origins from Host, configured NEXT_PUBLIC_SITE_URL, and optional forwarded host
  const trustedOrigins = new Set<string>(allowedOrigins);
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    try {
      trustedOrigins.add(new URL(configuredSiteUrl).origin);
    } catch {
      // ignore invalid env
    }
  }

  const rawHost = hostHeader || (!isProduction ? forwardedHostHeader : null) || forwardedHostHeader;
  if (rawHost && origin) {
    try {
      const originUrl = new URL(origin);
      const cleanHost = rawHost.split(",")[0].trim();
      const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
      let urlProtocol = "https";
      try {
        urlProtocol = new URL(request.url).protocol.replace(":", "") || "https";
      } catch {
        urlProtocol = "https";
      }
      const requestProtocol = forwardedProto || urlProtocol;
      const expectedOrigin = `${requestProtocol}://${cleanHost}`;

      if (originUrl.origin === expectedOrigin || trustedOrigins.has(originUrl.origin)) {
        return { allowed: true, reason: "Same-origin or allowlisted request" };
      }

      return {
        allowed: false,
        reason: `Cross-origin request blocked: ${originUrl.origin} !== ${expectedOrigin}`,
      };
    } catch {
      return { allowed: false, reason: "Invalid Origin header format" };
    }
  }

  if (isProduction) {
    return { allowed: false, reason: "Unable to verify request origin in production" };
  }
  return { allowed: true, reason: "Unable to determine origin (non-production fallback)" };
}

export { validateCsrfOrigin as csrfProtect };
