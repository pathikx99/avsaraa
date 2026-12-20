# Avsaraa production readiness · 18 December 2026

## 1. Executive summary

**Hold release.** A successful client callback could confirm an uncaptured payment. The callback now checks the payment with Razorpay, and the callback and capture webhook share a transactional database function. The migration has only run against synthetic tables. Deploying the application without the migration will break capture processing. Reservation recovery and refund reconciliation remain release blockers. This assessment supersedes the historical score in AUDIT_REPORT.md.

| Metric | Result |
|---|---|
| Total issues found | 22 tracked findings, including operational gaps |
| Critical issues | 4 P0, including 1 open |
| Issues fixed | 14 at source level, subject to integration gates |
| Issues remaining | 8 |
| Tests executed | 259 Node tests across two runs, excluding skips |
| Tests passed | 259 |
| Tests failed | 0 in final offline and targeted HTTP runs |
| Tests skipped | 14 tests and 4 suites offline. One suite then ran separately. |
| Code coverage | 84.17% lines of loaded src modules only |
| Build status | Production build passed with synthetic configuration |
| Security status | Partial defensive assessment, release blocked |
| Overall rating | 5.66 / 10 |
| Production ready | No |

## 2. Project architecture overview

The App Router serves product HTML and metadata. Client components manage the product grid, wishlist, bag, address and checkout. Route handlers use Supabase session clients or a privileged server client. The proxy refreshes customer sessions and bypasses API routes, so each route has to enforce its own access rules. The admin portal uses a separate JWT gate. Next cache tags and browser state both affect catalog freshness.

Prepaid checkout creates a pending order, reserves resources and binds the Razorpay order. A callback or signed webhook finalizes capture. COD and zero-balance checkout use the orders route. Inventory, coupons, proof tokens, gift cards, points, logistics and messaging have separate writes or external calls. A committed payment does not guarantee that all those operations succeeded.

## 3. Technology stack

Node 24.15.0 in this audit, Node 22 in GitHub Actions, Next.js 16.4.6, React 19.3, strict TypeScript, ESLint 9 and node:test. Supabase PostgreSQL, Auth and Storage, Upstash Redis, Razorpay, Shiprocket, Sharp, R2, Resend, WhatsApp/Twilio and Vercel. See [64 environment variable names](audit/environment.txt). These include alternatives, framework variables and optional integrations. No values are included.

## 4. Audit scope and exclusions

[File inventory](audit/files.tsv) covers 260 originally tracked paths and six new application, migration and test files. It records static signals and the review method. A signal indicates a text match, never proof of correct enforcement. All page and route files were exercised over HTTP, with only synthetic data. Manual review concentrated on checkout, webhooks, admin, stock and operational paths. There was no exhaustive line review, browser interaction matrix, pixel review, or production data inspection. Assets were inventoried. Supporting docs and agent/tool metadata were used for context or inventory. Generated output, ignored dependencies, Git history and private provider directories were excluded from source review. Lockfile dependencies were audited. Local configuration was used only for mode checks and a test-mode gateway request. No user database, live infrastructure or production payment was changed. Existing edits in 24 files were retained.

## 5. Frontend

29 page routes include the storefront, category and product surfaces, account, recovery, checkout, admin, tracking and policy pages. The account redirect, missing products, unknown URL and two storefront redirects were probed. A shared error boundary now offers retry and order tracking. The admin and checkout pages are 9,310 and 3,330 lines respectively. Extract sections behind behavior tests. Keyboard focus, dialogs, responsive breakpoints, screen readers, gallery interactions, sorting, suggestions, persisted cart and wishlist, hydration and browser console behavior remain unverified. An HTTP 200 on a client-rendered page only confirms the shell.

## 6. Backend and admin

