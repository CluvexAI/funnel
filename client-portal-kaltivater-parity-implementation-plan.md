# Implementation Plan — Client Portal Creation with Kaltivater Groups Feature Parity

**Product:** Adoll Reselling Platform → Apps → **Client Portals** (runs on the Cluvex Business Suite in `cluvexfunnel`)
**Reference portal:** **Kaltivater Groups** (`cp_mvtufpbt1oqx1l`, slug `kaltivater-groups`, Kolkata)
**Version:** 1.0 · **Date:** 4 November 2026
**Related docs:** `adoll-client-portals-implementation-plan.md`, `cluvex-store-studio-appearance-implementation-plan.md`, `adoll-store-studio-android-app-apk-implementation-plan.md`, `store-studio-colour-layout-surprise-me-plan.md`, `Implementation Plan Social Content Calendar & Publishing Pipeline.md`

> **Brief:** When an agency creates a new client portal with the new "describe the business → magic link" flow, the result is not guaranteed to have everything the Kaltivater Groups portal has. New portals get a partial settings record, some modules only appear when someone opens them, and the build progress screen is a timer, not a real check.
> **Solution:** Treat Kaltivater Groups as the **reference portal**. Write its feature set down as a **Parity Contract** (a machine-readable feature manifest). Make the creation pipeline set up **every** module in that contract, and block the "ready" state until an automated **parity check** passes. Add a required **three-stage screenshot review (Before / During / After)** to every creation and every release.
> **What this gives you:** every portal created from the Adoll "Create Client Portal" modal comes out with the same modules, panels and owner tools as Kaltivater Groups. Content (products, copy, colours) still follows the business category the agency picked.

---

## 1. What "the same as Kaltivater Groups" means

Parity covers **features**, not **content**. A new salon portal must have every module Kaltivater has (Store Studio panels, checkout, invoicing, Google Reviews, mobile app, content studio, domain and so on). Its products, hero copy and WhatsApp templates must still be **salon** content.

> ⚠️ **Data finding:** in the reference data, Kaltivater Groups has the niche **Restaurant & Food**. Its catalogue, however, is agency content: *Digital Audit*, *Campaign Setup*, *gmb*, with categories *Services / Retainers / Main Course*. Its WhatsApp templates are agency ones (*"Your strategy call … is confirmed"*, *quote_ready*), and its hero text reads *"Shop Our Digital Products"*. Snapshot `snap_tpl_002` (an agency template) was applied to a restaurant niche. The same mismatch shows in the screenshots (a **Digital / SaaS Agency** business gets told *"We'll instantly build a complete online store — stocked with products"*). The parity work must **not** copy this mismatch. Its category-consistency check (§6, check P-12) catches it.

### 1.1 Parity Contract — feature manifest (taken from Kaltivater Groups)

Each row is a module the new portal **must** have when creation finishes. "Provision" says whether creation must create the record up front (**Eager**) or whether a record is created on first use but must be **verifiably reachable** (**Lazy + check**).

