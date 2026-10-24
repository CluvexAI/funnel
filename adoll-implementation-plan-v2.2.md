# Implementation Plan
## Reselling Platform — "Business Suite" (White-Label SaaS Reseller Console)

**Status:** Draft for engineering review
**Based on:** PRD v1.0 + additional screen observations (Apps grid w/ branding & renewal banner, Tools/platform-capability page, Reselling Dashboard, Layer-A platform console screens — Funnel Builder, Pipelines, Automation Builder, Leads/CRM, Inbox, Calendar Settings, Integrations, Lead Scoring, Payments Settings) + a full click-through of the Lead Magnets page builder across two live pages ("New customer offer", "Free download") covering all 13 editor tabs and the Design/theme system end-to-end, including an expanded pass through the Design tab's template catalog (7 additional templates sampled live: a lime-green gradient, a dark navy grid-textured template, a dark-purple/magenta radial-glow template, a near-black grid-textured template, a second near-black textured variant, a dark-green grid-textured template, and a dark maroon/burgundy gradient — all sampled with the pink accent + Aurora background on).
**Owner:** Tanmoy
**Version:** 2.2
**Last updated:** September 20, 2026

---

## 0. What's new since the PRD

Three additional screens change the shape of this plan and are folded in throughout:

1. **White-label branding + renewal/forfeiture warning** (Apps grid, branded "Cluvex Digital Solutions"): the platform is explicitly white-labeled per reseller account, and there is a subscription-renewal mechanic where **non-renewal transfers the reseller's clients to the admin account and permanently forfeits future commissions on them.**
2. **"Tools" page** is not a tool launcher — it's a **platform capability / marketing page with an embedded Sign Up / Login widget**, strongly suggesting the entire Business Suite is itself a *white-labeled instance of an underlying SaaS platform* (landing pages, CRM, ads, chat/email/calendar, automations, AWS hosting) that the reseller is reselling under their own brand — separate from the "Apps" tools which are the reseller's *own* usage of that platform.
3. **Reselling Dashboard** reveals the actual commission economics that "Reselling Program" runs on: monthly free-trial quota (50/mo), a monthly plan-sales goal (4 sales of a ₹50K plan), and a fixed revenue split per sale (reseller keeps ₹30,000, pays ₹20,000 to admin per ₹50,000 plan sold).

This plan treats the product as having **two nested platform layers**:
- **Layer A — the underlying SaaS product** (ads, sites/forms, CRM, inbox, automations, hosting) that Cluvex is reselling.
- **Layer B — the reseller console** wrapped around it (Apps grid, Reselling Program/commissions, Analytics, white-label branding, entitlement/locking).

This implementation plan builds **Layer B** (the reseller console) as the primary deliverable, and treats Layer A's individual tools (Lead Magnets, Pipeline, AI Ads, etc.) as integrated modules with well-defined boundaries so they can be built in-house or embedded/proxied from a vendor, per the decision in Section 3.

### 0.1 New screens observed (v2.0) — Layer A confirmed in detail

A full pass through the underlying platform's own dashboard ("Platform — Full Screen" mode, GoHighLevel-style layout: Dashboard, Marketing, Funnels, Pipelines, Automation, Leads, Inbox, Calendar, Payments, Settings) confirms and substantially details **Layer A**. This is folded in as nine new module specs (Sections 5.8–5.16) and a matching set of data-model additions (Section 4.3):

