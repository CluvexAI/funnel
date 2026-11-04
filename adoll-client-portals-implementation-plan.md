# Implementation Plan — Client Portals

**Product:** Adoll — Reselling Platform (Business Suite)
**Module:** Apps → **Client Portals** (agency creates a branded portal for a client business: customer shop, private owner dashboard, WhatsApp store, installable business app)
**Version:** 1.0 (consolidates the revised v2 plan and the portal-card screenshot)
**Last updated:** October 26, 2026
**Related docs:** `adoll-implementation-plan-v2.2.md` (§5.2 Apps/credits, §5.5 Reselling Program, §5.1 white-label branding, §6 entitlements)

> **Scope note:** This plan is based on the revised Client Portals plan you supplied (snapshot picker, address step, details form, owner workspace, billing, notifications, domains) **plus the portal-card screenshot** reviewed here (Due banner, shop link, owner dashboard link, custom link name, access code, Pause/Archive/Delete). The snapshot-picker modal and address/details screens are described in the supplied plan; I could not re-inspect those screenshots, so items drawn only from the text are marked **(from plan)**.

---

## 1. Purpose and outcome

An agency (the reseller) can create a **Client Portal** for a local business in a few steps:

1. Pick a **Snapshot** (ready-made portal configuration), find the business address, fill the company details, submit.
2. The platform **charges 1,500 credits (1 year)**, creates the portal, applies the snapshot, generates the **shop link, owner link and access code**, and sends them to the client by **email and WhatsApp**.
3. The agency manages each portal from a **portal card** (copy/open links, change link name, show/hide/change/reset access code, pause, archive, delete, pay).
4. The business owner opens the private owner link, enters the access code and gets a **workspace** to run their **WhatsApp store** and their **installable business app (PWA)**; customers use the public **shop link**.

**Success looks like:** an agency creates a working restaurant portal in under 5 minutes; the owner is taking WhatsApp orders and has the app installed from a QR code the same day; billing and security are predictable and auditable.

---

## 2. Evidence from the portal-card screenshot

| Element observed | Meaning | Requirement |
|---|---|---|
| Header banner: **"Due 1,500 credits · pay within 30 days (by Nov 27, 2026) or it freezes"** with **Pay 1,500 · 1 year** button | A portal can exist in a **Due** state with a 30-day grace period; payment buys one year | Implement the Due → Paid/Frozen billing lifecycle (§8). Earlier screens show Build Credits of **1,240** (< 1,500), which explains a Due creation when balance is insufficient. |
| Portal title **Anushree's Fine Dine** with initials avatar "AN", badge **DUE · 30D LEFT**, **Edit** link, tag **Restaurant & Food** | Card shows business identity, billing badge with countdown, niche tag | Status badges + countdown; Edit opens details form |
| **CUSTOMER SHOP LINK · GIVE TO BUYERS** `https://cluvex.in/shop/anushrees-fine-dine` with **Copy** and open icons; helper: *"Buyers only see the shop & checkout — never orders, customers or business data. Installs as the shop app."* | Public shop is isolated; it is also the install target for the PWA | Strict data separation (§9), PWA served from the shop URL (§11) |
| **OWNER DASHBOARD · PRIVATE** `https://cluvex.in/p/anushrees-fine-dine` with Copy/open | Private owner workspace at `/p/{slug}` | Access-code gate and session (§9) |
| **CUSTOM LINK NAME** `/p/anushrees-fine-dine` with **Change** | Slug can be changed | Slug validation, uniqueness, redirects, link-change notifications |
| **ACCESS CODE** `1 3 8 7` with eye icon, **Change code**, **Reset** | 4-digit code visible to the agency owner (toggle hide/show), changeable and resettable | Reveal control, audit, strength rules (§9) |
| **Pause** (amber), **Archive** (greyed), **Delete** (red) | Lifecycle actions; Archive appears **disabled** in this state | Define state rules: e.g. archive only after pause (§5.3) |
| Left nav: *Dashboard, Tools, Reselling Program, Apps (active), Training, Support, Notifications*; header **Total income ₹1,15,499** | Portals live under **Apps** and relate to Reselling Program economics | Entitlement, credits and reselling integration (§13) |

---

## 3. Key decisions and assumptions (confirm)