| # | Module (owner-facing) | Kaltivater has | Code location | Provision | Parity check |
|---|---|---|---|---|---|
| F-01 | Portal record, slug, previous-slug redirects | ✅ | `lib/client-portals/creation.ts`, `slugs.ts` | Eager | slug unique, `/p/{slug}` + `/shop/{slug}` return 200 |
| F-02 | Access code (hash + encrypted copy, 4/6 digits, lockout) | ✅ | `codes.ts`, `crypto.ts`, `sessions.ts` | Eager | hash + enc present; reveal works for agency |
| F-03 | Billing record (1,500 credits / 1 yr; Paid or **Due** with 30-day grace, reminders) | ✅ (`due`, `grace:30` reminder) | `billing.ts`, `app/api/client-portals/billing-jobs` | Eager | billing row exists; state matches ledger |
| F-04 | Portal-ready notifications (links email + separate code message) | ✅ (2 emails delivered) | `notifications.ts` | Eager (queued) | 2 notifications queued; code never in link message |
| F-05 | Audit trail (`portal.created`, `billing.due`, …) | ✅ | `audit.ts` | Eager | `portal.created` present |
| F-06 | **Full settings record** — hours, delivery (+`minOrder`), payments (+`card`, `gateway`, keys), notifications, branding (+`background`, `templateKey`), `ordering`, `content`, `checkout`, `inquiry`, `storefront` (+`policies`), `appearance` | ✅ all present | `types.ts › PortalSettings`, `snapshots.ts › applySnapshot` | **Eager (currently partial — gap G-1)** | every key in §5.2 present and valid |
| F-07 | Catalogue: categories + products (type, image, status `live`, source) | ✅ | `ai-products.ts`, `workspace.ts` | Eager (AI or template) | ≥ 3 products, ≥ 1 category, types match industry |
| F-08 | Store Studio → **Storefront** (Profile, Brand Setup, Hero Messaging, Shoppable Catalogue, Store status, Contact, Your Slug, Footer & policies) | ✅ | `components/client-portals/store-studio.tsx` | Eager (via F-06) | settings keys present → panel renders with no fallbacks |
| F-09 | Store Studio → **Products** (drag reorder, rename, delete, drafts/publish, AI generate) | ✅ | `store-studio.tsx`, `ai-products.ts` | Eager | `/api/p/{slug}/ai-products` reachable |
| F-10 | Store Studio → **Sell / Inquiry** (store mode, inquiry form text, form fields) | ✅ | `store-studio.tsx` | Eager (`ordering`, `inquiry`) | mode set by category (§4) |
| F-11 | Store Studio → **Appearance** (colour, premium palettes, classic themes, layout, finish, background, typography, live Laptop/Mobile preview) | ✅ (`aurora-glass`, `forest`, `teal-plaid`) | `appearance.ts`, `backgrounds.ts`, `store-templates.ts` | Eager | `appearance.schemaVersion` = current |
| F-12 | Store Studio → **Marketing** (poster, giveaway, refer-a-friend) | ✅ | `app/shop/[slug]/poster|giveaway|refer`, `poster.ts` | Lazy + check | 3 routes return 200 |
| F-13 | Store Studio → **Checkout** + **Payments** (fulfilment, questions, GST, extra charges, payment QR, auto-invoice, gateway none/Razorpay/Stripe) | ✅ | `checkout-panel.tsx`, `payment-link.ts` | Eager (`checkout`, `payments`) | `sanitizeCheckout()` round-trips unchanged |
| F-14 | Store Studio → **Insights** | ✅ | `store-studio.tsx` | Lazy + check | panel API 200 |
| F-15 | Store Studio → **Domain** (free address + custom domain) | ✅ (added/removed in audit) | `domain-panel.tsx`, `domains.ts` | Lazy + check | free address resolves |
| F-16 | Store Studio → **AI Tools** (AI Content makeover, AI Products) | ✅ | `ai-content-modal.tsx`, `ai-content.ts` | Lazy + check | `/api/p/{slug}/ai-content` 200 |
| F-17 | **Google Reviews** flow (listing search, review page, write-review link) | ✅ | `google-review-flow.tsx`, `google-reviews.ts`, `app/shop/[slug]/review` | Lazy + check | `/shop/{slug}/review` 200 |
| F-18 | **PWA** install (manifest, service worker, icon) | ✅ | `pwa.ts`, `pwa-install.tsx`, `api/shop/[slug]/manifest|sw.js|icon` | Eager (`apps` row) | manifest valid, icon 200 |
| F-19 | **Mobile App (Android)** record — package, icon (monogram), splash, colours, features, distribution | ✅ (`mapp_…`, `status: ready`) | `mobile-app.ts › ensureMobileApp`, `mobile-app-panel.tsx` | **Eager record** (build stays on demand) | `mobileApps` row exists, package valid |
| F-20 | **WhatsApp** store + utility templates | ✅ (2 templates) | `whatsapp.ts`, `snapshots.ts` | Eager | ≥ 2 templates **matching category** |
| F-21 | **Invoice** (InvoiceFlow: Home, Invoices, Reminders, Expenses, Summary, Setup) + invoice settings (GST, prefix, next number) | ✅ | `invoice-flow.tsx`, `invoicing.ts` | **Eager (`invoiceSettings` from portal details)** | settings row exists, prefix set |
| F-22 | **Offers** hub | ✅ | `offers-hub.tsx`, `offers.ts` | Lazy + check | `/api/p/{slug}/offers` 200 |
| F-23 | **Paid Ads** studio (Facebook / Google) | ✅ | `paid-ads-studio.tsx`, `owner-fb.ts`, `owner-gg.ts` | Lazy + check | status APIs 200 (not connected is fine) |
| F-24 | **Content Studio** (brand profile, calendar, ideas, queue, connections, kill-switch) | ✅ | `app/api/content-studio/[portalId]/*` | Eager brand profile seed | brand profile exists |
| F-25 | Owner workspace tabs: Overview · Store · Offer · Customers · Paid Ads · Content Studio · Review · Invoice | ✅ | `owner-workspace.tsx › TABS` | Eager | all 8 tabs render with no error boundary |
| F-26 | Snapshot export ("save portal as snapshot") | ✅ | `snapshots.ts › savePortalAsSnapshot` | Lazy + check | export JSON validates |

