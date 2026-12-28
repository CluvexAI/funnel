# Plan: speed (Redis), skeleton loaders, responsive layout, security

Written 2026-12-28 from reading the code on `feature/ai-coding-agent`. The app was not run, so nothing here is measured or checked in a browser yet.

## What the code shows today

| Area | Finding |
| --- | --- |
| Data layer | Most stores are whole JSON documents already held in process memory (`src/lib/insforge/doc-store.ts`). Production runs exactly one instance. |
| Speed | `docIO.read()` runs `structuredClone` on the whole document at every read. `proxy.ts` reads the auth and portals documents on requests. `workspaceOfPage()` (`src/lib/sync/store.ts`) runs `JSON.parse` on multi-MB page maps, workspace by workspace, for public pages. |
| Caching | Next `cacheComponents` is on. There is no Redis. A few modules keep their own `Map` caches. |
| Loading states | 152 pages, no `loading.tsx`, about 130 lines of plain "Loading…" text. A `.skeleton` shimmer class already exists in `globals.css`. |
| Responsive | The console sidebar is `position: fixed; width: 240px` with no mobile breakpoint. Many inline fixed widths and fixed grid columns. |
| Passwords | Already hashed with scrypt: console accounts, AI Ads accounts (`lib/auth/password.ts`), course students (`lib/courses/students.ts`). Reversible secrets (demo logins) are AES-256-GCM encrypted. |
| Security | All 30 Content Studio API routes had no sign-in check (fixed, see 1.1). `npm audit --omit=dev`: 0 vulnerabilities. |

## Phase 0: preparation

1. Commit or stash the current uncommitted work (about 230 files), then branch for this plan.
2. Record a baseline on a production build with test data: server time and payload size for `/`, `/ai-audit`, `/ai-audit/[id]`, `/pipeline`, `/client-portals`, `/f/[slug]`, `/shop/[slug]`, plus LCP on a phone profile.
3. Do not test against production data: local dev shares the production InsForge. Use file mode or a separate project.

## Phase 1: security (first)

### 1.1 Content Studio authentication (done 2026-12-28, not yet committed or deployed)
Its routes had no sign-in check: every caller was treated as `owner`. `guardCs` now lets in only an admin, the reseller who owns the portal, or the portal owner's session, and the `x-cs-role` header is ignored. The four social OAuth start routes use the same guard.

`/api/content-studio` was deliberately not added to `AGENCY_API_PREFIXES`: that gate would lock out portal owners, who use the studio from `/p/[slug]`.

### 1.2 Guardrail
Extend `route-coverage.test.ts`: every `src/app/api/**/route.ts` must use a known auth wrapper or appear in an explicit public allow-list with a reason. Review each route that has none today (public shop, signup, lead capture, theme, TLS-allow and so on).

### 1.3 Passwords
No plaintext account passwords found. Improvements:
- Move course students onto `lib/auth/password.ts` (async, versioned cost). Today it uses a synchronous scrypt that blocks the server. Keep verifying the old `scrypt$salt$hash` format and rehash on the next successful login.
- Raise the student minimum from 8 to 10 characters for new passwords only.
- Client Portal access codes use salted SHA-256 and also keep an encrypted copy so the agency can reveal them. Left as is: a slower hash adds little while the reveal feature exists.

### 1.4 Hardening
- Add security headers in `next.config.ts`: HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and `frame-ancestors` for console pages. Keep embeddable `/f/*` pages working. Check what Caddy already sends.
- Add CSP in report-only mode first.
- Confirm the reverse proxy overwrites `X-Forwarded-For`; rate limits trust it.
- Add rate limits to public POST routes (signup, lead capture, shop inquiry and checkout).
- Remove the tracked `dev.log` from git and add it to `.gitignore`.
- Check `dangerouslySetInnerHTML` uses (builder, flyer editor) against stored user input.

## Phase 2: speed

Redis alone will not make document reads faster: they are already in memory. Do the in-process fixes first, then add Redis where it helps.

