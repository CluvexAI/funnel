# Adoll — Tool Library ▸ Website Builder: "Create new website" (From blank · Build with AI · From templates)
### Implementation Plan (plan only — no code) · v1.0

**Scope:** Turn the locked **Website Builder** card in **Tool Library ▸ Tools** into a working tool. It gets a **My Websites** list and a **Create new website** dialog with three options: **From blank**, **Build with AI**, **From templates**. Every option ends in the existing drag-and-drop builder with a multi-page site, which can then be published.
**Builds on (verified in the repo):**
- the page builder: `components/builder/*` (`model.ts` `FunnelDoc` with `pages[]`, `renderer.tsx`, `prebuilt.ts` sections, `starters.ts`, `sanitize.ts`) and the editor at `app/(console)/lead-magnets/[id]/builder/page.tsx`;
- generated templates: `components/funnel/templates.ts` (`GENERATED_TEMPLATES`);
- the LLM layer: `lib/content-studio/llm.ts` (`generateStructured`: Anthropic / OpenAI / Gemini / builtin fallback);
- metering: `lib/credits/meter.ts` (`metered`) and `lib/workspace-quota.ts` (`checkQuota`, `checkTotalCount`);
- unique names: `lib/slugs/registry.ts` (`claimSlug`); custom domains: `lib/link-in-bio/{domain,hosts,provision,serving}.ts`;
- the Tool Library catalogue from `Tool Library Tools tab - locked coming soon tools implementation plan.md` (`lib/tool-library/catalogue.ts`, entry `website-builder`). **Note:** files for that Tools tab already exist in the working tree (`components/tool-library/*`), so this plan assumes it lands first.
**Project rules honoured:** server stores use `ambientDoc`; owner routes use `ownerRoute`, public slug routes use `publicRoute` (enforced by `lib/__tests__/route-coverage.test.ts`); browser-only data must not change the first client render; colours only through CSS variables; no keys in code.

---

## 1. Evidence from the screenshot ("Create new website")

| Element | Observation | Requirement |
|---|---|---|
| Title + ✕ | Modal "Create new website" | Standard `Modal`; Esc and ✕ close; focus trapped |
| Card 1 **From blank** | Selected by default (blue outline). Dashed box with **Website name \*** and placeholder "e.g. Sales website". Caption: "Design from scratch using the funnel builder." | Name is required here; starts an empty site |
| Card 2 **Build with AI** | Purple card, "Generate using AI". Caption: "Whip it up with AI in just a few seconds!" | Opens an AI brief step, then generates |
| Card 3 **From templates** | Peach card, "Over 1000+ Templates". Caption: "Jump start with an awesome prebuilt website" | Opens a template gallery |
| Footer | **Cancel** (secondary) and **Create** (primary) | One primary action; label adapts per option (§4.2) |

**Honesty point:** "Over 1000+ Templates" is a claim. Show the real number (`templates.length`) in the UI and grow it (§7.3); do not hard-code 1000+.

---

## 2. Decisions (confirm any you want changed)

| # | Decision | Default |
|---|---|---|
| D1 | A **website** is its own object (own list, own storage key, own public URL). It is **not** a lead magnet. It reuses the `FunnelDoc` document model (`pages[]`, `startPageId`, `global`, `tracking`), so the whole builder works unchanged. | New object, shared model |
| D2 | Public URL `https://<host>/site/<slug>` first; custom domain in phase 3 by reusing the Link-in-Bio domain stack. Slug is claimed in the shared registry with kind `"website"` (unique across workspaces). | `/site/[slug]` |
| D3 | Website Builder card flips from "Coming soon" to open (`status: "active"`, `href: "/website-builder"`). The other six tools stay locked. | Yes |
| D4 | **AI output is data, not code.** The model returns a structured site plan (JSON); our code maps it to builder nodes using the existing prebuilt sections. No raw HTML/JS from the model ever reaches a page (and `sanitizeHtml` still runs on any rich text). | Structured plan → deterministic mapper |
| D5 | **Grounded generation.** The AI may only use facts the user typed (business name, services, city, phone, hours). Anything it cannot know (prices, awards, testimonials, photos) is left as a clearly marked placeholder, never invented. Same principle as `.claude/rules/client-portals-launch.md`. | Placeholders, no fabrication |
| D6 | AI generation costs **credits** through `metered(...)`, with a daily quota. Blank and template creation are free. A **total websites limit** per plan uses `checkTotalCount`. | Credits + quota (numbers in §9) |
| D7 | Not sellable to white-label clients in this phase. `/website-builder` is added to `CLIENT_DENIED_PAGES`. | Reseller/admin only |
| D8 | Name entry: **From blank** asks for the name inside its card (as in the screenshot). **AI** and **Templates** ask for the name on their next step (prefilled from the business name / template name). | As screenshot |