**Rule:** a new module added to Kaltivater (or to any portal) is not finished until it has a row in this manifest **and** a provisioner **and** a parity check. The manifest is the single source of truth (§5.1).

---

## 2. Screenshot analysis

The seven screenshots cover the full flow. Findings are grouped by stage; each has an ID used in the task list (§8).

### 2.1 BEFORE creation — Client Portals list page (screenshot 1)

| ID | Observed | Problem | Required change |
|---|---|---|---|
| B-1 | Top banner: *"Don't renew? **0 clients** go to admin & you lose **₹0** in future commissions — forever."* | Zero-value scare banner on an empty account; reads as broken | Hide the banner when clients = 0, or switch to an onboarding message |
| B-2 | *"Free trial plan: you can create 1 portal (0/1 used)"* | Correct. Creation must respect this limit **before** the AI build starts (no wasted work) | Check entitlement server-side in the create call; disable **New Portal** at 1/1 with an upgrade CTA |
| B-3 | "How Client Portals Work": step 3 says client sees *"website, pipeline updates, invoices, and reviews"* | Under-sells the parity set (store, app, offers, content studio, ads) | Generate copy from the Parity Contract (F-25 tab list) |
| B-4 | Portal Due Calculator: 0 credits due, 0 awaiting, 0 frozen, wallet 0; scale **0 / -30K / -45K / -50,000 LOCK**; red box: *"account will be **locked** and every client portal goes offline"* | Wording conflicts with the modal, which says *"your account **pauses** until you pay"* | Use one term (**"locked"** is recommended because it matches the calculator) in both places, taken from a shared constant |
| B-5 | "How it works" column is vertically centred with a large empty area above it | Layout gap | Align to top |
| B-6 | Empty state: "No portals yet" + **Create First Portal** | OK | Both CTAs open the same modal |

### 2.2 DURING creation — modal input and category (screenshots 2–5)

| ID | Observed | Problem | Required change |
|---|---|---|---|
| D-1 | Header subtitle: *"Describe the business — we build the **booking page** & link instantly"* | Footer says *"complete **online store** — stocked with products"*; button says **Create Store & Magic Link** | Make header, footer and button copy depend on the category (§4 "Promise copy") |
| D-2 | Header credit pill shows **0** | Not clear what it means (wallet? due?) | Label it "Wallet 0" with a tooltip; show "+1,500 due" next to it |
| D-3 | Example chips (Iconic restaurant Mumbai, Bloom boutique Jaipur, Rahul Dental Clinic Pune, FitZone gym Bangalore) | Good; chips must fill the textarea and run classification | Keep; add one agency example so the agency path is covered |
| D-4 | *"We couldn't tell the category — please pick one"* with **11 categories**: Healthcare & Clinic, Fitness & Gym, Restaurant & Food, Online Store & Shop, Course & Education, Salon & Beauty, Coach & Consultant, Real Estate & Property, Pest Control, Home & Local Services, Digital / SaaS Agency | The Cluvex classifier (`ai-products.ts › classifyIndustry`) knows only **5** industries (restaurant, agency, salon, fitness, retail). 6 UI categories have no catalogue, theme or template mapping | Add the 11→industry/snapshot/theme map (§4); extend `classifyIndustry` keywords (clinic, dental, course, coach, property, pest, plumber …) so fewer users see the fallback |
| D-5 | After picking **Digital / SaaS Agency** the grid tile is highlighted **and** a second "Digital / SaaS Agency" pill appears under the grid (screenshots 4–5) | **Duplicate selected-state render** | Show one selected state. Collapse the grid to a single "Category: Digital / SaaS Agency · Change" pill after selection |
| D-6 | "Everything included for a full year": Website build & setup · Hosting + 1-yr domain connect · All tools & client panel · Portal setup & magic link | "All tools" must actually mean the Parity Contract | Link "All tools" to a popover listing F-08…F-25 |
| D-7 | Green notice: 1,500 credits added to due balance; 30 days; delete to clear; -50,000 → pause | See B-4 (pause vs lock) | Shared constant |
| D-8 | Footer text: *"We'll instantly build a complete online store — stocked with products, prices and photos"* shown for an **agency** | Wrong promise for service businesses | Category-specific (§4) |