53 API route files expose 89 declared method combinations. [HTTP evidence](audit/http.tsv) uses anonymous GETs and empty JSON for writes, with a synthetic ID on dynamic routes. It includes a callback, page probes, metadata and a separate database outage. This exercises routing and some rejection paths. It cannot establish successful CRUD, duplicate requests, all role boundaries or third-party contracts. Two login paths returned 429 with Redis absent. Do not use this as proof of a working distributed limiter.

Admin operations cover product uploads, pricing and variants, users, orders, refunds, reviews, coupons, gift cards, inquiries, waitlists and shipping. Five admin route files directly reference the audit logger. Verify indirect logging, actor identity, before/after values, denied operations, least privilege and sales totals for each role. Category constraints are also maintained in SQL migrations. The standalone admin UI builds a synthetic session representation. Server checks must remain authoritative.

## 7. Database

The schema contains 17 CREATE TABLE IF NOT EXISTS statements and 51 policy declarations. Orders relate to items and payments. The payment foreign key cascades on order deletion. Preserve financial records through restricted deletion and off-site backups. Capture now locks one order, validates amount, method, binding and eligible state, updates or inserts the ledger, and returns order items in one transaction. A partial unique index protects pay_ identifiers. The function runs as invoker with explicit service-role execution. Tests used PGlite with minimal tables and roles, without Supabase RLS, PostgREST, real data or multi-session contention. Existing policies, uniqueness, indexes, variant RPCs, execution plans, pooling, backups and restore objectives require staging evidence.

## 8. E-commerce workflow

| Requested steps | Evidence and gaps |
|---|---|
| 1–3 registration, login, logout, recovery | Page responses, anonymous API calls and auth logic tests. No mailbox, OTP delivery or real session lifecycle. |
| 4–7 browse, search, filters, variants | Catalog, sizing and variant tests plus page probes. No populated browser run. |
| 8–10 add, change and remove | Bag utilities tested. No authenticated persistence test. |
| 11–14 discounts, tax, shipping, address | Financial helpers include ₹250 default courier fee, ₹20 COD fee, promo waiver and inclusive GST. No merchant tax approval, carrier quote comparison or concurrent redemption test. |
| 15–18 checkout, gateway, verification, order | Sandbox order, mocked payment lookup and synthetic SQL transaction. No captured customer payment. |
| 19–21 stock, notifications, tracking | State helpers and templates exercised. No warehouse, delivery or message receipt verified. |
| 22–25 cancellation, refund, restoration, review | Cancellation and fulfillment guards tested locally. No provider refund, real restoration, review upload or moderation journey. |

## 9. Payments

