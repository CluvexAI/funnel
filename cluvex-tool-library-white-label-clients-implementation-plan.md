# Adoll — Tool Library: White-Label Client Accounts ("My Clients")
### Implementation Plan (plan only — no code) · v1.0

**Scope:** Under **Tools ▸ Tool Library**, a Reseller onboards business clients, chooses which apps (one, several or all) each client gets, and the client signs in on a **white-label login page** and uses only those apps in their own dashboard.
**Consistent with:** Master Plan v2.2 (§5.1 white-label branding, §5.2 Apps/credits, §5.5 Reselling Program, §6 entitlements), Client Portals plan (credit ledger, Due/Frozen lifecycle), Admin Branding plan (tokens and accent engine), Store Studio plans.
**Explicitly excluded from this white-label catalogue:** **Client Portals** and **Outreach** (see §5.3).

> **Codebase analysis — important limitation.** No source repository was available in this session (no package manifest, git history or code files; only screenshots and the earlier plan documents). Everything below is derived from **12 screenshots + the existing plan set**. Section 16 lists the **code touch-points to verify** against the real repo before sprint planning. Statements marked **(inferred)** are not directly visible on screen.

---

## 1. Purpose and Outcome

1. Reseller opens **Tool Library ▸ My Clients** and clicks **Add client**.
2. Fills: client name, business name, login email, phone, city, business category, **price per year** (what the reseller charges), **account expiry date**, **dashboard colour**, **tools this client gets**, optional **private notes**.
3. Clicks **Create client account** → client appears as a **card** (§6) and receives a branded welcome message with the login link.
4. Client opens the reseller's **white-label login link**, signs in, lands in a **branded dashboard** showing only the granted tools.
5. Reseller can **edit, pause, extend, pay (credits), record payment, share login link** at any time.

---

## 2. Evidence from the Screenshots

| # | Screen | Observation | Consequence |
|---|---|---|---|
| E1 | **My Clients** header | "₹59K PARTNER" badge, "Tool Library" label; title "My Clients"; subtitle "Give each client their own login under your brand, with only the tools you choose."; buttons **My brand** and **Add client** | Feature is gated to partner plans **(inferred: ₹59K)**; brand settings live here |
| E2 | Login-link banner | "Your clients' login link — share with every client; they sign in with the email you added for them." Link `…/login/iconik-2`; **Copy link · Share · open** | **One login URL per reseller** (slug-based); identity = the email the reseller registered |
| E3 | Stat cards | Total clients · Live now · On free trial · Renewal soon · Frozen · **Credits balance (30,549) "1,500 credits per client/yr" — Buy credits** | Dashboard KPIs + credit wallet; per-client annual cost 1,500 credits |
| E4 | Client login page (brand "Iconik", red/maroon theme) | "CLIENT PORTAL" chip · "Welcome to Iconik" · three value bullets · card "Sign in to your account — Use the email address Iconik registered for you." · **Login →** · "Secure sign-in with Google, email or password" · header/footer contact icons (WhatsApp, Call, Email, Website) · "Need help? Contact Iconik." | Fully branded public login; **reseller contact channels** shown; three auth methods |
| E5 | Client dashboard (below fold) | Tool tiles in groups **Store & Business** (Online Store, Offers, Customers, Reviews, Invoices, Paid Ads) · "Need a hand? The Iconik team is one message away" with WhatsApp/Call/Email/Website · "© 2026 Iconik" | Client sees **tiles by category**, branded footer with reseller support |
| E6 | **Edit client** modal | Fields: Client name · Business name · Login email (*"Changing it moves their login to the new email. Their work is kept."*) · Phone · City · Business category (dropdown, e.g. Gym & Fitness) · Your price per year (₹) (*"What you charge this client. Collect it yourself."*) · Account expiry date · **Dashboard colour** | Email change keeps data (identity ≠ data owner) |
| E7 | **Add client** modal | Same fields; expiry pre-filled one year ahead with **Clear** (*"Access stops after this day. Leave empty for no end date."*); price placeholder; **Dashboard colour**: "My brand colour" chip + 8 swatches (purple, blue, cyan, green, amber, red, pink, near-black); subtitle "They log in from your website with this email and see only the tools you pick." | Colour picker reuses accent engine; expiry optional |
| E8 | Tools picker | "**Tools this client gets**" with groups, each with **Select all**: **Grow My Business** (Link in Bio, Lead Magnets, Pipeline CRM, Digital Products, Courses, Live Webinar Room, Analytics) · **Agency Tools** (Lead Finder, AI Audit, Sales Pipeline) · **Store & Business** (Online Store, Offers, Customers, Reviews, Invoices, Paid Ads). 16 tools. Selected tiles take a per-tool accent colour | Catalogue is data-driven with categories; multi-select with per-group Select all |
| E9 | Footer of modal | "Private notes" (placeholder *Paid ₹19,999 by UPI on 12 Nov*); amber note **"Free for 30 days. After that, pay 1,500 credits per year to keep the account live."**; **Cancel · Create client account** | 30-day trial → 1,500 credits/yr; notes are reseller-only |
| E10 | **Client cards** | Filters: search (business, name, email, phone), **Any tool / Any category / Any city**, status chips **All · Live · Free trial · Paid · Renewal soon · Frozen · Paused** with count. Card: logo initials, **business name**, **owner name**, kebab menu, badge **Free trial · 30 days left · then 1,500 credits**, **On/Off toggle**, email (✎ edit), phone, "city · category", "Has signed in", **CREATED / EXPIRES** (or "No end date"), **tool chips** (+N more), **YOU CHARGE ₹/YR  ₹0 + record payment**, **Pay now** | Card layout for §6 |
| E11 | Older "Add New Client" modal (15-day trial; ₹39,000 / ₹59,000 yearly plans; WhatsApp-consent checkbox; "No agency tools" on ₹39K) | This is the **Reselling Program** sale (client buys the Adoll platform), **not** this feature | Keep the two flows and tables **separate**; reuse only patterns |

