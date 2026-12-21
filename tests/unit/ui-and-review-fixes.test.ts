import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

describe("Code review & UI/UX hardening regressions", () => {
  it("exports resolveCartMaxStock and respects explicit 0 stock without falling back to 20", () => {
    const cartCtx = readSrc("src/context/CartContext.tsx");
    assert.ok(cartCtx.includes("export function resolveCartMaxStock("));
    assert.ok(cartCtx.includes("if (variantStock !== null && Number.isFinite(variantStock))"));
    assert.ok(cartCtx.includes("return Math.max(0, Math.floor(variantStock))"));
    assert.ok(!cartCtx.includes("product.stock_count && product.stock_count > 0 ? product.stock_count : 20"));
    assert.ok(cartCtx.includes("if (maxStock <= 0)"));

    const drawer = readSrc("src/components/CartDrawer.tsx");
    assert.ok(drawer.includes("resolveCartMaxStock(item.product)"));
    assert.ok(!drawer.includes("const itemKey = `${item.product.id}__${item.product.name}__${idx}`;"));
    assert.ok(drawer.includes("key={itemCanonicalKey}"));
    assert.ok(drawer.includes("fetchCatalog()"));
    assert.ok(!drawer.includes('onClick={() => applyPromoCode("FREESHIP")}'));
  });

  it("keeps CartContext persistence outside React state updaters and cleans up refs on unmount", () => {
    const cartCtx = readSrc("src/context/CartContext.tsx");
    assert.ok(cartCtx.includes("cartItemsRef.current = updated;"));
    assert.ok(cartCtx.includes("toastTimerRef.current"));
    assert.ok(cartCtx.includes("abortControllerRef.current.abort()"));
    assert.ok(!/setCartItems\(\(prev[\s\S]{0,600}persistCartLocally\(/.test(cartCtx));
  });

  it("prevents synchronous Razorpay cancel race and guards verifyRes.json()", () => {
    const checkout = readSrc("src/app/checkout/page.tsx");
    assert.ok(checkout.includes("let paymentHandlerStarted = false;"));
    assert.ok(checkout.includes("let paymentAttemptFailed = false;"));
    assert.ok(!/ondismiss:\s*\(\)\s*=>\s*\{\s*void releaseAbandonedOrder/.test(checkout));
    assert.ok(!/payment\.failed"[\s\S]{0,120}void releaseAbandonedOrder/.test(checkout));
    assert.ok(checkout.includes("await verifyRes.json().catch(() => ({}))"));
    assert.ok(checkout.includes("do not pay again"));
  });

  it("isolates PDP express dispatch countdown timer from ProductDetailClient root", () => {
    const pdp = readSrc("src/app/products/[id]/ProductDetailClient.tsx");
    assert.ok(pdp.includes("<ExpressDispatchInline"));
    assert.ok(pdp.includes("<ExpressDispatchCard />"));
    assert.ok(!pdp.includes("setExpressCountdown"));

    const countdown = readSrc("src/components/ExpressDispatchCountdown.tsx");
    assert.ok(countdown.includes("React.memo(function ExpressDispatchInline"));
    assert.ok(countdown.includes("React.memo(function ExpressDispatchCard"));
    assert.ok(countdown.includes("window.setInterval(update, 30_000)"));
  });

  it("routes footer newsletter subscriptions through a CSRF-protected, rate-limited API endpoint", () => {
    const footer = readSrc("src/components/Footer.tsx");
    assert.ok(footer.includes('fetch("/api/newsletter/subscribe"'));
    assert.ok(!footer.includes('.from("subscriptions").insert'));
    assert.ok(footer.includes("statusTimerRef"));

    const api = readSrc("src/app/api/newsletter/subscribe/route.ts");
    assert.ok(api.includes("validateCsrfOrigin(request)"));
    assert.ok(api.includes("checkDbRateLimit("));
    assert.ok(api.includes('error.code === "23505"'));
  });

  it("fixes admin double INITIAL_SESSION auth check, fetchCatalog cache isolation, and fixed-element focus trap", () => {
    const admin = readSrc("src/app/admin/page.tsx");
    assert.ok(admin.includes('event === "INITIAL_SESSION"'));

    const catalog = readSrc("src/lib/useProductsCatalog.ts");
    assert.ok(catalog.includes('cache: bypassCache ? "no-store" : "default"'));
    assert.ok(catalog.includes("if (inFlightPromise === promise)"));

    const dialog = readSrc("src/hooks/useAccessibleDialog.ts");
    assert.ok(dialog.includes("el.getClientRects().length > 0"));
    assert.ok(!dialog.includes("el.offsetParent !== null"));
  });

  it("adds priority loading for top 4 product cards and adjusts mobile hero + tablet dept pills", () => {
    const card = readSrc("src/components/home/ProductCard.tsx");
    assert.ok(card.includes("priority?: boolean;"));
    assert.ok(card.includes("priority={priority}"));

    const section = readSrc("src/components/ProductsSection.tsx");
    assert.ok(section.includes("priority={idx < 4}"));

    const css = readSrc("src/app/globals.css");
    assert.ok(css.includes("calc(100dvh - 386px)"));
    assert.ok(css.includes("aspect-ratio: 1940 / 510;"));
    assert.ok(css.includes(".register-responsive-card"));
    assert.ok(css.includes(".login-responsive-card"));
    assert.ok(css.includes("@media (min-width: 1024px)"));

    const loginPage = readSrc("src/app/login/page.tsx");
    const registerPage = readSrc("src/app/register/page.tsx");
    assert.ok(!loginPage.includes("<style jsx"));
    assert.ok(!registerPage.includes("<style jsx"));
  });
});