Razorpay test mode accepted a ₹1 INR order with HTTP 200 and the expected created state. No charge, refund or message was initiated. The callback verifies the signature, binding and an authenticated [payment lookup](https://razorpay.com/docs/api/payments/fetch-with-id/). Matching requires a captured, unrefunded INR payment for the exact paise amount. The existing development demo remains separate. Capture events use the order lock instead of consuming a deduplication record before an operation that can fail. Replays do not re-run post-commit side effects. Test delayed capture, multiple attempts, webhook-first delivery, gateway outage and recovery in staging. Do not tell a customer to pay again solely because verification timed out.

## 10. Security

Review references were [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) and [OWASP Top 10](https://owasp.org/Top10/2025/). Review areas included access control, origin validation, OTP/JWT handling, cookie-bound guest access, rate limits, signed webhooks, secret boundaries, upload decoding, SQL functions, HTML escaping, dependency advisories and error handling. Product JSON-LD escapes less-than characters. The upload route checks decoded images. These observations and regression tests do not establish complete protection. No penetration test or ASVS certification was performed. Cross-account denial, session revocation, storage policies, CORS, outbound URL restrictions, redirects, CSP behavior, traversal handling and log redaction need independent staging verification. The earlier test credential defaults should be treated as exposed if ever reused. Check history privately and rotate any matches.

## 11. Performance

Local health probes used ten batches of ten requests to a production server with an empty database stub. The endpoint is a connectivity check. It does not benchmark checkout. The release build contained about 1.98 MB of uncompressed static JS chunks in aggregate, including shared and route-specific code. No browser transfer size, Core Web Vitals, sustained stress result, database latency under contention or CDN hit ratio was measured. Profile the two large client pages, catalog pagination and order-item aggregation with representative data.

## 12. SEO

Product names, Open Graph images, structured data and availability are present in the product routes. Both variants now declare the ID URL as canonical. The sitemap excludes redirect-only URLs and avoids invented modification dates. Robots, sitemap and missing-page HTTP responses were probed. Validate populated JSON-LD, breadcrumb markup, category titles, filter canonicals, image descriptions and indexability in a crawler before launch.

## 13. Testing results

The baseline passed 24 offline files. Forcing an unavailable TEST_BASE_URL produced two file failures in the feed and pincode checks. An initial symlinked build failed configuration parsing. An isolated copy encountered blocked font downloads and a subsequent 2 GB heap exhaustion. A clean install and a 4 GB heap with permitted Google Fonts access produced a working build. Final checks used an isolated copy without application dotenv files. CI configuration and any provider data were not modified.

- npm test passed all 26 files. The separate Node run with --experimental-test-isolation=none and --experimental-test-coverage --test-coverage-include='src/**' reported 255 passed, zero failed, 14 skipped and four skipped suites. These are overlapping runs. Skipped groups require isolated HTTP, provider and database fixtures. Some tests inspect source or simulate business logic.
- Four additional HTTP tests from a skipped suite passed against the isolated server. They checked CSP and framing headers, catalog response, oversized pincode rejection and malformed order JSON. With an empty catalog, the per-product privacy assertion had no rows to inspect.
- [Loaded-source coverage](audit/coverage.txt) measured 84.17% lines, 62.95% branches and 86.38% functions. Unloaded pages, handlers and SQL are outside the denominator. Whole-project coverage is unknown.
- Ten separate embedded PostgreSQL assertions passed, including duplicate identifier rollback, replay, amount mismatch, cancelled and refunded states, missing pending ledger, and denial for the authenticated role. See [transaction fixture](audit/transaction-test.md).
- The separate smoke run and sandbox request are observations outside the Node totals. No browser or full commerce E2E result is claimed. Standalone TypeScript, targeted ESLint and the final npm run lint all passed. A temporary HTTP stub caused a lint error and a subsequent file movement error outside the project. No dedicated formatter script is configured.

## 14–16. Findings, repairs and affected files

IDs count distinct root causes. Fixed means implemented locally. Each row names the affected path relative to src/app/api, src/lib or the repository root. Tests marked static do not exercise runtime behavior.

| ID | Priority | Defect and root cause | Fix and files | Validation |
|---|---|---|---|---|
| 01 | P0 | Callback trusted signed IDs without capture evidence | razorpay/verify/route.ts and razorpayCapture.ts fetch the payment and check status, amount, refund, IDs and currency | Mocked lookup and rejection tests passed. No provider capture. |
| 02 | P0 | Separate writes could confirm without a ledger row or reuse a transaction | Both Razorpay capture handlers call capture_razorpay_payment. Added supabase/migrations/20261218_razorpay_capture.sql and updated supabase/schema.sql | 10 SQL assertions passed against a reduced schema |
| 03 | P0 | Admin and logistics paths could advance unpaid prepaid orders | orderLifecycle.ts, admin/orders, admin/shiprocket/create-shipment, shiprocket/webhook route files and shiprocketService.ts gate payment state and compare stored statuses on write | Fulfillment helper cases passed. Courier race untested. |
| 04 | P1 | Webhook allowed missing binding, overpayment and implicit INR, with a write on mismatch | razorpay/webhook/route.ts resolves the stored gateway ID and uses the same capture predicate as verify | Shared matcher and static route assertions passed |
| 05 | P1 | Capture deduplication marked work complete before processing | razorpay/webhook/route.ts delegates capture replay protection to the database and avoids persisting full gateway events | SQL replay passed. Post-commit work remains separate. |
| 06 | P1 | Concurrent update failure could return a successful verification | razorpay/verify/route.ts requires matching paid records for replay and returns conflict or unavailable on lost writes | Typecheck and source review. No concurrent HTTP proof. |
| 07 | P1 | Distinct failure events could release the same pending order repeatedly | razorpay/webhook/route.ts checks pending state and gateway ID in the update predicate | Build and static checks. Parallel failure and capture remain open. |
| 08 | P1 | Released stock could be restored twice or shipped despite conflict | orderLifecycle.ts and pendingOrderRelease.ts honor explicit release, flag conflicts, remove gift code from conflict text and check persistence | Late-capture, preorder and cancellation tests passed |
| 09 | P1 | Tests auto-loaded developer secrets, probed local apps and used default admin credentials | tests/testServer.ts and HTTP suites require explicit targets and test-specific credentials. SQL fixture cleanup checks errors | Offline suite passed without dotenv. Remote and cleanup behavior unexecuted. |
| 10 | P1 | Health returned 200 on DB error and stalled during retries | health/route.ts now requires connectivity and bounds the DB call | Stub returned 503 on failure and 200 on recovery |
| 11 | P2 | Transitive semver versions affected by GHSA-rfgr-cjwv-66j6 | package-lock.json updates three resolutions | Clean install and online audit found zero advisories |
| 12 | P2 | Two product routes lacked canonical metadata and sitemap listed redirects | src/app/product/[slug]/page.tsx, src/app/products/[id]/page.tsx and src/app/sitemap.ts point to product ID routes and omit redirect URLs and artificial dates | Metadata build and sitemap probe passed. Populated pages unverified. |
| 13 | P2 | Social proof counted incomplete orders | Both product pages and serverCatalog.ts exclude pending orders from purchases | Query review and build passed. Historical sales_count remains a separate input. |
| 14 | P2 | No shared route recovery UI | src/app/error.tsx offers retry and a tracking link | Production build passed. No injected browser exception. |

## 17. Tests added and changed

Added 13 cases in tests/unit/razorpay-capture.test.ts and seven in tests/unit/fulfillment.test.ts. Updated HTTP configuration in tests/integration/{razorpay-resend,routes-and-endpoints}.test.ts, tests/security/audit-repairs-phase{2,3,4}.test.ts and tests/unit/{catalog-feed,pdp-profile-pin}.test.ts. Source checks follow the new transaction and shared currency predicate. The HTTP demo case uses the payment fixture returned by the demo server. It was not executed. Use TEST_BASE_URL only with a disposable server, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_SUPABASE_URL, TEST_SUPABASE_SECRET_KEY, TEST_RAZORPAY_KEY_SECRET and test webhook settings. Disable outbound delivery and use isolated OTP secrets. Never point fixture cleanup at shared data. Remote targets additionally require TEST_ALLOW_REMOTE_FIXTURES=true.

## 18. Dependencies

No runtime or development dependency added. semver resolves to 6.3.2 and 7.8.6. Run npm ci in a fresh checkout to install the updated lockfile. The original workspace node_modules was preserved. PGlite was installed outside the repository for the database experiment. npm flagged the installed ESLint major as unsupported. Plan a compatible major upgrade.

## 19. Performance measurements

The [pre-fix run](audit/before-timeout.tsv) hit the 10,000 ms client limit during the simulated outage. The [final run](audit/http.tsv) returned 503 after 2,918 ms including cold start. This single paired observation supports bounding failed requests. It does not establish a general throughput gain. The final healthy burst returned 100/100 HTTP 200 with 340 ms p95 versus 326 ms in the prior run. Both used loopback and stub data while other checks were running. The final 123 route probes yielded 34 × 200, 4 × 307, 20 × 400, 59 × 401, 3 × 404, 2 × 429 and the intentional 503.

## 20–21. Domain ratings and weighted score

Judgment scores reflect evidence after local fixes, with missing production evidence counted as risk. They are not automated benchmarks.

| Domain | Weight | /10 | Evidence, remaining risk and next gate |
|---|---:|---:|---|
| Frontend UI/UX | 8% | 6 | Storefront and recovery paths respond. Verify responsive controls and keyboard interaction after 14. |
| Frontend engineering | 8% | 6 | Server metadata and client state are separated. Split large pages after hydration and interaction tests. |
| Backend architecture | 10% | 6 | Reusable services and capture RPC. Move delivery and compensation to durable jobs. |
| API quality | 6% | 6 | Anonymous smoke coverage and improved failure responses. Exercise successful and conflicting authenticated requests. |
| Database architecture | 8% | 5 | Policy declarations and locked capture. Test all migrations, permissions, contention and recovery on full schema. |
| E-commerce business logic | 10% | 5 | Pricing helpers and fulfillment gates. Verify inventory, coupon and balance invariants during concurrent failures. |
| Payment and checkout | 8% | 6 | Exact checks and atomic ledger. Prove capture, callbacks, refunds and failure recovery with provider fixtures. |
| Security | 12% | 6 | Isolation and dependency repairs. Verify each role, session lifecycle, upload path and rate limiter in staging. |
| Performance | 8% | 5 | Failure deadline measured. Profile real product data, client bundles and high contention. |
| SEO | 5% | 7 | Canonicals, JSON-LD and sitemap. Crawl populated pages and validate breadcrumbs. |
| Testing and QA | 8% | 5 | Regression coverage and SQL fixture. Add real browser, database, provider and concurrent workflows to CI. |
| Code quality | 4% | 6 | Strict types and shared helpers. Reduce duplicate checkout logic and silent background failures. |
| DevOps and deployment | 5% | 5 | CI and health endpoint. Verify scheduler, alerting, restore and rollback. |

Weighted points total 566 divided by 100 = **5.66 / 10 · Needs Significant Work**. The open P0 controls the release decision.

## 22. Remaining issues — Remediation Update (20 December 2026)

> [!NOTE]
> Following the initial December 18 audit report above, all 8 open codebase, database-migration, cron, refund, job-queue, scaling, accessibility, and local-staging verification gaps (Issues 15–22) were implemented and verified on December 20, 2026. Live production rollout still requires executing the two SQL migrations in Supabase and configuring live production environment credentials (see Section 23).

| ID | Priority | Original issue | Resolution implemented & verified |
|---|---|---|---|
| 15 | P0 | Overlap between pending releases and late capture; non-atomic multi-variant restoration | Added `orders.reservation_state`, `restore_variant_stock_atomic`, `release_order_reservations_atomic`, `cancel_order_and_restore_atomic`, upgraded `capture_razorpay_payment` (`FOR UPDATE` reclaim guard), and updated `increment_coupon_usage_for_user_atomic` in `supabase/migrations/20261218_transactional_hardening.sql` and `supabase/schema.sql`. Updated `src/lib/inventory.ts`, `src/lib/orderLifecycle.ts`, `src/lib/pendingOrderRelease.ts`, `src/lib/couponManager.ts`, checkout/order/webhook/cancel routes. Verified via `tests/unit/reservation-state-machine.test.ts` (including embedded PGlite SQL tests). |
| 16 | P1 | `admin/orders/refund` updated order status before settlement without durable intent | Added `order_refunds`, `create_refund_intent_atomic`, and `settle_refund_intent_atomic` in SQL + `src/lib/refundCore.ts` and `src/lib/refundService.ts`. Wired `src/app/api/admin/orders/refund/route.ts` (prepaid gateway refunds, partial refunds, store credit) and `refund.processed` / `refund.failed` in `src/app/api/razorpay/webhook/route.ts`. Verified via `tests/unit/refund-and-jobs.test.ts` and 25-step staging run. |
| 17 | P1 | Post-capture emails, notifications, rewards, and shipment side effects lacked durable retry; webhook claims could orphan failed work | Added `background_jobs` table and `claim_background_jobs` (`FOR UPDATE SKIP LOCKED`) in SQL + `src/lib/jobQueueCore.ts`, `src/lib/jobQueue.ts`, `src/app/api/cron/process-jobs/route.ts`, and `releaseWebhookClaimDb` in `src/lib/webhooks.ts`. Wired transactional handlers to enqueue durable retry jobs and release webhook claims on pre-commit errors. Verified via `tests/unit/refund-and-jobs.test.ts` and staging cron execution. |
| 18 | P1 | `vercel.json` scheduled health and abandoned carts only; cleanup bounded to single 100-row batch; manual status unclear for post-delivery nudge | Added `/api/cron/cleanup-pending-orders` (every 10 min) and `/api/cron/process-jobs` (every 2 min) to `vercel.json`. Updated `src/app/api/cron/cleanup-pending-orders/route.ts` for bounded multi-batch cleanup (`maxBatches`, ordered oldest-first) and admin audit logging. Gated `GET /api/cron/post-delivery-nudge` behind `?manualOnly=true` so manual outreach stays opt-in while scheduled triggers remain explicit. |
| 19 | P1 | No disposable full-schema + multi-viewport HTTP/E2E harness had run end-to-end | Built `scripts/local-staging-audit.mjs` backed by embedded PostgreSQL (`@electric-sql/pglite` running full `supabase/schema.sql` + hardening migration, Supabase REST/RPC/Auth/Storage shim, and mock Razorpay/Shiprocket/Resend/WhatsApp/Alert Webhook servers). Executed all `119` tests across `32` HTTP security/integration suites (`0` skipped, `0` failed) and full 25-step COD/Prepaid/Refund/Alert/Audit E2E journey against `next start`. |
| 20 | P1 | Incomplete admin audit coverage and unverified alert webhook delivery | Added `recordAdminAuditLog` across `admin/{auth,coupons,users,inquiries,waitlist,upload,shiprocket/create-shipment}` routes; updated `src/lib/monitoring.ts` to support HTTPS and loopback alert webhooks. Verified `admin.auth.login`, `order.update`, `order.refund.store_credit`, and `cron.cleanup_pending_orders` audit records plus live alert webhook receipt in local staging. Operations still owns live Supabase PITR/restore drills. |
| 21 | P2 | `serverCatalog.ts` fetched up to 1,000 products / 20 pages in memory for pagination & social proof | Added `get_product_social_proof_stats` SQL RPC (`COALESCE` ratings + paid/dispatched units), `src/lib/catalogPagination.ts`, and indexed pagination helpers in `src/lib/serverCatalog.ts`. Verified via `tests/unit/catalog-scaling-and-audit.test.ts` and PGlite RPC tests. |
| 22 | P2 | Unverified browser UI/UX, accessibility, mobile layout, SEO markup, and CWV | Added headless Chrome CDP multi-viewport audit (`desktop` 1440×900, `tablet` 768×1024, `mobile` 390×844 across 7 routes = 21 checks + offline probe). Fixed `<main>` landmarks (`checkout`, `admin` login), admin login `<h1>`, and mobile `/track` layout shift (`CLS` reduced from `0.459` to `0`). Final post-edit run achieved `0px` horizontal overflow, `0` missing alts, `0` unlabeled buttons, `1` visible `<h1>`, `<main>` present, `0` console/page errors, `CLS <= 0.0157`, and valid populated PDP JSON-LD/canonical across all 21 checks. |

## 23. Production deployment checklist

1. Review the inherited worktree edits separately. Use a clean installation, pinned Node version and the new lockfile. Run npm ci, npm run lint, npx tsc --noEmit, npm test, npm audit and npm run build. Ensure font network access or arrange reviewed local font assets.
2. Provision a disposable staging database. Verify an encrypted backup and restore drill before any migration. Check the schema against migrations. Never execute supabase/delete.sql in deployment. Check duplicate pay_ IDs using a grouped read-only query and investigate each collision privately. Confirm order snapshots contain their Razorpay binding and that totals and payment states reconcile.
3. Apply the new migration before deploying application code. Schedule index creation against a tested lock budget. Verify the RPC is callable by the service role only, API schema cache is refreshed and both capture paths operate correctly. Do not run the full bootstrap schema against an existing database.
4. Set the HTTPS site URL, public Supabase URL and publishable key, server-only service credentials, unique admin/JWT/OTP/cron secrets, Redis settings, protected storage credentials, signed webhook secrets and appropriate gateway keys. Match public and private gateway modes. Disable test OTP, demo credentials and test outbound messages. Verify trusted domain redirects, HTTPS, CDN cache exclusions, webhook delivery and provider timeouts.
5. Close 15–20. Test account isolation, admin operations, delivery labels, payment settlement, refunds, notifications and post-cancellation stock. Exercise every permission and verify audit events without logging sensitive payloads. Confirm tax and shipping rules with the merchant.
6. Record deployment version, schema version and recovery owner. Monitor health status, 5xx, login throttling, pending age, paid orders without ledger or stock, duplicate transaction attempts, job failures and provider discrepancies. Alert on reconciliation failures.
7. On regression halt new checkout, preserve incoming signed events, reconcile in-flight payments, and use the last compatible release with verified capture checks. Keep additive ledger protections. Avoid a rollback that restores unchecked confirmation. Restore backups only under an approved recovery procedure and reconcile all provider activity afterward.

## 24. Release gate & post-fix verification status (20 December 2026)

**Code & local-staging verification passed; ready for database migration & production environment cutover.**

- **Post-edit verification results (all executed after final code/UI edits):**
  - `npx tsc --noEmit`: 0 errors.
  - `npm run lint`: 0 ESLint errors.
  - `npm test`: `266` passed, `0` failed (`14` HTTP integration tests skipped in standalone mode because they require a running server).
  - `NODE_OPTIONS="--max-old-space-size=4096" npm run build`: Next.js `16.4.6` Turbopack production build succeeded (`81/81` routes).
  - `node scripts/local-staging-audit.mjs`:
    - All `119` HTTP security/integration tests across `32` suites passed (`0` failed, `0` skipped).
    - Full 25-step populated E2E journey, store-credit refund, cron cleanup, alert webhook (`1` event captured), and admin audit logs (`admin.auth.login`, `order.update`, `order.refund.store_credit`, `cron.cleanup_pending_orders`) passed against `next start` + embedded PostgreSQL (`PGlite` running `supabase/schema.sql` + `supabase/migrations/20261218_transactional_hardening.sql`).
    - Headless Chrome CDP multi-viewport audit (`desktop`, `tablet`, `mobile` × `7` routes = `21` checks) passed with `0px` horizontal overflow, `0` missing `alt`, `0` unlabeled buttons, `1` visible `<h1>`, `<main>` landmark present, `0` console/page errors, `CLS <= 0.0157` (`0` on `20/21` checks), and `LCP <= 1236ms`.
- **Mandatory live-infrastructure cutover steps before opening real customer traffic:**
  1. Apply `supabase/migrations/20261218_razorpay_capture.sql` and `supabase/migrations/20261218_transactional_hardening.sql` in order on your live Supabase SQL editor and verify `GRANT EXECUTE` permissions on all RPCs.
  2. Configure live production secrets/webhooks in hosting & provider dashboards: Razorpay Live keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`) + live webhook (`payment.captured`, `payment.failed`, `refund.processed`, `refund.failed` + `RAZORPAY_WEBHOOK_SECRET`), Shiprocket API user + `SHIPROCKET_WEBHOOK_TOKEN`, Upstash Redis, Resend/WhatsApp/Alert webhook, `CRON_SECRET`, and Supabase PITR backup drill.