1. **Funnel Builder** ("My Design Projects") — a project grid of multi-step funnels (each with a swipeable step preview, e.g. "1/2"), independent of and parallel to the Lead Magnets builder already specced in Section 5.3. Confirms Lead Magnets and Funnels may be **the same underlying capability observed twice** (see Open Decision #9) — funnel cards shown (`Funnel-1..4`) use the identical "booking confirmed / join community" template pattern already described for Lead Magnets.
2. **Pipelines** — a generic, user-created "Boards" feature (not the fixed New/In Progress/Won/Lost lanes assumed in Section 5.4). An "Add Board" modal lets the reseller/client choose an icon, icon color, background (color or image), a name, and a **Pipeline Type: Task or Opportunity**. This generalizes Section 5.4's pipeline model — see Section 5.9.
3. **Automation** — a full drag-and-drop workflow builder (Steps library: CRM, Data Services, Logic, Messaging, AI Employee categories) with three trigger mechanisms (manual bulk-add from Contacts, Track-based via Forms/API Posts/Funnels/File Uploads/Inbound Calls, or event-based Triggers like Task Created/Call Ended). A sample "reseller automation" chains `Form Submission → Create Pipeline Item → [additional step]`. This is a materially larger module than the "Notification/Webhook Service" stub in the original architecture diagram — see Section 5.8.
4. **Leads / CRM database** — a `Contacts` tab (with sibling tabs Companies, Forms, CMS) with Import / Create Contact/User actions and a Filters panel (Department, Owners, Tags, System Tags). This is the actual `leads`/`contacts` table's UI, richer than previously specced — see Section 5.10.
5. **Inbox** — unified messaging (Messages / Inboxes / Canned Responses / Send Message tabs), with Mine/Unassigned/All conversation views, a per-conversation compose box (emoji, media, HTML formatting, Private Note toggle, Enter-to-Send option). This is a full first-class module, not just an outbound WhatsApp/email notification job — see Section 5.11.
6. **Calendar Settings** — multi-provider calendar connection (GMail, Google Workspace, Office 365, Outlook, Google) under Settings ▸ Calendar ▸ Integrations, plus Global Settings and Notification Emails sub-tabs — see Section 5.12.
7. **Integrations (Payments)** — Settings ▸ Integrations ▸ Payments lists pluggable payment gateways (PayPal, Authorize.Net, Adyen, Cybersource) alongside sibling tabs for My Email, My SMS, and Tracking integrations — see Section 5.13.
8. **Lead Scoring Settings** — a configurable **Quality Score (letter grade, e.g. F→A)** and **Engagement Score (numeric, e.g. 1→100)**, each with a user-defined "least/greatest" direction — see Section 5.14.
9. **Payments Settings** — org-level billing configuration: default billing integration status/warning, cancel-plan refund policy (No Refund / Prorated Refund / Full Refund), payment authorization mode (Auto-capture with a configurable delay in days, vs. Manual capture/authorize-then-capture), and order fulfillment mode (auto-fulfill all line items vs. no auto-fulfillment) — see Section 5.15.

None of these nine areas had any data yet at observation time (empty pipelines, zero contacts, zero subscribed automation contacts, no conversations, no connected calendars/gateways) — this is a **freshly provisioned or demo tenant**, consistent with Section 0's read that this is a white-label instance of a vendor platform rather than a populated production account.

### 0.2 What's new in v2.1 — Lead Magnets builder fully walked end-to-end

A complete click-through of two live lead-magnet pages ("New customer offer" and "Free download") through every editor tab, in both draft-editing and full-page-preview states, replaces the placeholder 9-tab sketch in v2.0 with a concrete, implementable spec. This resolves two previously open items and adds new ones:

- **Resolves Open Decision #6 (v2.0):** Media tab confirmed as a three-way mode (**Image / Sales video / No media**), with video accepting a pasted YouTube/Vimeo/hosted URL rather than a raw upload — no upload/transcode pipeline needed for v1.
- **Resolves Open Decision #7 (v2.0):** all six Boosters now have concrete, observed sub-schemas (event date & time, countdown timer, sticky mobile button, FAQ section, exit-intent popup, live signup toasts) — see revised Section 5.3, tab 6.
- **Confirms the editor has 13 tabs, not 9:** Content, Media, Layout, Benefits, Social proof, Boosters, Testimonials, About you, Form fields, **Quiz, Thank-you page, Tracking, Design** (the last four were not previously observed) — plus a destructive **Delete magnet** action at the bottom of the tab rail.
- **New — Design tab:** a full accent-color system (9 preset swatches + neutral) applied globally across every element, and a large seeded template catalog (40+ background styles spanning solid, gradient, radial, and textured looks) with an optional animated "Aurora background." Section 5.3-DS below captures the exact tokens so engineering, not just product, can reproduce the observed look pixel-for-pixel.
- **New — Quiz tab:** a page-level mode switch (Form only / Quiz only / Quiz + Form) that can replace or precede the standard lead form with an emoji-card quiz; confirms Quiz is a **presentation mode on the same lead-capture pipeline**, not a separate feature with its own pipeline/lead table.
- **New — Thank-you page tab:** a fully separate, customizable post-submission page (own route, own headline/message/media, confetti/chime/personalization toggles, and file-vs-link delivery config) — previously assumed to be a static "Thanks!" message.
- **New — Tracking tab:** self-serve Meta/Facebook Pixel base-code + custom event-pixel installation, scoped per page, firing only on the **published** page (never in editor preview).
- These four additions are folded into Section 5.3 below (now the authoritative, full spec) and into the Section 4.1 data model. Phase 2 in Section 7 is updated to reflect the true tab count and effort.

### 0.3 What's new in v2.2 — Design tab template catalog sampled in depth

A follow-up pass through the Design tab's template grid — selecting seven additional templates one at a time on the "Free download" page, each with the pink accent and **Aurora background switched on** — confirms two things that were only inferred (not directly observed) in v2.1, and adds concrete seed-data examples for `page_templates`:

- **Aurora's glow layer renders identically regardless of how dark or saturated the underlying template is.** Selected templates included a bright lime-green gradient, a dark maroon/burgundy gradient, and four different near-black "textured" grid templates (navy-grid, two shades of near-black/charcoal-grid, dark-green-grid) — in every case, the same soft accent-colored (pink) glow bled in from a corner of the preview on top of the template's own background, confirming Aurora is a **separate, always-on-top layer** (per Section 5.3-DS's original description) rather than a per-template blend that only appears on certain background types. This closes the residual uncertainty in v2.1's Aurora description and hardens it as an implementation requirement: Aurora must be built as one shared overlay component applied after the template's `background_css` renders, never as template-specific glow logic.
- **The "textured" category (Section 5.3-DS) is confirmed to span a full color range, not just neutral dark tones** — dark navy, near-black/charcoal (two distinct swatches), and dark green were all sampled as the *base color* of an otherwise-identical grid-line texture, confirming `page_templates.background_css` for this category should store `{type: 'textured', pattern: 'dot-grid' | 'graph-grid', base: <hex>}` with the base color as free data, not a fixed palette of 2–3 preset dark shades as might otherwise be assumed from a smaller sample.
- **A new solid/gradient example** (dark maroon/burgundy) and a **new bright-gradient example** (lime-green) are added to the seed-data list in Section 5.3-DS as concrete rows, rounding out the catalog's documented range from "bright, saturated gradient" through to "near-black textured."
- No functional or data-model change results from this pass — it is a **template-catalog seed-data and visual-QA evidence update only**. Section 5.3-DS is amended in place with the additional confirmed swatches; no new tables, fields, or phases are introduced.

---

## 1. Goals of This Document

- Translate the PRD's functional requirements into a concrete, buildable architecture, data model, and phased delivery plan.
- Resolve enough of the PRD's "Open Questions" to make Phase 1 buildable, flagging remaining unknowns as explicit engineering decisions needed before that specific piece starts.
- Give every module (Apps grid, Lead Magnets, Pipeline, Analytics, Reselling Program, entitlement engine, white-labeling, AI Ads) a concrete implementation spec: data model, API surface, UI states, and edge cases.
- **(v2.1)** Give the Lead Magnets page builder — the single most-used module — a byte-for-byte reproducible visual spec (colors, gradients, component states) alongside its functional spec, so design QA can sign off against exact tokens rather than "looks close enough."

---

## 2. Architecture Overview

### 2.1 High-level system diagram (textual)

```
                        ┌─────────────────────────┐
                        │   Reseller Console (Layer B)│
                        │  Next.js/React SPA + BFF API │
                        └─────────────┬────────────┘
                                      │
        ┌─────────────────────────────┼─────────────────────────────┐
        │                             │                             │
┌───────▼────────┐          ┌─────────▼─────────┐          ┌────────▼────────┐
│  Core Console    │          │  Public Page Runtime │          │  Reselling/Billing │
│  Services        │          │  (published lead     │          │  Service           │
│  - Auth/Org       │          │  magnets, bio pages,  │          │  - Commissions      │
│  - Entitlements    │          │  client portals)      │          │  - Client accounts   │
│  - Branding        │          │  Served on CDN edge    │          │  - Free trial quota  │
└───────┬────────┘          └─────────┬─────────┘          └────────┬────────┘
        │                             │                             │
        └─────────────┬───────────────┴──────────────┬──────────────┘
                       │                              │
              ┌────────▼────────┐            ┌────────▼────────┐
              │  Builder Service   │            │  Analytics/Events  │
              │  (pages, forms,     │            │  Service (event      │
              │  layouts, media)    │            │  ingestion + rollups) │
              └────────┬────────┘            └────────┬────────┘
                       │                              │
              ┌────────▼──────────────────────────────▼────────┐
              │         Pipeline / CRM Service (Boards)             │
              │   (boards, lanes, items, contacts, companies,        │
              │    crm_forms, cms_collections, activity log)         │
              └──────────────────────┬──────────────────────┘
                                     │
                ┌────────────────────┼────────────────────┐
                │                    │                    │
      ┌─────────▼─────────┐ ┌────────▼────────┐ ┌─────────▼─────────┐
      │  Automation Service  │ │  Inbox/Messaging  │ │  Calendar Sync      │
      │  (workflow builder,   │ │  Service           │ │  Service            │
      │  triggers, run log)   │ │  (inboxes, threads,│ │  (GMail, Workspace, │
      │                        │ │  canned responses) │ │  Office 365, Outlook)│
      └───────────────────┘ └───────────────────┘ └───────────────────┘

        External / federated:
        ┌───────────────┐    ┌────────────────┐
        │  Ad Portal (AI Ads) │    │  Underlying SaaS   │
        │  — separate auth      │    │  Platform (Layer A)│
        │  — iframe/redirect     │    │  — Tools page embed  │
        └───────────────┘    └────────────────┘
```

Not shown in the box diagram above for space: the **Reselling/Billing Service** also owns `payment_gateway_integrations`, `billing_settings`, and `lead_scoring_settings` (Sections 5.13–5.15) — these are org-level configuration, not new runtime services of their own, and sit alongside Commissions/Client accounts/Free trial quota in that same service boundary. The **Builder Service** additionally owns the page-level `tracking_pixels` config (Section 5.3, tab 12) and the org-wide `design_theme` presets (Section 5.3-DS) — both are Builder-service concerns, not Analytics or Branding concerns, since they render per-page rather than per-org.

### 2.2 Recommended tech stack

| Layer | Choice | Rationale |
|---|---|---|
| Frontend | React + Next.js (App Router), TypeScript | SSR for public lead-magnet pages (SEO + speed), SPA for the console |
| Styling | Tailwind CSS + design tokens (Section 5.3-DS) | Matches the dark, gradient-accented UI observed; tokens make the accent-color system (9 swatches × 40+ templates) a config change, not a rebuild |
| State/data fetching | React Query (TanStack) | Handles autosave, optimistic UI, background revalidation for Analytics |
| Backend | Node.js (NestJS) or equivalent modular monolith → services | Clean module boundaries mirror the service diagram above; can be split into microservices later |
| Database | PostgreSQL (primary) | Relational integrity for orgs → tools → pages → pipelines → leads |
| Cache/queue | Redis (cache + BullMQ for async jobs — publish, webhook delivery, WhatsApp send) | |
| Object storage | S3-compatible (matches "AWS Hosting" claim on Tools page) | Media uploads (page images), thank-you-page delivery files |
| Public page hosting | Edge-rendered (Next.js ISR or a dedicated static export pipeline) behind a CDN | Published lead-magnet pages must load fast for cold organic/ad traffic |
| Analytics events | Lightweight event ingestion (e.g., a `/collect` endpoint) → queue → rollup jobs → Postgres materialized views or a dedicated OLAP store (ClickHouse) if volume grows | Matches "near real-time" metrics requirement |
| Auth | JWT session + refresh tokens, org-scoped RBAC | Reseller accounts, sub-accounts (agency clients), and public form submissions are three different trust levels |
| Feature entitlement | Central Entitlement Service (Section 6) | Single source of truth for locked/unlocked tools, consumed by both frontend and backend authorization |
| Motion/animation | CSS-driven (`prefers-reduced-motion` media query gate) | Aurora background (Section 5.3-DS) must auto-disable for visitors who prefer reduced motion — no JS animation library needed for this effect |

---

## 3. Key Architectural Decision: Build vs. Wrap the Underlying Platform

The Tools page (crm.png) markets six capabilities — AI Facebook & Google Ads, Landing Page/Website & Form Builder, CRM/Sales Pipeline & Task Management, Chat Inbox/Email & Calendar Booking, Automation Workflow & Team Tools, AWS Hosting/Custom Domains & Membership — and offers a **Sign Up/Login** widget separate from the reseller-console login. This is the signature of a **white-label reseller model on top of an existing SaaS platform** (this pattern is common with agency-in-a-box products).

**Decision required before Phase 2:** confirm whether:
- **(A) Wrap:** the console is a branded front-end/dashboard shell around an existing white-label-capable SaaS vendor (its API/webhooks power Pipeline, Lead Magnets, etc.), or
- **(B) Build:** everything (Lead Magnets builder, Pipeline CRM, Analytics) is built in-house from scratch, and only AI Ads remains a federated third-party embed (as already observed via the separate Ad Portal login).

This plan is written to work under **either** decision — every module below defines a clean internal API contract, so Option A only changes what sits *behind* that contract (a vendor SDK/webhook adapter instead of an in-house DB write). **This is the single highest-leverage open question and should be resolved in a spike before Phase 2 starts.**

---

## 4. Data Model

### 4.1 Core entities

```sql
-- Organizations = one reseller account (white-labeled)
organizations (
  id, name, brand_name, logo_url, primary_color,
  domain_slug,              -- for public page URLs, e.g. nextcom.in/f/...
  subscription_status,      -- active | grace_period | lapsed
  renewal_date,
  created_at
)

users (
  id, organization_id, email, phone, password_hash,
  first_name, role,          -- owner | team_member
  created_at
)

-- Entitlement / tool catalog (Section 6)
tools (
  id, key, name, description, category,   -- growth | agency
  icon, step_order (nullable),            -- agency track sequence
  default_locked BOOLEAN
)

org_tool_entitlements (
  organization_id, tool_id, unlocked BOOLEAN,
  unlocked_at, unlock_reason               -- manual | credits | step_completed | paid_upgrade
)

credits_ledger (
  id, organization_id, delta, reason, ref_type, ref_id, created_at
)

-- Lead Magnets / Page Builder
pages (
  id, organization_id, type,               -- lead_magnet | link_in_bio | client_portal
  title, slug, status,                     -- draft | published | unpublished
  template_key, layout_key,
  pipeline_id (nullable, required for lead_magnet publish),
  published_at, created_at, updated_at
)

-- page_content: the Content/Media/Layout/Social proof/About you/Quiz-mode fields.
-- (v2.1) extended with quiz_mode and design fields; thank-you-page and tracking
-- fields split into their own tables below since each has its own sub-schema.
page_content (
  page_id PK/FK,
  headline, subheadline, announcement_bar, button_text,
  media_mode, media_url,                                 -- media_mode: image | video | none
  about_you_blurb,
  urgency_badge, show_signup_counter BOOLEAN, head_start_count INT, star_rating INT,
  boosters JSONB,                          -- see 5.3 tab 6 for the six concrete sub-schemas
  form_config JSONB,                       -- field toggles, phone-verify, dedupe window (extra_questions now normalized, see page_form_extra_questions)
  quiz_mode,                               -- (v2.1, new) form_only | quiz_only | quiz_and_form
  design_accent_color,                     -- (v2.1, new) hex or preset key, see 5.3-DS
  design_template_key,                     -- (v2.1, new) FK → page_templates.key
  design_aurora_background BOOLEAN         -- (v2.1, new) default false
)

page_benefits ( id, page_id, text, enabled BOOLEAN, sort_order )
page_testimonials ( id, page_id, quote, author_name, author_role, photo_url, rating INT DEFAULT 5, sort_order )

-- (v2.1, new) normalized out of form_config.extra_questions[] for query-ability
-- (e.g. Automation triggers reading "which pages have a qualifying question")
page_form_extra_questions (
  id, page_id, question, field_type,       -- short_text | long_text | phone | number | dropdown
  required BOOLEAN,
  dropdown_options JSONB,                  -- [{id, label}], dropdown only
  block_on_option_id (nullable),           -- dropdown only: submitting this option blocks the form
  block_message,                           -- shown in place of the form when blocked
  sort_order
)

-- (v2.1, new) normalized out of boosters.faq_section.items[] for the same reason
page_faqs ( id, page_id, section_title, question, answer, sort_order )

-- (v2.1, new) only populated when quiz_mode != 'form_only'
page_quiz_questions (
  id, page_id, question,
  options JSONB,                           -- [{emoji, label, value}]
  sort_order
)

-- (v2.1, new) the Thank-you page tab — a fully separate customizable post-submit page
page_thank_you (
  page_id PK/FK,
  headline, message, download_button_text,
  media_mode, media_url,                   -- none | image | video (independent of the opt-in page's own media_mode)
  confetti_celebration BOOLEAN DEFAULT false,
  play_chime BOOLEAN DEFAULT false,
  greet_by_first_name BOOLEAN DEFAULT false,   -- prepends "Hey {first_name}," to headline; requires Name field
  delivery_mode,                            -- upload_file | external_link
  delivery_file_url,                        -- S3 object, if delivery_mode = upload_file
  delivery_external_url                     -- e.g. a WhatsApp community invite link, if delivery_mode = external_link
)

-- (v2.1, new) the Tracking tab — per-page Meta/Facebook Pixel installation
page_tracking_pixels (
  id, page_id,
  kind,                                     -- base | event
  event_name (nullable),                    -- e.g. CompleteRegistration, StartTrial, Purchase — null for kind='base'
  script_snippet,                           -- raw <script>...</script> block, stored opaque (see 5.3 tab 12 on XSS handling)
  created_at
)

-- (v2.1, new) seeded Design template catalog — see 5.3-DS for the full visual token spec
page_templates (
  key PK, name, category,                   -- category: solid | gradient | radial | textured
  background_css JSONB,                     -- token reference, not raw CSS (Section 5.3-DS)
  preview_thumbnail_url,
  sort_order
)

-- Pipeline / CRM
pipelines ( id, organization_id, name, created_at )
pipeline_lanes ( id, pipeline_id, name, sort_order )   -- e.g. New, In Progress, Won, Lost
leads (
  id, organization_id, pipeline_id, lane_id,
  source_page_id (nullable), name, email, phone,
  extra_answers JSONB,                      -- {extra_question_id: answer} and, if quiz_mode used, {quiz_question_id: selected_value}
  status, created_at
)
lead_activity_log ( id, lead_id, actor_user_id (nullable = system), type, payload JSONB, created_at )

-- Analytics
page_events ( id, page_id, type, session_id, metadata JSONB, created_at )  -- view | form_start | form_step_completed | lead_captured | thank_you_viewed
-- rolled up nightly/hourly into:
page_stats_daily ( page_id, date, views, leads, conversion_rate )

-- Reselling Program
clients (
  id, reselling_org_id,        -- the reseller (organizations.id)
  client_org_id (nullable),    -- if the client also has a console org
  name, plan, status,          -- trial | active | churned
  signup_source,                -- signup_link | manual_add
  trial_started_at, converted_at, created_at
)

commission_ledger (
  id, reselling_org_id, client_id, sale_amount, reseller_keep, admin_share,
  status,                        -- pending | paid | disputed
  created_at, paid_at
)

monthly_quotas (
  organization_id, month, free_trial_limit, free_trials_used,
  sales_goal_count, sales_goal_amount, sales_achieved_count
)
```

### 4.2 Notes on the schema
- `org_tool_entitlements` + `tools.step_order` implement the sequential Agency-track lock (FR-4, FR-6).
- `pages.pipeline_id` is nullable but **enforced non-null at publish time** via an application-layer check (FR-40, FR-51) — not a DB NOT NULL constraint, since a draft page legitimately has no pipeline yet.
- `commission_ledger.reseller_keep` / `admin_share` are stored per-sale (not just computed at read time) so historical commission rates remain accurate even if the split changes later (observed split: reseller keeps ₹30,000, pays ₹20,000 to admin per ₹50,000 plan — store as explicit amounts, not a hardcoded percentage, since the screenshot showed round numbers that may not be a clean percentage forever).
- **(v2.1)** `page_form_extra_questions`, `page_faqs`, and `page_quiz_questions` are normalized into their own tables (rather than living purely inside `page_content`'s JSONB columns as originally sketched) specifically because Automation triggers, Lead Scoring, and Analytics all need to query *across* pages by these fields (e.g., "which pages have a qualifying dropdown question," "how many leads were blocked by a qualifying question this month") — a JSONB blob would force a full-table JSON scan for those queries. `boosters` for the non-FAQ boosters (event date/time, countdown, sticky button, exit-intent, live toasts) remain JSONB since nothing else in the system needs to query into them.

---

### 4.3 New entities from Layer-A console screens (v2.0)

```sql
-- Automation Builder (Section 5.8)
automations (
  id, organization_id, name, is_active BOOLEAN,
  folder, contacts_subscribed_count,        -- denormalized counter for list view
  created_at, updated_at
)
automation_triggers (
  id, automation_id, type,                  -- manual | track | event
  config JSONB,                             -- e.g. {form_id}, {track_id}, {event_key: 'task_created'}
  created_at
)
automation_steps (
  id, automation_id, parent_step_id (nullable), category,  -- crm | data_services | logic | messaging | ai_employee
  step_key,                                  -- e.g. 'create_pipeline_item'
  config JSONB, sort_order
)
automation_run_log ( id, automation_id, contact_id, step_id, status, ran_at )

-- Generalized Pipelines / Boards (supersedes the fixed-lane model in 4.1; see 5.9)
boards (
  id, organization_id, name, icon_key, icon_color, background_color, background_image_url,
  board_type,                                -- task | opportunity
  created_at
)
board_lanes ( id, board_id, name, sort_order )
board_items (
  id, board_id, lane_id, item_type,          -- mirrors board_type
  linked_contact_id (nullable), title, value_amount (nullable, opportunity only),
  source_automation_id (nullable), created_at
)

-- CRM database (Section 5.10) — supersedes the plain `leads` table where a board_type='opportunity' item exists
contacts (
  id, organization_id, name, email, phone, company_id (nullable),
  department, owner_user_id, tags TEXT[], system_tags TEXT[],
  quality_score CHAR(1),                     -- driven by lead_scoring_settings
  engagement_score INT,
  created_at, updated_at
)
companies ( id, organization_id, name, domain, created_at )
crm_forms ( id, organization_id, name, schema JSONB, created_at )   -- distinct from page_content.form_config (5.3); this is a reusable form object usable as an automation trigger
cms_collections ( id, organization_id, name, schema JSONB, created_at )

-- Inbox / Messaging (Section 5.11)
inboxes ( id, organization_id, name, channel, config JSONB )   -- channel: whatsapp | email | sms | webchat
conversations (
  id, organization_id, inbox_id, contact_id, assigned_user_id (nullable),
  status,                                    -- mine | unassigned | all (view filter, not a stored enum — derive from assigned_user_id)
  last_message_at, created_at
)
messages (
  id, conversation_id, sender_type,          -- contact | user | system
  body, is_private_note BOOLEAN, format,     -- text | html
  created_at
)
canned_responses ( id, organization_id, shortcut, body )

-- Calendar Settings (Section 5.12)
calendar_integrations (
  id, organization_id, user_id (nullable, org-level if null),
  provider,                                  -- gmail | google_workspace | office365 | outlook
  oauth_token_ref, status, connected_at
)

-- Integrations — Payment Gateways (Section 5.13)
payment_gateway_integrations (
  id, organization_id, provider,             -- paypal | authorize_net | adyen | cybersource
  credentials_ref, status, connected_at
)

-- Lead Scoring Settings (Section 5.14)
lead_scoring_settings (
  organization_id PK,
  quality_score_least CHAR(1) DEFAULT 'F', quality_score_greatest CHAR(1) DEFAULT 'A',
  engagement_score_least INT DEFAULT 1, engagement_score_greatest INT DEFAULT 100
)

-- Payments Settings — org billing config (Section 5.15), distinct from Reselling Program's commission_ledger
billing_settings (
  organization_id PK,
  default_gateway_id (nullable, FK payment_gateway_integrations),
  cancel_refund_policy,                      -- no_refund | prorated | full
  payment_authorization_mode,                -- auto_capture | manual_capture
  auto_capture_delay_days INT DEFAULT 0,
  fulfillment_mode                           -- auto_fulfill_all | manual_fulfill
)
```

- `contacts` generalizes the original `leads` table (4.1): a `board_items` row of `item_type='opportunity'` links to a `contacts` row rather than duplicating name/email/phone on the board item itself, avoiding data drift between the CRM record and its pipeline representation.
- `quality_score` / `engagement_score` on `contacts` are computed columns, recalculated by a scoring job whenever their inputs change; the actual scoring rules (what raises/lowers a score) are an open decision (Section 9, item 10) — only the *range/direction* config (`lead_scoring_settings`) was observed, not the scoring rule itself.

---

## 5. Module Implementation Specs

### 5.1 Auth, Org & Branding

**Scope:** Reseller signs up (or is invited), gets an org with white-label branding fields.

- Sidebar must render `organizations.brand_name` and `logo_url` in place of any hardcoded platform name (observed: "Cluvex Digital Solutions" replacing the generic header seen in earlier screenshots — **confirms branding is dynamic per org, not per-deployment**).
- Settings screen (referenced in nav, not yet detailed) must expose: brand name, logo upload, primary accent color, and public custom domain (ties to "Custom Domains" capability on the Tools page). Note the distinction from the *per-page* accent color in Section 5.3-DS: `organizations.primary_color` is the console/brand default that a new page's `design_accent_color` is pre-filled with, not a hard constraint — each page can still override it.
- **Session renewal / lapse logic:**
  - `organizations.subscription_status` drives the top banner:
    - `active`: normal projected-commission banner.
    - `grace_period` (e.g., N days before `renewal_date`): render the **warning banner** observed — "Don't renew? {client_count} clients go to admin & you lose ₹{amount} in future commissions — forever." with a lock icon.
    - `lapsed`: trigger the actual transfer job (Section 5.5) and lock the console (read-only or fully blocked — **needs product decision**).
  - Banner copy must be dynamically computed: `client_count` = active `clients` rows for this org; `amount` = trailing-12-months or projected commission value (must match whatever "projected commission next month" already computes — reuse that calculation, don't build a second one).

**Implementation tasks:**
1. Org + branding CRUD API and Settings UI.
2. Scheduled job (daily) that transitions `subscription_status` based on `renewal_date` and surfaces the correct banner state.
3. Feature-flag the banner's urgency copy/threshold (e.g., "grace period starts 7 days out") so it's tunable without a deploy.

---

### 5.2 Apps Dashboard / Entitlement Engine

**Scope:** the tool catalog grid, category counts, locked/unlocked states, credits.

- `tools` table seeded with the 13 observed tools (8 growth + 5 agency), each with `category`, `step_order` (agency only), `icon`.
- API: `GET /apps` returns tools joined with `org_tool_entitlements` for the current org, plus computed `locked` boolean.
- **Unlock logic (resolves PRD Open Question #1 — proposed default, confirm with product):**
  - Growth-track tools: unlocked by default for every org (`default_locked = false`).
  - Agency-track tools: `Lead Finder` (Step 01) unlocks on account creation or first login; each subsequent step unlocks when a defined milestone on the *previous* step is met (e.g., Step 02 AI Audit unlocks after ≥1 lead is added via Lead Finder). **This is a placeholder rule — must be confirmed against actual business logic before Phase 3.**
  - Locked tools return `403` from their own API namespace even if the frontend route is hit directly (server-side enforcement per PRD 7.1).
- Credits: `credits_ledger` deltas; "Buy Credits" opens a checkout flow (payment provider integration — out of scope for this doc, stub with a webhook that inserts a positive ledger row on success).
- **What consumes credits (resolves PRD Open Question #2 — needs confirmation):** proposed default is that only **AI-generation actions** (AI Ads creative generation, AI Audit report generation) consume credits; page publishing and CRM usage do not. Flag as a config table (`credit_costs(action_key, cost)`) rather than hardcoding, since this will likely change.

---

### 5.3 Lead Magnets Builder (fully revised, v2.1)

This is the most fully observed module, now walked end-to-end across all 13 editor tabs on two live pages plus their full-page previews. Implement per PRD FR-7 through FR-47 with the following build notes.

**List view**
- `GET /pages?type=lead_magnet` → list with `views`, `leads`, `status` joined from `page_stats_daily`.
- Quota check (`X / 3 pages`) reads plan limit from `organizations` (or a `plans` table) — enforce both in UI (disable "New magnet" past quota) and API (`409` on creation attempt over quota).

**Starter picker**
- Template catalog is static seed data (`page_templates` table: `key, category, name, description, default_content JSONB, default_layout_key`).
- "Blank page" is simply a template row with empty `default_content`.
- On selection: `POST /pages` creates a `pages` row (`status='draft'`) + `page_content` row copied from `default_content`, then redirects to `/editor/{page_id}?tab=content`.

**Editor — general**
- Autosave: debounce field changes (400–600ms) → `PATCH /pages/{id}/content` (partial update). Use optimistic UI updates via React Query mutation + rollback on error.
- Live preview: render the *same* React component tree used for the public published page, fed by in-memory editor state (not a round-trip to the server) so preview is instant; only persisted state is autosaved separately. This guarantees editor preview and published output never diverge.
- Desktop/mobile toggle: pure CSS viewport-width change on the preview iframe/container, no data implication.
- The tab rail order, confirmed from the live editor, is: **Content → Media → Layout → Benefits → Social proof → Boosters → Testimonials → About you → Form fields → Quiz → Thank-you page → Tracking → Design**, followed by a visually distinct destructive **Delete magnet** action (styled in the danger/red state — see Section 5.3-DS) pinned at the bottom of the rail, separated from the tabs above it.

**Tab-by-tab data contracts**

| # | Tab | Fields | Behavior / validation |
|---|---|---|---|
| 1 | **Content** | `headline`, `subheadline`, `announcement_bar`, `button_text` | `headline` required; others optional. `announcement_bar` renders as a horizontally auto-scrolling marquee bar pinned to the very top of the page, in the accent color (Section 5.3-DS); leaving it blank hides the bar entirely rather than rendering an empty one. |
| 2 | **Media** | `media_mode` (`image` \| `video` \| `none`), `media_url` | Three-way radio, not a boolean — "no media" is a first-class choice, not just an empty image field. **Image:** enforce ≤10MB, JPG/PNG, recommend 1080×1350 via client-side pre-upload check. **Video:** accepts a pasted YouTube, Vimeo, or direct video-file URL — render via an embedded player with standard controls (play/pause, scrubber, volume, elapsed/duration, fullscreen); **no raw upload/transcode pipeline in v1** — this was confirmed as URL-paste-only in the live editor, closing v2.0's Open Decision #6. |
| 3 | **Layout** | `layout_key` | One of 8 seeded layout templates, each with a distinct component arrangement (not just a color/style change like the Design tab — see 5.3-DS for the difference): **Split hero** (visual + form side by side), **Spotlight** (centered, scrolls top to bottom), **Bold** (full-width solid color band, centered/stacked content, high-contrast), **Showcase** (big video/image up top, optimized for video sales letters), **Minimal** (clean, form-first, fastest path to opt-in), **Cinematic** (full-screen cover photo, glass/blurred form panel), **Magazine** (two-column editorial split — media+form in one column, headline/benefits in the other), **Gradient** (vivid color wash, card lifts off the edge). Switching layout is **non-destructive**: all `page_content`/benefits/testimonials/etc. data is retained, only the component arrangement changes — content re-flows into the new layout's slots. |
| 4 | **Benefits** | `page_benefits` rows: `text`, `enabled`, `sort_order` | "Punchy bullet points that sell the freebie" — each rendered with a checkmark icon in the accent color. Max N (e.g. 10) bullets; `enabled` toggle filters render without deleting the row (so a benefit can be hidden and restored without re-typing it); supports free-text rows including numeric/currency patterns (e.g. "10 Clients → ₹3L/year") — no special-cased "benefit type," just a text field. |
| 5 | **Social proof** | `urgency_badge`, `show_signup_counter`, `head_start_count`, `star_rating` | `urgency_badge` is a short pill of text (e.g. "Limited-time local offer") rendered near the top of the page. `show_signup_counter` toggles an "N already grabbed this" line; `head_start_count` is added on top of real signups in that display — **must default to 0**, and the UI must show an inline caution note ("This adds to your real signup count") per PRD 7.4 / Section 8 trust guidance, since this is a real avenue for misleading-advertising risk if left unbounded. `star_rating` is a 1–5 star selector with a "Clear" affordance to unset it entirely (no rating shown) rather than forcing a value. |
| 6 | **Boosters** | `boosters` JSONB — six independent toggles, each with the concrete sub-schema below (closes v2.0 Open Decision #7) | See breakout table immediately below. |
| 7 | **Testimonials** | `page_testimonials` rows: `quote`, `author_name`, `author_role`, `rating` (default 5), `sort_order` | `quote` + `author_name` required if a row exists; empty by default. **Never auto-seed fake testimonials or names** — ship with zero rows and an "+ Add a testimonial" affordance, per PRD 7.4. Rendered as a horizontal row of cards below the fold, each showing the star rating, quote, and "— {author_name}, {author_role}". |
| 8 | **About you** | `about_you_blurb` | A short paragraph rendered under a "Creator" heading alongside the org's avatar/logo and brand name (pulled from `organizations`, not re-entered here) — this is where the org's actual identity/credibility statement goes. **Do not pre-fill with unverifiable claims or stats** — ship templates with a neutral placeholder ("Tell visitors who you are") instead, per PRD 7.4. |
| 9 | **Form fields** | See breakout below | Includes the required-pipeline publish gate. |
| 10 | **Quiz** | `page_content.quiz_mode` (`form_only` \| `quiz_only` \| `quiz_and_form`), `page_quiz_questions` rows | Page-level mode switch, not a separate tool: **Form only** (default — the plain lead form from tab 9, nothing else). **Quiz only** — replaces the form with a tap-through, one-question-at-a-time emoji-card quiz; Name & Email are automatically asked as the final step and land in the same `leads` row as a normal form submission. **Quiz + Form** — quiz first, then the full form-fields configuration from tab 9. Quiz answers land in `leads.extra_answers` exactly like `page_form_extra_questions` answers — **same pipeline, same lead record, different front-end presentation** — this is a display-mode fork, not a parallel data path. |
| 11 | **Thank-you page** | `page_thank_you` row (Section 4.1) | Fully separate, customizable page at `{slug}/thank-you`, shown after successful submission — **not a static message**. See breakout below. |
| 12 | **Tracking** | `page_tracking_pixels` rows: one `kind='base'` + N `kind='event'` | Meta/Facebook Pixel integration, explicitly **optional and preview-inert** ("only runs on your live published page — not in this preview," per the in-app copy). See breakout below on security handling of pasted script blocks. |
| 13 | **Design** | `design_accent_color`, `design_template_key`, `design_aurora_background` | Global color/background theme for the whole page. See Section 5.3-DS for the exact token spec — this is the tab that most needs pixel-accurate reproduction, not just functional correctness. |

**Tab 6 — Boosters, concrete sub-schemas** (each independently toggleable; JSONB shape shown per key):

```jsonc
{
  "event_date_time": {
    "enabled": true,
    "date": "2026-09-21",        // stored in the org's local time, displayed in each visitor's own timezone client-side
    "time": "20:00",
    "label": "Live webinar"      // free-text label shown on the "Save the date" card
  },
  "countdown_timer": {
    "enabled": false             // when enabled, renders a live countdown toward event_date_time.date/time; requires event_date_time.enabled — validate this dependency at save time, not just in the UI
  },
  "sticky_mobile_button": {
    "enabled": true,
    "button_text": "Book Live Demo"   // if blank, reuse page_content.button_text — a mobile-only floating CTA pinned to the bottom of the viewport that scrolls the visitor to the form
  },
  "faq_section": {
    "enabled": true,
    "section_title": "FAQ"
    // items live in the normalized page_faqs table, not inline here (Section 4.2 note)
  },
  "exit_intent_popup": {
    "enabled": true,
    "heading": "Wait - before you go",
    "message": "Register for our live demo",
    "button_text": "Book My Seat"     // if blank, reuse page_content.button_text
    // fires once per visitor session (client-side mouse-leave / back-intent detection), then scrolls to the form — must not re-fire on the same session after first shown
  },
  "live_signup_toasts": {
    "enabled": false              // periodic toast notifications ("X from {city} just signed up") — needs its own fake-vs-real-data policy decision, see Section 9 new item
  }
}
```

**Tab 9 — Form fields, full breakout:**
- **Pipeline (required, blocking):** if `pages.pipeline_id IS NULL`, the tab renders a blocking banner ("Create a pipeline for this page's leads to flow into. You must create one before publishing.") with an inline pipeline-name input + "Add" button, in place of the field list below it — the rest of the tab is unusable until this is resolved. `POST /pipelines` (Section 5.4) then `PATCH /pages/{id} { pipeline_id }`.
- **Name:** always asked, not a toggle, not stored as a configurable field.
- **Email address:** optional toggle.
- **Phone number:** optional toggle, with a free-text `phone_helper_text` shown under the phone input (observed uses: a WhatsApp-delivery notice, or "We will call you to confirm your seat!").
- **Ask for phone number twice:** adds a "re-enter phone number" field; both must match client-side before submit is allowed — catches typos/fake numbers before they reach the pipeline.
- **Prevent duplicate leads:** if enabled, a phone number already present in this page's pipeline within the last **48 hours** cannot submit again — server-side check on submit, not just client-side.
- **Extra questions (`page_form_extra_questions`):** "+ Add a field" opens a question builder — `field_type` ∈ short_text / long_text / phone / number / **dropdown**; dropdown adds an options list (add/remove/reorder); a required toggle; and, dropdown-only, a **qualifying-gate** sub-feature: pick one dropdown option as `block_on_option_id` — if the visitor selects that option, the form is blocked from submitting and a custom `block_message` is shown in its place (observed example: a "Can you attend at 8pm?" dropdown where selecting "No, I am not available" shows "Sorry, you are not eligible to continue" instead of accepting the submission). This is a genuine pre-submission qualification gate, not a post-submission tag — no `leads` row is created for a blocked attempt.
- **Ask one question at a time:** turns the whole form (Name → Email → Phone → re-enter Phone → each extra question, in field order) into a step-wizard with a progress bar and a "Continue →" button per step, instead of one long single-page form. Purely a presentation mode over the same field set — no schema change, only how the same fields are collected.

**Tab 11 — Thank-you page, full breakout:**
- Separate route: `{domain_slug}/f/{slug}/thank-you`, rendered only after a successful form/quiz submission (never directly linkable/indexable as a generic page).
- `headline`, `message`, `download_button_text` — independent copy from the opt-in page.
- `media_mode`/`media_url` — its own None/Image/Video choice, independent of the opt-in page's media.
- `confetti_celebration` — a one-time client-side confetti animation on page load.
- `play_chime` — a one-time audio cue on page load (respect browser autoplay-audio restrictions; must be muted/silent-fail if the browser blocks it, never a hard error).
- `greet_by_first_name` — prepends "Hey {first_name}," to the headline; requires the Name field to exist (it always does) and gracefully degrades to the plain headline if, for any reason, the lead's name is empty.
- **Delivery:** `delivery_mode` ∈ `upload_file` (the download button serves an uploaded file from object storage) or `external_link` (the button instead redirects to an external URL — observed use: a WhatsApp community invite link). Validate `external_link` URLs at save time (well-formed URL, reachable scheme) since a malformed link silently breaks the one call-to-action on the entire post-conversion page.

**Tab 12 — Tracking, security note:**
- Both `kind='base'` and `kind='event'` pixels store a **raw pasted `<script>...</script>` block** from the user. This must be treated as untrusted input end-to-end:
  - Never render it inside the authenticated editor/preview (the in-app copy already tells the user preview doesn't run pixels — enforce this server-side too, i.e. the editor's preview render path must never inject `page_tracking_pixels` content, even if a future refactor tempts it).
  - On the **published** page only, inject via a sandboxed/isolated method (e.g., a dedicated `<script>` tag appended by the edge-rendering layer, CSP-scoped) — do not pass the stored string through any templating step that could allow it to break out of its own tag or run in the console's own authenticated context.
  - Base pixel fires on both the opt-in page and the thank-you page (page views); event pixels are intended to fire only on the thank-you page (i.e., after a real submission) — this is the "moment that counts as a conversion" per the in-app guidance, so wire the event-pixel injection specifically into the thank-you page's render path, not the opt-in page's.

**Pipeline dependency & publish**
- `Form fields` tab: if `pages.pipeline_id IS NULL`, render the blocking banner + "Create pipeline" CTA instead of the field list (restated here from tab 9 since it's also the publish gate).
- `POST /pages/{id}/publish`: server-side validation — reject with `422` if `pipeline_id` is null or `headline` is empty. On success: `status='published'`, `published_at=now()`, deploy/invalidate CDN cache for the public route (both the opt-in route and the `/thank-you` route).
- `POST /pages/{id}/unpublish`: reverts `status='draft'`, keeps all content (FR-54).
- **Delete magnet:** destructive, confirm-modal-gated action. Recommend **soft delete** (`pages.status = 'deleted'`, hidden from all lists) rather than a hard row delete, since `leads.source_page_id` and `page_events.page_id` reference it — a hard delete either orphans that history or requires cascading deletes that destroy real lead/analytics data for a page that may simply have been retired.

**Public page runtime**
- Served at `{domain_slug}/f/{slug}-{id}` (or client's custom domain if configured); thank-you page at the sibling `/thank-you` route.
- On page load: fire a `page_events` `view` event (session-scoped, dedupe repeat views within a session window to avoid inflating counts from reloads).
- On form/quiz submit: server-side validates required fields + phone-match (if `ask_phone_twice`) + dedupe window (if `prevent_duplicates`) + the qualifying-gate check (tab 9) → if not blocked, creates a `leads` row in the linked pipeline's default lane, fires a `lead_captured` event, redirects to the thank-you page (firing `thank_you_viewed` + any `kind='event'` tracking pixels), and (if `phone_helper_text`/delivery config implies WhatsApp delivery) triggers the Notification service to send the freebie link.

---

### 5.3-DS Design System — Visual Tokens (new, v2.1)

The Design tab (5.3, tab 13) and the builder's own dark UI both draw from **one consistent token set**, observed identically across every screen of the editor and every published page. This section exists so engineering can implement the exact look rather than an approximation — the request to reproduce "exactly the same styles, colors" is captured here as concrete tokens, not prose.

**Base surface (console + every page background, before a template is applied):**
- App/editor background: near-black, `#0A0A0F`–`#0B0B10`.
- Panel/card background (sidebar, tab content panel): flat dark charcoal, `#111114`.
- Card borders: 1px, low-opacity neutral gray or accent-tinted, `rgba(255,255,255,0.08)` default / accent-at-low-opacity when a card represents an active/selected state.

**Accent color system (the single most important token):**
- The accent is a **first-class, page-level variable** (`design_accent_color`), completely decoupled from the chosen background `design_template_key` — any of the 40+ templates can be paired with any accent, confirmed by the accent bar under every template thumbnail updating live when the accent selector changes.
- **9 preset swatches**, in the order shown in the picker: `purple` (`#8B5CF6`), `pink/magenta` (`#EC4899` — **the default**), `red` (`#EF4444`), `orange` (`#F97316`), `yellow` (`#EAB308`), `green` (`#22C55E`), `teal` (`#14B8A6`), `blue` (`#3B82F6`), a second `purple/violet` (`#A855F7`) — plus one neutral/near-black swatch (`#111114`) on its own row for an "off" accent look.
- Implement as a CSS custom property, e.g. `--accent: #EC4899;` (and a lighter `--accent-light` / darker `--accent-dark` derived pair for gradients and hover states), set at the page root so every accent-dependent element below inherits it without prop-drilling.
- **Every one of the following inherits the current accent color, with no per-element override in the observed UI:** the announcement-bar marquee background, badges/pills ("BOOK YOUR SEAT", "LIMITED-TIME LOCAL OFFER"), the video player's play button and scrub-bar fill, checkmark icons (benefits list, checklist items), the star-rating fill, the "Save the date" card's gradient and date-badge, the multi-step form's progress-bar fill, the primary CTA button (background, and its glow/shadow), the FAQ section's accent icon, and the Design tab's own "selected template" outline.
- Swapping the accent (e.g., pink → purple) is a **pure CSS-variable change** — no per-component recoloring logic — confirmed by every one of the above elements re-coloring simultaneously and immediately in the live preview with no layout shift.

**Template catalog (`page_templates`, ~40+ seeded rows):**
- Four broad categories, matching the grid's visual variety: **solid** (single flat color backgrounds — white, dark navy, black, deep green, etc.), **gradient** (two-tone linear/radial blends — peach-to-cream, pink-to-blush, navy-to-violet, rainbow, lime-green, dark maroon/burgundy, etc.), **radial** (sunburst/starburst patterns radiating from a center point, in red/orange/teal/pink variants), **textured** (subtle dot-grid or graph-paper patterns over a colored base — sampled bases include dark navy, near-black/charcoal in at least two distinct shades, and dark green; treat `base` as free color data per the category, not a fixed 2–3-shade palette).
- Each template thumbnail is rendered as background-color-or-gradient **plus a thin accent-colored bar** underneath — this bar is the accent token described above, not part of the template's own stored style, confirming templates store background-only data (`background_css` JSONB — e.g. `{type: 'solid', color: '#FFFFFF'}` or `{type: 'gradient', stops: [...], angle: 135}` or `{type: 'radial', ...}` or `{type: 'textured', pattern: 'dot-grid', base: '#0A0A0F'}`), never a full component restyle.
- Selecting a template changes only the page's background layer; all foreground components (cards, buttons, text) continue to use the current accent color and the same card/typography tokens described below, regardless of which of the 40+ backgrounds is active.
- **(v2.2) Confirmed seed-data rows sampled directly from the live grid**, for QA/reference — not exhaustive, but each is a verified example of its category: `solid-white` (#FFFFFF), `gradient-peach-cream`, `gradient-pink-blush`, `gradient-navy-violet`, **`gradient-lime`** (bright lime-to-yellow-green, new in v2.2), **`gradient-maroon`** (dark burgundy/maroon, new in v2.2), `radial-sunburst-red` / `-orange` / `-teal` / `-pink`, `textured-grid-navy`, `textured-grid-charcoal-1`, `textured-grid-charcoal-2` (a second, visually distinct near-black grid variant — confirms the catalog does not de-duplicate visually-similar dark templates into one row), `textured-grid-green`. Seed these as literal rows rather than re-deriving them from category rules, since the exact color stops (e.g. the lime gradient's two stops, the maroon gradient's angle) were only observable in the live preview screenshots, not specified anywhere in copy.

**Aurora background (`design_aurora_background`, boolean, default off):**
- A slowly shifting radial glow built from the current accent color, layered behind the page content ("so the page gently breathes," per the in-app description).
- **Must automatically calm down / disable for visitors with `prefers-reduced-motion: reduce`** — implement as a CSS animation gated behind that media query, not a JS-driven effect, so the reduced-motion fallback is free and can't be missed by a future refactor.
- Independent of `design_template_key` — can be layered on top of any of the 40+ templates, dark or light.
- **(v2.2, confirmed by direct sampling)** The glow renders as a single shared overlay **on top of** whichever template is active, at the same visual intensity/position regardless of the base template's own color or brightness — verified across a bright lime-green gradient, a dark maroon gradient, and four different dark textured-grid templates, all showing the identical accent-colored corner-glow treatment. **Implementation requirement:** build Aurora as one reusable overlay component composited after `background_css` renders (e.g., a fixed-position `::after` layer or a dedicated `<div>` above the background, below the content), never as conditional glow logic embedded inside individual template definitions — this guarantees new templates automatically get correct Aurora behavior for free.

**Typography:**
- Headlines: bold, white (`#FFFFFF`), large sans-serif, tight tracking, wraps to 2–4 lines at the observed sizes — this is the one element that does **not** take the accent color (always white/near-white for contrast against any template).
- Body/secondary text: muted gray, `#9CA3AF`–`#A1A1AA`.
- Section labels (e.g. "WHAT'S INSIDE", "FAQ", tab names): bold, small, wide letter-spacing, uppercase in several observed instances.

**Cards & buttons:**
- Cards (form panel, "Save the date," testimonial cards, thank-you confirmation card): rounded corners (~12–16px radius), semi-transparent dark fill with a subtle accent-tinted glow/gradient bleeding in from one edge — never a flat opaque fill on dark templates.
- Primary CTA buttons: fully rounded/pill-shaped, solid accent-color fill (often a two-stop gradient between `--accent` and `--accent-light`), bold white label text, a soft accent-colored glow/shadow beneath — this exact button style is reused identically for every primary CTA across the funnel (opt-in submit, step-wizard "Continue →", thank-you download button, exit-intent popup button, sticky mobile button).
- Toggles (used throughout Boosters, Social proof, Form fields): pill-track switches; **on** = filled with the accent color, **off** = neutral dark gray track with a light gray knob.
- Destructive actions (delete a benefit/testimonial/question row, "Delete magnet"): red (`#EF4444`-family), visually distinct from the accent system — the delete/danger color is **not** accent-driven and stays red regardless of the page's chosen accent, so a red accent page doesn't lose the visual "this is dangerous" signal.

**Implementation note:** express all of the above as Tailwind theme extensions / CSS custom properties (`--accent`, `--accent-light`, `--accent-dark`, `--bg-base`, `--bg-panel`, `--text-primary`, `--text-secondary`, `--radius-card`, `--radius-pill`) rather than hardcoded hex values scattered through components, so that (a) the 9-swatch accent picker is a single variable swap at render time, and (b) any future additional accent color or template is a data change (`page_templates` seed row), not a code change.

---

### 5.4 Pipeline (CRM)

- `pipelines` + `pipeline_lanes` (seed default lanes: New / In Progress / Won / Lost on creation, matching Analytics' "In Progress / Won / Lost" breakdown).
- Drag-and-drop lane reordering of leads: `PATCH /leads/{id} { lane_id, sort_order }`.
- Every lane change, note added, or field edit writes a `lead_activity_log` row (per the Apps-grid description: "log every interaction").
- Pipeline creation modal (FR-48–50): simple `POST /pipelines { name }`; if called from the page-editor context (Section 5.3, tab 9), immediately follow with the page-link `PATCH`.

---

### 5.5 Reselling Program

This module is now much more concrete thanks to `reselling.png`. Build as a distinct billing-adjacent module (separate from the Apps entitlement engine, though it shares the top nav's "projected commission" figure).

**Dashboard requirements:**
- Header actions: **Free Trial** (opens a flow to create a `clients` row with `status='trial'`, decrementing `monthly_quotas.free_trials_used`), **+ Add Client** (manual client creation, any status), **Signup Link** (generates/copies a shareable referral URL that auto-creates a `clients` row with `signup_source='signup_link'` on external signup).
- 4 top metrics: `Total Earned` (sum of `commission_ledger.reseller_keep` where `status='paid'`), `Total Clients` (count of `clients` for this org), `Pending Dues` (sum where `status='pending'`), `Paid Commission` (same as Total Earned, or a distinct "admin has paid me" figure if these are tracked separately from "I owe admin" — **clarify with product**: the screenshot shows both "Total Earned" and "Paid Commission" as separate ₹0 cards, implying earned ≠ paid until settled).
- Tabs: **Overview** (below), **Hot** (a filtered/prioritized client list — likely leads showing high intent/near-conversion, needs its own scoring rule), **My Clients** (full client table/list), **Account Pipeline** (likely a Pipeline instance scoped to client accounts specifically, reusing the Pipeline module architecture from 5.4), **Dues** (outstanding admin payments owed, i.e., rows from `commission_ledger` where `status='pending'`).

**Overview tab — quota widgets:**
- **Free Trials card:** circular progress ring showing `free_trials_used / free_trial_limit` (observed: 0/50 for the current month), remaining count, and "{N} created so far" — driven by `monthly_quotas` scoped to `organization_id + month`. Reset job runs at the start of each month (insert a new `monthly_quotas` row; do not carry over unused trials, per "0/50" resetting monthly as implied by the "SEPTEMBER 2026" label).
- **Monthly Sales Goal card:** progress bar showing `sales_achieved_count / sales_goal_count` (observed: 0/4) against a labeled target amount (₹50K plan sales), with a motivational empty-state message ("Kick off the month..."). Goal values (`4` sales, `₹50K` plan) should be configurable per org/tier, not hardcoded.
- **Three summary sub-cards:**
  - *Free Trials* — count + static conversion-rate hint ("30% may convert to ₹50K") — this can start as a static informational string; if real conversion data accumulates, replace with `clients` cohort analysis (trial → paid conversion rate, computed).
  - *₹50K Plan Sales* — count + revenue, plus the **commission split explainer**: "₹30,000 × sale (you keep)" / "Collect ₹50K · Pay ₹20K to admin". This is the core commission rule and must be implemented as **stored, versionable config** (`commission_plans(plan_key, sale_amount, reseller_keep, admin_share, effective_from)`), not a hardcoded string, so historical sales retain the rate that was active when they were made even if rates change later.
  - *Total Earnings* — cumulative reseller_keep across all time + "N total accounts" (lifetime client count, distinct from the monthly quota widgets above it).

**Client lifecycle & the renewal/forfeiture rule (ties back to Section 5.1):**
- A `clients` row transitions `trial → active` on a recorded sale (inserts a `commission_ledger` row).
- If the *reseller's own* `organizations.subscription_status` becomes `lapsed` (they didn't renew), run a job that:
  1. Reassigns all `clients.reselling_org_id` for that org to the platform's admin org.
  2. Marks any `commission_ledger` rows with `status='pending'` for that org as forfeited (or leaves them payable up to the lapse date, **per whatever legal/business terms actually apply — confirm before building this irreversible transfer job**, since "forever" in the banner copy implies this is a one-way, high-stakes operation that deserves a confirmation step and possibly a support/manual-review gate rather than a fully automatic job).

**Implementation tasks:**
1. `clients`, `commission_ledger`, `monthly_quotas`, `commission_plans` tables + migrations.
2. Reselling Dashboard UI: 4 metric cards, 5 tabs, Overview widgets (progress ring, progress bar, 3 sub-cards).
3. Free Trial creation flow + Signup Link generation/tracking (needs a short-link service or a query-param-based attribution route).
4. Monthly quota reset job (cron, 1st of month).
5. Client → sale → commission recording flow (likely triggered by a "Record Sale" action — this is literally Agency-track Step 04 in the Apps grid, so **this UI may be the unlocked version of that same feature** — confirm whether Reselling Program and the Agency-track "Record Sale" tool are the same underlying feature surfaced in two places, to avoid building it twice).
6. Renewal/lapse job + client-transfer job (high-risk — build with a dry-run/staging mode and audit log before enabling in production).

---

### 5.6 Analytics

Per PRD 6.7 (FR-55–60), largely unchanged, with one addition: Reselling Program metrics (commissions, clients) should be **excluded** from the general Analytics rollups (which are about page/tool performance) and stay in the Reselling Dashboard, to avoid conflating "how my pages perform" with "how my resale business performs."

- Event ingestion: `page_events` table, written on every view/lead-capture (5.3). **(v2.1)** now also ingests `form_step_completed` (per step, for pages using "ask one question at a time") and `thank_you_viewed`, enabling drop-off analysis across the step wizard and a true opt-in→thank-you completion rate, not just a raw lead count.
- Rollup job (hourly): aggregate `page_events` into `page_stats_daily` per page.
- `GET /analytics/summary` → top 4 metrics; `GET /analytics/{tool_key}` → per-tool breakdown table (Section 6.7 of PRD lists exact metrics per tool).
- Recent activity feed: a capped, reverse-chronological query across `page_events` + `lead_activity_log` + `commission_ledger` inserts, unioned and sorted — implement as a single `activity_feed` materialized view or a fan-out write pattern if volume grows.

---

### 5.7 AI Ads (Ad Portal) — federated module

- Keep as a **separate authenticated app** per PRD FR-61–63, accessed via iframe or full-page redirect from `/apps/ai-ads`, with a `Dashboard ▷ Ad Portal` breadcrumb for return navigation.
- **Recommendation:** implement SSO via signed JWT hand-off (console generates a short-lived signed token containing org/user identity, Ad Portal validates and auto-logs-in) rather than true separate credentials, to remove the friction of a second login — this resolves PRD Open Question #6 in favor of SSO unless the Ad Portal is confirmed to be a genuinely separate third-party vendor with its own account system.

---

### 5.8 Automation Workflow Builder (new, v2.0)

A visual, drag-and-drop node editor materially bigger than the original "Notification/Webhook Service" stub — it deserves its own service, not a sub-feature of Pipeline.

- **List view**: `GET /automations?folder={f}` → folder-grouped table (Type icon, Name, Modified, Contacts Subscribed, Active toggle, row actions: edit/duplicate/delete/stats).
- **Editor canvas**: nodes = `automation_steps` rows rendered as a tree/graph (trigger at top, action nodes chained below via `parent_step_id`); a left rail lists insertable step types grouped by the five observed categories (CRM, Data Services, Logic, Messaging, AI Employee), each independently searchable.
- **Triggers** (`automation_triggers.type`):
  - `manual` — bulk-select contacts from the Leads/Contacts list and enqueue them.
  - `track` — fires from a connected Form submission, API Post, Funnel event, File Upload, or Inbound Call; the specific "Form Submission" trigger observed reads directly from `crm_forms` or a page's `form_config` (5.3), so the Track abstraction must be able to subscribe to either source. **(v2.1)** a page with `quiz_mode != 'form_only'` still submits through the same `form_config` path (Section 5.3, tab 10), so no separate "Quiz Submission" trigger type is needed.
  - `event` — fires on domain events already emitted elsewhere in the system (`task.created`, `call.ended`, etc.) — reuse the same event bus proposed for the Entitlement Service (Section 6) rather than building a second one.
- **Step execution**: an async worker (BullMQ) walks `automation_steps` per subscribed contact, writing `automation_run_log` rows for observability/History tab; the observed "Create Pipeline Item" step is the CRM-category action that inserts a `board_items` row (see 5.9) — implement each step category as a pluggable handler interface (`execute(contact, config) → result`) so new step types can be added without touching the graph-walking engine.
- **Test-before-go-live**: the platform's own "Pro Tip" (add yourself as a Contact, manually trigger via the "+" button) should be a first-class "Send test" affordance in the editor UI, not just a documented workaround.
- Every automation carries a denormalized `contacts_subscribed_count` for fast list rendering; recompute via trigger/cron rather than `COUNT(*)` on read at scale.

### 5.9 Generalized Pipelines / Boards (revises 5.4)

The Layer-A screens show pipelines are **user-created boards with a type**, not the fixed New/In Progress/Won/Lost model assumed in the original PRD reading. Treat Section 5.4's fixed-lane pipeline as the **default seed data for a `board_type='opportunity'` board**, not the only shape:

- `POST /boards { name, icon_key, icon_color, background_color | background_image_url, board_type }` — `board_type` is one of `task` | `opportunity`, selected in the "Add Board" modal.
- On creation, seed `board_lanes` from a per-type default template (Opportunity: New/In Progress/Won/Lost; Task: To Do/Doing/Done), editable afterward.
- `board_items` generalizes `leads`: an `opportunity` item optionally carries `value_amount` (deal size) and links to a `contacts` row; a `task` item has no monetary value and may or may not link to a contact.
- The **"Create Pipeline Item" automation action** (5.8) targets a specific `board_id` + `lane_id` chosen at automation-build time — validate at save time that the referenced board still exists (boards can be deleted independently of automations that reference them).
- Empty state ("No Pipeline — Create your first pipeline to get started") is the default for every new org; this UI already exists as observed and should be treated as final rather than re-designed.

### 5.10 Leads / CRM Database (revises 5.4's `leads` reference; new sibling tabs)

- **Contacts tab**: `GET /contacts` with server-side filtering on `department`, `owner_user_id`, `tags`, `system_tags` (all shown as collapsible Filter groups in the observed UI); `Import` (CSV upload → background job → row-level validation report) and `Create Contact/User` (manual single-record form).
- **Companies tab**: a lightweight `companies` table a contact can optionally belong to (`contacts.company_id`) — build as a simple CRUD list; no additional detail was observed beyond the tab's existence.
- **Forms tab**: reusable `crm_forms` definitions, independent of a specific Lead Magnet page's `form_config` (5.3) — these are the objects an Automation `track` trigger subscribes to when its source is "Forms" rather than a specific Funnel page. Reconcile with 5.3: a Lead Magnet page can either embed a `crm_forms` definition or keep its own inline `form_config`; recommend migrating toward the former so one form definition can be reused and can drive automations independent of any one page.
- **CMS tab**: `cms_collections` — schema-defined content collections (only the tab was observed, no detail screen; scope this once its own screens are documented, same treatment as Digital Products/Courses in the original Phase 6 note).

### 5.11 Inbox / Messaging (revises 5.7's "Notification/Webhook Service" scope)

The original architecture treated outbound notification (WhatsApp/email on lead capture) as a background job. The observed Inbox is a full two-way messaging surface and should be its own service:

- `inboxes` model one row per connected channel (WhatsApp number, email address, SMS number, webchat widget); `conversations` thread messages per `(inbox_id, contact_id)`.
- List views **Mine / Unassigned / All** are computed filters on `conversations.assigned_user_id` (`= current_user`, `IS NULL`, no filter) — not separate stored states.
- Compose box supports a **Private Note** (`messages.is_private_note = true`) that is never delivered to the contact — internal-only annotation on the thread, visually distinct in the UI.
- `canned_responses` are org-scoped shortcut → body snippets, inserted into the compose box on selection.
- The lead-capture "send freebie via WhatsApp" flow from Section 5.3 becomes: create/find a `conversations` row for the capturing inbox + new contact, insert a `system`-sent `messages` row — i.e., automated sends and human agent replies share the same `messages` table and thread.

### 5.12 Calendar Settings

- `calendar_integrations`: OAuth-based connect flow per provider (`gmail`, `google_workspace`, `office365`, `outlook`); store only a token reference (`oauth_token_ref`), never raw credentials, per Section 8's security posture.
- Multiple calendars can be connected per org/user ("Do you use multiple calendars between you and your team?") — support many-to-one `organization_id`/`user_id` rows per provider.
- Global Settings and Notification Emails sub-tabs were observed but not detailed — scope once their own screens are captured; likely booking-page defaults (timezone, buffer time) and reminder-email templates respectively, consistent with typical calendar-booking tools.

### 5.13 Integrations — Payment Gateways & Channels

- Settings ▸ Integrations groups four sub-tabs: **Payments** (fully observed: PayPal, Authorize.Net, Adyen, Cybersource as connectable cards), **My Email**, **My SMS**, **Tracking** (tab labels only observed; detail pending — note this is the *org-level* Tracking integration tab, distinct from the *per-page* Tracking tab in Section 5.3, tab 12; the two should share the same underlying Meta Pixel connection model where possible so a pixel connected once at the org level can be offered as a one-click default when configuring a new page's Tracking tab, rather than re-pasting the base script on every page).
- `payment_gateway_integrations` stores one row per connected gateway; `billing_settings.default_gateway_id` selects which one Billing (5.15) actually charges through.
- Per the platform's own guidance text, integrations should be **testable against a single Contact or Automation before going live** — surface a "Send test charge" / "Send test event" action per connected integration rather than only a connect/disconnect toggle.

### 5.14 Lead Scoring Settings

- Single settings form, one row per org (`lead_scoring_settings`): a **Quality Score** letter-grade range (observed default F→A, "least" to "greatest") and an **Engagement Score** numeric range (observed default 1→100).
- This screen configures only the *scale and direction* of scoring, not the scoring rules themselves (what contact behaviors move the score) — flag as an open decision (Section 9, item 10); until resolved, `contacts.quality_score` / `engagement_score` can be manually set by an owner/admin as a placeholder while the automated rule engine is designed.
- Validate on save that `least` ≠ `greatest` for both scales; numeric scale should reject non-numeric input and enforce `least < greatest`.

### 5.15 Payments Settings (org billing configuration — distinct from Reselling Program's commissions, Section 5.5)

This is the org's own **outbound billing configuration for its clients' orders/subscriptions**, not the reseller-commission economics of Section 5.5 — keep the two fully separate in both UI and data model to avoid the same "which ₹ figure is this" confusion flagged in 5.5's Total Earned/Paid Commission note.

- **Default billing integration**: surfaces a blocking warning ("You don't have any billing integrations enabled yet") whenever `billing_settings.default_gateway_id IS NULL`; every checkout/order flow elsewhere in the product must check this and degrade gracefully (disable "Buy"/"Upgrade" actions with an explanatory tooltip) rather than fail silently.
- **Cancel plan refund options**: `cancel_refund_policy` ∈ `no_refund | prorated | full` — read by the subscription-cancellation flow (relevant to the Apps/Entitlement credits flow in 5.2 and to the Reselling Program's client subscriptions in 5.5) to compute the refund amount, if any, at cancel time.
- **Payment authorization mode**: `auto_capture` (charge instantly, optionally delayed `auto_capture_delay_days` — observed default 0) vs. `manual_capture` (authorize now, capture later, before the typical 7-day authorization expiry called out in the UI's own helper text — needs a reminder/expiry-warning job so authorized-but-uncaptured payments aren't silently lost).
- **Fulfillment mode**: `auto_fulfill_all` vs. `manual_fulfill` (observed default) — gates whether a paid order's line items (e.g., unlocking a tool, provisioning a client account) fire automatically on payment success or wait for manual review/action.

---

## 6. Entitlement / Locking Engine (cross-cutting)

Centralize all "is this tool/feature available to this org" checks in one service so the rule isn't duplicated across Apps grid, direct-URL access, and API calls.

```
GET /entitlements               → { tool_key: { unlocked: bool, reason, step_order } }
POST /entitlements/{tool_key}/unlock   → (internal/system call, e.g. triggered by
                                           "first lead added" event for Agency Step 02)
```

- Every protected route (frontend) checks this on load; every protected API endpoint checks it server-side via a shared middleware/guard, so a locked tool can never be reached by guessing a URL (PRD 7.1).
- Unlock triggers are emitted as domain events (`lead.created`, `sale.recorded`, `credits.purchased`) and consumed by the Entitlement Service — this keeps unlock logic decoupled from the modules that cause it.

---

## 7. Phased Delivery Plan

### Phase 0 — Foundations (1–2 sprints)
- Org/auth/branding scaffolding, DB schema for core entities, design system (Tailwind tokens matching the observed dark UI — build the accent-color-variable + template-catalog architecture from Section 5.3-DS here, since Phase 2's editor depends on it directly).
- **Spike:** resolve Section 3 (build vs. wrap underlying platform) — this gates Phase 2 scope.

### Phase 1 — Apps Dashboard + Entitlement Engine (1 sprint)
- Tool catalog, category tabs, locked/unlocked rendering, credits ledger + Buy Credits stub.
- Renewal-status banner logic (Section 5.1), using placeholder thresholds pending product confirmation.

### Phase 2 — Lead Magnets (3–4 sprints, largest module; **revised effort, v2.1**)
- Starter picker + templates catalog.
- **Full 13-tab editor** with autosave + live preview: Content, Media, Layout, Benefits, Social proof, Boosters (all 6 sub-schemas), Testimonials, About you, Form fields (incl. extra-questions builder + qualifying-gate logic + step-wizard mode), Quiz (3-mode switch + emoji-card questions), Thank-you page (separate route + confetti/chime/personalization + file-vs-link delivery), Tracking (pixel install, published-page-only injection), Design (9-swatch accent system + 40+ template catalog + Aurora background).
- Pipeline-required publish gate.
- Public page runtime (SSR/edge) + form/quiz submission + lead capture + thank-you page render + tracking-pixel injection.
- Basic Analytics wiring (views/leads/conversion/step-drop-off for this module only, to validate the pipeline end-to-end before building the full Analytics dashboard).
- *(Effort raised from the original 2–3 sprint estimate now that the true 13-tab scope, the qualifying-gate form logic, the Quiz mode, and the full Design token system are confirmed — this is the single largest module in the plan.)*

### Phase 3 — Pipeline CRM (1–2 sprints)
- Pipelines/lanes/leads, drag-and-drop, activity log.
- Integration point already exists from Phase 2 (pages → pipeline_id).

### Phase 4 — Analytics Dashboard (1 sprint)
- Full per-tool rollups, recent activity feed, empty states.
- Depends on event data existing from Phase 2/3.

### Phase 5 — Reselling Program (2 sprints)
- Client model, commission ledger, monthly quotas, signup link + free trial flows.
- Reselling Dashboard UI (4 tabs beyond Overview: Hot, My Clients, Account Pipeline, Dues).
- **Confirm and de-duplicate** against Agency-track "Record Sale" (Section 5.5, item 5) before building both.

### Phase 6 — Agency Track (Lead Finder → Client Portals) (2–3 sprints)
- Sequential unlock via Entitlement Service.
- Each step's own feature build, informed by resolving PRD Open Question #1 (unlock conditions) first.

### Phase 7 — AI Ads SSO + polish (1 sprint)
- JWT hand-off SSO into Ad Portal.
- Cross-module QA, trust/content-integrity defaults audit (Section 8).

### Phase 8 — Generalize Pipelines into Boards (1 sprint, new v2.0)
- Migrate the fixed-lane Pipeline (Phase 3) to the `boards`/`board_lanes`/`board_items` model (Section 5.9): Add Board modal (icon/color/background/name/type), Task vs. Opportunity seed lanes.
- Backfill existing `pipelines`/`leads` data into the new `boards`/`board_items` shape; keep the old tables as a read-only fallback until backfill is verified.

### Phase 9 — Automation Workflow Builder (2–3 sprints, new v2.0)
- Steps library (CRM, Data Services, Logic, Messaging, AI Employee) with the pluggable step-handler interface (Section 5.8).
- Trigger types: manual bulk-add, Track-based (Forms/API Posts/Funnels/File Uploads/Inbound Calls), event-based.
- Automation list view, canvas editor, run log/History tab, "Send test" affordance.
- Depends on Phase 8 (boards) for the "Create Pipeline Item" action, and on Phase 10 (CRM database) for Contacts as a trigger/action target.

### Phase 10 — CRM Database: Contacts, Companies, Forms, CMS (1–2 sprints, new v2.0)
- Contacts list with Import, Create Contact/User, and the Department/Owners/Tags/System Tags filter panel (Section 5.10).
- Companies CRUD (lightweight).
- `crm_forms` as reusable form definitions decoupled from a single Lead Magnet page; reconcile with Section 5.3's inline `form_config`.
- CMS tab: scope once its own detail screens are documented (same treatment as Digital Products/Courses/Evergreen Webinar/Link in Bio below).

### Phase 11 — Inbox / Messaging (2 sprints, new v2.0)
- `inboxes`, `conversations`, `messages`, `canned_responses` (Section 5.11).
- Mine/Unassigned/All views, compose box (emoji, media, HTML, Private Note, Enter-to-Send), canned response insertion.
- Migrate the Phase 2 "send freebie via WhatsApp" notification job onto this same `messages` table (system-sent messages) rather than a separate one-off send.

### Phase 12 — Calendar Settings + Payment Gateway Integrations (1 sprint, new v2.0)
- OAuth connect flows for GMail/Google Workspace/Office 365/Outlook (Section 5.12).
- Payment gateway connect flows for PayPal/Authorize.Net/Adyen/Cybersource (Section 5.13), each with a "send test charge" action.
- My Email / My SMS / Tracking integration tabs: scope once their own detail screens are documented.

### Phase 13 — Lead Scoring + Billing Settings (1 sprint, new v2.0)
- Lead Scoring Settings form (Quality Score letter range, Engagement Score numeric range) — Section 5.14.
- Billing Settings: default gateway selection + warning state, cancel-refund policy, payment authorization mode (auto/manual capture + delay), fulfillment mode — Section 5.15.
- Explicitly kept separate in UI/nav from the Reselling Program's commission economics (Phase 5) to avoid conflating the two billing surfaces.

*(Digital Products, Courses, Evergreen Webinar, Link in Bio, CMS, and the My Email/My SMS/Tracking integration tabs were only observed as cards or tab labels with no detail screens — scope and estimate these once their own screens/flows are documented; not included in the phase count above.)*

---

## 8. Non-Functional Requirements

- **Performance:** published lead-magnet pages must be fast on cold, unauthenticated traffic (ads/organic) — target <1.5s LCP; use edge rendering/CDN, not the same server pool as the authenticated console. **(v2.1)** this now explicitly includes the thank-you page route and any embedded video player (Media tab) — a YouTube/Vimeo embed must not block LCP of the surrounding page content (lazy-load the player, load the marquee/headline/form first).
- **Security:** every locked-tool and pipeline-required check enforced server-side, never trust client state; org-scoped row-level access on all queries (no cross-org data leakage, especially for `clients`/`commission_ledger`, which is financially sensitive). **(v2.1)** pasted tracking-pixel script blocks (Section 5.3, tab 12) are untrusted input and must be sandboxed on the published page and never rendered in the authenticated editor/preview context (see the dedicated security note in 5.3, tab 12).
- **Auditability:** the client-transfer-on-lapse job (5.5) and any commission-affecting mutation must write to an immutable audit log, given the "forever" stakes called out in the renewal banner.
- **Trust & content-integrity defaults** (carried over from PRD 7.4, now as concrete build rules):
  - `head_start_count` defaults to `0`; UI shows an inline caution note rather than silently allowing inflation.
  - Template seed data for "About you" and testimonials ships with **no unverifiable claims and no fabricated quotes** — neutral placeholders only.
  - Countdown timer / urgency booster (Section 5.3, tab 6) requires an explicit, real `event_date_time` from the user — no auto-generated fake deadlines; the countdown timer sub-toggle must be disabled/greyed out until `event_date_time.enabled` is true, since a countdown with no real target date is itself a fabricated-urgency pattern.
  - **(v2.1, new)** `live_signup_toasts` (Section 5.3, tab 6) must be backed by **real** `page_events`/`leads` activity only (e.g., "someone from {city} signed up 4 minutes ago" sourced from an actual lead row) — never simulated/randomly-generated toast content. This is the same trust principle as `head_start_count` applied to a second booster; flag explicitly since it's easy to fake convincingly and easy to miss in review.
  - **(v2.1, new)** `greet_by_first_name` (Thank-you page, tab 11) and any qualifying-gate `block_message` (Form fields, tab 9) must not be used to imply an automated response is a personal/human one where that would be materially misleading — acceptable as a personalization touch, but should not be paired with copy that claims a real person is individually reviewing/calling back within an implied timeframe unless that's actually true operationally.

---

## 9. Open Decisions Needed Before Full Build (carried + new + resolved)

**Resolved in v2.1** (kept here, struck through in spirit, for change-log traceability — remove once engineering has read this revision):
- ~~Video/no-media mode specs in the page builder (PRD Open Question #3)~~ — resolved: Section 5.3, tab 2 (Image / Sales video / No media, URL-paste only, no upload pipeline in v1).
- ~~Booster and testimonial sub-field schemas (PRD Open Questions #4–5)~~ — resolved: Section 5.3, tab 6 (six concrete booster sub-schemas) and tab 7 (testimonial fields incl. `rating`).

**Still open, carried from v2.0:**
1. Build vs. wrap the underlying SaaS platform (Section 3) — **blocks Phase 2 scope.**
2. Exact Agency-track unlock conditions (Section 5.2) — blocks Phase 6.
3. What consumes Build Credits (Section 5.2) — blocks credits UX/pricing.
4. Whether "Reselling Program → Record Sale" and "Agency track Step 04 → Record Sale" are the same feature (Section 5.5) — blocks Phase 5/6 de-duplication.
5. Legal/business terms of the renewal-lapse client transfer (Section 5.5) — this is a high-stakes, likely irreversible action; needs sign-off before the automatic job is enabled in production (recommend a manual-review gate for v1 rather than a fully automated transfer).
6. AI Ads SSO vs. genuinely separate vendor account (Section 5.7 / PRD Open Question #6).
7. Whether "Lead Magnets" (Section 5.3) and "Funnel Builder" (Section 0.1, item 1) are the same underlying capability surfaced under two names, or genuinely separate builders — both showed the identical "booking confirmed" template pattern, so this needs product confirmation before Phase 2 and Phase 9/10 scope is finalized, to avoid building two page builders. **(v2.1 note: if they are the same capability, the full 13-tab spec in this revision is almost certainly the shared spec for both entry points — confirm before Phase 9/10 estimates are finalized.)**
8. The actual **Lead Scoring rule engine** — Section 5.14 only observed the score *range/direction* configuration screen, not what contact behaviors or attributes move `quality_score`/`engagement_score`. Blocks any feature that surfaces or filters by score (e.g., the Contacts "Score" column in Section 5.10, the Reselling Program's "Hot" client tab in Section 5.5).
9. Whether `crm_forms` (Section 5.10) fully replaces the inline `page_content.form_config` (Section 5.3), or the two coexist per-page — affects whether Automation Track triggers can subscribe to any Lead Magnet's form or only to forms explicitly built in the CRM Forms tab.
10. Exact scope of My Email / My SMS / Tracking integration tabs (Section 5.13) and the Calendar Settings' Global Settings / Notification Emails sub-tabs (Section 5.12) — only tab labels were observed. **(v2.1 note: the org-level "Tracking" integration tab in 5.13 is a different surface from the per-page Tracking tab fully specced in Section 5.3, tab 12 — resolve their relationship, i.e. whether a connected org-level pixel can be offered as a one-click default per page, before scoping 5.13's Tracking sub-tab.)**

**New in v2.1:**
11. The **emoji-card quiz UI itself** (Section 5.3, tab 10) — only the 3-mode selector (Form only / Quiz only / Quiz + Form) was observed; the actual card layout, transition animation, and emoji-picker UX for building a quiz question were not shown. Needed before Phase 2 can fully estimate/build the Quiz tab; the mode-switch and data model (Section 4.1, `page_quiz_questions`) can be built now, but the card component itself needs its own design pass.
12. **Live signup toasts content policy** (Section 5.3, tab 6 / Section 8 note) — confirm the exact real-data source and copy template (e.g., city-level geolocation from IP, first-name-only from `leads`) before building, since this booster is the highest-risk one for accidentally shipping fabricated content if the real-data pipeline isn't ready in time for its own phase.
13. **Ad-platform scope for the Tracking tab** (Section 5.3, tab 12) — the in-app copy says "Facebook (or another ad platform)," but only Meta Pixel base-code/event fields were actually observed. Confirm whether v1 ships Meta-only (simplest, matches what was seen) or needs a generic multi-platform tracking-snippet slot (Google Ads conversion tag, TikTok Pixel, etc.) from day one, since the latter changes `page_tracking_pixels`' shape (an explicit `provider` column vs. an opaque per-page script list).

---

## 10. Appendix — Source Evidence

Derived from direct screen observation of: the Apps dashboard (with "Cluvex Digital Solutions" branding and the renewal/forfeiture warning banner), the full Lead Magnets builder (all 13 tabs, walked end-to-end across two live pages — "New customer offer" and "Free download" — in both draft-editing and full-page-preview states), the Pipeline-required publish gate, the Analytics dashboard, the Tools/platform-capability page with its embedded Sign Up/Login widget, and the Reselling Dashboard (Overview tab, free trial quota, monthly sales goal, and commission-split economics).

**Added in v2.0**, from a full pass through the underlying Layer-A platform console ("Platform — Full Screen" mode): the Funnel Builder / My Design Projects grid (4 funnel cards with step previews); the empty Pipelines list and its "Add Board" modal (icon/color/background/name/Task-vs-Opportunity type picker); the Automation list (one "reseller automation" row, active, 0 contacts subscribed) and its canvas editor (Steps library categories, a Form Submission → Create Pipeline Item chain); the Leads/Contacts tab (empty, with Import/Create actions and Department/Owners/Tags/System Tags filters) and its Companies/Forms/CMS sibling tabs; the Inbox (Messages/Inboxes/Canned Responses/Send Message tabs, empty Mine view, compose box with Private Note and Enter-to-Send); Settings ▸ Calendar (Integrations/Global Settings/Notification Emails tabs, GMail/Google Workspace/Office 365/Outlook/Google connection copy); Settings ▸ Integrations ▸ Payments (PayPal, Authorize.Net, Adyen, Cybersource cards, none connected); Settings ▸ Lead Scoring (Quality Score F→A, Engagement Score 1→100); and Settings ▸ Payments (billing-integration warning, No/Prorated/Full refund options, auto-capture-with-delay vs. manual-capture authorization, and the two fulfillment-mode options).

**Added in v2.1**, from a complete click-through of the Lead Magnets editor on two live pages: all 13 tabs in sequence (Content, Media, Layout — all 8 layout options observed by name and description, Benefits, Social proof, Boosters — all 6 boosters observed in their expanded/configured state, Testimonials, About you, Form fields — including the extra-questions builder, dropdown qualifying-gate logic, and step-wizard mode, Quiz — 3-mode selector, Thank-you page — full config incl. confetti/chime/personalization/delivery, Tracking — base + event pixel fields with the "preview-inert" behavior, Design — the 9-swatch accent picker and a 40+-row template catalog observed by scrolling the full grid) plus the "Delete magnet" destructive action; the Pipeline creation modal reached from the Form fields tab's blocking banner; and the full-page live-preview renders (both opt-in and confirmation states) used to derive the Section 5.3-DS visual token spec.

**Added in v2.2**, from a follow-up sampling pass through the Design tab's template grid on the "Free download" page: seven additional templates selected one at a time (a bright lime-green gradient; a dark maroon/burgundy gradient; a dark-navy grid-textured template; two visually distinct near-black/charcoal grid-textured templates; a dark-green grid-textured template; and one further dark-purple/magenta radial-glow template), each observed with the pink accent and Aurora background switched on, confirming Aurora's glow overlay behaves identically across bright, dark, and textured base templates.

No backend, API documentation, or source code was available for the v1.0, v2.0, v2.1, or v2.2 evidence — all schema and logic above are inferred from UI behavior and must be validated against real specs before implementation begins. Every tenant/module observed in v2.0 was in a fresh/empty state (no contacts, no pipeline items, no conversations, no connected calendars or gateways), so volume- and scale-dependent behavior (pagination, large-list performance, concurrent editing) is unverified and should be load-tested before launch. The v2.1 Lead Magnets pages had real configured content (headline, video, boosters, testimonials, etc.) but zero real traffic (0 leads, 0/763 being an explicit head-start count rather than real signups) — so this revision's confidence is high on the **editor's functional shape and the Design tab's visual tokens**, but load-bearing behavior of the *published* page under real traffic (form submission race conditions, duplicate-detection under concurrent submits, pixel-firing reliability) remains unverified and should be tested before launch, consistent with the v2.0 caveat above.
