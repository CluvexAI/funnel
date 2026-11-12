# Dashboard access lockdown: implementation plan

Goal: nobody can open any page, call any API, or read any data in the **reseller dashboard** or the **admin dashboards** (Control Center, console tools, Store Studio owner area) without signing in, and nobody sees another account's data.

Date: 2026-11-07. Based on a read-only audit of `proxy.ts`, `lib/auth/*`, `lib/workspace-guard.ts`, and every file under `app/api/`.

---

## 1. What already exists (keep, do not rebuild)

| Layer | Current state |
|---|---|
| Sessions | HMAC-signed, HttpOnly cookie `cluvex_session` (`secure` in production, `sameSite=lax`). Cookie is only a pointer; the real session is server-side and revocable (`lib/auth/session.ts`). 12 h, or 14 days with "remember". |
| Sign-in | Admin: email + password, optional TOTP (`/admin/login`, `/login`). Reseller: email + emailed one-time code (`/reseller/login`, 5 tries per code). |
| Page gate | `proxy.ts` `gateConsole()`: signed-out users are redirected to `/login`; at `/` they get the reseller sign-in. Per-kind allow-list `KIND_HOME` (reseller, client). Forced password change / 2-step setup / email verification redirect to `/account`. Suspended or switched-off tools redirect to `/coming-soon`. |
| API gate | `proxy.ts` `gateAgencyApi()` for agency prefixes + `resellerMayCall()`. In handlers: `guard()`, `ownerRoute()`, `workspaceGuard()`, `adminRoute()`. |
| Data separation | Per-workspace stores (`lib/workspace.ts`, `runInWorkspace`), `/api/sync` and `/api/crm` derive the workspace from the session, never from the request. |
| Production fail-closed | `guard()` refuses everything in production if no admin exists. |

So this is a **gap-closing and verification** job, not a new auth system.

---

## 2. Gaps found

Severity: **H** = can expose data or access, **M** = weakens defence in depth, **L** = hygiene.

### H1. Gates fail open outside production
`gateConsole()`, `gateAgencyApi()`, `legacyOpenAllowed()` and `guard()` all skip enforcement when `!authActive() && NODE_ENV !== "production"` (no active admin yet). Any staging, preview, or LAN `next dev` instance (your config already allows `192.168.*.*`) with an empty or reset auth store serves every dashboard and API as the legacy admin. A deployment that forgets `NODE_ENV=production` is fully open.

### H2. Page protection lives only in `proxy.ts`
`app/(console)/layout.tsx` is a client component with no server-side session check, and there is no layout under `control/`. Next.js treats the proxy as an optimistic check; the data layer must verify again. If the proxy is skipped (matcher change, host-based branch, framework bug), pages render.
Related: `proxy()` only calls `gateConsole` for localhost or unmatched hosts; confirm a request whose Host equals a store domain can never reach a console route.

### H3. Agency API routes rely on the proxy alone
Handlers under `/api/client-portals/*`, `/api/snapshots/*`, `/api/facebook/*`, `/api/google/*` have no guard of their own in the files I checked (several only call `currentUserId()`, which does throw when signed out, but not every route does). Admin-only areas such as `/api/control/*` use `adminRoute`, which is good; make this the rule everywhere.

### H4. Job endpoints open by design, with no visible secret (ACCEPTED RISK)
`AGENCY_API_OPEN` exempts `/api/client-portals/billing-jobs` and `/api/booking/feed` from sign-in. The first is a **POST that runs billing jobs**; I did not see a `CRON_SECRET` or token check in its handler. **Decision: leave both as they are for now (no secret).** Anyone who knows the URL can trigger the job, so it is a known open door; adding a `CRON_SECRET` check later is a one-line change once you know what calls it.

