# Server-Side Lead Tracking + Multi-Channel CAPI: Implementation Plan

Goal: every lead from a funnel, a builder form or an embedded/iframe form is captured once, with the ad / campaign / keyword that produced it, and sent server-to-server to Meta, TikTok, Google Ads, Pinterest and Snapchat. Managed from the Admin Dashboard (Control Center).

---

## 1. What the codebase does today (why the data gap exists)

| # | Finding | Where | Effect |
|---|---------|-------|--------|
| 1 | The opt-in form waits an 800 ms `setTimeout`, then calls `submitLead()` fire-and-forget, then `router.push` to the thank-you page. The only protection is `keepalive`; a failed request is swallowed ("nothing to retry client-side"). | `components/funnel/landing.tsx` (~L648-L720), `components/pipeline/store.ts` `submitLead` | Leads can be lost; no retry, no confirmation before the conversion fires. |
| 2 | The conversion is the **thank-you page load**. Base pixel and event code are pasted by the user and injected only there (`injectTrackingCode`). The opt-in page has no pixel. | `app/f/[slug]/thank-you/page.tsx`, `components/builder/tracking.ts`, `TrackingTab` in the lead-magnet editor | Pixel only sees people who reach page 2, in a browser without blockers/ITP. Iframe and embedded forms never reach it. |
| 3 | Attribution is not stored. `SourceMeta` has a `utm` field, but the form never fills it, and `sanitizeCapture` whitelists only `pageTitle`, `referrer`, `url`, `device`. No `fbclid`, `gclid`, `ttclid`, `epik`, `ScCid`, `_fbp`, `_fbc`, campaign / ad set / ad / keyword. | `components/pipeline/types.ts` L300, `lib/crm/store.ts` `sanitizeCapture` | A lead exists but nobody can tell which ad or keyword produced it. UTMs on the first page are lost on the next navigation. |
| 4 | The thank-you URL carries `name`, `email`, `phone` in the query string. | `landing.tsx` ~L712 | PII in URLs, logs, referrers and ad-platform page URLs. |
| 5 | No first-party visitor identity for ads. `cx_vid` (HttpOnly) exists for course/webinar state only, and its key allow-list rejects anything else. | `lib/visitor/store.ts` | Nothing to join a click to a later submit. |
| 6 | No embed loader or cross-domain bridge. `public/` has no script; there is no `postMessage` handshake and no framing policy for forms. | `public/`, `next.config.ts`, `proxy.ts` | Forms inside iframes or on customer sites lose the parent page's URL, referrer, UTMs and cookies. |
| 7 | No server-side events. Facebook and Google code is ad-**management** (Graph, Ads API, OAuth) and the Datasets/Pixel list. Nothing posts conversions. | `lib/facebook/*`, `lib/google/*` | No CAPI/offline conversions to any platform. |
| 8 | Useful foundations: `/api/crm/capture` and `/api/pf/[slug]/submit` (rate-limited, whitelisted, inbox-backed), `lib/crm/events.ts` (server events into the CRM inbox), `lib/cron/tick.ts` (retry loop), `docIO` stores, AES token storage in `lib/facebook/crypto.ts`, Control Center screens under `components/control/*`. | | We extend these; no rewrite. |

Root cause in one line: **the conversion is decided in the browser, after navigation, with no stored click identity.**

---

## 2. Target architecture

```
Ad click (fbclid / gclid / ttclid / epik / ScCid + utm_* + cx_* ad macros)
        |
   cx.js  (first-party, served from our domain / customer custom domain)
   - captures touch, sets first-party cookie, keeps retry outbox
        |  (same-origin POST, sendBeacon fallback)
        v
  /api/t/collect  ---> Touch store (visitor -> first/last touch)
        |
 Form submit (funnel, builder, embed iframe, 3rd-party form)
        v
  /api/t/lead  --(authoritative, awaited)-->  CRM inbox (existing)  +  Event store (event_id)
                                                       |
                                          Dispatcher (queue + retry, cron tick)
                                |        |        |        |        |
                              Meta    TikTok   Google   Pinterest  Snapchat
                                                       |
                                    Admin Dashboard: destinations, health, logs, test events, ROI
```

