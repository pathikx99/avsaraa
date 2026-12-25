import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  sanitizeRedirectPath,
  resolvePostAuthRedirect,
  buildAuthHref,
  isAuthRoutePath,
} from "../../src/lib/authRedirect.ts";

const root = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("Google OAuth hardening & post-login return redirect", () => {
  it("blocks open redirects and auth-route redirect loops", () => {
    assert.equal(sanitizeRedirectPath("https://evil.example"), "/account");
    assert.equal(sanitizeRedirectPath("//evil.example"), "/account");
    assert.equal(sanitizeRedirectPath("/\\evil.example"), "/account");
    assert.equal(sanitizeRedirectPath("/login"), "/account");
    assert.equal(sanitizeRedirectPath("/register?foo=1"), "/account");
    assert.equal(sanitizeRedirectPath("/auth/callback?code=123"), "/account");
    assert.equal(isAuthRoutePath("/login?redirectTo=/"), true);
    assert.equal(isAuthRoutePath("/products/abc"), false);
  });

  it("preserves exact internal return paths including query strings", () => {
    assert.equal(sanitizeRedirectPath("/"), "/");
    assert.equal(sanitizeRedirectPath("/products/123?color=Red"), "/products/123?color=Red");
    assert.equal(
      buildAuthHref("/login", "/products?category=Sarees"),
      "/login?redirectTo=%2Fproducts%3Fcategory%3DSarees"
    );
    assert.equal(buildAuthHref("/login", "/login?error=test"), "/login");
  });

  it("prefers explicit param, falls back to same-origin referrer, then /account", () => {
    assert.equal(
      resolvePostAuthRedirect(
        "/checkout",
        "https://avsaraa.in/products/123",
        "https://avsaraa.in",
        "/account"
      ),
      "/checkout"
    );
    assert.equal(
      resolvePostAuthRedirect(
        null,
        "https://avsaraa.in/products/123?color=Gold",
        "https://avsaraa.in",
        "/account"
      ),
      "/products/123?color=Gold"
    );
    assert.equal(
      resolvePostAuthRedirect(
        null,
        "https://evil.example/products/123",
        "https://avsaraa.in",
        "/account"
      ),
      "/account"
    );
    assert.equal(
      resolvePostAuthRedirect(
        null,
        "https://avsaraa.in/login",
        "https://avsaraa.in",
        "/account"
      ),
      "/account"
    );
  });

  it("wires OAuth error handling, race-safe profile upsert, select_account, dismissible toast, and Google avatar CSP", () => {
    const callback = readSrc("src/app/auth/callback/route.ts");
    assert.ok(callback.includes('requestUrl.searchParams.get("error")'));
    assert.ok(callback.includes("access_denied"));
    assert.ok(callback.includes("ignoreDuplicates: true"));
    assert.ok(callback.includes('sanitizeRedirectPath(requestUrl.searchParams.get("next")'));

    const loginForm = readSrc("src/components/LoginForm.tsx");
    assert.ok(loginForm.includes("resolvePostAuthRedirect("));
    assert.ok(loginForm.includes('prompt: "select_account"'));
    assert.ok(!loginForm.includes('prompt: "consent"'));
    assert.ok(!loginForm.includes('access_type: "offline"'));
    assert.ok(loginForm.includes("Dismiss notification"));
    assert.ok(loginForm.includes("toastTimerRef"));

    const registerForm = readSrc("src/components/RegisterForm.tsx");
    assert.ok(registerForm.includes("resolvePostAuthRedirect("));
    assert.ok(registerForm.includes('prompt: "select_account"'));
    assert.ok(!registerForm.includes('prompt: "consent"'));

    const nextConfig = readSrc("next.config.ts");
    assert.ok(nextConfig.includes("https://lh3.googleusercontent.com"));

    for (const nav of [
      "src/components/Header.tsx",
      "src/components/NavigationDrawer.tsx",
      "src/components/MobileBottomNav.tsx",
    ]) {
      assert.ok(readSrc(nav).includes("buildAuthHref("), `${nav} must use buildAuthHref`);
    }
  });
});