---

## 3. Key Decisions and Assumptions (confirm)

| # | Decision | Default |
|---|---|---|
| D1 | A "client" is a **workspace (sub-account)** under the reseller org with its own data silo, not a user inside the reseller's workspace | Yes (required for "their work is kept" and data privacy) |
| D2 | **Client identity = (reseller, login email)**; one client account = one workspace; additional team members later | Single owner user at launch |
| D3 | Tool grants ⊆ reseller's own entitlements. **Agency Tools need the ₹59K plan** (E11 says the ₹39K plan has "No agency tools") **(inferred)** | Locked tiles with "Upgrade" for the reseller |
| D4 | Trial **30 days**, then **1,500 credits / client / year** (configurable table, not hard-coded) | As seen |
| D5 | **Pay now** = reseller pays platform credits (1,500) to take the client from trial → paid/renewed. **Record payment** = reseller logs what the client paid *them* (informational, no platform money moves) **(inferred)** | Confirm wording |
| D6 | Reseller **cannot read client business data** (leads, orders, customers); sees only account metadata, tool list, last sign-in, usage counts | Privacy-first; "View as client" optional later (audited) |
| D7 | **Client Portals** and **Outreach** are **not sellable** here | Enforced in catalogue + API |
| D8 | One white-label login URL per reseller (`/login/{slug}`); custom domain later (schema now) | As seen |

---

## 4. User Flows

### 4.1 Reseller — onboard a client
`My Clients → Add client → fill form → pick tools → Create client account`
1. Validation → atomic transaction (§8.3) → client + workspace + owner user created, tool access rows written, **trial starts**.
2. Toast "Client created" + **welcome message** queued (email, and WhatsApp if reseller has it connected): brand name, login link, "sign in with {email}".
3. New card appears at top; stats update.

### 4.2 Reseller — manage
Card actions: **Edit** (modal E6) · **Toggle On/Off** (pause) · **Pay now** · **Record payment** · **Change email (✎)** · kebab: *Copy login link, Resend welcome, Extend expiry, Open as client (if enabled), Archive, Delete*.

### 4.3 Client — first sign-in
1. Opens `…/login/{slug}` (branded). Enters/uses the **registered email**: Google, email-link/OTP, or password (set on first sign-in).
2. If the email is not registered under this reseller → neutral message "Use the email {Brand} registered for you" (no account enumeration).
3. On success → **redirect to the client dashboard** (`/app`), "Has signed in" flag set on the reseller's card.
4. Client sees **only granted tools**, grouped by category; each tile opens the tool inside the client workspace.
5. Footer "Need a hand?" → reseller's WhatsApp/Call/Email/Website.

