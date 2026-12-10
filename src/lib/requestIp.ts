/**
 * Extracts the client IP address from trusted proxy headers.
 * Prefers platform-verified single-IP headers before falling back to X-Forwarded-For.
 */
export function getClientIp(headerList: { get(name: string): string | null }): string {
  const vercelIp = headerList.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp;

  const cfIp = headerList.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = headerList.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwardedFor = headerList.get("x-forwarded-for");
  if (forwardedFor) {
    const parts = forwardedFor
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }

  return "unknown-ip";
}
