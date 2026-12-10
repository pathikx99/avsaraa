import crypto from "crypto";
import { NextResponse } from "next/server";

export const GUEST_ORDER_COOKIE_NAME = "avsaraa_guest_orders";
const MAX_GUEST_ORDER_IDS = 15;
const GUEST_ACCESS_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function getGuestAccessSecret(): string | null {
  const secret =
    process.env.OTP_PROOF_SECRET?.trim() ||
    process.env.ADMIN_JWT_SECRET?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    null;
  if (secret) return secret;
  if (process.env.NODE_ENV !== "production") {
    return "avsaraa-dev-guest-order-secret";
  }
  return null;
}

interface GuestOrderAccessPayload {
  ids: string[];
  exp: number;
}

/**
 * Signs an HttpOnly payload of guest order IDs created in the current browser session.
 */
export function signGuestOrderAccessToken(orderIds: string[]): string | null {
  const secret = getGuestAccessSecret();
  if (!secret) return null;

  const cleanIds = Array.from(
    new Set(orderIds.map((id) => String(id).trim()).filter(Boolean))
  ).slice(-MAX_GUEST_ORDER_IDS);

  const payload: GuestOrderAccessPayload = {
    ids: cleanIds,
    exp: Math.floor(Date.now() / 1000) + GUEST_ACCESS_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

/**
 * Verifies a signed guest order access cookie/token and returns authorized order IDs.
 */
export function verifyGuestOrderAccessToken(token?: string | null): string[] {
  if (!token || typeof token !== "string") return [];
  const secret = getGuestAccessSecret();
  if (!secret) return [];

  const parts = token.split(".");
  if (parts.length !== 2) return [];
  const [encoded, sig] = parts;
  if (!encoded || !sig) return [];

  const expectedSig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  const bufA = Buffer.from(sig, "utf-8");
  const bufB = Buffer.from(expectedSig, "utf-8");
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return [];
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8")
    ) as GuestOrderAccessPayload;
    if (!decoded || !Array.isArray(decoded.ids) || typeof decoded.exp !== "number") {
      return [];
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) {
      return [];
    }
    return decoded.ids.map((id) => String(id).trim()).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Parses cookie header value by name without requiring external dependencies.
 */
export function readCookieFromRequest(request: Request, cookieName: string): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === cookieName) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

/**
 * Appends a guest order ID (and order_number) to the signed HttpOnly cookie on the response.
 */
export function attachGuestOrderAccessCookie(
  response: NextResponse,
  request: Request,
  orderIdentifiers: string[]
): void {
  const existingToken = readCookieFromRequest(request, GUEST_ORDER_COOKIE_NAME);
  const existingIds = verifyGuestOrderAccessToken(existingToken);
  const signed = signGuestOrderAccessToken([...existingIds, ...orderIdentifiers]);
  if (!signed) return;

  response.cookies.set(GUEST_ORDER_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GUEST_ACCESS_TTL_SECONDS,
  });
}