### 2.3 DURING creation — build progress (screenshots 6–7)

| ID | Observed | Problem | Required change |
|---|---|---|---|
| D-9 | Steps: Analyzing your business → Understanding your store → Building your storefront → Stocking your products → Applying theme & branding → Setting up ordering → (7th step cut off below the fold) | The 7th step is hidden; the list is store-specific even for an agency | Fit all steps in view (compact rows or auto-scroll to the active step); labels come from the category (§4) |
| D-10 | Progress 20 % → 27 % → 97 % → 99 %, sub-text rotates ("Matching your product category…", "Studying what sells best…", "Running final checks…") | Looks timer-driven; nothing proves the modules were created | Drive the progress **from server stage events** (§5.4). "Running final checks" = the real **parity check** |
| D-11 | **"Credits used −262 … −353 … −1,307 … −1,330"** counts up | Confusing: the price is a flat **1,500 due**, and the counter stops at 1,330 at 99 % | Rename to **"Adds to due balance"** and show **1,500** as a fixed value (no counting animation), or tie it to the real ledger amount returned by the server |
| D-12 | The modal hides the header and close button during the build | The user cannot leave or see the business name | Keep a slim header with the business name and a **"Continue in background"** link; creation must be idempotent (existing `idempotencyKey`) |
| D-13 | The category pill stays "Digital / SaaS Agency" throughout | Good; keep it | — |

### 2.4 AFTER creation (screenshot 7 background)

The dimmed background in the last screenshot shows the list page re-rendering with a portal card, but no success screen is captured.

| ID | Required after-state |
|---|---|
| A-1 | Success screen inside the modal: business name, **Customer shop link**, **Owner dashboard link**, access-code notice, **Copy / WhatsApp / Open** actions |
| A-2 | **Parity report**: "26 / 26 features ready" with an expandable list (green ticks, F-01…F-26). If anything failed: amber state, named failures, **Retry failed steps** button. The portal is not marked ready |
| A-3 | Portal card appears in the list with the same anatomy as the existing card (Due badge + countdown, shop link, owner link, custom link name, access code, Pause / Archive / Delete) |
| A-4 | Due Calculator updates: 1,500 credits due, 1 awaiting payment |
| A-5 | Banner B-1 updates to 1 client |
| A-6 | Owner opens `/p/{slug}`: all 8 workspace tabs and all Store Studio panels render with **no "not set up" placeholders** |

---

## 3. Gaps in the current code

| ID | Gap | Evidence | Fix |
|---|---|---|---|
| G-1 | `applySnapshot()` writes a **partial** settings record: no `checkout`, `content`, `inquiry`, `storefront`, `appearance`, `ordering`; `branding` lacks `background`/`templateKey`; `payments` lacks `card`/`gateway`; `delivery` lacks `minOrder`. Kaltivater has all of them because they were filled in later through Studio edits | `lib/client-portals/snapshots.ts` L188–230 vs Kaltivater `settings` | New `buildDefaultSettings(portal, profile)` factory that returns a **complete** `PortalSettings` (§5.2) |
| G-2 | Mobile app record is created only when someone opens the Mobile App panel (`ensureMobileApp`) | Kaltivater's `mobileApps` row has `createdBy: "system"`, created days after the portal | Call `ensureMobileApp` during creation (record only; no APK build) |
| G-3 | No `invoiceSettings` row at creation | Kaltivater's row was created on first InvoiceFlow use | Seed it from portal details (name, address, phone, email, GST 18, prefix `INV-YY`) |
| G-4 | Category taxonomy mismatch: 11 UI categories vs 5 classifier industries vs ~100 template seeds (`templates.ts`) | §2.2 D-4 | One mapping table (§4) used by modal, classifier, snapshot picker and catalogue generator |
| G-5 | Template catalogue seeding uses `classifyIndustry(portal.niche)` only, so the snapshot and the niche can disagree (the Kaltivater mismatch) | §1 data finding | Choose the snapshot **from** the mapped category; reject or warn when snapshot vibe ≠ category |
| G-6 | No end-to-end "is everything there?" check | — | `checkParity()` (§5.3) |
| G-7 | Progress UI is not linked to server stages | §2.3 D-10 | Stage events (§5.4) |
| G-8 | The new Adoll create modal (screenshots) is **not in `cluvexfunnel`**. Strings such as "Create Store & Magic Link", "Portal Due Calculator" and "We couldn't tell the category" have no match in this repo | grep over `app/`, `components/`, `lib/` | The Adoll front end must call the Cluvex create API (§7). If Adoll has its own copy of the creation logic, replace it with the shared pipeline |