### H5. Routes with no visible guard and outside the proxy prefixes
- `/api/content-studio/**` (15 routes): uses `guardCs` → `currentRole(request)`. Confirm `currentRole` reads the real session and checks portal ownership (IDOR).
- `/api/p/[slug]/**` (store-owner dashboard): protected by the separate owner-code cookie (`guardOwner`). Reasonable, but several routes (`android-project`, `studio/mobile-app/*`, `domain`, `facebook`, `google`) must be confirmed to call `guardOwner`.
- `/api/uploads/[file]`: serves any file by name with no sign-in. Fine for public store media, **not** for KYC, payment proofs, or reseller documents. Confirm those use `/api/private-files`.
- `/api/e2e/reset`: returns 404 unless env flags are set; remove it from production builds entirely.
- `/api/crm/capture`, `/api/public/*`, `/api/visitor`, `/api/app-events`, `/api/bio`, `/api/c`, `/api/w`, `/api/book`, `/api/pay`, `/api/shop`: public by design. They need rate limits and must never return dashboard data.

### M1. Settings access inconsistency (DECIDED)
The comment in `proxy.ts` says "Settings stays admin-only", but `KIND_HOME.reseller.allow` includes `/settings`. **Decision: resellers lose `/settings`; it moves to the admin dashboard.** See Phase 3b.

### M2. Identity data sits beside everything else
`passwordHash`, sessions, encrypted TOTP secrets and recovery hashes are in the InsForge `app_documents` row `auth`, alongside business documents. Confirm RLS on `app_documents` denies the anon and authenticated roles so only the server key can read it, and that `INSFORGE_API_KEY` is never sent to the browser.

### M3. No security headers
No CSP, `frame-ancestors`/`X-Frame-Options`, HSTS, `nosniff`, `Referrer-Policy` or `Permissions-Policy` in `next.config.ts` or the proxy (only `private-files` sets some). Dashboards can be framed (clickjacking) and authenticated HTML can be cached by the browser or a CDN.

### M4. Rate limiting is partial
OTP has 5 tries per code and accounts have lockout fields, but there is no visible per-IP limiter on `/api/auth/login`, `/forgot`, `/reset`, `/otp/request` (email bombing). In-memory limiters (used in `visitor`, `app-events`) do not work across multiple server instances. `clientIp()` trusts `x-forwarded-for`; only safe behind a proxy you control.

### L1. Hygiene
A Google OAuth `client_secret_*.json` sits in the project root (git-ignored and not tracked, but move it out of the repo folder). `SESSION_SECRET` falls back to `AUTH_ENC_KEY` / `TOKEN_ENC_KEY`; in production require a dedicated `SESSION_SECRET` and fail at boot if missing.

> Items marked "confirm" were not fully traced. Phase 0 turns each one into a pass/fail test instead of a guess.

---

## 2b. Vulnerability review (static code review, 2026-11-07)

Read-only review of the source plus `npm audit`. The app was not running, so nothing was exploited or probed live. Items are ranked by how likely they are to hurt you.

### What looked good (no action)
- Passwords: scrypt (N=2^15) with per-user salt, parameter bounds against tampered hashes, constant-time compare.
- One-time codes and reset tokens: `crypto.randomInt` / `randomBytes`, HMAC or SHA-256 stored, `timingSafeEqual`, 5-try limit; "forgot password" answers the same whether or not the email exists.
- Cookie signing and encryption secrets throw in production when missing (no hard-coded fallback).
- Uploads: random server-side filenames, type/size rules in `lib/uploads/rules.ts`, SVG not served from `/api/uploads`, `nosniff` on private files.
- OAuth callbacks (Google, Facebook) check a `state` value; same-site JSON check (`sameSiteJson`) on POST routes using `readJson`.
- No `eval`, no `Math.random` in security code, no real keys found in source (only test fixtures).