| # | Topic | Decision used in this plan |
|---|---|---|
| D1 | **Due state** | **Keep** (it is visible in the UI). If balance ≥ 1,500 at creation → charge immediately (Active, term 1 year). If balance < 1,500 → create as **Due** with a 30-day grace; unpaid after grace → **Frozen**. |
| D2 | Business app | **PWA** (installable web app via QR, no app-store listing). Native Android/iOS builds are a separate, later project. |
| D3 | WhatsApp | **WhatsApp Business Platform (Cloud API)** behind a provider-agnostic adapter so a BSP can be swapped in. |
| D4 | Snapshot format | Define a versioned JSON schema (§12) now; align to the real attached snapshot file once supplied. |
| D5 | Access code | Default **6 digits** for new portals (4 digits allowed by agency setting, matching the current UI), with lockout, rate limits and first-login change prompt (§9). |
| D6 | Code storage | Hash for validation **and** encrypted copy for agency reveal (KMS-managed key), as requested; reveal is permissioned and audit-logged. |
| D7 | Credits | 1,500 credits per portal per year, configurable in a pricing table (not hard-coded). |
| D8 | Customer payments in shop | Start with **order capture + pay on delivery/pickup + UPI/payment link** options; full online gateway checkout is a later phase (Open Decision). |
| D9 | Stack | Align with the platform stack (React/Next.js, Node, PostgreSQL, Redis queue, S3) unless you specify otherwise. |

---

## 4. User flows

### 4.1 Agency: create a portal
1. **Client Portals** page → list of portals (cards) + **+ New Client Portal**.
2. **Select Snapshot** modal *(from plan)*: tabs **Snapshot Templates**, **My Snapshots**, **Imported Snapshots**; search; first card **Blank Snapshot**; hover actions **Select & continue** and **Setup guide**.
3. **Find address:** Google Places autocomplete with map preview, or **Add manually** *(from plan)*.
4. **Company details:** first/last name, email, business name, niche, phone, website, time zone, address fields (prefilled), **Include sample data** toggle, account type *(from plan)*.
5. **Submit** → create transaction (§7.3) → card appears with shop link, owner link, access code and status; notifications queued.
6. Card shows **Due** banner if created without enough credits.

### 4.2 Agency: manage from the card
Copy/open links · Edit details · Change link name · Show/hide, change or reset access code · Resend links · Pay/renew · Pause/Resume · Archive/Restore · Delete (soft) · view delivery status of email/WhatsApp.

### 4.3 Business owner
Receives **link** and **code** (separate messages) → opens `/p/{slug}` → enters code → **first-login prompt to change code** and confirm contact → workspace: profile, products/menu, orders, customers, WhatsApp store, app (PWA + QR), settings.

### 4.4 Customer (buyer)
Opens `/shop/{slug}` (or scans table/poster QR) → browses menu/products → adds to cart → places order (checkout) → receives confirmation (on page, WhatsApp/SMS/email as configured) → can **install the shop app** (Add to Home Screen).

---

## 5. Portal card and lifecycle

### 5.1 Card anatomy (as observed)
```
[Due banner: Due 1,500 credits · pay within 30 days (by {date}) or it freezes   [Pay 1,500 · 1 year]]
[AN] Anushree's Fine Dine   [DUE · 30D LEFT]                                     Edit
     Anushree's Fine Dine · tag: Restaurant & Food
┌ CUSTOMER SHOP LINK · GIVE TO BUYERS ───────────────────────────┐
│ https://nextcom.in/shop/anushrees-fine-dine      [Copy] [↗]    │
│ Buyers only see the shop & checkout — never orders, customers  │
│ or business data. Installs as the shop app.                    │
└────────────────────────────────────────────────────────────────┘
┌ OWNER DASHBOARD · PRIVATE ─────────────────────────────────────┐
│ https://nextcom.in/p/anushrees-fine-dine         [Copy] [↗]    │
└────────────────────────────────────────────────────────────────┘
┌ CUSTOM LINK NAME ─ /p/anushrees-fine-dine                [Change]┐
┌ ACCESS CODE ─ 1 3 8 7  (👁 hide/show)  [Change code] [Reset]    ┐
[Pause]                                           [Archive] [Delete]
```
Additions recommended: **QR code** button (shop QR/poster), **Resend links**, notification status chip (Email ✓ / WhatsApp ✓ / failed), **Custom domain** row (later phase), **Last owner login**, and a "Portal health" line (WhatsApp connected? app published? products count).

### 5.2 Status model
`Active` · `Due` (grace) · `Frozen` (unpaid after grace; shop unavailable) · `Paused` (manual; shop shows "temporarily closed") · `Archived` · `Deleted` (soft).
Badges: **DUE · 30D LEFT** (amber), **FROZEN** (red), **PAUSED** (amber outline), **ACTIVE** (emerald, optional), **ARCHIVED** (grey).