---

## 4. Category map (single source of truth)

New file: `lib/client-portals/categories.ts`. Every create-flow decision reads from this map.

| UI category (modal) | Industry (catalogue engine) | Default snapshot vibe | Sell mode | Store template / background | Promise copy (header · footer · button) | Build step labels (3–6) |
|---|---|---|---|---|---|---|
| Restaurant & Food | `restaurant` | restaurant / cafe | instant (cart + WhatsApp) | warm template | "online menu & ordering" · "menu with dishes, prices and photos" · **Create Menu Store & Magic Link** | Building your menu · Adding dishes · Applying theme · Setting up ordering |
| Online Store & Shop | `retail` | retail | instant | shop template | "online store" · "store stocked with products, prices and photos" · **Create Store & Magic Link** | Building storefront · Stocking products · Applying theme · Setting up checkout |
| Salon & Beauty | `salon` | beauty | inquiry → booking | beauty template | "booking page" · "service menu with prices + booking form" · **Create Booking Page & Magic Link** | Building booking page · Adding services · Applying theme · Setting up bookings |
| Fitness & Gym | `fitness` | fitness | instant (plans) | fitness template | "membership page" · "plans, classes and trial booking" | Building page · Adding plans · Theme · Enquiries |
| Digital / SaaS Agency | `agency` | marketing | **inquiry** | professional template | "services page" · "services, retainers and an enquiry form" · **Create Services Page & Magic Link** | Building services page · Adding services · Theme · Setting up enquiries |
| Coach & Consultant | `agency` → new `coaching` (phase 2) | coaching | inquiry | professional | "booking page" · "packages and discovery-call form" | as agency |
| Healthcare & Clinic | new `clinic` | health | inquiry (appointment) | clinical light | "appointment page" · "treatments, doctors and appointment form" | Building page · Adding treatments · Theme · Appointments |
| Course & Education | new `education` | education | instant (courses) | education | "course page" · "courses, batches and enrolment" | … |
| Real Estate & Property | new `property` | property | inquiry | property | "listings page" · "listings and site-visit form" | … |
| Pest Control | new `home` | home | inquiry | home services | "service page" · "treatments and inspection booking" | … |
| Home & Local Services | new `home` | home | inquiry | home services | "service page" · "services and call-back form" | … |

Notes:
- Phase 1 maps the 6 new categories onto the nearest existing industry for the **catalogue** (clinic/coaching/education/property/home → `agency` service-type products with category-specific names from the template seeds). Phase 2 adds real catalogues.
- **Every** category gets **every** F-module. Only content and defaults change.
- Steps 1, 2 and the last step are fixed: *Analyzing your business*, *Understanding your business*, *Finalizing & publishing* (= parity check).

---

## 5. Target design

### 5.1 Parity manifest (`lib/client-portals/parity.ts`)

```ts
export type FeatureId = "F-01" | … | "F-26";
export interface FeatureSpec {
  id: FeatureId;
  label: string;                 // shown in the success report
  stage: CreateStageId;          // which build step provisions it
  provision: "eager" | "lazy";
  provisioner?: (ctx: ProvisionCtx) => void;          // eager only; idempotent
  check: (db: PortalsDb, portal: ClientPortal) => ParityResult; // always
}
export const PARITY_MANIFEST: FeatureSpec[] = [ /* rows F-01 … F-26 */ ];
export const REFERENCE_PORTAL_SLUG = "kaltivater-groups";
```

- `provisionAll(db, portal, category)` runs every eager provisioner in manifest order. Each provisioner is **idempotent** (it checks before inserting), so retries and backfills are safe.
- `checkParity(db, portalId)` returns `{ total, passed, failures: {id, reason}[] }`.
- `diffAgainstReference(db, portalId)` compares the **shape** (keys and record types, not values) of the new portal with Kaltivater Groups. It is a dev/CI tool that flags any module Kaltivater has but the manifest lacks.

### 5.2 Full default settings (`buildDefaultSettings`)

Returns a complete `PortalSettings`, so there are no `absent = defaults` branches at read time:

```
hours           (from category; restaurant 09–22/23, services 10–19, Sun closed for clinics)
delivery        { enabled (instant categories only), fee 40, radiusKm 8, freeAbove null, minOrder 199|0 }
payments        { cod, upi, upiId "", links true, card false, gateway "none" }   // keys empty, server-only
notifications   { email true, whatsapp true, newOrderAlerts true }
branding        { primary, logoUrl null, tagline "<Business> · powered by Cluvex", background, templateKey }
exclusiveOwnerControl false
ordering        { mode (from §4), whatsappOneTap true }
content         { engine "builtin", generatedAt now, tagline, story (category template), highlights [], coverImageUrl "", videoUrl "" }
checkout        sanitizeCheckout({ fulfillment by category, gstPercent 18, autoInvoice true, paymentNote, invoiceNote, showMap false, … })
inquiry         { buttonLabel, formTitle, formSubtitle, submitLabel, successMessage, fields DEFAULT_INQUIRY_FIELDS }
storefront      { heroHeading, heroSubheading (category), catalogueImages [], openForOrders true, whatsapp = phone, policies { refund, terms, privacy } }
appearance      { schemaVersion CURRENT, accent, palette template, layout grid, finish, background, fonts, sizes, meta.origin "create" }
```

- Move the inline defaults that live in `store-studio.tsx` today (e.g. inquiry text, `DEFAULT_INQUIRY_FIELDS`) into `lib/client-portals/defaults.ts`, so Studio and creation share one source.
- **Fix:** Kaltivater's `payments.gateway = "stripe"` with empty keys must not become the default. Default to `"none"` until keys are entered.

### 5.3 Creation pipeline (replaces the single `applySnapshot` call)

```
POST /api/client-portals/magic   { prompt, category?, idempotencyKey }
 S1 analyze      parse prompt → businessName, city, phone, owner name (+ Places lookup)
 S2 classify     classifyIndustry() → category map (§4); if null → 409 needs_category (modal shows picker)
 S3 core         entitlement check (trial 1/1) → createPortal() (credits/Due, slug, code, billing, audit)   F-01..F-05
 S4 storefront   buildDefaultSettings() + apps row + storefront/hero/content                                F-06, F-08, F-10, F-18
 S5 catalogue    AI products (Claude) or template catalogue; validate; publish live                          F-07, F-09
 S6 theme        appearance + store template + mobile-app record (ensureMobileApp)                           F-11, F-19
 S7 ordering     checkout + payments + inquiry + invoiceSettings + WhatsApp templates (category)             F-13, F-20, F-21
 S8 channels     content-studio brand profile seed; Google review route; marketing routes                    F-12, F-14–F-17, F-22–F-24
 S9 verify       checkParity() — all 26 must pass → status "active"; else "setup_incomplete" + failures
 S10 notify      queuePortalNotifications() ONLY after S9 passes
```

- S3–S8 run inside **one** `mutatePortalsDb` transaction, as `createPortal` does today. A failure rolls back everything, including credits. The only exception is S5 when AI generation is used: it runs **before** the transaction (pure function), and its validated output is written inside it.
- New portal status `setup_incomplete` (shown on the card in amber with **Retry setup**). `POST /api/client-portals/{id}/repair` re-runs the idempotent provisioners and then S9.

### 5.4 Real progress (fixes D-9…D-12)

- The server writes stage events `{stage, label, status, featureIds}` to a `createJobs` row. The modal polls `GET /api/client-portals/create-jobs/{jobId}` every 700 ms (or uses SSE).
- Progress % = completed stages / total stages, with **S9 shown as "Running final checks… 18/26"**.
- The counter shows **"Adds to due balance: 1,500"** (or "Charged 1,500 from wallet" when paid). The value comes from the API response, not an animation.
- The slim header stays visible: business name + **Continue in background**. Closing the modal leaves the job running; the card shows "Setting up…".

---

## 6. The "every time" protocol — Before / During / After review

This runs **every time a portal is created in QA, and on every release that touches Client Portals**. Part of it is automated (CI) and part is a short human checklist.

### 6.1 Automated (Playwright, `e2e/client-portals-parity.spec.ts`)

For **each** of the 11 categories (prompts reuse the modal chips plus one per new category):