---

## 3. Information architecture

```
Tool Library ▸ Tools ▸ Website Builder  →  /website-builder           (My Websites list)
                                              ├─ [+ Create new website] → dialog (3 options)
                                              ├─ /website-builder/new/ai         (AI brief → generating → open editor)
                                              ├─ /website-builder/new/templates  (gallery → preview → use)
                                              └─ /website-builder/[id]/editor    (the existing builder, website mode)
Public:  /site/[slug]  (and custom domain later)
```

The list page is a card grid (thumbnail, name, status Draft/Published, last edited, pages count, ⋯ menu: Edit, Rename, Duplicate, Open live, Delete), search, and an empty state with the same three options.

---

## 4. The dialog and the three flows

### 4.1 Dialog behaviour
- Opens from **Create new website** (header button and empty state). Three cards in a row (stack on mobile ≤ 640px), keyboard selectable (`role="radiogroup"`, arrow keys), **From blank** selected by default.
- Cards use the existing look: neutral card, purple gradient, peach gradient. Illustrations are CSS/SVG (no external images), colours from CSS variables with `color-mix`, so themes and accents keep working.
- Quota check on open: if the workspace is at its websites limit (`checkTotalCount(ws, "website", count)`), the Create button is disabled and the dialog shows `quotaMessage(...)` with an upgrade hint.

### 4.2 Primary button label per option
| Selected | Button | Action |
|---|---|---|
| From blank | **Create** | Needs a non-empty name → creates site → opens editor |
| Build with AI | **Continue** | Goes to the AI brief (§4.4) |
| From templates | **Browse templates** | Goes to the gallery (§4.5) |

(The screenshot shows "Create"; keep that wording for blank, which is the default.)

### 4.3 Flow A — From blank
1. Validate name: required, 2–60 characters, trimmed. Inline error under the field (the red `*` in the screenshot).
2. `POST /api/websites { mode: "blank", name }` (owner route).
3. Server: check total quota → build a `FunnelDoc` with one **Home** page (empty tree, one empty section so the "+" inserter shows) → store it → claim slug `slugify(name)`; on clash append `-2`, `-3`… → return `{ id }`.
4. Client navigates to `/website-builder/[id]/editor`. Autosave on.

### 4.4 Flow B — Build with AI
**Step 1: the brief** (one screen, short, all optional except the first two):
| Field | Notes |
|---|---|
| Business name \* | prefills the website name (editable) |
| What does the business do? \* | 1–3 sentences, 600 chars max |
| Business category | the same list as white-label `CATEGORIES` in `lib/white-label/tools.ts` |
| City / area, phone, email, WhatsApp, opening hours | used verbatim in contact blocks |
| Main goal | Get calls · Get bookings · Collect leads · Sell products · Show portfolio |
| Pages to include | checklist: Home (always), About, Services, Gallery, Pricing, FAQ, Contact |
| Tone | Friendly · Professional · Bold · Luxury |
| Language | English (default), Hindi, plus others the LLM layer supports |
| Brand colour | "My brand colour" or swatch row (reuse `DASHBOARD_COLOURS`) |