### 5.3 Action rules
| Action | Allowed when | Effect |
|---|---|---|
| **Pay / Renew** | Due, Frozen, or within 60 days of term end | Deduct 1,500 credits, extend term by 1 year, clear Due/Frozen, unfreeze |
| **Pause** | Active/Due | Shop and owner workspace show maintenance state; WhatsApp bot replies with "closed" message (configurable); data retained; no billing pause (term continues) unless configured |
| **Resume** | Paused | Restores service |
| **Archive** | **Paused** (observed disabled until then) | Hides from active list; shop offline; restorable; counts toward storage retention |
| **Restore** | Archived | Returns to Paused |
| **Delete** | Paused or Archived (confirm by typing name) | Soft delete for 30 days then purge; credits **not refunded** by default; links disabled immediately |
| **Change link name** | Active/Paused/Due | Validates slug; keeps **redirect from old slug for 90 days**; notifies owner; updates QR/app install URL |
| **Change/Reset code** | Any non-deleted | Invalidates owner sessions; optionally notifies owner |
| **Resend links** | Any non-deleted | Re-queues email/WhatsApp (rate limited) |

---

## 6. Functional requirements

| ID | Requirement |
|---|---|
| CP-1 | Portal creation is **atomic**: validation → credit check/charge (or Due creation) → slug and code generation → snapshot application → commit; notifications queued **after** commit; any failure before commit charges nothing. |
| CP-2 | Slugs are unique, lowercase `a-z0-9-`, 3–40 chars, no reserved words (`admin`, `api`, `shop`, `p`, `www`…); collisions get numeric suffix; changes keep 90-day redirects. |
| CP-3 | Access code: generated randomly (CSPRNG), default 6 digits (4 allowed by setting), no trivial patterns (0000, 1234) on generation and change. |
| CP-4 | Code is stored as **hash** (validation) and **AES-256-GCM encrypted copy** (reveal) with the key in KMS/secrets manager; reveal requires agency owner permission, re-authentication for sensitive roles, rate limit and audit entry. |
| CP-5 | Owner login: code entry → signed, HTTP-only, SameSite cookie session (default 12 h, "remember this device" 30 days); change/reset invalidates sessions. |
| CP-6 | Brute-force protection: lock 15 min after 5 failures (per portal and per IP), CAPTCHA after 3, owner notified of lockouts, agency alert after repeated lockouts. |
| CP-7 | The public shop exposes only catalog, cart and checkout endpoints; **no endpoint** on `/shop/*` returns orders, customers, owner data or admin config (verified by automated authorization tests). |
| CP-8 | Credits: charge 1,500 (configurable `portal_price_credits`) via a **ledger transaction with row locking and idempotency key**; insufficient balance → Due creation per D1; renewal and reminder schedule per §8. |
| CP-9 | Snapshot applied on creation by **cloning** config (pages, shop layout, app layout, WhatsApp flow, categories, sample data if toggled); later snapshot edits do not alter existing portals. |
| CP-10 | Notifications: email + WhatsApp with links; code sent as a **separate message**; delivery tracked; fallback and **Resend** available. |
| CP-11 | Import/export Snapshots with validation, size limits, unsafe-content scan, preview, and version compatibility. |
| CP-12 | Owner workspace modules (profile, catalog/menu, orders, customers, WhatsApp store, app builder, settings) are available behind the code gate. |
| CP-13 | WhatsApp store connects a business number via Cloud API, syncs the catalog, captures orders into the portal, and notifies the owner. |
| CP-14 | App builder generates a **per-portal PWA** (manifest + service worker) served from the shop URL, with install page, **QR code** and printable poster. |
| CP-15 | Frozen/Paused/Archived portals serve a branded "unavailable" page and stop WhatsApp automation (configurable message) without deleting data. |
| CP-16 | All lifecycle, billing, code and link events are audit-logged and visible to the agency. |
| CP-17 | Custom domains (later): domain table, DNS verification, automated SSL, host-based routing. |
| CP-18 | Multi-tenancy: every query scoped by `agency_id` and `portal_id`; agencies can never see other agencies' portals. |

---

## 7. Architecture and APIs

### 7.1 Components
```
Agency Console (Apps → Client Portals)          Public edges
  Portal list/card · Snapshot picker · Billing  ├ /shop/{slug}   (buyer shop + PWA + checkout)
        │                                        └ /p/{slug}      (owner gate → workspace)
        ▼
Portals Service ── Snapshot Service ── Billing/Credits Service (ledger)
   │   │               │                     │
   │   └ Notification Service (email, WhatsApp, queues, delivery log)
   ├ Owner Workspace API (catalog, orders, customers, settings, app builder)
   ├ WhatsApp Service (Cloud API adapter, webhooks, catalog sync, templates)
   ├ Domain Service (later: DNS verify, SSL, host routing)
   └ Audit/Observability · Secrets/KMS · Object storage (media, QR, manifests)
```