### V1. Meta webhook can be forged (High)
`/api/webhooks/meta` POST does **not** verify Meta's `X-Hub-Signature-256`. Anyone who knows a connected page id can send fake events that flag published posts as deleted, mark connections revoked, and raise alerts in Content Studio. The GET handshake falls back to the guessable token `cluvex-meta-verify` when `META_WEBHOOK_VERIFY_TOKEN` is unset.
**Fix:** verify the HMAC-SHA256 of the raw body with your Meta app secret (`timingSafeEqual`), reject otherwise; remove the default token and require the env var.

### V2. WhatsApp webhook is open and writes to your store (High/Medium)
`/api/webhooks/whatsapp` POST accepts any JSON from anyone and saves it into the portals store (`logInboundWebhook`), with no signature, no size limit and no rate limit. An attacker can fill the store, slowing or breaking every portal, and plant fake "inbound messages". The GET handshake returns any `hub.challenge` without checking a token.
**Fix:** same signature check as V1, a body size cap (e.g. 256 KB), a rate limit, and a verify-token check on GET.

### V3. Reseller-authored HTML rendered with a home-made sanitizer (Medium)
`components/builder/sanitize.ts` is a custom allow-list sanitizer feeding `dangerouslySetInnerHTML` (HTML and SVG widgets in `components/builder/registry.tsx`). If resellers can author these widgets, a sanitizer bypass becomes stored XSS on public pages, and on an admin's screen when they preview a reseller's page in the same browser session.
**Fix:** replace with DOMPurify (also run server-side or on save), enforce a CSP without `unsafe-inline` scripts on dashboards (Phase 5), and serve user-built pages from a separate origin where possible.

### V4. Dependency advisory (Medium, no fix yet)
`npm audit --omit=dev`: 3 "high" findings, all one chain: `zod < 4.6.6` (memory exhaustion on oversized input, GHSA-mrhx-c7xc-m3w5) pulled in by `@insforge/sdk`. No fixed version is available from the SDK yet. Exposure is limited to input the SDK validates with zod; keep request body size caps in front of any such path. Re-run `npm audit` monthly and after each SDK upgrade; add `npm audit --omit=dev --audit-level=high` to CI (non-blocking until a fix exists).

