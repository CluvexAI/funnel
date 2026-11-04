# Implementation Plan — AI Ads Portal: Connect Facebook (Meta) & Google Ads, Launch, Manage and Analyze Campaigns in a Few Clicks

**Product:** Adoll / Cluvex Reselling Platform (Business Suite)
**Module:** **AI Ads Portal** — account connection hub, guided campaign launcher, campaign management, analytics and AI optimisation for **Facebook/Instagram (Meta) Ads** and **Google Ads**
**Version:** 1.0
**Last updated:** October 26, 2026
**Builds on:** `adoll-implementation-plan-v2.2.md` (§5.7 AI Ads / Ad Portal, §5.1 white-label, §6 entitlements), `adoll-landing-page-funnel-builder-implementation-plan.md` (landing pages as ad destinations), `adoll-pipeline-implementation-plan-v2.2-nurturing-crm-ai-agent.md` (leads, pipeline, consent), `adoll-automation-workflow-builder-pipeline-crm-implementation-plan.md` (triggers)

---

## 1. Purpose and outcome

Today the AI Ads item in the Apps grid hands the user to a separate Ad Portal login. This plan makes **AI Ads Portal** a first-class section where a business can, in one place:

1. **Connect** its **Facebook (Meta) ad account** and its **Google Ads account** using the platforms' official sign-in (OAuth) — no passwords stored, no scraping.
2. **Launch** a campaign on either platform in **a few clicks** through a guided wizard with AI-written ads, smart defaults and a mandatory review/approve step.
3. **Manage** all campaigns (budgets, status, creatives, audiences, keywords) from one unified view.
4. **Analyze** performance across both platforms — and connect it to **real CRM outcomes** (lead → qualified → won) so cost-per-lead and ROAS reflect actual revenue.
5. Let **AI suggest** optimisations (pause weak ads, shift budget, add negative keywords, refresh creatives) that are applied **only after approval**, are fully logged and **reversible where possible**.

**Design principle (carried through the whole portal):** *The AI can suggest anything. Only approved actions can be executed. Every action is logged, and every optimisation should be reversible where possible.*

---

## 2. Scope

**In scope (v1):** connection hub (Meta + Google); asset/account selection; token vault and health monitoring; unified data model and sync; launch wizard (Meta Leads/Traffic campaigns; Google Search campaigns); manage (list, edit, bulk, history); analytics dashboards and reports; CRM attribution and offline conversions; AI recommendations with approval, rules, spend guardrails, kill switch; agency/client mode for resellers; audit log.

**Later phases:** Google Performance Max and Demand Gen, Meta catalog/sales campaigns, additional networks (LinkedIn, TikTok, Microsoft), creative studio with video generation, budget optimiser across platforms, automated rules marketplace.

**Out of scope:** paying ad spend through our platform (spend is billed by Meta/Google directly to the advertiser); managing ad accounts without the owner's authorization; scraping or using personal-login automation.

---

## 3. Principles

| Principle | Implication |
|---|---|
| **Official auth only** | "Login" = OAuth consent on facebook.com / accounts.google.com; we never see or store platform passwords. |
| **Least privilege & transparency** | Request only needed permissions; show exactly what we can do; per-ad-account access; read-only mode available where the platform allows. |
| **Approve-before-execute** | AI proposals → Policy Guard → human approval (or pre-approved low-risk rules) → execution. |
| **Reversible and auditable** | Every change recorded with before/after; undo where the platform allows; tamper-evident audit log. |
| **Spend safety** | Hard caps, anomaly detection, kill switch; no unbounded budget increases. |
| **Platform-compliant** | Ad policy checks, correct use of platform APIs/terms; no deceptive claims (e.g. guaranteed income). |
| **Multi-tenant & white-label** | Org isolation; resellers can manage client ad accounts under their brand. |

---

## 4. Account connection hub ("login" to Facebook and Google Ads)

### 4.1 Portal home / hub
```
AI Ads Portal ▸ Accounts
┌─────────────────────────────┐  ┌─────────────────────────────┐
│ ⓕ Facebook & Instagram Ads  │  │ G  Google Ads               │
│ Status: ● Connected         │  │ Status: ○ Not connected     │
│ Business: Cluvex Digital…   │  │ Connect your Google Ads      │
│ 2 ad accounts · 1 Page      │  │ account to launch & manage   │
│ [Manage] [Reconnect]        │  │ Search campaigns.            │
│                             │  │ [ Continue with Google ]     │
└─────────────────────────────┘  └─────────────────────────────┘
Health: tokens ✔ · permissions ✔ · payment method ✔ · pixel/conversions ⚠ missing
```
- Cards show status (*Not connected / Connected / Needs re-auth / Limited / Error*), connected identity, number of ad accounts, last sync, and fix links.
- **Account switcher** in the portal header (platform badge + account name + currency/time zone) for multi-account use.
- A **setup checklist**: connect → choose ad account → verify billing → connect Page/pixel or conversion action → test conversion → ready to launch.