### 7.2 Endpoints
| Endpoint | Purpose |
|---|---|
| `GET /snapshots?tab=&q=` · `GET /snapshots/:id` · `GET /snapshots/:id/guide` | List, search, details, setup guide |
| `POST /snapshots/import` · `GET /snapshots/:id/export` · `POST /snapshots/from-portal/:portalId` | Import/export/save portal as "My Snapshot" |
| `POST /client-portals` | Create portal (idempotent) |
| `GET /client-portals` · `GET /client-portals/:id` | List/get |
| `PATCH /client-portals/:id` | Edit details; change slug (`/slug`) |
| `POST /client-portals/:id/code/change` · `/code/reset` · `/code/reveal` | Access-code management (reveal audit-logged) |
| `POST /client-portals/:id/pause` · `/resume` · `/archive` · `/restore` · `DELETE …` | Lifecycle |
| `POST /client-portals/:id/pay` | Renew / pay Due |
| `POST /client-portals/:id/resend-links` · `GET …/notifications` | Notifications |
| `POST /p/:slug/auth` · `POST /p/:slug/logout` | Owner code gate / sessions |
| `GET/PATCH /p/:slug/profile` · `/products` · `/orders` · `/customers` · `/settings` | Owner workspace |
| `POST /p/:slug/whatsapp/connect` · `/catalog/sync` · `/templates` · webhook `POST /webhooks/whatsapp` | WhatsApp store |
| `POST /p/:slug/app/publish` · `GET /p/:slug/app/qr` · `GET /p/:slug/app/poster` | App builder |
| `GET /shop/:slug` · `/shop/:slug/menu` · `POST /shop/:slug/cart` · `/checkout` · `GET /shop/:slug/manifest.webmanifest` · `/sw.js` | Public shop and PWA assets |
| `POST /client-portals/:id/domains` · `/domains/:id/verify` | Custom domains (later) |

### 7.3 Create transaction (`POST /client-portals`)
1. Validate input; verify snapshot access for the agency; require `Idempotency-Key`.
2. Begin DB transaction; **lock** the agency credit row.
3. If balance ≥ price → deduct, write `credit_ledger` (charge) and set `term_start/term_end` (+1 year), billing state **paid**; else billing state **due** with `grace_ends_at = now + 30 days`.
4. Generate slug (collision handling, reserved words) and access code (hash + encrypted copy).
5. Clone snapshot config into portal records; seed sample data if enabled.
6. Commit; **enqueue** notifications (email, WhatsApp) and return the portal plus `notifications_pending`.
7. On any failure before commit → rollback (no charge); duplicate requests with the same key return the first result.

---

## 8. Billing, credits and renewal

| State | Condition | Behaviour |
|---|---|---|
| **Paid** | Term active (`term_end` in future) | Normal service |
| **Due** | Created/renewed without sufficient credits, within grace | Banner "Due 1,500 credits · pay within 30 days (by {date}) or it freezes", **Pay** button, countdown badge; service continues |
| **Frozen** | Grace expired unpaid or term ended unpaid | Shop and owner workspace unavailable (branded message), WhatsApp automation paused, data retained; **Pay** restores instantly |
| **Refunded/Cancelled** | Not default | Admin-only adjustments in ledger |
- **Reminders:** at 30, 7 and 1 days before `grace_ends_at`/`term_end`, and on freeze/renew, to the agency (in-app + email), optionally to the owner for freeze notices.
- **Renewal:** manual **Pay** (default); optional **auto-renew** when credits are available (agency setting); renewal deducts price again and extends by one year from `term_end`.
- **Ledger:** `credit_ledger` rows for charge/renewal/refund/adjustment with `balance_after`, `portal_id`, `actor`, `idempotency_key`; the portal's `portal_billing` is derived from it.
- **Price configuration:** `portal_pricing` table (credits, term, effective dates) so promotions and tiers need no deploy.
- **Reselling integration:** each portal links to the agency's **client** record (Reselling Program) for reporting; commission rules (if any) are defined in the reseller economics table, not here (Open Decision).
- **Delete/archive:** no automatic refund; frozen/archived portals keep data for a retention period (default 90 days after term end, then purge with warnings).

---

## 9. Access code, sessions and security

**Code design**
- Default **6 digits** (agency can allow 4 to match the current UI); CSPRNG; blocklist of weak patterns; owner is **prompted to change the code on first login** (agency still sees the new one only if "agency can reveal" is enabled).
- **Agency reveal** (eye icon): hidden by default, reveal requires `portals.reveal_code`, re-auth for non-owner agency staff, auto-hides after 30 s, every reveal audit-logged (who/when/IP); decrypted value never logged or sent to analytics.
- **Transparency:** because the agency can see the client's code, the owner onboarding message states that the agency manages access; a setting lets the owner **take exclusive control** (agency can reset but not reveal).