### 2.1 In-process fixes (largest expected gain)
- Add a read-only `peek()` to `DocIO` (no clone) and use it in hot read paths: session lookup in the proxy, storefront host lookup, public page lookup, list endpoints. Callers must not mutate the result.
- Keep a parsed, indexed copy of page maps keyed by document revision, so `publicPage()` is a map lookup.
- Paginate large lists (audits, leads) and return summary fields only.

### 2.2 Redis
- Add a `redis:7-alpine` service to `deploy/docker/docker-compose.prod.yml`: private network only, password, `maxmemory` with `allkeys-lru`, health check.
- Add `ioredis` and `src/lib/cache/redis.ts`: `getOrSet(key, ttl, fn)`, `invalidate(prefix)`. Optional `REDIS_URL`; if unset or unreachable, fall through to the source with a short timeout.
- Keys carry the workspace: `cx:{ws}:{feature}:{id}`. Never cache session or permission decisions.

Use it for:

| Use | TTL | Why |
| --- | --- | --- |
| DataForSEO, Places, crawl and profile lookups | 24 h | Saves seconds and paid calls; survives restarts |
| Public read-only JSON (shop catalogue, public audit, public page) | 30–300 s, invalidated on write | Takes load off public traffic |
| Rate limits and lockout counters by IP | window length | Today they reset on every restart |

Not now: a Next `cacheHandlers` Redis adapter. It only matters once `'use cache: remote'` is used or there are several instances. Redis also does not remove the one-instance limit; that needs the stores moved to row-level tables.

## Phase 3: skeleton loaders

1. Build `src/components/ui/skeleton.tsx` on the existing `.skeleton` class: `SkeletonText`, `SkeletonCard`, `SkeletonTable`, `SkeletonList`, with `aria-busy` and reduced-motion support.
2. AI Audit first: the list while `rows === null`, and the report in `ai-audit/[id]/page.tsx` in place of "Loading…". Keep the progress card for audits being analysed.
3. Then by traffic: dashboard, pipeline, client portals, lead finder, SEO, outreach, social, courses, webinars, then public pages (`shop`, `f`, `c`, `book`, `pay`).
4. Add `loading.tsx` only where a route waits on the server. Most console pages fetch in the browser, so they need component-level skeletons.
5. Each skeleton matches the final layout size to avoid layout shift, and renders the same on server and first client render.
6. Errors show an error state with retry, never an endless skeleton.

## Phase 4: responsive layout

Widths to support: 360, 768, 1024, 1440.

1. Console shell (fixes the most pages at once): below 1024 px the sidebar becomes an off-canvas drawer with a menu button, overlay, focus trap and Esc to close; topbar and content use the full width.
2. Topbar: collapse search and the "Projected" text on phones.
3. Shared primitives: auto-fit grid class, horizontally scrollable table wrapper, full-screen dialogs on phones, 16 px inputs, 44 px touch targets.
4. Replace fixed inline widths and grid columns, tool by tool, in the same order as the skeletons.
5. Dense editors (website builder, flyer, logo, Store Studio): stacked panels with tabs on small screens.
6. Add Playwright checks at the four widths that fail on horizontal page scroll; update parity screenshots deliberately.

## Order and delivery

| PR | Content |
| --- | --- |
| 1 | Content Studio auth and route-coverage test (ship alone, immediately) |
| 2 | Remaining security hardening |
| 3 | Baseline and in-process speed fixes |
| 4 | Redis |
| 5 | Skeleton kit and AI Audit |
| 6 | Responsive console shell |
| 7+ | Skeletons and responsive pass per tool |

Every PR: `npx tsc --noEmit -p .`, relevant Vitest files, and a browser check of changed pages.

## Acceptance

- No API route is reachable without sign-in unless it is on the public allow-list.
- Hot pages improve against the Phase 0 baseline; the app still works with Redis stopped.
- No plain "Loading…" text on listed pages.
- No horizontal page scroll at 360 px.