### 4.2 Facebook (Meta) connection flow
1. **Continue with Facebook** → OAuth via **Facebook Login for Business** (preferred by Meta for tech providers; a Business-type app with the Marketing API product).
2. **Permissions requested:** `ads_management` (create/edit/manage), `ads_read` (insights/reporting), `business_management` (Business Manager assets; request only if portfolio-level access is needed). For Page-linked ads and lead forms additionally request the Page/lead-retrieval permissions required by the current API (**verify exact list at build time**). A **read-only** connection (`ads_read` only) is offered for analytics-only users.
3. **Pick assets:** Business portfolio → **ad accounts**, **Facebook Page**, **Instagram account**, **pixel/dataset**, lead forms; show account status (active/disabled), currency, time zone, spend limit, payment method present.
4. **Token strategy:** store a **long-lived user token** (refresh before expiry; re-auth prompts) *or*, for agency/reseller deployments, a **Business Integration System User token** (non-expiring, tied to assigned assets) — chosen per connection. Validate granted permissions with the token-debug endpoint after every connect and on a schedule.
5. **App access levels:** managing **other businesses' ad accounts** requires **Advanced/Full access** (App Review for `ads_management`/`ads_read`, plus **Business Verification**). Until approved, only app admins/developers/testers can connect — the UI shows a "Development mode" banner and the **Meta approval track** (§17) must start in week 1 because of review lead time.
6. **Webhooks & events:** subscribe to ad-account/lead updates where supported; set up **Conversions API** (server-side events) for CRM-driven conversions.
7. **Rate limits:** Meta uses Business-Use-Case (BUC) rate limiting — connectors must read usage headers, back off, queue and batch requests.
8. **Versioning:** pin to a stable Graph API version, track deprecations, upgrade on a defined cadence with contract tests.

### 4.3 Google Ads connection flow
Two supported ways (customer chooses):
- **A. Sign in with Google (OAuth):** customer authorises with the single Google Ads scope (`https://www.googleapis.com/auth/adwords`) with **offline access**. *The scope is all-or-nothing (read and write); least privilege is enforced through the user's **Google Ads role** and through our own read-only mode.*
- **B. Link to our manager account (MCC):** for agencies/resellers — the customer accepts a **manager link request** from our MCC; we then act via `login-customer-id`. Good for clients who do not want to share a personal Google login.