### V5. Spoofable client IP (Medium)
`clientIp()` in three places trusts the first `x-forwarded-for` value. Unless your host strips and rewrites that header, an attacker can rotate fake IPs and defeat every per-IP rate limit and lockout.
**Fix:** one shared `clientIp()` that only trusts the header when `TRUSTED_PROXY=1` (or reads the platform's own header, e.g. `x-vercel-forwarded-for`), used everywhere.

### V6. Booking calendar feed token (Low/Medium)
`/api/booking/feed?token=...` returns every booking (customer names, contact details) to anyone holding the token. The token is compared with `===` (not constant time) and travels in the URL, so it ends up in access logs and referrers.
**Fix:** `timingSafeEqual`, allow a header as well as the query, add a "regenerate feed link" button, and rate-limit the route. (Feed stays unsigned-in by your decision, so the token is its only protection.)

### V7. Sign-in redirect hardening (Low)
`components/auth/login-form.tsx` accepts `next` if it starts with `/` and not `//`. Browsers treat `/\evil.com` like `//evil.com`. Reuse the stricter `safeNext()` logic from `lib/courses/shared.ts` (rejects backslashes and control characters) for admin and any future kind.

### V8. Items I could not confirm from code alone (verify in Phase 0/4)
- `readJsonBody` (client-portals helpers) may not apply the same-site check as `readJson`; confirm every state-changing route does, since the cookie is `SameSite=Lax` only.
- `android-build` spawns Java/Gradle with args built in code; confirm no slug or user text reaches `args`, the route is admin-only, and builds are limited to one at a time (resource exhaustion).
- `lib/net/safe-fetch.ts` looks like an SSRF guard. Confirm every place that fetches a user-supplied URL (domain checks, link previews, image import) uses it, and that it blocks private ranges, redirects to private ranges, and non-http schemes.
- Whether the JSON-file stores under `.data/` and the InsForge `app_documents` rows are safe against concurrent writes (lost updates after a restore or two admins editing). Integrity issue rather than a hole, but worth a lock or version check.

---

## 3. Implementation phases

### Phase 0: Measure first (0.5 day)
1. `scripts/audit-routes.ts`: walk `app/api/**/route.ts` and `app/**/page.tsx`; for each, record exported methods and which guard it uses (`guard`, `ownerRoute`, `workspaceGuard`, `adminRoute`, `guardOwner`, `guardCs`, `CRON_SECRET`, webhook signature, or none).
2. Checked-in allow-list `lib/auth/public-routes.ts` of intentionally public routes (storefront, checkout, booking, webhooks, `auth/*`, `public/*`, `visitor`, `app-events`, uploads for public media).
3. Black-box probe `scripts/probe-signed-out.ts`: with no cookie, request every page and every API method; print status codes. **Expected: every non-public route is a 302 to a login page or a 401/403.** This is the baseline and the final acceptance test.

### Phase 1: Fail closed everywhere (0.5 day)
- Remove the `NODE_ENV !== "production"` bypass from `gateConsole`, `gateAgencyApi`, `guard`, `currentActor`.
- Replace with an explicit opt-in: `AUTH_ALLOW_OPEN_DEV=1`, honoured only when the request Host is `localhost`/`127.0.0.1`. Default is closed.
- First admin is created only through `/api/auth/bootstrap` or `npm run` seed script, not by leaving the app open.
- Boot check in `instrumentation.ts`: in production, refuse to start without `SESSION_SECRET`, `CRON_SECRET`, and at least one active admin (or a bootstrap token).
- Files: `proxy.ts`, `lib/auth/session.ts`, `lib/auth/actor.ts`, `instrumentation.ts`.

### Phase 2: Server-side page enforcement (1 day)
1. Add `lib/auth/dal.ts` with a cached `requireSession(kinds)` that reads the cookie, resolves the session, applies the same policy checks as the proxy (forced password change, 2-step, email verification, suspended/expired reseller), and calls `redirect()` when it fails.
2. Split `app/(console)/layout.tsx`: a thin **server** layout that calls `requireSession(["admin","reseller"])` and renders the existing client shell as a child. Keep the layout's UI code unchanged.
3. Add `app/(console)/control/layout.tsx` calling `requireSession(["admin"])`, so every Control Center page is admin-only at the page layer too. Resellers get `/coming-soon`.
4. Each page that fetches on the server uses `requireSession` before touching data.
5. Add `Cache-Control: no-store` to authenticated page responses so Back after sign-out does not show data.
- **Before coding:** read the relevant guide in `node_modules/next/dist/docs/` (AGENTS.md warns this Next.js version differs). With `cacheComponents: true`, reading cookies in a layout must sit under `<Suspense>`; follow the doc's pattern.
- Keep `proxy.ts` as the fast first check. Do not remove it.

### Phase 3: Every API route guards itself (1.5 days)
1. Wrap every non-public handler: `adminRoute` for `/api/control/*`, `/api/admin/*`, `/api/snapshots/import|from-portal`, billing, `/api/facebook/*`, `/api/google/*` where admin-only; `ownerRoute` for tools both kinds may use.
2. For `/api/client-portals/[id]/**`, `/api/content-studio/[portalId]/**`: after the guard, **assert ownership** (`portal.agencyId === actor.agencyId` for resellers). Put it in one helper `assertPortalAccess(actor, portalId)` and use it in every handler, not just the proxy's `resellerMayCall`.
3. Billing job + booking feed: **no change** (decision above). Leave them in `AGENCY_API_OPEN`.
4a. Webhooks (V1, V2): signature check on raw body, required verify-token env vars, size cap and rate limit. These are public by nature, so signature is their "sign-in".
4. Delete `/api/e2e/reset` from production (guard with a build-time flag or move under a test-only route group).
5. Confirm `guardOwner` is called in each `/api/p/[slug]/**` handler, and that `currentRole` in Content Studio comes from the session.
6. Add the **route inventory unit test** (Phase 6) so a new route without a guard breaks CI.

### Phase 3b: Move Settings to the admin dashboard (0.5 day)
1. Remove `"/settings"` from `KIND_HOME.reseller.allow` in `proxy.ts`; fix the comment. A reseller who types `/settings` lands on `/coming-soon` (existing behaviour for blocked tools).
2. Add `app/(console)/settings/layout.tsx` with `requireSession(["admin"])`.
3. Make the APIs match: `/api/settings/payments/**`, `/api/voice-keys/**`, `/api/twilio/**` currently allow resellers via `ownerRoute` and `resellerMayCall`. Switch them to admin-only, and remove `settings`, `voice-keys`, `twilio` from the reseller branch of `resellerMayCall`.
4. Put the settings link in the admin navigation (`lib/nav/registry.ts`), hidden for resellers. Reseller personal details (name, photo, contact) stay on `/account`.
5. Check what resellers use today: payment links, Twilio numbers and voice keys saved by resellers keep working, but only an admin can change them. If resellers must keep one of these, list it and we expose that single item on `/account` instead.

### Phase 4: Data isolation (1 day)
- **IDOR sweep:** for each route taking an id (`portalId`, `resellerId`, `courseId`, `webinarId`, `kyc/[resellerId]`, `sync/[name]`), test that reseller A gets 403/404 for reseller B's id.
- `/api/kyc/*`, payment proofs, ID documents: store only through `/api/private-files` (signed, owner-checked). Move any file currently under `/uploads` that is not public store media. Audit `uploads/` for sensitive names.
- InsForge: enable RLS on `app_documents`, `visitor_state` and every table in `migrations/` with **no** policy for anon/authenticated roles; the server uses the service key only. Verify with the `insforge-debug` security audit skill.
- Reseller responses return only fields the dashboard needs (no `passwordHash`, no other resellers' emails, no sponsor tree beyond what the UI shows). Review `GET /api/reselling`, `/api/auth/me`, `/api/control/accounts` response shapes.

### Phase 5: Hardening (1 day)
- **Headers** in `next.config.ts` `headers()`: CSP (start in report-only), `frame-ancestors 'none'` for dashboards (store pages that must embed can be exempted by path), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security`, `Permissions-Policy`.
- **Rate limits** stored in InsForge (not process memory): per-IP and per-email on login, forgot, reset, OTP request/verify. Exponential back-off; return the same message whether or not the email exists.
- **Idle sign-out: admins 3 minutes, resellers 15 minutes** (decisions). Details below.
- **Sessions:** revoke all sessions on password change and on suspend (confirm), "sign out everywhere" button, rotate the session id after login, show last sign-in.
- **Admin MFA:** make TOTP mandatory for all admins (the `needsTwoStepSetup` hook exists; confirm the policy actually requires it).
- **Audit log:** write sign-in, failed sign-in, role change, suspend, and data export events to the existing `/control/audit` store.
- **Secrets:** move `client_secret_*.json` outside the repo folder; rotate with `npm run secrets:rotate` if it was ever shared; separate `SESSION_SECRET` from encryption keys.
- Replace the custom HTML sanitizer with DOMPurify (V3); shared trusted-proxy `clientIp()` (V5); constant-time feed token compare and regenerate button (V6); stricter `next` validation (V7); add `npm audit` to CI (V4).

### Phase 6: Tests and rollout (1 day)
**Automated (Vitest):**
- Route inventory: every `app/api/**/route.ts` is either in `public-routes.ts` or wraps a guard; fail otherwise.
- Policy matrix: signed-out / reseller (trial, paid, expired, suspended) / admin / client vs. each route family.

**Playwright e2e** (extends the existing `e2e/`):
1. Signed out: open every console URL, `/control/*`, `/account` → redirected to login; no dashboard HTML in the response.
2. Signed out: every non-public API → 401; billing-jobs without secret → 401.
3. Reseller: any `/control/*` page or `/api/control/*` → refused.
4. Reseller A requests reseller B's ids → 403/404.
5. Suspended reseller: pages and APIs refuse; existing session stops working immediately.
6. After sign-out: Back button shows login, not data.
7. Fresh database with no admin, `NODE_ENV=production` **and** `NODE_ENV=development`: everything stays closed.

**Idle sign-out: 3 minutes for admins, 15 minutes for resellers (implementation):**
- Server is the authority. Add `lastActiveAt` to the session record (`lib/auth/store.ts`). In `resolveSession`, if `now - lastActiveAt` exceeds the limit for the user's kind (`IDLE_LIMIT_MS = { admin: 180_000, reseller: 900_000 }`), revoke the session and return null. Update `lastActiveAt` on each authenticated request, throttled to one write per 30 s so the JSON/InsForge store is not hammered.
- Every proxy/page/API check goes through `resolveSession`, so a stale tab cannot read data after 3 minutes even if its timer never fired.
- Client: a small `IdleGuard` in the console shell tracks mouse, key, scroll and touch; the limit comes from `/api/auth/me`; 30 s before it expires it shows "Signing out in 30 s, stay signed in?"; on activity it calls a lightweight `POST /api/auth/ping` to refresh `lastActiveAt`; at the limit it calls logout and goes to `/admin/login` (admins) or `/reseller/login` (resellers). Background polling (`/api/sync`, `/api/crm`) must **not** count as activity or the timer never expires; the server only refreshes `lastActiveAt` from `/api/auth/ping`, not from those routes.
- Expected side effect: with TOTP on, admins re-enter password plus code after every 3-minute pause. Long forms (e.g. "Add New SaaS Product") lose unsaved input on timeout, so save drafts to local storage before sign-out and restore after login.
- Resellers: signed out after 15 minutes idle, and the 12 h / 14-day "remember me" session no longer outlives that. I read "15-minute session" as 15 minutes of inactivity, so a reseller who is working keeps going. If you meant a hard 15-minute cap regardless of activity, change one rule (check `now - session.createdAt` instead); say so and I'll switch it. The "remember me" box on the reseller sign-in becomes meaningless and should be removed.
- Client accounts (store customers) are not covered by this; add a limit in `IDLE_LIMIT_MS` if you want one.
- Tests: fake clock, admin session at 179 s passes and at 181 s is refused; reseller passes at 14:59 and is refused at 15:01; polling does not extend the session; ping does.

**Rollout:** run Phase 0 probe on a copy; ship Phases 1-3 together behind the new env defaults; keep CSP in report-only for a week; keep a break-glass admin created by script.

---

## 4. Acceptance criteria
1. The Phase 0 probe, run with no cookie against a production build **and** `next dev`, shows zero 200 responses for any dashboard page or non-public API.
2. A reseller cannot read or modify any record owned by another reseller or the company.
3. Every `route.ts` is covered by a guard or listed as public, enforced in CI.
4. Direct file URLs for KYC, payment proofs and reseller documents require a session.
5. Headers scan (securityheaders.com or equivalent) shows no missing core headers.

## 5. Estimated effort
About **7 working days** for one developer (Phase 0: 0.5, 1: 0.5, 2: 1, 3: 1.5, 3b: 0.5, 4: 1, 5: 1.5, 6: 1). Phases 0-3 close all High items and are worth shipping first.

## 6. Decisions needed from you
Resolved on 2026-11-07:
1. `/settings` becomes admin-only and moves to the admin dashboard (Phase 3b).
2. `billing-jobs` and `booking/feed` stay unsigned for now (accepted risk H4).
3. Idle sign-out: admins 3 minutes, resellers 15 minutes (Phase 5).

Still open: if resellers need any one setting today (e.g. their own payment links), tell me which and it goes on `/account`.