| Stage | Screenshot(s) captured (deviceScaleFactor 1, 1366×768 + 390×844 mobile) | Assertions |
|---|---|---|
| **BEFORE** | `before-list.png`, `before-modal-empty.png`, `before-modal-category.png` | Banner hidden at 0 clients (B-1); trial counter correct (B-2); lock/pause wording identical in calculator and modal (B-4/D-7); header/footer/button copy matches the category promise (D-1/D-8); **exactly one** element with `data-selected-category` (D-5) |
| **DURING** | `during-20.png`, `during-60.png`, `during-99.png` (taken when those stage events arrive) | Step labels = category labels (D-9); all steps visible without scrolling (D-9); due counter shows 1,500, never another value (D-11); close/"Continue in background" visible (D-12); % never goes backwards |
| **AFTER** | `after-success.png`, `after-card.png`, `after-owner-<tab>.png` ×8, `after-studio-<panel>.png` ×12, `after-shop.png` | Parity report 26/26 (A-2); card anatomy (A-3); calculator = 1,500 due (A-4); every owner tab and Studio panel renders with no error boundary and no "not configured" placeholder (A-6); `/shop/{slug}`, `/review`, `/poster`, `/giveaway`, `/refer`, manifest, sw.js, icon all 200 |

- Visual baselines are stored per category. A diff above 2 % fails CI and attaches the before/after images to the run.
- The **reference run** also screenshots Kaltivater Groups' owner tabs and Studio panels. The test then checks that the new portal's panel list matches Kaltivater's: same panels, same section titles (from §1.1 F-08…F-16).

### 6.2 Server-side parity in CI (`lib/client-portals/__tests__/parity.test.ts`)

- Create one portal per category against a fresh store → `checkParity` = 26/26.
- `diffAgainstReference(kaltivater)` → no missing record types or settings keys.
- Idempotency: the same `idempotencyKey` twice → one portal, one charge.
- Failure injection: make S6 throw → nothing persisted, no credits charged, no notification sent.
- Category consistency (P-12): agency portal has no `menu_item` products; restaurant portal has no "strategy call" template.

### 6.3 Human checklist (on every release, ~5 minutes)

1. **Before:** open Client Portals with 0 portals; check banner, trial notice and calculator wording.
2. **During:** create "Rahul Dental Clinic in Pune, phone 98765 43210"; check that the category is detected as Healthcare (or picked once with no duplicate pill), the copy says "appointment page", the steps fit, and the due amount shows 1,500.
3. **After:** confirm the success screen shows 26/26, then open the owner link → click all 8 tabs → open Store Studio → click every panel → open the shop on mobile → Install App.
4. Compare side by side with Kaltivater Groups' Studio: same panels and sections.

### 6.4 Make it stick

- Add a **"Client Portal parity"** block to `AGENTS.md` / `README.md`: *"Any change to Client Portals must keep `PARITY_MANIFEST` and `parity.test.ts` green and run `npm run e2e:parity`. New owner/studio features must add a manifest row, a provisioner and a check."*
- Add a PR template checkbox: "Parity manifest updated / screenshots Before–During–After attached."
- Run the backfill (§7.3) after each deploy, so existing portals gain new modules.

---

## 7. API, data and migration changes

### 7.1 Endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/client-portals/magic` | Prompt-based create (S1–S10); returns `{ jobId }` or `409 needs_category { suggestions[] }` |
| GET | `/api/client-portals/create-jobs/{jobId}` | Stage events + final `{ portalCard, parity }` |
| POST | `/api/client-portals/{id}/repair` | Re-run idempotent provisioners + parity |
| GET | `/api/client-portals/{id}/parity` | Parity report (card badge, support tooling) |
| GET | `/api/client-portals/categories` | The 11-category map for the modal (labels, icons, promise copy, step labels) |

The existing `POST /api/client-portals` (snapshot wizard) is kept and internally calls the same `provisionAll` + `checkParity`, so **both** create paths reach parity.

### 7.2 Data model

- `ClientPortal.status`: add `"setup_incomplete"`.
- `ClientPortal.category`: new field (UI category id). `niche` stays for display.
- `PortalsDb.createJobs[]`: `{ id, agencyId, idempotencyKey, prompt, category, stages[], portalId, parity, createdAt, finishedAt }`.
- `PortalsDb.parityReports[]` (latest per portal) — optional; it can be computed on demand.

### 7.3 Backfill for existing portals (Kaltivater included)

`scripts/backfill-parity.ts`: for every non-deleted portal, run `provisionAll` (idempotent; **never overwrites** existing owner values) and then `checkParity`, and log the result. Kaltivater must show 26/26 with **zero writes**, which confirms that the manifest describes it correctly.

---

## 8. Phased delivery and task list