Principles:
1. **The server is the source of truth.** A lead is a conversion when the server has stored it, not when a page loaded.
2. **One `event_id` per conversion**, generated in the browser at submit time, reused by the browser pixel and every CAPI call, so platforms deduplicate.
3. **First-party everywhere**: script, collector and cookie on our domain (or the customer's custom domain), so blockers and ITP do less damage.
4. **Never lose a submission**: durable outbox in the browser, idempotent endpoint, retry queue on the server.

---

## 3. Phases

### Phase 1: Attribution capture and reliable lead submit (fixes the core gap)

**1.1 Tracking SDK `cx.js`** (new `public/t/cx.js`, source in `src/lib/tracking/sdk/`, built to a small ES5-safe file)
- On first load read URL params: `utm_source|medium|campaign|term|content`, `fbclid`, `gclid`, `gbraid`, `wbraid`, `ttclid`, `epik`, `ScCid`/`sc_click_id`, plus our own macros `cx_cid`, `cx_adset`, `cx_ad`, `cx_kw`, `cx_mt`, `cx_plc` (see 1.4).
- Store as **first touch** (never overwritten) and **last touch** (overwritten on new paid click). Cookie `cx_t` (first-party, 90 d) plus localStorage; mirror to the server (1.2) so Safari's 7-day JS-cookie cap does not matter.
- Build `_fbc` from `fbclid` (`fb.1.<ts>.<fbclid>`), read `_fbp`, `_ttp`, `_epik`, `_ga`, `_gcl_aw`.
- Public API: `cx.track(name, data)`, `cx.identify({email, phone})`, `cx.getTouch()`, and a `dataLayer` push (`cluvex_lead`, `cluvex_page_view`) so a customer's real GTM can also listen (see 2.4).

**1.2 Collector** (`src/app/api/t/collect/route.ts`, `publicRoute`-style, same limits as `/api/crm/capture`)
- Accepts `{vid, touch, page}`; issues/refreshes an **HttpOnly, server-set** first-party cookie `cx_id` (365 d) holding the visitor id (extends `lib/visitor/store.ts` `newVisitorId`/`publicVisitorId`; widen the key allow-list for `touch:*`).
- Stores touches in a new store `src/lib/tracking/touches.ts` (`docIO("tracking-touches", ...)`, capped, pruned in the cron tick). Records IP and user-agent at hit time.
- Same-origin only for funnels. Embeds use the signed route in Phase 2.

**1.3 Lead endpoint** (`src/app/api/t/lead/route.ts`)
- Replaces the fire-and-forget call in `landing.tsx`. Request: form answers + `event_id` + touch snapshot + consent. Response only after the lead is in the CRM inbox (`appendCapture` / `appendCaptureTo`, existing) and the event row exists.
- **Idempotent on `event_id`**: a retry returns success without creating a second lead.
- Extend `SourceMeta` and `sanitizeCapture` with a whitelisted `attribution` object: `{ firstTouch, lastTouch, clickIds, adIds: {campaign, adset, ad, keyword, matchType, placement}, fbp, fbc, ttp, ga }`. Show it on the lead card and in the lead list ("Source: Meta / Campaign X / Ad Y / keyword Z").
- Reuse `/api/pf/[slug]/submit` for builder pipeline forms: same attribution payload, same event path.

**1.4 Funnel form fix** (`components/funnel/landing.tsx`, `thank-you/page.tsx`)
- Remove the 800 ms `setTimeout`. On submit: generate `event_id`, **await** `/api/t/lead` (with a short timeout), put the payload in a localStorage outbox first, and navigate on success **or** after outbox write (the outbox re-sends on the thank-you page and any later page; `sendBeacon` on `pagehide`).
- Fire the browser pixel (Phase 3) from the opt-in page at the same instant, with the same `event_id`, so the pixel is no longer dependent on reaching page 2.
- Replace `?name=&email=&phone=` on the thank-you URL with a short-lived signed token `?lid=` resolved server-side (removes PII from URLs).
- Keep user-pasted base pixel code working (Tracking tab) and run it on the opt-in page too, not only the thank-you page.

**1.5 Ad URL builder** (Admin + reseller UI)
Generates the tracking suffix per platform so campaign/ad/keyword reach the lead without manual UTM work. Macro syntax must be **verified against each platform's current docs when building**; planned set:
- Google Ads: ValueTrack (`{campaignid}`, `{adgroupid}`, `{creative}`, `{keyword}`, `{matchtype}`, `{placement}`), set as the final URL suffix.
- Meta: dynamic URL parameters (`{{campaign.id}}`, `{{adset.id}}`, `{{ad.id}}`, names).
- TikTok / Pinterest / Snapchat: each platform's own URL macros; mapped into the same `cx_*` fields.
- Output: one copy-paste string per platform, plus an "audit" that checks a live landing URL carries the parameters.

**Acceptance (Phase 1):** a test click with `?gclid=...&utm_campaign=x&cx_kw=y` produces a CRM lead showing those values even after two page hops, a refresh, and a failed first request that succeeds on retry; exactly one lead per submit.

### Phase 2: Embedded forms, iframes and cross-domain

- **Embed loader** `public/t/embed.js`: `<script src="https://<app>/t/embed.js" data-form="<slug>" async></script>` renders the form in an iframe `https://<app>/embed/<slug>`.
- **Parent-to-iframe handshake** (`postMessage`, origin-checked against the form's allowed-domains list): parent sends `cx:init` with its URL, referrer, UTMs/click IDs, `_fbp/_fbc/_ttp/_ga` and its own visitor id. The iframe merges these into the touch (third-party cookies are blocked in iframes, so we never rely on them). Fallback when the handshake fails: the loader decorates the iframe `src` with a signed `cxid` token (link decoration).
- **Iframe-to-parent event**: after the server accepts the lead the iframe posts `cx:lead {event_id, ...}`; the loader pushes `cluvex_lead` to the parent's `dataLayer` and fires parent-side pixels with the same `event_id` (so the customer's GTM/pixels dedupe against our CAPI).
- **Cross-domain**: link decoration (`cxid`) on outbound links/forms between the customer's allow-listed domains and our funnel/custom domains; the collector reads `cxid` and attaches the existing visitor.
- **Framing policy**: `/embed/*` sends `Content-Security-Policy: frame-ancestors <workspace allow-list>`; every other route stays non-frameable. Add the headers in `next.config.ts` / `proxy.ts` (no framing headers exist today).
- **Third-party forms** (a customer's own HTML form on their site): optional `cx.js` mode with a **submit listener**: standard `submit` event, plus `fetch`/`XMLHttpRequest` response hooks and a thank-you-URL rule; fires `cx.track("lead")` only on a success signal (2xx or matched URL). Documented as best-effort; native Cluvex forms are the guaranteed path.

**Acceptance (Phase 2):** form embedded on a different domain inside an iframe, opened from a Meta ad with `fbclid`, creates a lead with the parent's URL/UTMs/`fbc`, the parent's `dataLayer` receives `cluvex_lead`, and Safari (third-party cookies off) behaves the same.

### Phase 3: Event store, dispatcher and platform connectors

**Data model** (new `src/lib/tracking/`, all `docIO` stores so they ride the existing InsForge sync; move to row tables if volume demands it):
- `destinations` (per workspace, plus optional platform-level defaults for the Admin): `{ id, platform, name, enabled, credentialsEnc, pixelId/datasetId, adAccountId, testCode, eventMap, consentRule }`. Secrets AES-encrypted with the same helper pattern as `lib/facebook/crypto.ts`; never returned to the browser (mask on read, as `toPublic` does).
- `events`: `{ id(event_id), workspaceId, leadId, name, value, currency, at, source(page|embed|api), userData(hashed), touch snapshot }`.
- `deliveries`: `{ eventId, destinationId, status(pending|sent|failed|skipped), attempts, nextAttemptAt, response, error }`.

**Dispatcher** (`src/lib/tracking/dispatch.ts`): enqueued from `/api/t/lead`; processed immediately (best effort) and by a new step in `lib/cron/tick.ts` for retries (exponential backoff, max attempts, dead-letter surfaced in Admin). Each destination isolated so one failing platform never blocks others. Respect consent: skip a destination when the lead has not consented where the workspace rule requires it.

**PII**: lowercase/trim then SHA-256 for email, phone (E.164), names, city, etc.; never send raw. Send `client_ip_address` and `client_user_agent` from the **original submit request**, not the dispatcher.

**Connectors** (`src/lib/tracking/connectors/*.ts`, one file each, same interface `send(event, destination) -> {ok, error}`):

| Platform | Endpoint | Auth | Dedup / click keys | Notes |
|---|---|---|---|---|
| Meta | `POST https://graph.facebook.com/<version>/<pixel_id>/events` | access token | `event_id` + `event_name`; `fbp`, `fbc`; hashed `em`, `ph`, `fn`, `ln` | `action_source: website`; `test_event_code` for the test tool; the Datasets listing in `lib/facebook/ads.ts` can pre-fill the pixel ID. |
| TikTok | `POST https://business-api.tiktok.com/open_api/v1.3/event/track/` | `Access-Token` header | `event_id` (+ event + pixel code); `ttclid`, `_ttp` | Dedup window 48 h API-to-API, merged with pixel within the documented window. |
| Google Ads | Google Ads API click-conversion upload (`uploadClickConversions`) with `gclid` / `gbraid` / `wbraid`; plus Enhanced Conversions for Leads (hashed email/phone) | OAuth via existing `lib/google` flow + developer token | `order_id` as dedup key | Needs the user's conversion action ID; conversions must be uploaded after the click and within the click-ID window. Confirm API version and developer-token access level at build time. |
| Pinterest | `POST https://api.pinterest.com/v5/ad_accounts/<ad_account_id>/events` (`?test=true` for testing) | conversion token or OAuth `ads:write` | `event_id`; `click_id` (`epik`); hashed `em` | Standard `lead` event; events sent later than 1 h are classed offline. |
| Snapchat | `POST https://tr.snapchat.com/v3/<pixel_id>/events?access_token=<token>` (`/events/validate` for testing) | access token | `event_id` ⇄ pixel `client_dedup_id`; `click_id` (`ScCid`); hashed email/phone | v2 is deprecated, build against v3 only. |

Standard event names are mapped per platform (`Lead` / `CompleteRegistration` / `SIGN_UP` / `lead`), editable per destination in the Admin. Verified against current vendor docs (Snap, Pinterest, TikTok) on 2026-12-07; Meta and Google field-level details to be re-checked against live docs during build, since Google's API versions change often.

**Acceptance (Phase 3):** one test submission fans out to all five test endpoints; each shows `sent` with the same `event_id`; pixel + CAPI for the same submit count once in Events Manager / Ads Manager dedup views; killing one platform's network leaves the others `sent` and the failed one retrying.

### Phase 4: Admin Dashboard (Control Center)

New screens under `app/(console)/control/tracking` using the existing `components/control/ui.tsx` kit and `adminRoute`:
1. **Destinations**: add/edit/disable the five platforms per workspace (or platform default), connection test button (uses each platform's test endpoint), event mapping, consent rule.
2. **Live event log**: last N events with `event_id`, lead, source, per-destination status, error text, **Resend** and **Test event** actions; filter by status/platform.
3. **Match quality / health**: percentage of events with click ID, `fbp/fbc`, hashed email, phone; failed-delivery rate; oldest pending; alerts when a token expires (Meta/Google/Pinterest refresh, Snap/TikTok token errors).
4. **Attribution report** (answers "which ad is working"): leads (and won leads/revenue when Sales Pipeline marks Won) grouped by platform -> campaign -> ad set -> ad -> keyword, with cost joined from the already-integrated Meta/Google ad accounts to show cost per lead.
5. **Offline-conversion feedback loop**: when a lead moves to Won in the pipeline (the `lead_won` path in `lib/crm/events.ts`), send a `Purchase`/value event to the same platforms so algorithms optimise for quality leads, not only form fills.
6. **Reseller view**: each reseller sees only their own destinations and events (workspace-scoped, like every `ambientDoc` store), gated by a new tool key `tracking` in `lib/admin/access.ts` `TOOLS` so the admin can switch it on/off and set quotas.

### Phase 5: Hardening, compliance, rollout

- Consent: tie to the existing consent checkbox and `ConsentRecord`; a region/consent switch decides whether to send `fbp/fbc/ttp` and hashed PII; honour opt-out.
- Abuse: rate limits like `/api/crm/capture`; bot honeypot (`website` field, as in `/api/pf`); validate `event_id` shape; max body size; `Origin`/signed-token checks on embeds.
- Observability: structured logs per delivery; a `/api/t/health` check; alert on dispatcher backlog.
- Rollout: feature flag per workspace; shadow mode (record + dispatch to test endpoints only) for a week; compare server-counted leads vs pixel-counted leads in the report to prove the gap closed; then go live per platform.
- Data retention: prune touches/events/deliveries on a schedule in `cron/tick.ts`.

---

## 4. Files to add or change

**New**
- `src/lib/tracking/{touches,events,destinations,dispatch,hash,consent}.ts`
- `src/lib/tracking/connectors/{meta,tiktok,google-ads,pinterest,snapchat}.ts`
- `src/lib/tracking/sdk/*` -> `public/t/cx.js`, `public/t/embed.js`
- `src/app/api/t/{collect,lead,health}/route.ts`, `src/app/embed/[slug]/page.tsx`
- `src/app/api/control/tracking/*` (destinations, events, resend, test, report)
- `src/app/(console)/control/tracking/page.tsx`, `src/components/control/tracking/*`
- Tests: `src/lib/tracking/__tests__/*` (hashing, idempotency, dedupe, each connector against recorded fixtures, retry/backoff)

**Change**
- `components/funnel/landing.tsx` (submit flow), `app/f/[slug]/thank-you/page.tsx` (token instead of PII, pixel on opt-in too)
- `components/pipeline/{types,store}.ts` (`SourceMeta.attribution`, `submitLead`)
- `lib/crm/store.ts` (`sanitizeCapture` whitelist), `app/api/pf/[slug]/submit/route.ts`
- `lib/visitor/store.ts` (server-set visitor cookie reuse; new key kinds)
- `lib/cron/tick.ts` (dispatcher step + pruning), `lib/admin/access.ts` (`tracking` tool key)
- `next.config.ts` / `proxy.ts` (embed framing headers; `/api/t/*` and `/embed/*` must pass `gateAgencyApi`/`gateConsole` as public)
- `components/builder/tracking.ts` (run base code on opt-in; expose `dataLayer`)
- `src/lib/__tests__/route-coverage.test.ts` conventions: new public routes use `publicRoute`, owner routes use `ownerRoute`.

## 5. Risks and decisions needed

1. **Single-writer store guard**: tracking writes are high-volume and would collide with the "one instance" rule in `lib/insforge/doc-store.ts`. Recommend giving `events`/`deliveries`/`touches` their own InsForge **row tables** (new migration) instead of one JSON document; settings stay in `docIO`.
2. **Google Ads access**: needs a developer token and a conversion action; approval time can block go-live. Fallback: send via GA4 Measurement Protocol or import offline conversions by CSV until approved.
3. **Platform credentials**: who owns the tokens, the Company (shared) or each reseller? Plan assumes per-workspace tokens with optional Company defaults.
4. **Consent regime** for EU/India leads: confirm the default (send only with consent vs send with hashed data and rely on the platforms' own consent signals).
5. **Third-party forms** can only be best-effort; native forms/embeds are the guaranteed path. Decide whether to offer a "webhook in" endpoint for customers' own form tools.
6. **Existing pasted pixel code** keeps running alongside; dedup depends on `event_id`, so the SDK must expose the id to that code (`window.cx.lastEventId`) and document the Meta `eventID` / TikTok `event_id` / Snap `client_dedup_id` / Pinterest `event_id` mapping.

## 6. Suggested order and size

| Phase | Outcome | Rough effort |
|---|---|---|
| 1 | No lost leads; every lead carries campaign/ad/keyword | 1.5-2 weeks |
| 2 | Embeds, iframes, cross-domain | 1-1.5 weeks |
| 3 | Event store + five CAPI connectors | 2 weeks |
| 4 | Admin dashboard + attribution report + Won feedback | 1.5-2 weeks |
| 5 | Hardening, consent, rollout | 1 week |

Ship Phase 1 first: it closes the data gap on its own and everything else builds on its `event_id` and touch store.