**Gate and sessions**
- Rate limit: 5 attempts → 15-minute lock per portal; IP/slug limits; CAPTCHA after 3 failures; lockout notification to owner; progressive delays.
- A 4-digit code has only 10,000 combinations; therefore lockouts, device binding ("remember this device") and optional **email/WhatsApp one-time verification** on new devices are required for any portal using 4 digits.
- Session cookie: signed, HTTP-only, Secure, SameSite=Lax/Strict, rotation on login, revocation on code change/reset/pause.
- CSRF protection on workspace mutations; CORS limited to the portal host.

**Data separation**
- Public shop endpoints use a **separate API surface and DB role** with read-only access to catalog tables and write access to cart/orders (create only) — no joins exposing owner data.
- Row-level security on `portal_id` and `agency_id`; automated tests assert no cross-tenant or shop-to-owner leakage (IDOR tests).

**Other controls**
- Encryption: AES-256-GCM for the stored code and any integration secrets (WhatsApp tokens), keys in KMS with rotation; TLS everywhere; secrets never in logs.
- Notifications send **link and code in separate messages** and never include the code in URLs.
- Snapshot import scanning (no scripts, external executable URLs, unexpected domains), size and schema validation.
- Audit log (immutable) for creation, billing, slug/code changes, reveals, pause/archive/delete, imports, WhatsApp connection, domain changes.
- Privacy: customer PII (names, phone, addresses) stored per portal with retention settings; data export/deletion tools; DPDP/GDPR-aligned notices; WhatsApp opt-in recording.

---

## 10. Owner workspace modules

| Module | Details |
|---|---|
| **Business profile** | Name, logo, colours, hours, address/map, contacts, social links, tax/GST info (optional), delivery/pickup options |
| **Menu / catalog** | Categories, items (name, description, price, image, veg/non-veg tags, availability, variants/add-ons, stock), bulk import (CSV/Excel), sample data from snapshot |
| **Orders** | Live order board (New → Confirmed → Preparing → Ready → Delivered/Cancelled), customer details, payment status, notes, print/KOT view, status notifications to customers |
| **Customers** | Contact list from orders/WhatsApp, order history, tags, opt-in status, export |
| **WhatsApp store** | Connect number, catalog sync, bot flow (menu, cart, order), templates, inbox of conversations, order alerts to owner |
| **Business app** | Theme, icon, name, home layout, publish PWA, install QR/poster, install analytics |
| **Settings** | Change access code, notification preferences, payment options, operating hours, delivery zones/charges, team members (later), data export |
| **Analytics** | Orders, revenue, top items, repeat customers, traffic (shop visits, installs, WhatsApp conversations) |
Restaurant-specific snapshot features: **table QR ordering**, dine-in/pickup/delivery selector, opening-hours enforcement, prep-time estimates, UPI payment link/QR.

---

## 11. WhatsApp store and Business app (PWA)

### 11.1 WhatsApp store
- **Connection:** Embedded Signup / manual connect via **WhatsApp Business Platform (Cloud API)** (or BSP via adapter); store `waba_id`, phone number ID, tokens (encrypted); verify business display name.
- **Catalog:** product sync from portal catalog to WhatsApp catalog (create/update/delete, image requirements), error reporting per item.
- **Conversation flow:** greeting → menu/catalog → cart → address/pickup → payment option → order summary → confirmation; orders created in the portal; owner notified (WhatsApp + dashboard + sound alert).
- **Messaging rules:** customer-initiated conversations (24-hour service window) allow free-form replies; outbound/outside-window messages require **approved templates**; template creation/approval tracked in the workspace; opt-in recorded; STOP/opt-out honoured; quality rating and messaging limits monitored.
- **Approval lead time:** WhatsApp business verification and templates can take days to weeks — **start applications in week 1**.
- **Failure modes:** token expiry, number disconnected, catalog rejection, template rejected → surfaced as health alerts with fix steps.

### 11.2 PWA business app
- **Generation:** per-portal `manifest.webmanifest` (name, short name, icons 192/512 + maskable, theme/background colour, `start_url=/shop/{slug}/?source=pwa`, `scope=/shop/{slug}/`, display standalone) and a **service worker** (cache shell, menu data with stale-while-revalidate, offline fallback page, update on new publish).
- **Install experience:** install page and in-shop banner; Android Chrome shows install prompt; iOS Safari requires "Add to Home Screen" so the page shows step-by-step visuals; install analytics (prompt shown, accepted).
- **Publish:** creates a stable install URL, **QR code** (SVG/PNG) and **printable poster** (PDF/PNG with business name, QR and instructions), regenerated if slug/domain changes.
- **Features v1:** menu browsing, cart, order tracking, saved customer details, call/WhatsApp buttons, share link; **push notifications** (Web Push) as a later enhancement (limited on iOS).
- **Limits to communicate:** not listed in app stores; iOS capabilities differ; native builds are out of scope.

---

## 12. Snapshots (templates) — import and export