**Step 2: generate**
1. `POST /api/websites/generate` (owner route, wrapped in `metered(ws, "website-ai", …)`).
2. Server calls `generateStructured` with a system prompt that (a) lists the **closed set of section kinds** it may use (hero, features, services, about, gallery, pricing, testimonials-placeholder, faq, cta, contact, footer), (b) forbids inventing facts (D5), (c) asks for the JSON shape in `schemaHint`.
3. Post-validate with a strict validator (unknown section kind → dropped; text length caps; URLs only from the brief; phone/email only if supplied). If the provider fails or returns invalid JSON → **builtin fallback**: the same mapper filled from category defaults (what `llm.ts` already does for other tools), so the flow never dead-ends.
4. **Mapper** (`lib/websites/plan-to-doc.ts`): site plan → `FunnelDoc` using `templateElement`/`templateSection` from `components/builder/prebuilt.ts`; applies brand colour to `global` styles; creates one `PageDoc` per requested page; nav links between pages; contact form wired to the CRM the same way builder forms are today.
5. UI shows a progress screen with real stages (Understanding your business → Writing pages → Designing → Ready), cancel button, 45 s timeout (matches `TIMEOUT_MS` in `llm.ts`), friendly retry on failure. **Credits are only charged on success** (`metered` already behaves this way; verify).
6. Opens the editor on the new site with a one-time banner: "Generated by AI. Check the text, add your photos, then publish." Placeholders are highlighted (e.g. "Add your photo", "Add a real testimonial").

### 4.5 Flow C — From templates
1. Gallery page `/website-builder/new/templates`: left filter list (**All, Restaurant & Food, Gym & Fitness, Real Estate, Salon & Beauty, Clinic & Health, Education & Coaching, Retail & Fashion, Services, Portfolio, Events, SaaS & Agency**), search box, grid of cards (thumbnail, name, pages count).
2. Card hover → **Preview** (full-screen render of the template through `DocRenderer` in an isolated frame, desktop/mobile toggle) and **Use this template**.
3. **Use this template** → small dialog: Website name (prefilled with the template name) → `POST /api/websites { mode: "template", templateKey, name }`.
4. Server builds the `FunnelDoc` from the template factory, copies it (fresh ids via `uid`) and opens the editor.
5. Templates are **code-defined factories** in `lib/websites/templates/` returning a `FunnelDoc`, same philosophy as `STARTERS` and `GENERATED_TEMPLATES`: no network, pure CSS backgrounds, accent-aware via `var(--accent)`.

---

## 5. Data model

```ts
// lib/websites/types.ts (plan)
interface WebsiteRecord {
  id: string;                 // "site_xxxxxxxx"
  ws: string;                 // owning workspace (reseller)
  name: string;
  slug: string;               // claimed via lib/slugs/registry.ts, kind "website"
  source: "blank" | "ai" | "template";
  templateKey?: string;
  status: "draft" | "published";
  doc: FunnelDoc;             // working copy
  published?: { doc: FunnelDoc; at: number; version: number };  // snapshot served publicly
  domain?: { host: string; state: "pending" | "active" | "failed" };  // phase 3
  createdAt: number; updatedAt: number;
}
```
- **Server store:** `lib/websites/store.ts` using `ambientDoc("websites")` (CLAUDE.md convention), InsForge-backed like other stores. Migration `migrations/0xx_websites.sql` only if a dedicated table is chosen; the default (document store) needs none. Check `migrations/008_app_documents_version.sql` status first (the dev log warns writes are unguarded without it) — website saves must not be last-write-wins.
- **Editing:** the editor keeps its autosave but saves to `PUT /api/websites/[id]` with `baseRev` (same optimistic pattern as `lib/sync/remote-key.ts`; 409 → "changed elsewhere").
- **Publish:** copies `doc` → `published.doc`, bumps `version`; unpublish clears it. Public pages read only the snapshot.
- **Slug:** `claimSlug("website", slug, ws)`; rename releases the old one; delete calls `releaseSlug`.

---

## 6. API surface (all new, all wrapped)