### 4.4 Client portal link on the card (your requirement)
Card shows a **Client portal link** (copy / open). Opening it:
- **Not signed in** → branded login page → after login → dashboard.
- **Already signed in as that client** → straight to dashboard.
- Signed in as a *different* client of the same reseller → sign-out prompt, then login.
The link is `…/login/{slug}?c={client_public_id}`; the `c` hint only **pre-fills the email hint/greeting** and grants nothing.

---

## 5. Catalogue, Entitlements and Exclusions

### 5.1 Tool catalogue (data-driven)
| Category | Tools |
|---|---|
| **Grow My Business** — Pages, leads, ads and content | Link in Bio · Lead Magnets · Pipeline CRM · Digital Products · Courses · Live Webinar Room · Analytics |
| **Agency Tools** — Find clients and close deals | Lead Finder · AI Audit · Sales Pipeline |
| **Store & Business** — Shop, offers, reviews and invoices | Online Store · Offers · Customers · Reviews · Invoices · Paid Ads |

Each tool: `key`, `name`, `tagline`, `category`, `icon`, `accent`, `launch_route`, `is_white_label_sellable`, `min_reseller_plan`, `status` (active/beta/hidden), `sort`.

### 5.2 Entitlement rule
`effective_access(client, tool) = tool granted by reseller ∧ reseller currently entitled to tool ∧ client account active ∧ now < expiry`.
If the reseller loses entitlement (downgrade/lapse per §5.1 forfeiture rules), the tool shows **"Unavailable — contact {Brand}"** to the client; data is retained.

### 5.3 Exclusions (Client Portals, Outreach)
- Flag `is_white_label_sellable = false` for both; they never appear in the picker, filter, tiles or API responses.
- API rejects any attempt to grant them (`422 tool_not_sellable`); test-covered.
- **Clients cannot reach the reseller's own Client Portals/Outreach routes**; route guards use workspace type (`client`) → deny list.
- Reseller UI keeps those apps elsewhere (Apps) unchanged.

### 5.4 Group "Select all"
Per category; selecting all in a locked group (plan-gated) is disabled with tooltip. Top-level "Select all tools" shortcut allowed (adds all *sellable and entitled*).

---

## 6. Client Card ("at-a-glance thumbnail")

Fields requested → mapping to what the screenshot shows:

| Requested | Card element |
|---|---|
| Company name | Business name (title) with initials avatar (tinted by client's dashboard colour) |
| Owner name | Client name under the title |
| Status: free or paid | Badge: **Free trial · N days left · then 1,500 credits** / **Paid · renews {date}** / **Renewal soon** / **Frozen** / **Paused**; On/Off toggle |
| Email, phone, address | Email (✎ edit), phone, **City · Category** (full address is optional, shown in Edit **(inferred)**) |
| Date of creation / expiry | CREATED and EXPIRES tiles ("No end date" when blank) |
| Apps given access | Tool chips coloured per tool, "+N more" (click → full list popover) |
| Pay now | Button (credits) |
| Edit | Edit pencil/menu → modal E6 |
| Client portal link | **Copy / Open** link row (4.4) |
| Extras seen | "Has signed in", YOU CHARGE ₹/yr with **record payment**, private note indicator |

**Status model:** `trial` → `paid` → (`renewal_soon` is a computed flag: ≤ 30 days to term end) → `frozen` (trial/term ended unpaid, after grace) ; `paused` (manual toggle Off) ; `archived`; `deleted` (soft).
Filters/search from E10 map 1:1 to API query params.

---

## 7. Forms

### 7.1 Add / Edit client
| Field | Rules |
|---|---|
| Client name | required, 2–80 chars |
| Business name | required, 2–120; used in card title |
| Login email | required, valid, **unique per reseller**; edit allowed with confirm ("moves their login; work is kept"), old email invalidated, client notified at both addresses |
| Phone | required, E.164 normalised (India default +91) |
| City | required; autocomplete (existing city list from filter) |
| Business category | required; dropdown (Restaurant & Food, Gym & Fitness, Real Estate, …; managed list) |
| Your price per year (₹) | optional number ≥ 0; placeholder only; **informational** (reseller collects it) |
| Account expiry date | optional; default today + 1 year; **Clear** button; must be future |
| Dashboard colour | "My brand colour" (default) or one of 8 swatches or custom hex (validated by accent engine, §9) |
| Tools this client gets | ≥ 1 recommended (warn, don't block, if 0) |
| Private notes | optional, ≤ 1,000 chars, reseller-only, never shown to client |
| Footer notice | "Free for 30 days. After that, pay 1,500 credits per year to keep the account live." (values from config) |

**UX contract:** modal body is a **single scroll region with a sticky header and sticky footer** (Cancel / Create client account always visible) — reuse the single-scroll-region CSS contract from the Store Studio Appearance plan so scrolling issues don't recur on small screens.
Edit mode: same form pre-filled; changing tools applies immediately on save; removed tools **hide** for the client but **keep their data** (re-grant restores it).

---

## 8. Architecture and Data Flow

### 8.1 Components
```
Reseller Console (Tool Library UI)
   │  REST
   ▼
Client Accounts Service ─ Entitlement Service ─ Credits/Billing Service (ledger)
   │            │                  │
   │            └─ Tool Registry   └─ Notification Service (email/WhatsApp)
   ▼
Tenant Provisioner ──► creates client workspace + owner user
   ▼
White-Label Auth Service ── /login/{slug} ── session (workspace-scoped JWT)
   ▼
Client Dashboard Shell ── loads granted tools ── Tool modules (multi-tenant by workspace_id)
```

### 8.2 Tenancy rule (critical)
Every tool module must filter **all** reads/writes by `workspace_id`. Row-level security (PostgreSQL RLS) on tenant tables is recommended as a second safety net. A client session token carries `{workspace_id, client_id, reseller_org_id, role:'client_owner'}` and **cannot** be used on reseller endpoints.

### 8.3 Create transaction (`POST /white-label/clients`)
1. Validate payload; check reseller plan, tool entitlements, sellable flag, email uniqueness.
2. Begin DB transaction; idempotency key check.
3. Create `wl_clients`, workspace, owner user (no password yet), `wl_client_tool_access` rows, trial dates (`trial_ends_at = now + 30d`), `access_expires_at`.
4. **No credit charge at creation** (trial). Commit.
5. After commit: enqueue welcome email/WhatsApp, analytics event, audit log.
Failure before commit leaves nothing behind.

### 8.4 Billing (reuse Client Portals ledger)
- `trial → paid`: **Pay now** locks reseller credit row, deducts `client_year_price_credits` (1,500), writes `credit_ledger` entry (idempotent), sets `term_start/term_end = +1 year`.
- Trial ends unpaid → **grace period (default 7 days, configurable)** → `frozen`. Frozen client sees branded "Account paused — contact {Brand}" page; data kept; reseller card shows red **Frozen** badge and Pay now.
- **Renewal soon:** ≤ 30 days before term end; reminders to reseller at 30/7/1 days.
- Insufficient credits → inline **Buy credits** (E3).
- `expiry date` (reseller-set) is separate from billing: whichever ends first stops access.
- `Record payment` writes `wl_client_payment_records` (amount, date, method, note) for the reseller's own bookkeeping; totals shown on card ("YOU CHARGE ₹X/yr · Received ₹Y").

### 8.5 White-label auth
- Resolve tenant from `slug` in URL (or custom domain later).
- Methods: **Google** (match verified email), **email magic link / OTP**, **password** (set via first-time link). Reset flow branded.
- Rate limits per IP + per email; generic error text; lockout after repeated failures.
- Session: httpOnly cookie, workspace-scoped, 7-day sliding; "Sign out everywhere" on email change.
- Email change: new email verified (link) before switching; audit + notice to old address.

---

## 9. Branding and Dashboard Colour

- **My brand** (button E1): brand name, logo, favicon, **login slug**, tagline/welcome copy, 3 value bullets, contact channels (WhatsApp number, phone, email, website), default dashboard colour, login-page theme (uses the **scheme catalogue** from the Admin Branding plan; screenshot E4 matches the **Burgundy** dark scheme with red accent).
- Per-client **Dashboard colour** = accent override only (schemes stay reseller-level). Resolution: `client accent → reseller brand accent → Adoll default`.
- Same **Theme Engine** and contrast gate as the Branding plan (auto-adjust unsafe accents, near-black swatch swaps to light neutral on dark schemes).
- Login page and dashboard load tokens server-side (no flash). Initials avatar uses accent tint.
- Client **never sees "Adoll"** branding (footer "© {year} {Brand}"); platform name appears only where legally required (open decision D11).

---

## 10. Client Dashboard

- Header: brand logo + name, user menu (profile, sign out).
- Optional greeting + "Getting started" checklist (later).
- **Tool tiles** grouped by category with name + tagline + icon in accent colour (as E5). Only granted tools; locked-by-plan tools are **hidden** (not teased) unless reseller enables "show upgrade hint".
- Empty state (0 tools): "Your tools are being set up — contact {Brand}".
- Footer: **Need a hand?** (WhatsApp, Call, Email, Website), © line.
- Connectivity banner pattern (seen: "Your internet connection is unstable") — reuse existing global offline toast.
- Each tool launches inside `/app/{tool_key}`; breadcrumbs back to dashboard.

---

## 11. API Surface

| Method & path | Purpose |
|---|---|
| `GET /white-label/overview` | Stats cards (total, live, trial, renewal soon, frozen, credits) |
| `GET /white-label/clients?q=&tool=&category=&city=&status=&page=` | Card list + count |
| `POST /white-label/clients` | Create (idempotency key) |
| `GET/PATCH /white-label/clients/:id` | Detail / edit (incl. tools, colour, expiry) |
| `POST /white-label/clients/:id/email` | Change login email (verification) |
| `POST /white-label/clients/:id/pause` · `/resume` | Toggle On/Off |
| `POST /white-label/clients/:id/pay` | Pay credits (trial→paid / renew) |
| `POST /white-label/clients/:id/payments` | Record payment |
| `POST /white-label/clients/:id/resend-welcome` | Resend |
| `POST /white-label/clients/:id/archive` · `DELETE` | Lifecycle (type-name confirm) |
| `GET /white-label/tools` | Catalogue + entitlement/lock state for this reseller |
| `GET/PUT /white-label/brand` | My brand |
| `GET /white-label/login-link` | Login URL + share text |
| Public: `GET /login/:slug/meta` · `POST /auth/white-label/*` | Branded login metadata + auth |
| Client: `GET /app/me` · `GET /app/tools` | Dashboard bootstrap (granted tools only) |

Errors: standard envelope; codes `tool_not_sellable`, `tool_not_entitled`, `email_in_use`, `insufficient_credits`, `client_frozen`.

---

## 12. Data Model

| Table | Key columns |
|---|---|
| `wl_brands` | `org_id` PK, `slug` unique, `brand_name`, `logo_url`, `accent`, `scheme_id`, `welcome_copy`, `bullets` JSON, `contact_whatsapp`, `contact_phone`, `contact_email`, `website`, `custom_domain` (nullable) |
| `wl_tools` | `key` PK, `name`, `tagline`, `category`, `icon`, `accent`, `route`, `is_white_label_sellable`, `min_reseller_plan`, `status`, `sort` |
| `wl_clients` | `id`, `public_id`, `reseller_org_id`, `workspace_id`, `owner_user_id`, `client_name`, `business_name`, `login_email`, `phone`, `city`, `category_id`, `address` (nullable), `price_per_year` (nullable), `accent` (nullable), `notes`, `state` (trial/paid/frozen/paused/archived/deleted), `trial_ends_at`, `term_start`, `term_end`, `access_expires_at` (nullable), `grace_ends_at`, `first_signed_in_at`, `created_by`, `created_at` — **unique (reseller_org_id, lower(login_email))** |
| `wl_client_tool_access` | `client_id`, `tool_key`, `granted_at`, `granted_by`, `revoked_at` (nullable) — PK (`client_id`,`tool_key`) |
| `wl_client_payment_records` | `id`, `client_id`, `amount`, `currency`, `paid_on`, `method`, `note`, `created_by` |
| `wl_login_events` | `client_id`, `at`, `method`, `ip`, `ua`, `result` |
| `wl_email_changes` | `client_id`, `old`, `new`, `token`, `verified_at` |
| `credit_ledger` *(existing)* | entry type `wl_client_year`, `ref_id = client_id`, idempotency key |
| `audit_log` *(existing)* | `wl.client.create/edit/email_change/pay/pause/delete`, `wl.brand.update` |

Indexes: `(reseller_org_id, state)`, `(reseller_org_id, city)`, `(reseller_org_id, category_id)`, GIN/trigram on search fields; `wl_client_tool_access(tool_key)` for the "Any tool" filter.

---

## 13. Notifications

| Trigger | To | Channel |
|---|---|---|
| Client created | Client | Email (+WhatsApp): brand, login link, "use {email}" |
| Trial ending (7 / 3 / 1 days) | Reseller | In-app + email |
| Frozen / renewal soon | Reseller | In-app + email |
| First sign-in | Reseller | In-app (updates "Has signed in") |
| Email changed | Old + new address | Email |
| Expiry in 7 days | Reseller (and optionally client) | Email |
Templates are **brand-aware** (name, logo, accent, contact). Respect WhatsApp consent (reseller confirms client consent at creation; checkbox pattern from E11 reused **(inferred)**).

---

## 14. Security and Privacy

- Strict tenant isolation (§8.2), RLS, automated cross-tenant tests.
- Client tokens cannot call reseller or other-tenant endpoints; reseller tokens cannot read client business data (D6).
- Validation of colour (hex only), notes (plain text, escaped), logo upload (type/size scan).
- Rate limits on login, resend, create (e.g. 60 clients/hour/reseller).
- PII minimal in logs; audit trail for every reseller action touching a client.
- Delete = soft delete 30 days → purge; export client data on request.
- Anti-enumeration on login and password reset.
- GDPR/India DPDP: reseller is data controller for their client's customers; platform processor — add terms acceptance for resellers **(to review with counsel)**.

---

## 15. Phased Delivery

| Phase | Deliverable | Est. |
|---|---|---|
| 0 | Repo audit (§16), confirm decisions D1–D11, tenancy design review | 3–4 d |
| 1 | Tenancy foundation: `workspace_id` on tool modules (priority tools), RLS, tool registry, entitlement service | 8–10 d |
| 2 | Client accounts backend: create/edit/state machine, credits, records, audit | 6–7 d |
| 3 | White-label auth + branded login + client dashboard shell | 6–8 d |
| 4 | Reseller UI: My Clients page, stats, filters, cards, Add/Edit modals, tool picker, My brand | 7–9 d |
| 5 | Notifications, billing reminders, freeze/unfreeze jobs, resend, email change flow | 4–5 d |
| 6 | Hardening: cross-tenant security tests, load, a11y, rollout behind flag, pilot with 2–3 resellers | 5–6 d |
| **Total** | | **≈ 7–9 weeks, 2 FE + 2 BE + part-time QA/design** (largest risk: Phase 1) |

Estimates are planning figures only.

---

## 16. Codebase Touch-points to Verify (could not be inspected)

| Area | Check in the repo |
|---|---|
| Org / reseller model | `organizations`, `clients` tables from Master Plan §5.5 — reuse or add `wl_clients`? Avoid mixing with Reselling Program clients |
| Auth | Does the session model support a second principal type (`client_owner`) and slug-based tenant resolution? |
| Multi-tenancy | Which tools already scope by `workspace_id`/`org_id`? Which assume one org per user? |
| Entitlements | Existing engine (§6) — can it express per-client grants and plan gating (₹59K agency tools)? |
| Credits | Ledger API, row locking, idempotency helpers (from Client Portals plan) |
| Routing | Existing `/login`, `/dashboard`, Apps routes; ensure Client Portals/Outreach routes are denied to `client` principals |
| Branding | Theme engine / token system from the Branding plan; where logos and brand names are currently hard-coded ("Adoll") |
| Notifications | Email/WhatsApp providers, template system, consent storage |
| Frontend kit | Modal, tile, chip, toggle components to reuse (match observed styles) |
| Observability | Audit log, analytics events naming |

---

## 17. Testing

- **Tenancy:** automated tests proving client A cannot read/write client B, reseller, or admin data on every tool endpoint.
- **Entitlements:** grant/revoke tool → tile appears/disappears; excluded tools rejected; plan gating; reseller downgrade case.
- **Lifecycle:** trial start, pay, renewal soon, grace, frozen, unfreeze, expiry, pause/resume, email change, delete/purge.
- **Auth:** Google/email/password, wrong email neutral message, rate limiting, session scope.
- **UI:** keyboard + screen-reader on modals and tool picker; mobile 360 px; sticky footer visible; long tool lists scroll.
- **Visual:** brand themes (including red/maroon sample "Iconik") on login + dashboard; contrast check per Branding plan.
- **Load:** 500 clients per reseller list/filter under 300 ms p95.

---

## 18. Acceptance Criteria

- **AC-1** Reseller can create a client with all listed fields and any combination of tools (one, several, all) in one submit.
- **AC-2** The client card shows: business name, owner name, status (Free trial/Paid/Renewal soon/Frozen/Paused), email, phone, city & category, created date, expiry (or "No end date"), tool chips, **Pay now**, **Edit**, and **client portal link**.
- **AC-3** Opening the portal link (signed out) shows the branded login; after login the client lands on the dashboard; signed in → dashboard directly.
- **AC-4** Client sees **only** granted tools; revoked tools disappear; data returns on re-grant.
- **AC-5** **Client Portals** and **Outreach** are impossible to grant, see, or open in the white-label context (UI and API).
- **AC-6** Changing a client's email moves the login, keeps all data, and notifies both addresses.
- **AC-7** Trial 30 days → Pay now (1,500 credits) → paid; unpaid → frozen with branded notice; no data loss.
- **AC-8** Reseller cannot view client business data; cross-tenant tests pass.
- **AC-9** Filters (tool, category, city, status) and search return correct results and counts.
- **AC-10** Client dashboard never shows Adoll branding (except where D11 requires).

---

## 19. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Existing tools are single-tenant per org | Phase 1 balloons; data leaks | Audit first; ship launch tools incrementally (flag per tool); RLS |
| Confusion with Reselling Program clients (15-day trial, ₹39K/₹59K) | Wrong billing/UI | Separate tables, naming ("Platform clients" vs "My Clients"), review copy |
| Ambiguity of "Pay now" vs "record payment" | Misbilled resellers | Clear labels + tooltips; confirm D5 |
| Email-based identity collisions | Wrong account | Scope by reseller; verify email change; anti-enumeration |
| Reseller lapse (forfeiture rule §5.1) | Client orphaned | Define: clients move with the account per policy; show "service paused" to client |
| Tool granted but backend module missing/beta | Broken tile | `status` flag; only active tools sellable |
| WhatsApp consent/compliance | Policy breach | Consent checkbox + template approval |

---

## 20. Open Decisions (recommended defaults in brackets)

| # | Question | Default |
|---|---|---|
| D5 | Exact meaning of **Pay now** vs **record payment** | Pay now = platform credits; record = reseller bookkeeping |
| D9 | Grace period after trial/term end before Frozen | [7 days] |
| D10 | "View as client" for reseller support | [Off at launch; later audited, time-boxed] |
| D11 | Is any "Powered by Adoll" mention required on the client side? | [None; reseller option on higher plan] |
| D12 | Multiple users per client account | [Later] |
| D13 | Free trial credit consumption — does the reseller need credits to create a client? | [No; credits needed at Pay now] |
| D14 | Do ₹39K resellers get Tool Library at all (non-agency tools only)? | [Yes, without Agency Tools] |
| D15 | Custom domain for login at launch | [Later; schema ready] |
| D16 | Full postal address field | [Optional in Edit; card shows city/category] |

---

## 21. Evidence Note

Derived from 12 screenshots (My Clients, client login, client dashboard, Edit/Add client modals, tools picker, client cards, Reselling Program "Add New Client") and the earlier plan set. **No source code was inspected**, so stack assumptions (React/Next.js, NestJS, PostgreSQL with RLS, Redis/BullMQ) follow earlier plans, and §16 must be completed against the real repository. The ₹59K gating, "Pay now" meaning and 7-day grace are inferences flagged for confirmation.