**Provisional schema (align to the real file)**
```json
{
  "schema_version": 1,
  "name": "Restaurant & Food — Starter",
  "category": "restaurant",
  "thumbnail": "https://…",
  "setup_guide_url": "https://…",
  "shop": { "theme": {…}, "pages": [...], "layout": {…} },
  "app": { "name": "{{business_name}}", "icon": "…", "theme": {…}, "home": [...] },
  "whatsapp": { "greeting": "…", "flow": [...], "templates": [...] },
  "catalog": { "categories": [...], "items": [...] },          // sample data (optional)
  "variables": ["business_name", "phone", "address", "hours"]
}
```
- **Tabs:** *Snapshot Templates* (system, curated), *My Snapshots* (saved from an agency's portals), *Imported Snapshots* (uploaded files).
- **Import:** upload `.json`/`.zip` → size/type checks → schema + version validation → unsafe-content scan → preview → save as Imported; migrate older versions automatically.
- **Export:** download from a snapshot or from a portal ("Save as snapshot"); excludes customer data, orders, secrets, WhatsApp tokens.
- **Variables:** placeholders replaced from the details form (business name, phone, address, hours, logo).
- **Setup guide:** link or embedded markdown/video per snapshot.
- **Governance:** system snapshots versioned; agencies cannot edit system snapshots, only clone.

---

## 13. Notifications

- Queue workers (BullMQ/SQS) with retries, backoff and dead-letter; **notification_log** per message (channel, template, recipient, provider ID, status, error, timestamps).
- **Email:** welcome with owner link + shop link (agency-branded sender/footer); separate email for the access code; reminders and freeze notices.
- **WhatsApp:** approved utility templates for "your portal is ready" (link) and a second message for the code; if opt-in/template/delivery fails → fall back to email and flag the card.
- **Triggers:** portal created, links resent, code changed/reset, slug changed, due reminders (30/7/1), frozen, renewed, paused/resumed, WhatsApp store connected/disconnected, new order (owner), lockout alerts.
- **Agency notifications:** in-app notification centre and email for billing and security events.
- **Templates** localised (English first; Hindi/regional later), editable per agency within approval rules.

---

## 14. Custom domains (later phase; schema now)

- Agency/owner adds `shop.clientbusiness.com` (and optionally owner portal host). UI shows **CNAME target** and **TXT verification** record.
- Background job verifies DNS, then issues SSL (options: Cloudflare for SaaS, Caddy on-demand TLS, or ACME with certificate manager).
- **Routing:** resolve `Host` header via `portal_domains`; default `nextcom.in/shop/{slug}` and `/p/{slug}` keep working (redirect optional).
- Updates required: PWA manifest `start_url/scope`, cookies/CORS, QR codes, WhatsApp links, canonical URLs; domain takeover protection when DNS is removed; renewal monitoring and alerts.

---

## 15. Data model

```sql
snapshots ( id, name, category, thumbnail_url, setup_guide_url, type,          -- system|mine|imported
            owner_id NULL, schema_version, config_json JSONB, is_active, created_at, updated_at );

client_portals (
  id UUID PK, agency_id, snapshot_id, snapshot_version,
  first_name, last_name, email, business_name, niche, phone, website, timezone,
  address, city, state, country, zip, lat, lng, google_place_id,
  include_sample_data BOOLEAN, account_type,
  slug UNIQUE, previous_slugs JSONB,                                          -- redirects
  status,                                                                     -- active|paused|archived|deleted|frozen
  access_code_hash, access_code_enc, code_digits SMALLINT, code_changed_at,
  code_failed_attempts, code_locked_until, owner_first_login_at, agency_can_reveal BOOLEAN,
  client_id NULL,                                                             -- Reselling Program link
  created_by, created_at, updated_at, deleted_at
);

portal_billing ( portal_id PK, credits_amount, state, term_start, term_end, grace_ends_at, auto_renew,
                 last_ledger_id, last_reminder_at );
credit_ledger ( id, agency_id, portal_id NULL, amount, type, balance_after, idempotency_key UNIQUE, actor_id, created_at );
portal_pricing ( id, name, credits, term_months, effective_from, effective_to );

portal_sessions ( id, portal_id, device_hash, ip, user_agent, created_at, expires_at, revoked_at );
portal_audit ( id, portal_id, agency_id, actor_type, actor_id, action, details JSONB, ip, created_at );

portal_domains ( id, portal_id, hostname, type, verification_token, status, ssl_status, verified_at, created_at );

portal_whatsapp_stores ( portal_id PK, wa_number, waba_id, phone_number_id, catalog_id, token_enc, status, config_json, last_sync_at, health JSONB );
whatsapp_templates ( id, portal_id, name, category, language, body, status, rejection_reason );
portal_apps ( portal_id PK, app_name, icon_url, theme_json, manifest_json, install_url, qr_code_url, poster_url, published_at, version );

-- Owner workspace data
portal_products ( id, portal_id, category_id, name, description, price, currency, image_url, tags, variants JSONB, stock, is_available, position );
portal_categories ( id, portal_id, name, position );
portal_customers ( id, portal_id, name, phone, email, channel, opted_in BOOLEAN, notes, created_at );
portal_orders ( id, portal_id, customer_id, channel,                         -- web|whatsapp|app|table_qr
                items JSONB, subtotal, tax, delivery_fee, total, payment_method, payment_status,
                fulfillment_type, address JSONB, status, notes, created_at, updated_at );
portal_settings ( portal_id PK, hours JSONB, delivery JSONB, payments JSONB, notifications JSONB, branding JSONB );

notification_log ( id, portal_id, agency_id, channel, template, recipient, status, provider_message_id, error, created_at, delivered_at );
```
**Indexes:** `client_portals(agency_id, status)`, `client_portals(slug)`, `portal_orders(portal_id, status, created_at)`, `credit_ledger(agency_id, created_at)`, `portal_sessions(portal_id, expires_at)`.
**Security:** access code columns only readable by the Portals Service role; shop service role has no access to `access_code_*`, orders (read), customers or settings secrets.

---

## 16. Phased delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **1** | Schema, snapshot listing, Select Snapshot modal (tabs, search, hover actions, Blank snapshot) | 4 days |
| **2** | Google Places step, map, manual address | 3 days |
| **3** | Details form, create transaction, slug and code generation, credit ledger, Due state | 5 days |
| **4** | Portal card per screenshot (links, copy/open, custom link name, access code show/hide/change/reset, Pause/Archive/Delete, Due banner/Pay) | 4 days |
| **5** | Notification service (email + WhatsApp templates, delivery log, resend) | 4 days |
| **6** | Code gate, sessions, rate limiting/lockout, audit log, encryption/KMS | 4 days |
| **7** | Snapshot import/export, validator, My Snapshots | 4 days |
| **8** | Owner workspace foundation: profile, catalog/menu, orders, customers, public shop + checkout | 8 days |
| **9** | WhatsApp store: connect number, catalog sync, order flow, templates | 8–10 days |
| **10** | PWA app builder: manifest/service worker, install page, QR + poster | 6–7 days |
| **11** | Billing jobs: reminders, freeze, renewal, auto-renew | 3 days |
| **12** | Custom domains: verification, SSL, host routing | 5–6 days |
| **13** | QA, security review, load testing, deployment | 5 days |
| **Total** | | **≈ 10–12 weeks for one developer; 6–8 weeks with frontend + backend in parallel** |

**Release strategy:** *Release 1* (Phases 1–7 and 11, ≈ 4 weeks) delivers creation, card, notifications, code gate and billing. *Release 2* (Phase 8–10) delivers the owner workspace, WhatsApp store and PWA app. *Release 3* (Phase 12) adds custom domains. Start **WhatsApp Business verification/template approval in week 1**.

---

## 17. Testing checklist

- **Creation:** every snapshot type (system, mine, imported, blank) with/without sample data; slug collisions and non-English names; address autocomplete (typos, manual entry, API failure).
- **Credits:** exact balance, insufficient balance (Due path), simultaneous creations, failure mid-transaction (no charge), duplicate submit with same idempotency key, ledger accuracy.
- **Card actions:** copy/open links, change slug (redirect old link), show/hide/change/reset code (sessions invalidated), pause/resume, archive only when paused, delete confirmation and soft-delete behaviour, Pay on Due/Frozen portals.
- **Security:** wrong-code attempts and lockout, CAPTCHA, reveal permissions and audit log, session cookie flags, CSRF, IDOR across portals and agencies, shop API cannot access orders/customers/owner data, encryption key rotation.
- **Notifications:** email bounce, WhatsApp opt-in/template rejection, fallback to email, resend, separate code message, delivery status display.
- **Snapshots:** malformed/malicious import, version migration, export contains no secrets or customer data.
- **WhatsApp:** connect/disconnect, catalog sync errors, order flow end-to-end, 24-hour window behaviour, template approval handling, STOP.
- **PWA:** install on Android Chrome and iOS Safari from QR, offline fallback, update after publish, scope correctness, QR/poster output.
- **Billing jobs:** reminders at 30/7/1 days, freeze at grace end, renewal, unfreeze on payment.
- **Domains:** wrong/correct DNS, SSL issuance and renewal, host routing, takeover protection.
- **Non-functional:** shop p95 < 500 ms, owner workspace p95 < 800 ms, load test 500 concurrent shop visitors per portal burst, backup/restore drill, accessibility (WCAG AA) for shop and workspace.

---

## 18. Acceptance criteria

1. An agency can create a portal from any snapshot type and the **portal card matches the observed layout** (Due banner when applicable, shop link, owner link, custom link name, access code, Pause/Archive/Delete).
2. Creation is atomic and idempotent; with sufficient credits **1,500 are deducted and a ledger row written**; with insufficient credits the portal is **Due with a 30-day grace** and the **Pay 1,500 · 1 year** button works; failures never charge.
3. Shop link, owner link and code are generated, and **email and WhatsApp notifications** are sent (code in a separate message) with visible delivery status and **Resend**.
4. The owner gate enforces lockout (5 failures → 15 minutes), CAPTCHA after 3 failures and session invalidation on code change; **reveal is permissioned, auto-hides and audit-logged**.
5. The public shop never exposes orders, customers or business data (automated tests pass); frozen/paused portals show the branded unavailable page.
6. Changing the link name updates all URLs, keeps a 90-day redirect and notifies the owner.
7. Archive is available only after Pause; Delete requires confirmation and performs a soft delete with 30-day recovery.
8. Snapshot import validates schema/version, rejects unsafe content, and exports contain no customer data or secrets.
9. The owner can manage menu/catalog and orders; a customer can place an order from the shop; the owner sees it instantly.
10. A WhatsApp number can be connected, the catalog synced and an order placed through WhatsApp appears in the portal.
11. The PWA installs on Android and iOS from the QR code, works offline for the menu and updates on publish; the poster downloads correctly.
12. Billing jobs send reminders (30/7/1 days), freeze portals after grace and restore them on payment.
13. Every lifecycle, billing, code and domain action is visible in the audit log.
14. (Later) A custom domain verifies, receives SSL and serves the shop and PWA correctly.

---

## 19. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Weak 4-digit codes | Unauthorized owner access | 6-digit default, lockouts, CAPTCHA, device binding, optional OTP, owner code change prompt |
| Agency can see client's code | Trust/privacy concerns | Transparent onboarding text, owner "exclusive control" option, reveal audit |
| WhatsApp approvals and policy limits | Delays, blocked messages | Start in week 1, approved templates, fallback to email, adapter for BSP |
| Credit double-charging or race conditions | Billing disputes | Row locks, idempotency keys, ledger reconciliation, alerts |
| Shop/owner data leakage | Severe privacy breach | Separate API surface and DB role, row-level security, authorization tests, penetration test |
| PWA limits on iOS | Customer expectations | Clear installation guidance, set expectations, consider native later |
| Slug changes breaking shared QR/links | Lost orders | 90-day redirects, QR regeneration, notifications, warning before change |
| Snapshot import abuse | XSS/data exfiltration | Strict schema, sanitisation, domain allow-lists, scan, size limits |
| Custom domain misconfiguration/takeover | Downtime/security | Verified DNS, monitoring, SSL automation, takeover checks |
| Scope creep in owner workspace | Delays | Release in stages; restaurant-first snapshot; defer advanced features |

---

## 20. Open decisions (recommended defaults in brackets)

1. Keep **Due state** [yes — visible in the UI; confirm grace length 30 days].
2. **WhatsApp provider:** Meta Cloud API directly vs a BSP (Twilio, Gupshup, Interakt…) [Cloud API with BSP-agnostic adapter].
3. **App type:** PWA vs native builds [PWA now; native later].
4. **Access code length:** 4 vs 6 digits default [6; allow 4 by setting].
5. **Who may reveal the code** and whether owners can lock agencies out of reveal [agency owner only; owner can take exclusive control].
6. **Customer payments** in the shop: pay-on-delivery/UPI link only vs integrated gateway [UPI/payment link first].
7. **Refund policy** on delete/archive [no refund; admin adjustments only].
8. **Auto-renew** default [off; opt-in].
9. **Snapshot file format:** please share the attached snapshot file/JSON schema to finalise the importer/exporter.
10. **Tech stack and hosting** constraints [align with platform stack].
11. **Reseller economics:** whether portal sales earn commission or count toward Reselling Program quotas.
12. **Languages** for owner/shop/WhatsApp templates at launch [English + Hindi].
13. **Data retention** after freeze/delete [90 days after term end; 30-day soft delete].
14. **Team access** for portal owners (multiple staff users with roles) in v1 or later [later].

---

*Evidence note: derived from the supplied "Revised Implementation Plan: Client Portals" document and the portal-card screenshot (Due banner with 1,500 credits and Nov 27, 2026 deadline, shop link, owner dashboard link, custom link name, 4-digit access code with show/hide, Change code/Reset, Pause/Archive/Delete, sidebar and income header). Snapshot picker, address and details screens are taken from the supplied plan text. Provider capabilities (WhatsApp Business Platform, PWA install behaviour, DNS/SSL options), schemas, endpoints and estimates are proposals to validate with engineering and provider documentation before implementation.*