| Route | Method | Wrapper | Purpose |
|---|---|---|---|
| `/api/websites` | GET | `ownerRoute` | list my websites |
| `/api/websites` | POST | `ownerRoute` | create (`blank` / `template`); quota check |
| `/api/websites/generate` | POST | `ownerRoute` + `metered` | AI create |
| `/api/websites/[id]` | GET / PUT / DELETE | `ownerRoute` | load, autosave, delete |
| `/api/websites/[id]/publish` | POST / DELETE | `ownerRoute` | publish / unpublish |
| `/api/websites/[id]/duplicate` | POST | `ownerRoute` | copy (new id, new slug) |
| `/api/site/[slug]` | GET | `publicRoute` | published snapshot for the public page (same pattern as `app/api/p/[slug]`) |

`lib/__tests__/route-coverage.test.ts` must list the new owner/public routes. Add `"/website-builder"` to the console prefixes and reseller/admin allow-lists in `proxy.ts`, and `/site/` as a public prefix. Add `website-builder` to `lib/admin/access.ts` as an access switch so the admin can turn it off per reseller (the Tool Library card then shows "Not in your plan").

---

## 7. UI work

### 7.1 Components
| New file | Purpose |
|---|---|
| `app/(console)/website-builder/page.tsx` | My Websites list |
| `components/websites/create-website-dialog.tsx` | the three-card dialog (§4.1–4.3) |
| `components/websites/ai-brief.tsx` | AI brief + progress screen |
| `components/websites/template-gallery.tsx` | gallery + preview |
| `components/websites/website-card.tsx` | list card with ⋯ menu |
| `app/(console)/website-builder/[id]/editor/page.tsx` | thin wrapper mounting the existing builder in "website mode" |
| `app/site/[slug]/page.tsx` | public renderer using `DocRenderer` + `PopupHost` + `injectTrackingCode` |

### 7.2 Reusing the builder
The 2,849-line editor page is bound to lead-magnet storage (`useBuilderDoc`, slug = magnet slug). Do **not** copy it. Step one is a small refactor: extract the editor body into `components/builder/editor-shell.tsx` that takes a `source` adapter `{ load, save, publish, previewUrl, pageUrl }`. The lead-magnet page passes its current adapter (behaviour unchanged); the website editor passes the websites adapter. Guard with the existing builder tests in `components/builder/__tests__/` plus an `e2e:parity` screenshot of the lead-magnet editor before/after.

### 7.3 Template catalogue growth
- Launch with **12 handcrafted site templates** (one per category in §4.5), each 4–6 pages.
- Add **generated variants** the way `GENERATED_TEMPLATES` does (palette × layout × font pairing) to reach 100+ without 100 hand-built files.
- The dialog and gallery display the **actual count**.

### 7.4 Rules
- All client-only state (selected card, form values) starts empty/defaults on first render; anything from `localStorage` is gated behind a mounted flag.
- No external images; thumbnails are rendered from the template through `DocRenderer` (scaled) or pre-rendered SVG.
- Buttons use `.btn-primary` / `.btn-secondary`; focus rings and `aria-*` on cards and modal.

---

## 8. Quotas, credits, safety

| Item | Rule |
|---|---|
| Websites per workspace | `checkTotalCount(ws, "website", count)`; proposed: trial 1, paid 5, partner 25 (confirm) |
| AI generation | `metered(ws, "website-ai", …)`; proposed 40 credits per generation (confirm); daily cap 10 via `DAILY_LIMITS["website-ai"]` |
| Prompt injection | Brief fields are inserted as quoted data in the prompt; model output is validated against a schema and a closed section list; no tool use; no URLs except those supplied |
| Content safety | Reject briefs for prohibited categories using the same checks other AI tools use; strip HTML from all model text; `sanitizeHtml` on rich text |
| Privacy | Business details are sent to the configured LLM provider only; show a one-line notice in the brief step |
| Abuse | Slug rules from `lib/slugs/registry.ts` (reserved words, uniqueness); rate limit generate per user |

---

## 9. Test plan