### Phase 1 — Parity engine (backend) · ~4–5 days
1. `lib/client-portals/defaults.ts` — move Studio inline defaults; `buildDefaultSettings()` (G-1).
2. `lib/client-portals/categories.ts` — 11-category map (§4); extend `classifyIndustry` keywords (D-4, G-4).
3. `lib/client-portals/parity.ts` — manifest F-01…F-26, provisioners, `checkParity`, `diffAgainstReference`.
4. Refactor `applySnapshot` → call `provisionAll`; seed `invoiceSettings` (G-3), `ensureMobileApp` record (G-2), content-studio brand profile, category WhatsApp templates; snapshot chosen from category (G-5).
5. Gate notifications and `active` status on parity; add `setup_incomplete` + repair route.
6. Unit tests (§6.2) + backfill script (§7.3).

### Phase 2 — Magic create API + real progress · ~3 days
7. `/magic` route with S1–S10 and a `createJobs` store; entitlement check (B-2).
8. Job polling endpoint; stage → label mapping from the category map.

### Phase 3 — Adoll modal and list page fixes · ~3 days (in the Adoll front-end repo, G-8)
9. Category-driven copy (D-1, D-8), credit pill label (D-2), one selected-category state (D-5), "All tools" popover (D-6).
10. Progress screen driven by the job API (D-9…D-12), fixed 1,500 due display (D-11).
11. Success screen + parity report + retry (A-1, A-2); card/calculator refresh (A-3…A-5).
12. List page: banner hiding (B-1), shared lock wording (B-4/D-7), layout alignment (B-5), "How it works" copy from the manifest (B-3).

### Phase 4 — Every-time verification · ~2 days
13. Playwright parity suite for 11 categories × Before/During/After, with visual baselines (§6.1).
14. AGENTS.md rule, PR template, CI job `e2e:parity`, post-deploy backfill hook (§6.4).

### Phase 5 — Category depth (follow-up)
15. Real catalogues and themes for clinic, education, property, home services and coaching.
16. Fix Kaltivater's own content mismatch (restaurant niche with agency catalogue). This is the owner's decision: re-categorise as **Digital / SaaS Agency**, or regenerate a restaurant catalogue with AI Content.

---

## 9. Acceptance criteria

1. Creating a portal from **any** of the 11 categories ends with a parity report of **26/26**, and the portal is `active`.
2. A new portal's owner workspace shows all **8 tabs** and Store Studio shows the **same panels and section titles** as Kaltivater Groups, with no "not set up" placeholders.
3. New portal settings contain every key listed in §5.2. `diffAgainstReference` reports no missing keys.
4. The modal shows category-specific copy; only one selected-category element exists; all build steps are visible; the due amount shows exactly 1,500 (or "charged 1,500").
5. Progress comes from server stages; the last step is the real parity check.
6. A failure at any stage charges nothing, sends nothing, and leaves no partial portal. A partial lazy-module failure gives `setup_incomplete` with a working **Retry setup**.
7. The trial limit (1/1) blocks creation **before** any AI work.
8. "Locked" vs "pauses" wording is identical in the calculator, modal and emails.
9. The Before/During/After Playwright suite passes for all 11 categories in CI, and the backfill makes Kaltivater 26/26 with zero writes.

---

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| The manifest drifts as new features ship | `diffAgainstReference` in CI fails when Kaltivater has a record type or settings key the manifest doesn't cover |
| Backfill overwrites owner edits | Provisioners only fill **missing** keys; unit test with a heavily edited fixture |
| AI catalogue slow or failing | S5 runs before the transaction with a timeout; falls back to the category template catalogue; the progress label says so |
| Visual tests are flaky (animations, rotating sub-text) | Disable animations in test mode; screenshot on stage events, not timers |
| Two front ends (Adoll, Cluvex) drift | Adoll calls the Cluvex API only; categories and copy come from `/api/client-portals/categories` |

---

## 11. Open decisions (recommended default in brackets)

1. Unpaid at -50,000: **lock** or **pause**? [**Lock** — matches the calculator; update the modal text]
2. Should a portal that fails parity still count against the trial's 1 portal? [No — `setup_incomplete` portals don't count until active]
3. Should mobile-app creation run an APK build at creation time? [No — record only; build on demand, as today]
4. Kaltivater Groups' category: re-categorise as Digital / SaaS Agency, or regenerate a restaurant catalogue? [Re-categorise — its products and templates are agency content]
5. Where does the Adoll modal code live? [Separate Adoll front-end repo; connect that folder so Phase 3 can be implemented directly]