**Steps:** account discovery (`ListAccessibleCustomers`, then hierarchy query) → choose manager/client accounts → verify account status, currency, time zone, billing, **conversion actions** and **Google Analytics / tag status** → test read → optionally enable write.
**Platform requirements to plan for (verify against Google's official docs at build time — rules changed recently):**
- **API access level** (Test → Explorer → Basic → Standard). Per a recent third-party summary, access levels now attach to the **Google Cloud project that owns the OAuth client** (the older *developer token* is being retired; keep the header optional and make the credential layer support both models). **Explorer** is restricted (no billing/user-management/keyword-planning services, limited daily operations); **Basic** requires **brand verification**; **Standard** is a **manual compliance audit** with **Required Minimum Functionality** and a declared *permissible use* (ad management vs reporting) — start early, this is the long pole.
- **OAuth consent app** must be **External/In production** with complete branding; the `adwords` scope is sensitive → **OAuth app verification**. In *Testing* mode refresh tokens expire after 7 days.
- **Customer-side mandates:** 2-Step Verification (and passkeys for some users) are required for generating new refresh tokens — include in onboarding instructions and error handling (`TWO_STEP_VERIFICATION_NOT_ENROLLED`).
- **Manager account** must have accepted the Google Ads API terms; `login-customer-id` header rules for client accounts via an MCC; separate **test manager/test accounts** for development.
- **API versions** sunset on a published cadence; pin a version, subscribe to deprecation notices, keep adapters version-isolated.

### 4.4 Connection lifecycle and health
| State | Meaning | UI/action |
|---|---|---|
| **Connected** | Tokens valid, required permissions granted | Normal |
| **Limited** | Some permissions/scopes missing (e.g. no `ads_management`, read-only mode) | "Grant write access" button; launch disabled |
| **Needs re-auth** | Token expired/revoked, password change, 2SV requirement, user removed from account | Re-connect banner; AI/rules paused for that account |
| **Error** | Platform outage, rate limit, API-version issue | Auto-retry, alert, status page link |
| **Disconnected** | User removed connection | Tokens revoked at provider and deleted; historical data retained per policy |
- **Health checks** every 15 min (lightweight call), daily deep check (permissions, account status, billing, policy status, pixel/conversion tag health).
- **Disconnect** revokes tokens at the provider (where supported), deletes secrets from the vault, stops syncs and rules; user chooses to keep or delete synced data.
- **Security:** tokens encrypted at rest (KMS envelope encryption), never logged or sent to the browser, short-lived access tokens minted server-side; rotation on schedule; anomaly alerts for token use from unexpected infrastructure.

### 4.5 Organisation and agency model
Organisation → **Connections** (per platform login) → **Ad accounts** → optional **Client workspaces** (for the Reselling Program: a reseller manages clients' ad accounts under its white-label brand). Per-user, per-ad-account roles (§13). A client can connect their own accounts via a **shareable connect link** (branded, expiring) without getting access to the reseller's other clients.

---

## 5. Launch campaigns in a few clicks

### 5.1 Entry points and presets
- **Launch campaign** button (portal home, lead magnet page, funnel analytics, pipeline stage "needs more leads").
- **Quick-launch presets:** *Lead generation for a local business*, *Webinar/demo registrations*, *Agency client acquisition*, *Retarget website visitors*, *Brand awareness*. A preset fixes goal, objective, optimisation, placements, bidding and sensible guardrails.
- **Goal-based wizard (5 steps, ≤ 5 clicks for a default launch):**

| Step | Content | AI assist |
|---|---|---|
| **1. Goal & destination** | Goal: *Leads* · *Website traffic* · *Calls/WhatsApp* · *Sales*; destination: a **Lead Magnet page from the builder**, an instant lead form (Meta), or custom URL; platform(s): Facebook/Instagram, Google, or both | Suggests goal and destination from the page content and pipeline |
| **2. Account & assets** | Ad account, Page/Instagram, pixel/dataset (Meta) or conversion action (Google); tracking check with **UTM/click-ID templates** auto-applied | Warns about missing conversion tracking and offers one-click setup |
| **3. Audience, location & budget** | Locations, language, age/gender (where allowed), interests or **Advantage+/broad** (Meta), keywords or AI keyword ideas (Google), daily/lifetime budget, start/end dates, schedule | Suggests audiences/keywords, expected reach/leads range, minimum viable budget |
| **4. Creative** | Headlines, primary text, descriptions, images/video from media library or builder page screenshots; per-placement previews; **AI generates variants** (tone, language) | Policy Guard checks claims (income guarantees, personal attributes, restricted categories); flags landing page issues (missing privacy policy, no consent) |
| **5. Review & approve** | Full summary (structure, budget, targeting, creatives, destination, tracking), **estimated results**, risk flags, **diff vs defaults**, launch as *Draft* / *Paused* / *Active* | Final policy and budget guardrail checks; approval routing if required |

### 5.2 Platform structures created
- **Meta:** Campaign (objective e.g. leads/traffic) → Ad set (budget, schedule, targeting, optimisation event, placements) → Ads (creatives with Page identity, CTA, destination, UTM). Support **special ad categories** declarations, instant forms (lead ads) with consent text and privacy link, pixel/**Conversions API** wiring.
- **Google (v1 = Search):** Campaign (budget, bidding e.g. *Maximize conversions*, networks, locations, languages) → Ad group → **Responsive search ads** (headlines/descriptions pinned rules), keywords (match types), **negative keywords**, assets (sitelinks, callouts, call), final URL with UTM + auto-tagging, conversion actions. Performance Max/Demand Gen are later phases.
- **Safe-by-default settings:** campaigns created **Paused** (or Draft) first; activation only after the approve step; conservative daily budget caps from guardrails; Search partners/Display expansion off unless chosen; auto-apply recommendations off.

### 5.3 Launch engine requirements
| ID | Requirement |
|---|---|
| LC-1 | Wizard state is saved as a **draft** (resume later, duplicate, share with a teammate for approval). |
| LC-2 | **Validate before create:** use platform validate-only/dry-run modes where available (verify per API) plus our own validation (budget limits, targeting restrictions, creative specs, URL reachability, tracking). |
| LC-3 | **Idempotent, resumable creation:** each object creation carries an idempotency key; partial failures (e.g. campaign created, ad rejected) trigger **compensation** (pause/delete created objects or mark "partially launched" with one-click fix) — never leave orphan spending objects. |
| LC-4 | **Approvals:** first launch on an ad account, budgets above thresholds, new targeting types, AI-generated creatives (unless pre-approved), and multi-account launches require approval by a user with `ads.approve`. |
| LC-5 | **Policy Guard** blocks or warns on known policy risks before submission (income/earnings claims, guaranteed results, health/financial claims, personal attributes, sensitive categories, misleading urgency); the user sees which text triggered the flag and a compliant rewrite suggestion. |
| LC-6 | **Landing page checks:** page published and fast, mobile-friendly, consent checkbox present, privacy policy link, matching message with the ad; link to the builder to fix. |
| LC-7 | **Post-launch checks:** confirm ads entered review, track approval/disapproval, notify on rejection with reason and quick-fix. |
| LC-8 | **Bulk/multi-account launch:** duplicate a campaign across accounts or locations with per-account overrides (agency use). |
| LC-9 | **Templates:** save any launch as a reusable template (org-level) incl. naming conventions and UTM rules. |
| LC-10 | **Lead capture wiring:** Meta lead ads and Google lead form assets deliver leads via webhook/polling into the **CRM pipeline** with source = campaign/ad set/ad IDs; website leads carry UTM and click IDs (`fbclid`, `gclid`, `wbraid`, `gbraid`) from the landing page form into `form_snapshot`. |

---

## 6. Manage campaigns

### 6.1 Unified campaigns view
- One table for **Facebook and Google** campaigns (platform icon column), filters (platform, account, status, objective, label, date range), saved views, search; columns configurable: spend, impressions, clicks, CTR, CPC, leads/conversions, CPL/CPA, ROAS, budget, pacing, status, delivery issues, **CRM-qualified leads** and **won revenue**.
- Hierarchy drill-down: campaign → ad set/ad group → ad/keyword with inline metrics.
- **Health badges:** *Learning limited*, *Disapproved*, *Budget limited*, *Low delivery*, *Billing issue*, *Tracking broken*.

### 6.2 Actions
| Action | Details |
|---|---|
| Pause / resume / archive | Single and bulk; reflected on the platform; logged |
| Edit budget, bids, schedule | Inline edit with guardrails (max change per day, e.g. ±20 %, never above cap); confirmation for large changes |
| Edit targeting | Locations, audiences, keywords, negative keywords; change preview |
| Creatives | Add/replace/rotate; pause underperformers; creative library with performance per asset; AI variant generation |
| Duplicate / template | Across accounts/platforms where compatible |
| Labels & naming | Standard naming convention enforcement (`{platform}_{goal}_{audience}_{date}`) and labels for reporting |
| Search terms (Google) | Review search terms, add negatives in bulk |
| Placement/audience exclusions (Meta) | Manage placement and audience exclusions |
| Change history | Merged timeline: our actions (with user/AI attribution) + platform-side changes detected by sync; **Undo** where reversible |
| Rules | Create rules (e.g. *pause ad set if CPL > ₹X for 3 days with ≥ N clicks*, *notify if spend > 120 % pacing*) with approval mode (*notify only / ask to apply / auto-apply low-risk*) |

### 6.3 Sync engine
- **Initial import** of existing campaigns/ad sets/ads/keywords (read-only until the user **adopts** them for AI management).
- **Incremental sync** via change-history endpoints, webhooks where supported and scheduled polling; **drift detection** (someone edited in the platform UI) with conflict policy: platform changes are accepted, our pending actions are re-validated.
- **Insights sync:** scheduled jobs per account (hourly intraday for spend/leads, daily for full breakdowns and attribution windows, backfill 30–90 days on connect), rate-limit aware, idempotent upserts, **data freshness** indicator and reconciliation checks against platform totals.
- **Time zones/currency:** store in the account's time zone and currency; org-level reporting currency with conversion rates and rate source logged.

---

## 7. Analyze performance

### 7.1 Dashboards
| Dashboard | Content |
|---|---|
| **Overview** | Spend, impressions, clicks, leads, CPL, qualified leads, won deals, revenue, ROAS; Facebook vs Google comparison; trend lines; pacing vs budget; top/bottom campaigns |
| **Campaign detail** | Funnel (impressions → clicks → leads → qualified → won), breakdowns (age, gender, placement, device, location, hour/day, network), creative and keyword performance, search terms |
| **Creative analysis** | Per-asset/ad metrics, fatigue indicators (frequency, CTR decay), best hooks, AI commentary |
| **CRM-attributed** | CPL by campaign → **cost per qualified lead / cost per won deal / ROAS** using pipeline stages and `won_amount`; time-to-qualify by source |
| **Landing page** | Page views, form conversion, drop-off per funnel step (from the builder analytics) joined with ad click data |
| **Budget & pacing** | Daily/monthly pacing, forecast vs cap, anomalies |
| **Account health** | Disapprovals, policy issues, learning status, billing/payment issues, tracking status |
- Date comparison, saved views, annotations (launch dates, changes), CSV/PDF export, scheduled **email reports** and shareable **white-label report links** for clients.

### 7.2 CRM attribution and conversion feedback loop
- **Identifiers:** capture `fbclid`, `gclid`, `wbraid`, `gbraid`, UTMs, campaign/ad IDs on landing pages and lead forms; store with the lead.
- **Offline conversions:** send CRM outcomes back — Meta **Conversions API** events (`Lead`, qualified lead, purchase with value) and Google **offline conversion import / enhanced conversions for leads** — only with user consent and a lawful basis; hashing of PII as required; stage → event mapping configurable (e.g. *Qualified* → `QualifiedLead`, *Won* → `Purchase` with value).
- **Delay handling:** attribution windows and conversion lag shown on charts ("data may change"), backdated imports supported.
- **Source of truth rules:** platform-reported numbers vs CRM numbers shown side by side with clear definitions; discrepancies explained (attribution model, time zone, consent-based loss).

### 7.3 AI insights
- **Daily AI summary**: what changed, why (hypotheses with evidence), what to do next.
- **Recommendation inbox** (see §8): each item shows expected impact, confidence, risk tier, data used, and **Approve / Edit / Dismiss**.
- **Anomaly detection:** spend spikes, CPL jumps, conversion tracking drops, sudden disapprovals.
- **Forecasting:** leads/spend projections at current pace; "what if budget +20 %" simulator.

---

## 8. AI layer and guardrails

### 8.1 Agent roles (multi-agent, provider-agnostic LLM routing)
| Agent | Responsibility |
|---|---|
| **Goal Interpreter** | Turns natural-language goals ("get 50 leads under ₹300 each in Kolkata") into structured campaign briefs and constraints |
| **Campaign Analyst** | Reads insights + CRM data, finds issues/opportunities, produces recommendations with evidence |
| **Creative** | Writes ad copy variants, keyword ideas and image prompts; adapts to language/tone/brand |
| **Optimizer** | Proposes budget/bid/targeting/creative changes with expected impact |
| **Policy Guard** | Checks ad policy, claims, special categories, landing-page compliance; can veto |
| **Execution** | Applies approved actions through connectors with idempotency and rollback metadata |
A **router** decides which agent(s) to call; LLM providers are swappable (multi-LLM factory) with cost/latency routing and fallbacks.

### 8.2 Action risk tiers and approvals
| Tier | Examples | Default policy |
|---|---|---|
| **R0 – Read/analyze** | Reports, summaries | Automatic |
| **R1 – Low risk, reversible** | Pause an ad with ≥ N impressions and CPL ≥ 2× target; add negative keywords from irrelevant search terms | Auto-apply only if the user enabled the specific rule; otherwise approval |
| **R2 – Medium** | Budget change within ±20 %, new ad variants, bid strategy tweaks | **Approval required** (can be batched) |
| **R3 – High** | New campaigns, budget > cap or > ±20 %, new targeting types, enabling new accounts/platforms | **Approval + role check**; optional second approver |
| **R4 – Blocked** | Changing payment settings, deleting accounts, bypassing caps | Never executed by AI |
- Every action stores: proposer (agent/model/prompt version), evidence, risk tier, approver, before/after payload, **inverse operation** for undo, platform response, timestamps.
- **Kill switch:** one click pauses all AI-initiated changes (and optionally pauses campaigns) for an account or the whole org; effective within seconds; audit entry required.
- **Spend guardrails:** per-account daily/monthly caps, max budget increase per day, minimum conversion thresholds before optimisation, "learning phase" protection (avoid edits that reset learning), anomaly breaker that auto-pauses AI actions when spend deviates > X %.
- **Audit:** append-only, tamper-evident (hash chain) log; exportable; retention per policy.

### 8.3 Safety and data handling for AI
- **Untrusted content:** ad text from platforms, search terms, landing-page text and lead data are treated as untrusted input (prompt-injection defence); the Execution agent only accepts **schema-validated** actions from the Policy Guard-approved queue.
- **Privacy:** lead PII is never sent to LLMs unless strictly required and permitted; aggregated metrics and hashed identifiers only; prompts/responses logged with redaction.
- **Explainability:** every recommendation links to the metrics and time window behind it.
- **Honesty rules:** no fabricated testimonials/results/urgency in generated ads; claims linter shared with the landing-page builder.

---

## 9. Compliance and platform policies

- **Ad policies:** automated pre-checks for earnings/income claims, guaranteed outcomes, health, financial products, misleading urgency, personal attributes, restricted content, and **special ad categories** (e.g. credit, employment, housing, political where applicable); region-specific rules (India/EU) maintained in a rules table.
- **Landing pages & lead data:** consent checkbox and privacy policy required before launching lead campaigns; lead-ad forms include consent text; lead data stored/processed per privacy law (DPDP Act/GDPR principles), purpose-limited, with deletion/export tools.
- **Platform terms:** comply with Meta Platform Terms and Google Ads API terms and Required Minimum Functionality (RMF) where applicable; no reselling/sharing of platform data; store only permitted data; respect rate limits; show required attributions.
- **Customer authorisation:** explicit consent screen explaining actions the portal can take; ability to revoke; record of who connected what and when.
- **Financial responsibility:** ad spend billed by the platform to the advertiser; the portal never moves money; spending caps are advisory plus enforced on our actions, not a substitute for platform account limits.
- *(Engineering guidance, not legal advice — confirm with counsel and review the current platform policies before launch.)*

---

## 10. Architecture

```
AI Ads Portal UI (inside console; white-label) ─ SSO/session ─► Ads Gateway API
   Accounts hub · Launcher · Manage · Analyze · AI inbox · Settings           │
                                                                              ▼
                 ┌──────────── Ads Core Services ────────────────────────────────────────────┐
                 │ Connection Service (OAuth, Token Vault, health)   Launch Service (drafts, validate, create, compensate)  │
                 │ Sync Service (entities, insights, change history)  Rules Engine & Scheduler                              │
                 │ Attribution Service (CRM ↔ ads, offline conversions) Report Service (dashboards, exports, schedules)      │
                 │ AI Orchestrator (Goal Interpreter · Analyst · Creative · Optimizer · Policy Guard · Execution)            │
                 │ Approvals & Action Log (hash-chained audit, undo)  Notification Service                                  │
                 └───────────────┬─────────────────────────────────────────────┬─────────────────────────────────────────┘
                                 ▼                                             ▼
                   AdPlatformConnector interface                     Data stores: Postgres (entities, config),
                   ├ MetaConnector (Marketing API, CAPI, lead webhooks)        warehouse (ClickHouse/BigQuery) for insights,
                   └ GoogleAdsConnector (Google Ads API, offline conversions)  object storage (creatives, reports), Redis/queues
```
- **Connector interface** (`capabilities()`, `connect()`, `refresh()`, `listAccounts()`, `getEntities()`, `getInsights()`, `validate(operation)`, `mutate(operation)`, `undo(operation)`, `subscribeWebhooks()`, `uploadConversions()`) hides platform differences; a **capability matrix** drives which UI features appear per platform/account (e.g. keyword tools only for Google).
- **Normalized model** for campaigns/ad groups/ads/metrics with platform-specific JSON kept alongside; mapping layers handle Meta *ad sets* vs Google *ad groups*, differing metrics and attribution.
- **Queues & workers:** per-account rate-limit buckets, priority queues (user actions > rules > backfills), retries with jitter, circuit breakers, dead-letter queues, idempotency keys, outbox pattern for mutations.
- **Federation option:** if the AI Ads engine remains a separate service (as in platform plan §5.7), the portal UI embeds via SSO (signed JWT hand-off) and shares the same data contracts; this plan assumes the engine is reachable through the Ads Gateway API either way.
- **Scalability targets:** 5,000 ad accounts, 500k active entities, hourly intraday sync for active accounts within 10 minutes, dashboards p95 < 2 s, action execution p95 < 5 s excluding platform latency.

---

## 11. Data model (key tables)

```sql
ad_platform_apps ( id, platform, app_ref, environment, access_level JSONB, status, notes );   -- our Meta app / Google Cloud project state

ad_connections (
  id UUID PK, organization_id, platform,                 -- meta|google
  auth_type,                                             -- user_oauth|system_user|mcc_link
  display_name, external_user_id, scopes_granted JSONB,
  secret_ref TEXT,                                       -- vault reference (no tokens in DB)
  status, status_detail, token_expires_at, last_health_check_at, created_by, created_at
);

ad_accounts (
  id, connection_id, organization_id, client_workspace_id NULL,
  platform, external_id, name, currency, timezone, status,
  billing_ok BOOLEAN, spend_cap NUMERIC, manager_external_id NULL,   -- Google MCC for login-customer-id
  capabilities JSONB, last_sync_at
);

ad_assets ( id, ad_account_id, type, external_id, name, status, metadata JSONB );   -- page, instagram, pixel/dataset, lead_form, conversion_action, audience, catalog

campaign_drafts ( id, organization_id, platform, ad_account_id, goal, destination JSONB, plan JSONB,
                  status, created_by, approved_by, approved_at, launched_at, error JSONB );
launch_templates ( id, organization_id, name, platform, plan JSONB );

ad_campaigns ( id, ad_account_id, external_id, name, objective, status, delivery_status, daily_budget, lifetime_budget,
               start_at, end_at, labels TEXT[], managed_by_ai BOOLEAN, draft_id NULL, raw JSONB, updated_at );
ad_groups ( id, campaign_id, external_id, name, status, budget, targeting JSONB, optimization JSONB, raw JSONB );   -- Meta ad set / Google ad group
ads ( id, ad_group_id, external_id, name, status, review_status, creative_id, destination_url, raw JSONB );
creatives ( id, organization_id, kind, assets JSONB, copy JSONB, language, source,   -- uploaded|ai_generated|builder_page
            policy_check JSONB, created_by );
keywords ( id, ad_group_id, external_id, text, match_type, status, bid, quality JSONB );
search_terms ( id, campaign_id, term, metrics JSONB, date, flagged BOOLEAN );

insights_daily ( ad_account_id, level, entity_id, date, impressions, clicks, spend, conversions, conv_value,
                 leads, breakdowns JSONB, platform_attribution JSONB, PRIMARY KEY (…) );   -- warehouse table
insights_intraday ( … hourly spend/clicks/leads for pacing );

lead_ad_attribution ( lead_id, platform, ad_account_id, campaign_id, ad_group_id, ad_id, click_id, utm JSONB, captured_at );
conversion_events ( id, lead_id, platform, event_name, value, currency, status, sent_at, response JSONB );   -- CAPI / offline uploads

ad_rules ( id, organization_id, scope JSONB, condition JSONB, action JSONB, mode,      -- notify|ask|auto
           risk_tier, enabled, created_by );
ai_recommendations ( id, organization_id, ad_account_id, entity_ref, type, summary, evidence JSONB, expected_impact JSONB,
                     risk_tier, status, created_by_agent, created_at, decided_by, decided_at );
approvals ( id, subject_type, subject_id, requested_by, approver_id NULL, status, reason, created_at, decided_at );
ad_action_log (                                         -- append-only, hash-chained
  id, organization_id, ad_account_id, actor_type, actor_id,   -- user|ai_agent|rule|system
  action_type, entity_ref, before JSONB, after JSONB, inverse JSONB,
  risk_tier, approval_id NULL, platform_response JSONB, idempotency_key UNIQUE,
  prev_hash, hash, created_at
);
guardrails ( id, organization_id, ad_account_id NULL, daily_cap, monthly_cap, max_budget_change_pct, auto_apply JSONB, kill_switch BOOLEAN );
reports ( id, organization_id, name, config JSONB ); report_schedules ( id, report_id, cron, recipients JSONB, format );
sync_runs ( id, ad_account_id, kind, status, started_at, finished_at, stats JSONB, error JSONB );
platform_errors ( id, ad_account_id, code, message, context JSONB, created_at );
```
**Security notes:** tokens only in the vault; `ad_action_log` immutable (DB-level restrictions + periodic hash anchoring); insights partitioned by month; PII (lead IDs, hashed emails/phones for conversions) separated and access-controlled.

---

## 12. API design

```http
# Connections
GET    /ads/connections                              POST /ads/connections/meta/start        → redirect URL (state, PKCE)
GET    /ads/connections/meta/callback                POST /ads/connections/google/start      GET …/google/callback
POST   /ads/connections/{id}/refresh | /health-check | /disconnect
GET    /ads/connections/{id}/accounts                POST /ads/accounts/select { account_ids[] }
GET    /ads/accounts/{id}/assets | /health

# Launch
POST   /ads/drafts                    { platform, goal, … }       PUT /ads/drafts/{id}      GET /ads/drafts/{id}
POST   /ads/drafts/{id}/ai-suggest    { step }                    → audience/keywords/copy suggestions
POST   /ads/drafts/{id}/validate                                  → issues[], estimates, policy flags
POST   /ads/drafts/{id}/submit-for-approval | /approve | /reject
POST   /ads/drafts/{id}/launch        { mode: draft|paused|active } → job id (idempotent)
GET    /ads/launch-jobs/{id}                                       → progress, per-object results, compensation info

# Manage
GET    /ads/campaigns?filters…        GET /ads/campaigns/{id}      PATCH /ads/campaigns/{id} (status, budget, schedule)
POST   /ads/campaigns/bulk            { ids[], action, params }    POST /ads/campaigns/{id}/duplicate
GET    /ads/ad-groups/{id} | /ads/{id} | /ads/campaigns/{id}/search-terms    POST …/negative-keywords
GET    /ads/change-history?entity=    POST /ads/actions/{id}/undo

# Analyze
GET    /ads/insights?level=&breakdown=&range=&compare=          GET /ads/overview?range=
GET    /ads/attribution?by=campaign&range=                        POST /ads/reports | GET /ads/reports/{id}/export
POST   /ads/conversions/mapping       { stage → event }           GET /ads/conversions/status

# AI & rules
GET    /ads/recommendations?status=   POST /ads/recommendations/{id}/approve | /edit | /dismiss
GET/POST/PATCH /ads/rules             POST /ads/guardrails                  POST /ads/kill-switch { scope, on }
POST   /ads/ai/ask                    { question }                          → analyst answer with sources

# Webhooks (inbound; signature-verified)
POST   /webhooks/ads/meta             (lead events, account/ad status)      POST /webhooks/ads/google   (where applicable)
```
All mutating endpoints require `Idempotency-Key`, org/ad-account authorisation, guardrail checks and write an `ad_action_log` entry.

---

## 13. Permissions and roles

| Permission | Description |
|---|---|
| `ads.view` | See accounts, campaigns, insights |
| `ads.connect` | Connect/disconnect platform accounts |
| `ads.launch` | Create drafts and request launches |
| `ads.edit` | Change budgets, status, creatives, keywords (within guardrails) |
| `ads.approve` | Approve launches/AI actions (R2/R3) |
| `ads.rules` | Create rules and auto-apply modes |
| `ads.guardrails` | Change caps and kill switch |
| `ads.reports` | Create/share reports |
| `ads.admin` | All of the above + audit export |
Scopable **per ad account** and per client workspace; optional **maker-checker** (second approver) for high-risk changes; viewers get read-only portals; clients in agency mode see only their workspace.

---

## 14. UX specifics

- **Portal home:** connection cards, account health, today's spend/leads, AI inbox count, "Launch campaign" primary button.
- **Launcher:** stepper with live preview panel (ad previews per placement) and an always-visible **summary + estimate** card; "Back" never loses data; "Save draft" always available; keyboard accessible.
- **Manage:** sticky filter bar, saved views, bulk toolbar, side drawer for details, inline editing with confirmation; **Undo** toast for reversible actions.
- **Analyze:** compare ranges, switchable metrics, breakdown chips, "Explain this change" AI button opening a sourced explanation.
- **AI inbox:** cards grouped by risk; batch approve for similar R1/R2 items; "Why?" expander with evidence and charts.
- **Empty and error states:** not connected, missing permissions (with exact missing permission list), needs re-auth, rate-limited, data delayed.
- **Language/currency:** account currency, org reporting currency toggle; time-zone aware charts; Indian number formatting (₹, lakh/crore) option.
- **Visual spec:** consistent with the console's dark theme (`#0A0A0F` background, `#111118` panels, violet primary `#6366F1 → #8B5CF6`); platform accents (Meta blue `#1877F2`, Google multicolour logo usage per brand guidelines); status chips emerald/amber/rose; charts with accessible palettes; respect platform brand-usage rules for logos and buttons ("Continue with Facebook/Google").

---

## 15. Notifications and alerts

In-app, email and optional WhatsApp/Slack: connection needs re-auth; permission revoked; ad disapproved; billing/payment failure; budget nearly exhausted/pacing off; CPL spike; tracking broken; launch completed/failed (with partial results); AI recommendation awaiting approval; rule fired; kill switch used; platform API deprecation or rate-limit issues. Daily/weekly digest options.

---

## 16. Testing plan

- **Contract tests** for both connectors against sandbox/test environments (Google test accounts and test manager; Meta test or development-mode accounts) and recorded fixtures; nightly drift detection for API changes; version-upgrade test suite.
- **Auth tests:** consent flows, denied permissions, partial grants, token expiry/revocation, password change, 2SV/passkey errors (Google), app in development vs live mode (Meta), re-auth flows, multi-account selection, MCC link flows.
- **Launch tests:** happy paths per goal/platform, validate-only, partial failure + compensation, duplicate click/idempotency, policy rejections, budget limits, special categories, bulk/multi-account, approval gating.
- **Sync tests:** initial import accuracy, incremental updates, drift handling, rate-limit/backoff behaviour, metric reconciliation within tolerance vs platform UI (e.g. spend ±0.5 %), time zone/currency correctness, attribution window handling.
- **Attribution tests:** click-ID capture on landing pages, lead → ad linkage, stage → conversion event mapping, hashed PII format, offline upload retry and dedupe.
- **AI safety tests:** prompt-injection via ad text/search terms/lead data, hallucinated IDs, out-of-guardrail proposals, tier enforcement, undo correctness, kill switch latency, audit-log integrity (hash chain verification).
- **Security tests:** token vault access, secrets never in logs, IDOR across orgs/accounts, webhook signature verification, CSRF/state validation in OAuth, least-privilege checks.
- **Performance/load:** 5k accounts sync schedule, dashboard queries on 100M rows, concurrent launches, worker autoscaling; chaos tests (provider outage, partial responses).
- **E2E (Playwright):** connect Facebook (test) → select account → launch lead campaign from a Lead Magnet page (paused) → approve → activate → simulate leads arriving in pipeline → see CPL in dashboard → AI recommends pausing a creative → approve → action applied → undo → disconnect.
- **Compliance review checklist** run before production approvals (policy copy, consent text, data retention, brand usage).

---

## 17. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **A0 — Platform approvals (parallel, start day 1)** | **Meta:** create Business app, Facebook Login for Business config, Business Verification, App Review for Advanced access (`ads_management`, `ads_read`, `business_management`, others as needed) with demo videos/screencasts. **Google:** Cloud project, consent screen in production + OAuth verification, brand verification, manager account + API terms, Explorer → Basic → **Standard** applications (RMF review). Test accounts for both | 6–12 weeks elapsed (external); ~2 engineer-weeks of effort |
| **A1 — Connection hub** | OAuth flows (Meta, Google user OAuth + MCC link), token vault (KMS), account/asset discovery and selection, health checks, re-auth UX, disconnect/revoke, audit | 3 weeks |
| **A2 — Data model & sync** | Normalized entities, import, incremental sync, insights ingestion + warehouse, reconciliation, freshness indicators | 4 weeks |
| **A3 — Manage** | Unified campaigns table, drill-down, bulk actions, inline edits with guardrails, change history, undo, labels/naming, search terms | 4 weeks |
| **A4 — Meta launcher** | Wizard, presets, creative builder + previews, policy guard v1, validate/launch engine, drafts/templates, approvals, lead-ad wiring | 4 weeks |
| **A5 — Google Search launcher** | Keywords/RSA builder, bidding/budget, conversion actions, final URL/UTM, validate/launch, compensation, approvals | 4 weeks |
| **A6 — Analytics & attribution** | Dashboards, breakdowns, CRM-attributed metrics, click-ID capture, CAPI + offline conversion upload, reports/exports/schedules | 4 weeks |
| **A7 — AI & rules** | Agent orchestration, recommendations inbox, risk tiers/approvals, rules engine, anomaly detection, kill switch, tamper-evident log, explanations | 4 weeks |
| **A8 — Agency/white-label** | Client workspaces, connect links, per-account roles, branded reports/portal, bulk multi-account launch | 3 weeks |
| **A9 — Hardening & pilots** | Load/security/compliance testing, observability, runbooks, pilot with 5–10 advertisers, fix backlog | 3 weeks |
| **A10 — Expansion** | Google Performance Max/Demand Gen, Meta sales/catalog, creative studio (video), cross-platform budget optimiser, more networks | 8+ weeks |
| **Core (A1–A9)** | | **≈ 33 engineer-weeks; ≈ 4–5 calendar months with 4–5 engineers + designer**, gated by external approvals in A0 |

Recommended order: **A0 (immediately) → A1 → A2 → A3 → A4 → A6 → A5 → A7 → A8 → A9**. Use **development mode / test accounts** for A1–A5 so engineering is not blocked by review timelines; launch publicly only after Meta Advanced access and Google Basic/Standard access are approved.

---

## 18. Acceptance criteria

1. A user can **connect a Facebook ad account** through Facebook's official sign-in, choose ad account/Page/pixel, see permission and billing status, and disconnect with token revocation; no platform password is ever collected or stored.
2. A user can **connect Google Ads** through Google sign-in (or accept an MCC link), choose accounts, and the portal correctly handles `login-customer-id`, API access-level limits and 2SV/passkey errors with clear messages.
3. Connection health (Connected / Limited / Needs re-auth / Error) is accurate, updates within 15 minutes of a change, and disables launching/AI actions when permissions are missing.
4. A default **Facebook leads campaign** and a default **Google Search campaign** can be launched in **≤ 5 wizard steps** (≈ 5 clicks with presets), created **paused**, validated, policy-checked, approved and then activated; partial failures never leave orphan active objects.
5. The Policy Guard flags income/guarantee claims and other risky text before submission, shows the offending phrase and offers compliant alternatives.
6. Campaigns from both platforms appear in one **unified table** with accurate spend/clicks/leads/CPL (reconciled with platform UI within tolerance); budget/status edits work, respect guardrails and are logged with undo where reversible.
7. Initial import and incremental sync keep entities and insights fresh (intraday ≤ 1 h delay for active accounts); platform-side edits are detected and shown in history.
8. Leads from ads arrive in the **Pipeline CRM** with campaign/ad IDs, UTMs and click IDs; the dashboard shows **cost per qualified lead and ROAS** from CRM stages; CRM outcomes are sent back as Meta CAPI/Google offline conversions with consent and correct hashing.
9. AI recommendations appear with evidence, expected impact and risk tier; **no R2/R3 action executes without approval**; executed actions are logged with before/after and can be undone where the platform allows; the **kill switch** halts AI actions in < 10 s.
10. Spend guardrails (daily/monthly caps, max change %) cannot be bypassed by the UI, API, rules or AI; anomaly breaker pauses AI actions on abnormal spend.
11. Agency mode: reseller can manage client workspaces with separate access, branded reports and per-account roles; clients cannot see other clients' data.
12. Security review passes: tokens only in the vault, no secrets in logs, OAuth state/PKCE validated, tenant isolation verified, audit-log hash chain verifiable.
13. Pilot advertisers complete connect → launch → analyze in < 15 minutes (median) without support.

---

## 19. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **Platform approval delays** (Meta App Review/Business Verification; Google brand verification and Standard audit) | Cannot onboard external customers | Start A0 on day 1; use dev/test modes; prepare demo videos, privacy policy, data-use statements; fallback to read-only features first |
| **API/policy changes** (e.g. Google access-model changes, version sunsets, Meta permission changes) | Breakage | Connector isolation, pinned versions, contract tests, deprecation monitoring, quarterly upgrade cadence |
| **Token loss/expiry/revocation** | Silent failures | Health checks, proactive re-auth prompts, alerting, graceful degradation |
| **Runaway spend from AI/rules** | Financial loss, trust damage | Risk tiers, approvals, caps, anomaly breaker, kill switch, undo, dry-run/simulation |
| **Ad policy violations / account bans** | Customer harm | Policy Guard, compliant templates, landing-page checks, manual review for sensitive categories, education |
| **Attribution disputes** (platform vs CRM numbers) | Mistrust | Clear definitions, side-by-side views, conversion lag labels, reconciliation reports |
| **Rate limits and large accounts** | Slow sync/launch | Per-account buckets, batching, incremental sync, backoff, prioritisation |
| **Privacy/regulatory exposure** (lead data, offline conversions, hashing) | Fines/ban | Consent checks, minimal data, DPAs, region rules, deletion tools, counsel review |
| **Complexity of "few clicks"** hiding important decisions | Poor campaigns | Smart defaults + visible summary, estimates, warnings, expert mode |
| **Dependence on third-party summaries of API rules** | Wrong assumptions | Verify against official docs at build time (marked "verify" in this plan) |

---

## 20. Open decisions

1. **Connection model for agencies:** Meta Business Integration System User vs user tokens; Google MCC-link vs user OAuth as default.
2. **Our own Meta app/Google project vs customer-provided credentials** (bring-your-own app) for enterprise/white-label clients.
3. **Google campaign types in v1:** Search only (plan) vs adding Performance Max/Demand Gen earlier; Meta objectives in v1 (Leads + Traffic) vs Sales/catalog.
4. **AI autonomy defaults:** which R1 actions may auto-apply, thresholds, and whether second-approver is mandatory for R3.
5. **Warehouse choice** for insights (Postgres partitions vs ClickHouse/BigQuery) and data retention (13 vs 25 months).
6. **Reporting currency and attribution defaults** (platform attribution vs CRM-first, window lengths).
7. **Lead delivery path** for Meta lead ads (webhooks vs polling) and Google lead form assets.
8. **Federated vs embedded portal:** keep the AI engine as a separate service behind SSO or build fully inside the console.
9. **Monetisation:** included in plan, credits for AI usage, or management fee tools; handling of reseller margins.
10. **Creative generation scope:** copy only in v1, or image/video generation with brand safety review.
11. **Geographic compliance scope** at launch (India/EU first?) and which special-category rules to enforce.
12. **Support model:** in-product guided setup vs assisted onboarding for Meta/Google verification steps.

---

*Evidence note: derived from the product owner's request (AI Ads Portal where users log in to Facebook and Google Ads accounts to launch, manage and analyze campaigns with few clicks), the platform plan's AI Ads/Ad Portal section, and public platform documentation checked in October 2026: Meta Marketing API authorization (Facebook Login for Business; `ads_read`, `ads_management`, `business_management`; Standard vs Advanced access, App Review and Business Verification; Business Use Case rate limits; system-user tokens) and Google Ads API access (OAuth with the `adwords` scope, manager accounts and `login-customer-id`, access levels Test/Explorer/Basic/Standard, 2SV/passkey requirements, API version sunsets). Google's recent change moving access levels from developer tokens to the Cloud project is reported by a third-party summary and **must be verified against Google's official documentation**. Schemas, endpoints, thresholds and timelines are proposals to validate with engineering, platform review outcomes and legal counsel before implementation.*