| Test | File | Asserts |
|---|---|---|
| Slug + create | `lib/websites/__tests__/store.test.ts` | blank create yields 1 page; slug clash gets `-2`; delete releases slug; quota blocks over limit |
| Plan → doc | `lib/websites/__tests__/plan-to-doc.test.ts` | unknown section kinds dropped; page per requested page; brand colour applied; placeholders present when facts missing |
| AI validator | `lib/websites/__tests__/ai-plan.test.ts` | rejects invented phone/URL not in brief; falls back to builtin when JSON invalid; no HTML survives |
| Metering | same | credits charged only on success; 429 after daily cap |
| Templates | `lib/websites/__tests__/templates.test.ts` | every template migrates with `migrateDoc`, has a start page, unique page slugs, no external URLs |
| Routes | extend `lib/__tests__/route-coverage.test.ts` | all new routes wrapped |
| Dialog | Vitest + RTL | blank selected by default; Create disabled until name valid; arrow keys switch card; button label changes per option |
| Public | `app/site/[slug]` test | unpublished → 404; published renders snapshot; draft edits don't leak |
| Editor regression | `components/builder/__tests__/*` + `e2e:parity` | lead-magnet editor unchanged after the shell extraction |

Before finishing (CLAUDE.md): `npx tsc --noEmit -p .`, the Vitest files above, then open `/website-builder` in the dev server and walk all three flows on desktop and mobile.

---

## 10. Phases

| Phase | Deliverable | Notes |
|---|---|---|
| **0** | Tools tab merged; catalogue entry `website-builder` still locked | prerequisite |
| **1** | Editor shell extraction (§7.2) + websites store/APIs + **From blank** + list page + draft preview | usable end to end without AI or templates |
| **2** | **From templates** (12 templates + gallery + preview) | free path |
| **3** | **Build with AI** (brief, generate, mapper, metering) | needs credit price decision |
| **4** | Publish at `/site/[slug]`, SEO fields per page (title, description, OG image), sitemap, versioning | |
| **5** | Custom domains via the Link-in-Bio stack, template variants to 100+, unlock for white-label clients | separate plans |

Flip the Tool Library card to active at the end of **phase 1**, with AI and Templates cards showing "Coming soon" inside the dialog until their phases land, so nothing half-working is exposed.

---

## 11. Files touched (summary)

| New | Changed |
|---|---|
| `lib/websites/{types,store,plan-to-doc,ai-plan,slug}.ts`, `lib/websites/templates/*` | `lib/tool-library/catalogue.ts` (`website-builder` → active, `href`) |
| `app/api/websites/**`, `app/api/site/[slug]/route.ts` | `components/builder/editor-shell.tsx` (extracted) and `app/(console)/lead-magnets/[id]/builder/page.tsx` (use shell) |
| `app/(console)/website-builder/**`, `app/site/[slug]/page.tsx` | `proxy.ts`, `lib/white-label/tools.ts` (`CLIENT_DENIED_PAGES`), `lib/admin/access.ts`, `lib/workspace-quota.ts`, `lib/slugs/registry.ts` (reserve `site`, `website-builder`), `lib/__tests__/route-coverage.test.ts` |
| `components/websites/*` | `components/apps/tool-visuals.tsx` (icon already planned) |

---

## 12. Risks

- **Editor refactor** is the biggest risk (one 2,849-line file). Mitigate with the adapter approach, tests, and parity screenshots before merging.
- **Lead-magnet coupling**: the builder assumes a magnet (starter design, pipeline id, thank-you page). The website adapter must supply neutral values; verify every `starterDesign`/`pipelineId` use.
- **AI cost and quality**: bad output damages trust. The closed section list, placeholders, and a good builtin fallback keep a floor on quality; log provider + failure rate.
- **Unguarded writes**: until the `app_documents.version` migration is applied, autosave can overwrite (seen in the dev log). Apply it before shipping phase 1.
- **"1000+ templates" claim** (§1): do not ship the number unless it is true.
- **Public hosting**: `/site/*` is a new public surface; add it to the proxy's public list, cache headers, and rate limits.

## 13. Open questions
1. Public URL shape: `/site/<slug>` now, or should phase 4 go straight to custom domains only?
2. Credit price for one AI generation (proposed 40) and websites-per-plan limits (proposed 1 / 5 / 25).
3. Should a website's contact form feed the existing Pipeline CRM by default (recommended), and into which pipeline?
4. AI languages required at launch beyond English and Hindi?
5. Is hosting white-label clients' websites a later requirement (affects the workspace model in D1/D7)?
