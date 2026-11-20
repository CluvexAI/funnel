# Adoll — SEO, AEO & GEO Optimizer: Guided Optimization Playbook
### Implementation Plan (plan only — no code) · v1.0 · 18 Nov 2026

**Scope:** The SEO, AEO & GEO Optimizer (Tool Library → Tools → `/seo-geo`) can already **scan**, show a **visibility audit** and a **report**, and "Fix with AI" a handful of on-page items on Website Builder sites. This plan adds the missing half: an **Optimize** area that walks the reseller, step by step, from "here is your score" to "AI engines name this brand, and we can prove it".

It adds, in one guided flow:

1. **Step-by-step Optimize guide** — nine phases, about 50 steps, each with why / what good looks like / do it / how we check it.
2. **On-site content** — better structure, long-tail inclusion, answer-first passages, schema (a per-page *Page Optimizer*).
3. **Off-site authority** — digital PR, guest posting, media mentions, profiles and reviews (toolkit + tracker; the app never sends outreach).
4. **Entity & trust** — brand defined and positioned, expert authors and reviewers, an "ecosystem of trust" map.
5. **How AI engines source and show information** — a Learn hub (ChatGPT, Google AI Overviews, Perplexity, Gemini, Copilot).
6. **AI citation tracking** — measure whether the brand is cited and mentioned, before and after each change.
7. **Visibility, Conversion, Money-keyword and Technical (robots.txt, llms.txt) optimization.**

**Reads with:** `SEO, AEO and GEO Optimizer implementation plan.md` (v1.0, 17 Nov 2026 — the scan/report/fix engine this plan extends), `AI Audit full report and contact footer implementation plan.md` (DataForSEO, contact footer), `Implementation Plan Agent Configuration Center -Admin Dashboard Only.md` (overlay agents), `Website Builder - create new website (blank, AI, templates) implementation plan.md`.

**Grounded in the code (read for this plan):** `lib/seo-geo/{types,score,checks,scan,store,fixes,recipes,ai,crawlers,llmstxt,citability,draft}.ts`, `components/seo-geo/{seo-report,story-report,seo-home}.tsx`, `app/api/seo-geo/**`, `app/api/site/[slug]/seo/[file]/route.ts`, `lib/websites/seo.ts` (JSON-LD, `robotsTxt`, `sitemapXml`, `llmsTxt`), `components/builder/site-seo.ts` (`SiteProfile`, `PageSeo`), `lib/ai-audit/dataforseo.ts`, `lib/net/safe-fetch.ts`, `lib/agents/{use,defs,wiring,seed-files}.ts`, `lib/admin/access.ts`, `lib/credits/store.ts`, `lib/cron/tick.ts`, `CLAUDE.md`, `AGENTS.md`. Nothing was run; this is a reading of the repo as of commit `970b0d4`.

---

## 1. Where we are, and the gap

### 1.1 Already in the repo (do not rebuild)

| Area | What exists | Where |
|---|---|---|
| Scan | Deterministic checks tagged `seo` / `aeo` / `geo`; six GEO categories (25/20/20/15/10/10); five platform readiness scores; quick and full depth; draft scan of a Website Builder site | `lib/seo-geo/{scan,checks,score,draft}.ts` |
| Report | Story-style report, share link `/seo-report/<slug>`, Markdown/print, contact footer, change since last scan, monthly auto re-scan | `components/seo-geo/*`, `lib/seo-geo/{report,store}.ts`, `lib/cron/tick.ts` |
| Plan | Prioritised action list (critical → low, quick wins) | `buildActions` in `score.ts` |
| Fix engine | 7 recipes (`page-title`, `page-description`, `og-image`, `alt-text`, `faq-block`, `site-profile`, `answer-block`) that propose typed patches to a site's **draft**; accept one by one; ~20 **guided steps** as plain text (`GUIDED` table in `fixes.ts`) | `lib/seo-geo/{fixes,recipes}.ts`, `app/api/seo-geo/[id]/fixes/**` |
| Crawl files (Builder sites only) | `robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`, JSON-LD generated from the site document; `ai.policy` = allow-all / search-only / block-training | `lib/websites/seo.ts`, `app/api/site/[slug]/seo/[file]/route.ts` |
| AI crawlers | 15-bot list with critical/secondary scoring; robots.txt parser | `lib/seo-geo/crawlers.ts` |
| Search data | DataForSEO: ranked keywords (India, 8 rows), backlinks, referring domains, "domain strength"; day cache | `lib/ai-audit/dataforseo.ts` |
| Agents | Overlay agents `seo-geo-content-judge`, `seo-geo-fix-writer` | `lib/agents/*`, `lib/seo-geo/ai.ts` |
| Credits | `seo-geo-scan` 5, `seo-geo-scan-deep` 15, `seo-geo-fix` 10; daily quotas | `lib/credits/store.ts`, `lib/admin/access.ts` |

### 1.2 The gap (what the reseller feels today)

| # | Gap | Effect |
|---|---|---|
| G1 | The plan is a **flat list of actions**. No order, no phases, no "what do I do first this week", no memory of what was done or tried. | Resellers don't know where to start; clients see a score but no journey. |
| G2 | Guidance is **one sentence per check**. ~20 guided steps are 1–3 lines each. | "Build off-page authority" or "get a Wikidata entry" is not actionable. |
| G3 | **No keyword research.** Only the 8 best-ranked keywords from DataForSEO. | No money-keyword or long-tail plan; titles/FAQs can't be targeted. |
| G4 | **No measurement of outcomes.** The score says "ready"; nothing says "ChatGPT cited you". | Can't prove the work paid off; can't tell a client what changed. |
| G5 | **No brand/entity model.** `SiteProfile` has name, address, sameAs; no definition, positioning, proof points, authors or reviewers. | "Brand is defined and clearly positioned" can't be checked or fed to schema, llms.txt, bios. |
| G6 | **Off-page is a single guided line** (`same-as`, `wikidata`). No PR, guest-post, mention or link tracking. | Biggest off-site lever has no tooling. |
| G7 | **Technical files only work for Builder sites**, and `ai.policy` has three presets, no per-bot control. Other URLs get a score but no robots.txt / llms.txt to install. | Half of the reseller's clients (WordPress, Shopify, Wix …) get advice, not files. |
| G8 | **No conversion lens.** | Visibility without enquiries is hard to sell. |
| G9 | **No explanation of how AI engines pick sources.** | Resellers can't explain *why* the steps matter. |

---

## 2. Your request → where it lands

| You asked for | Section |
|---|---|
| Step-by-step guidance, an **Optimize** option | §4 The Guide |
| On-site content: improved structuring, better long-tail inclusion, schema | §5 Page Optimizer; §11 long-tail; §6.4 schema |
| Off-site: digital PR, guest posting, media mentions, off-page authority | §8 |
| Signals LLMs use; brand defined, authoritative, positioned as a trusted entity; expert authors and reviewers | §6 Entity & Trust |
| Content that satisfies user needs and is easy to parse, trust and cite | §5.4 Citable-content standard |
| Guidance on AI citations; optimizations grounded in measurable outcomes | §9 Citation tracker |
| How ChatGPT, AI Overviews, Perplexity source and display information; ecosystem of trust | §7 Learn hub + §6.5 Trust map |
| Visibility Optimization | §4.6 (readiness + results panel) across phases 3–7 and 9 |
| Conversion Optimization | §10 |
| Money Keywords suggestion | §11 |
| Technical: robots.txt, llms.txt creation and guidance | §12 |
| Implementation plan | §14–§18 |

*"Optimize on, and off-site content"* is read as **on-site and off-site**. Tell me if you meant something else.

---

## 3. Decisions (confirm any you want changed)

| # | Decision | Default | Why |
|---|---|---|---|
| D1 | **One Guide, many workbenches.** The Guide is the spine (phases → steps). Heavy tasks open a workbench (Brand brief, Keywords, Page Optimizer, Technical files, PR kit, Citations). | Yes | Resellers follow a path; power users can jump straight to a tool. |
| D2 | **The Playbook belongs to a site (host), not to a scan.** Re-scans create new scans; the Playbook (steps done, brief, keywords, prompts, off-page log) persists and reads the latest scan for verification. | Keyed by host (+ `siteId`) | Otherwise progress resets every scan. |
| D3 | **Verified vs self-reported.** A step is *Verified* when its linked checks pass on a scan; *Self-reported* when the owner marks it done (with an evidence URL where possible). The UI never mixes them. | Yes | Honesty; same philosophy as `unknown` checks never counting. |
| D4 | **The GEO / SEO / AEO scores and their weights do not change.** Conversion and page-level scores are separate. | Yes | `lib/seo-geo/__tests__/parity.test.ts` pins the composite to the skill's reference. |
| D5 | **The app never sends outreach.** PR, pitch and guest-post messages are drafted for the reseller to send. No contact scraping, no bulk mail. | Yes | Matches the platform rule on spam and the existing "show text before it goes out" rules. |
| D6 | **The AI never invents facts** (existing D6 of the first plan). New: when a fact is missing the tool asks for it (a short "facts we need" form) instead of writing around it with a vague claim. | Yes | Hallucinated stats and fake quotes lose clients. |
| D7 | **Outcomes are sampled and honest.** Citation results are "cited in 2 of 3 runs on 14 prompts", never "you rank #1". Correlation with steps is shown, causation is not claimed. | Yes | AI answers vary run to run. |
| D8 | **Citation data comes through APIs only** (DataForSEO first), never by scraping chat UIs. | Yes | Terms of service, stability. |
| D9 | **Markets:** India and Europe from day one. Each Playbook has a market (country, language, location code); directories, review sites and examples are market-aware. | Yes | You operate in both. |
| D10 | **Guidance text is data, dated and reviewable** (`lib/seo-geo/guidance/*`, each entry with `reviewedAt` and source links). Engine behaviour changes; stale text must be visible as stale. | Yes | See risk R3. |
| D11 | **Reseller-only in v1** (same as the first plan, D7). A client-facing "Action plan" export (Markdown/print) is included; a client login view is not. | Yes | Keeps scope. |
| D12 | **Metering:** new tools go through `metered(...)`; prices in §13.2 are proposals to confirm after the vendor price check in Phase 0. | Yes | Outbound API cost. |

---

## 4. The Guide (the "Optimize" option)

### 4.1 Concept
A new **Optimize** button on every report (next to Share) and a new tab bar on `/seo-geo/[id]`: **Report · Optimize · Keywords · Citations**. Optimize opens the Guide: a nine-phase journey with a persistent progress state.

Each **step** has the same anatomy:

| Part | Content |
|---|---|
| Title + time/effort | "Define your brand in one sentence · 15 min · reseller + owner" |
| **Why AI engines care** | 1–2 plain lines (from `guidance/signals.ts`) |
| **What good looks like** | A short checklist or example for the market |
| **Do it** | One of: **Tool** (opens a workbench), **Fix with AI** (Builder sites; existing propose/accept/apply flow), **Copy-ready output** (any site: title, JSON-LD, robots.txt …), or **Instructions** (numbered, with links) |
| **How we check** | *Auto-verified* (linked check ids pass on the next scan), *Link-verified* (a URL the owner pasted is fetched and must contain the business or link), or *Self-reported* |
| **Moves which number** | The score or metric that should change (e.g. "Structured data", "Citation rate") |

### 4.2 Phase and step catalogue
"Mode": **Auto** = Fix with AI on Builder sites · **Assist** = tool generates copy-ready output · **Guide** = instructions only. "Verified by" uses existing check ids (`lib/seo-geo/checks.ts`) or new ones (marked ★).

| Phase | Steps | Mode | Verified by |
|---|---|---|---|
| **1. Set up & baseline** | 1.1 Choose market + up to 3 competitors · 1.2 Run the scan (done) · 1.3 **Take the baseline AI citation run** (before any change) · 1.4 Pick the 3 pages that matter (home, top service/product, top local/landing page) | Assist | scan exists; citation run exists ★ |
| **2. Define the brand (entity)** | 2.1 **Brand brief** (one-line definition, category, audience, location, differentiators, proof points, "not to be confused with") · 2.2 Business profile + official profiles (`sameAs`) · 2.3 **Experts & reviewers** (named people, credentials, photo, profile links) · 2.4 Consistent name/description everywhere (bios kit) | Assist / Auto | `schema-org`, `same-as`, `author`, brief complete ★, authors ★ |
| **3. Make the site readable by AI** | 3.1 AI-crawler policy (robots.txt) · 3.2 **Bot access test** (is a firewall blocking AI bots?) · 3.3 Content in the page (SSR), sitemap, canonical, no stray `noindex` · 3.4 **llms.txt** · 3.5 HTTPS, mobile, speed | Assist / Auto / Guide | `ai-crawlers`, `ssr`, `https`, `mobile`, `speed`, `llms` ★, `bot-access` ★ |
| **4. Choose the right searches** | 4.1 **Money-keyword plan** · 4.2 Map keywords to pages (one page per intent) · 4.3 Long-tail question list (what customers actually ask AI) · 4.4 Turn the top keywords into **tracked AI prompts** | Assist | keyword plan exists ★, prompts exist ★ |
| **5. Shape the content** | 5.1 Titles + descriptions · 5.2 Answer-first intro on each key page · 5.3 Question headings + clean structure (lists, tables, key takeaways) · 5.4 FAQ blocks for long-tail questions (only from known facts) · 5.5 Original facts and numbers · 5.6 Internal links · 5.7 New pages for keyword gaps | Auto / Assist | `titles`, `descriptions`, `question-headings`, `answer-length`, `citability`, `numbers`, `internal-links`, `alt`, page score ★ |
| **6. Mark it up & prove trust** | 6.1 Organization / LocalBusiness · 6.2 Person (author) and `reviewedBy` · 6.3 Page-type schema (Service, Product, Article, FAQ, Breadcrumb) · 6.4 Validate · 6.5 About, contact, privacy, terms · 6.6 Real reviews + testimonials · 6.7 Sources linked · 6.8 "Updated" dates | Auto / Assist / Guide | `schema-any`, `schema-faq`, `about`, `contact`, `policies`, `reviews`, `sources`, `dates`, `people-schema` ★ |
| **7. Earn off-site authority** | 7.1 Profiles + directories (market list) · 7.2 Review platforms · 7.3 **Digital PR** (angle → release → pitch → log) · 7.4 **Guest posts** · 7.5 **Media mentions** (log, convert unlinked mentions) · 7.6 Community presence (Reddit, Quora, YouTube) · 7.7 Entity listings (Wikidata/Wikipedia only when notable) | Assist / Guide | `wikidata`, referring domains up ★, mentions logged ★ |
| **8. Convert the visit** | 8.1 Clear primary action · 8.2 Click-to-call / WhatsApp · 8.3 Short form + thank-you page · 8.4 Proof next to the action · 8.5 Tracking in place | Auto / Guide | conversion checks ★ |
| **9. Measure & repeat** | 9.1 Monthly citation run · 9.2 Re-scan · 9.3 Review the **sources map** (who gets cited instead of you) · 9.4 Refresh the 3 key pages · 9.5 Client roadmap export | Assist | runs exist ★ |

Phase 3, 5 and 6 largely re-use today's checks and fix recipes; phases 1, 2, 4, 7, 8, 9 are new tooling.

### 4.3 Step status and "next best step"
- **State** per step: `todo | doing | done | skipped`, plus `source: "verified" | "link" | "self"`.
- **Derivation:** if a step lists check ids, the latest ready scan decides (all pass → done/verified; any fail → todo, or doing when the reseller started it; `unknown` → no verdict, step stays as the owner set it).
- **Next best step:** among open steps whose prerequisites are done, pick the highest `priority`. Prerequisites are explicit (brief → llms.txt text and bios; keyword plan → page optimizer targets; robots policy → meaningful citation runs; baseline → all "before/after" claims). Priority = linked check `impact × (6 − effort)` for failing checks; for manual steps, phase order. A quick-win flag follows the existing rule (effort ≤ 2, impact ≥ 3).
- A step the reseller marks **Skipped** needs a one-line reason (kept; shown in the client roadmap).

### 4.4 Data model — `lib/seo-geo/playbook/store.ts`
New `ambientDoc("seo-geo-playbooks", "SEO_GEO_PLAYBOOK_PATH", "seo-geo-playbooks.json")` (same pattern as `lib/seo-geo/store.ts`), one Playbook per host, capped (suggest 30).

```
Playbook {
  key: string                // host (lowercase) — one per site
  host, siteId?: string, createdAt, updatedAt
  market: { country: "IN" | "DE" | "FR" | …; language: string; locationCode: number }   // 2356 = India
  competitors: string[]      // ≤ 3 domains, validated with normalizePublicUrl
  brief?: BrandBrief         // §6.1
  people: Person[]           // §6.2
  steps: Record<StepId, { status; source; doneAt?; evidence: { url; note; checkedAt?; ok? }[]; note: string; skippedWhy?: string }>
  keywords?: KeywordPlan     // §11   (large; may live in its own doc, see 4.5)
  prompts?: PromptSet        // §9
  offpage: OffpageItem[]     // §8
  baseline?: { scanId; citationRunId?; at }
}
```

### 4.5 Storage size
Keyword plans and citation runs are the big ones. Separate capped docs: `seo-geo-keywords` (latest 3 plans per host, 300 rows each) and `seo-geo-citations` (latest 12 runs per host; answers trimmed to 600 characters; URLs kept, raw payloads dropped). The Playbook doc stays small and fast.

### 4.6 UI — `components/seo-geo/guide/*`
**Guide home (`/seo-geo/[id]/optimize`)**
- **Visibility panel** (the "Visibility Optimization" view): *Readiness* = AI Visibility score and the five platform bars from the scan; *Results* = citation rate, mention rate and share of voice from the tracker (or "Not measured yet — take the baseline"). Two numbers, one story: *readiness is what we control; results are what the engines do.*
- **Next best step** card with a big button.
- Nine **phase** rows with progress (verified / self-reported counts), expandable to steps.
- **Since baseline** panel: score deltas, citation deltas, steps completed.
- Footer: **Export roadmap** (Markdown / print): owner, effort, status, skipped reasons; carries the reseller's contact footer (`AuditContact`), like the report.

**Step drawer:** the anatomy in 4.1; evidence field (paste a URL → "Check it" fetches via `safeFetchText` and confirms 200 + contains the business name or the site's domain); notes; history.

**Hydration:** the Guide reads only server data. Any localStorage (last opened phase) is behind a mounted flag (`CLAUDE.md`).

**Theming:** existing CSS variables only (`--accent`, `--bg-panel`, …); reuse `pa-*`/`ps-*` classes from `story-report.css` for cards and chips.

### 4.7 Routes
- Pages: `app/(console)/seo-geo/[id]/optimize/[[...tool]]/page.tsx` — `tool` ∈ `brand`, `people`, `keywords`, `pages`, `technical`, `offpage`, `citations`, `conversion`, `learn`.
- API (all `ownerRoute`): `GET/PATCH /api/seo-geo/playbook?host=` · `POST /api/seo-geo/playbook/step` · `POST /api/seo-geo/playbook/evidence/check` · `GET /api/seo-geo/playbook/roadmap`.
- Old scan ids resolve to the host's Playbook; viewing an old scan shows a "newer scan available" banner and is read-only for verification.

---

## 5. On-site content — the Page Optimizer

### 5.1 What it is
`/seo-geo/[id]/optimize/pages`: choose a page (from `scan.pages`), a **target keyword** (from the plan or typed) and its **intent**. The tool scores that page against the keyword and produces fixes. Page scores are **separate from GEO/SEO/AEO** (D4).

### 5.2 Deterministic page checks (pure functions, `lib/seo-geo/page-optimizer.ts`)
| Group | Checks |
|---|---|
| Keyword & entity placement | In title, H1, first 100 words, at least one H2, URL slug, meta description; business name and place named near the top |
| Answer-first | First paragraph under the H1 answers the query directly (reuse `citability.ts` block scorer); a definition sentence ("X is …") |
| Structure | One H1; no skipped levels; question-style H2s; lists/tables where the intent is comparison or steps; a "Key takeaways" block; passage length in the 80–220-word range (skill target 134–167) |
| Long-tail coverage | For each long-tail phrase assigned to the page: present as heading, in FAQ, in body, or **missing** (token-overlap match, stemmed; no AI) |
| FAQ & schema | Questions present; FAQPage markup matches visible Q&A; expected types for the page type vs found |
| Trust | Byline/author, reviewer, "Updated" date, sources linked, contact route |
| Links | Inbound/outbound internal links; orphan flag |
| Consistency | Name/NAP matches the Brand brief |

Output: a checklist with pass/warn/fail and a page score, plus **"Fix with AI"** where possible.

### 5.3 New fix recipes (added to `lib/seo-geo/fixes.ts` and `recipes.ts`)
| Recipe | What it proposes | Needs |
|---|---|---|
| `intro-answer` | A 40–60-word direct answer under the H1, from the page's own facts | Page text |
| `heading-questions` | H2s rewritten as the questions the section already answers | Page text |
| `key-takeaways` | A short bullet block summarising the page | Page text |
| `longtail-faq` | FAQ entries for assigned long-tail questions | **Facts form** if the answer isn't on the site |
| `entity-intro` | Homepage/About first paragraph from the Brand brief | Brief |
| `author-byline` | Byline + "Reviewed by" + "Updated" on a page | People (§6.2) |
| `new-page` | A page **draft** (outline + sections) for a keyword gap, with SEO fields; created in Website Builder as a draft, never published | Keyword plan + facts form |

All recipes keep the existing contract: typed patches to the **draft**, `saveDoc(baseRev)`, accept one by one, idempotent apply, never publish (first plan D5). Text passes `cleanAiText` + `onlyKnown` (D6).

**Facts form (new, small):** when a recipe lacks a fact (prices, process steps, timelines, service area), the proposal says "I need 3 facts" with labelled inputs. The owner's answers are stored in the Brief's *proof points* and reused. This is the main honesty mechanism for FAQ and new-page content.

### 5.4 The citable-content standard (what "easy to parse, trust and cite" means here)
One checklist, stored as `guidance/content-standard.ts`, used by the checks, the writer prompts and the UI:
1. **Answer first** — the direct answer is in the first sentence; context follows.
2. **Self-contained passages** — each section makes sense if quoted alone (names the subject, no "as mentioned above"); 80–220 words, ideal 134–167.
3. **One idea per heading**; headings written as the question a person would ask.
4. **Named entities** — the business, place, product, person; consistent wording with the Brand brief.
5. **Specifics** — real numbers, prices, timelines, dates, with the source or the owner as the source.
6. **Structure machines can read** — lists for steps, tables for comparisons, definition sentences, FAQ markup that mirrors visible text.
7. **Visible authorship and freshness** — named author/reviewer, updated date.
8. **Evidence** — links to authoritative sources for facts that aren't the owner's own.
9. **No filler** — no keyword stuffing, no claims we can't evidence, no fake reviews or quotes.

### 5.5 For sites that are not Website Builder sites (any URL)
The same Page Optimizer runs on the fetched HTML. Because we can't edit the site, **Fix with AI** becomes a **Fix kit**: copy-ready title, description, H1, intro paragraph, FAQ block (HTML + JSON-LD), and a plain-text "what to change and where", exportable as Markdown. Same facts-form rule.

---

## 6. Entity & trust — "the brand is defined, authoritative, positioned"

AI engines recommend what they can **identify, describe consistently, and corroborate**. This part makes each of those a concrete, checkable object.

### 6.1 Brand brief — `lib/seo-geo/playbook/brief.ts`, workbench `/optimize/brand`
One record per site; the single source of truth reused everywhere.

| Field | Notes |
|---|---|
| Legal name, display name, aliases | Aliases feed mention detection in the citation tracker |
| **One-line definition** | "`<Name>` is a `<category>` that `<does what>` for `<whom>` in `<where>`." Built from a template, owner edits |
| Category / entity type | Maps to schema type and business type |
| Audience, market, service area | |
| Positioning (≤ 2 sentences) + 3 differentiators | Each differentiator needs evidence (a proof point) |
| **Proof points** | Numbers, awards, certifications, clients, years — each with an evidence URL or "owner states" |
| "Not to be confused with" | Disambiguation for same-name businesses |
| Boilerplate 50 / 100 words | For PR, directories, About |

**Draft from my site** (assist): the `seo-geo-brand-brief` agent reads the homepage and About text and fills what is *stated*; every field is marked **from site** or **you entered**, and anything not found stays empty with a question. The owner confirms before it is saved (D6).

**Where the brief is used (one place feeds all):**
1. `Organization` / `LocalBusiness` JSON-LD: `description`, `knowsAbout`, `areaServed`, `sameAs` (`lib/websites/seo.ts`).
2. llms.txt summary line (§12.3).
3. Homepage / About first paragraph (`entity-intro` recipe).
4. **Profile bios kit:** ready-to-paste bios for Google Business Profile, LinkedIn, Facebook, Instagram, YouTube, X and directories, each cut to that platform's limit (limits checked at build time).
5. PR boilerplate and guest-post author bios (§8).
6. Citation tracker: brand aliases and the **"is AI describing us correctly?"** check (§9.6).

### 6.2 Experts, authors and reviewers — `Person` records, workbench `/optimize/people`
| Field | Notes |
|---|---|
| Name, role, short bio (≤ 80 words), **photo (uploaded; real person)** | No generated faces |
| Credentials and years of experience | Text; shown only if the owner states them |
| Profile links | LinkedIn, professional bodies, publications → `sameAs` on the `Person` |
| `knowsAbout` topics | |
| Roles | Author, Reviewer, Owner/Founder |

**YMYL guard:** if the business type or keywords suggest health, finance, legal or safety topics, the tool shows a callout: *these topics are judged on credentials; add a qualified reviewer and never state credentials that can't be evidenced.* The step can't be marked done without at least one reviewer entry.

**Website Builder integration (additive, same pattern as `PageSeo`):**
- `SiteProfile.people[]`; `PageSeo.authorId`, `reviewerId`, `updatedAt` (normalised in `site-seo.ts`; older documents unaffected).
- Public site renders a **byline**, an **author box** and a visible **"Updated <date>"**; JSON-LD adds `Person` nodes, `author`, `reviewedBy` and `dateModified` (`lib/websites/seo.ts`).
- Editor: a "Team & experts" drawer beside "Business & AI".
- *Spike first:* confirm the renderer can add a byline without a new element type; otherwise add one small element.

### 6.3 Entity corroboration checks (extends `brand.ts`/`checks.ts`)
New checks (★ in §4.2): brief complete; `Person` + `sameAs` present; name/description consistent between the site, the brief and the profiles the owner lists; Wikidata found (existing). Each is `unknown` when it can't be read — never guessed.

### 6.4 Schema by page type (Phase 6)
Existing: Organization/LocalBusiness, WebSite, BreadcrumbList, FAQPage. Add: `Person`, `Service`, `Product` + `Offer` (only with owner-supplied price), `Article` (author, dates), `AboutPage`/`ContactPage`, `reviewedBy`. For non-Builder sites the tool emits **copy-ready JSON-LD** per page with placement instructions and runs it through the existing detector. Note shown to the reseller: FAQ and HowTo *rich results* are limited in Google Search; the markup is still a clean machine-readable summary, so use it to mirror visible text, not to chase rich results.

### 6.5 The ecosystem of trust (map) — `/optimize/learn#trust`, also Phase 7
A single diagram + checklist of the places engines cross-check a brand. Each node shows **status**, **why engines use it**, **how to earn it**, **time to value**, **risk**.

| Ring | Nodes (market-aware presets) | Status from |
|---|---|---|
| Owned | Site, schema, llms.txt, author pages | Scan |
| Profiles | Google Business Profile, LinkedIn, YouTube, Facebook/Instagram, X | `sameAs` found on site; link-verified URLs |
| Reviews | Google, Trustpilot; **IN:** Justdial, Sulekha, IndiaMART; **EU:** Trustpilot, Yelp, local directories; **SaaS:** G2, Capterra | Self-reported + link check |
| Knowledge | Wikidata, Wikipedia (only if notable), Crunchbase, chambers of commerce, trade bodies | Wikidata lookup (existing); self-reported |
| Media | Press, industry blogs, podcasts, awards | Off-page log (§8) |
| Community | Reddit, Quora, forums, YouTube | Self-reported; "who gets cited" from the tracker (§9) |

Preset lists are admin-editable data (D10), not code. Honest copy on the Wikipedia/Wikidata node: *needs independent sources; don't create your own entry.*

---

## 7. Learn hub — how AI search engines source and show information

`/optimize/learn` — a short, plain-language page per engine, plus a "what they have in common" page. Content lives in `lib/seo-geo/guidance/engines.ts` (D10).

**Per engine (ChatGPT search, Google AI Overviews/AI Mode, Perplexity, Gemini, Microsoft Copilot, Claude):**
1. **How it finds sources** — its crawlers and user-agents, which index it leans on, live fetch vs stored index.
2. **How it shows them** — inline numbered links, source cards, a links panel, no links; what a "citation" looks like to a user.
3. **What tends to get cited** — formats and source types, learned from public research *and* from the reseller's own tracker data once available ("in your market ChatGPT cited directories and listicles most").
4. **What you control / don't** — e.g. crawler access and structure vs. model training.
5. **What to do** — links to the Guide steps.
6. **Sources + `reviewedAt`** — vendor documentation links; entries older than 90 days show a "needs review" chip to admins.

**Common signals page (the signals LLMs use to recommend a source):** crawl access · clear entity and category · answer-first, self-contained passages · structured data · named authors and reviewers · consistent facts across the web · independent mentions and reviews · freshness · topical depth across a cluster of pages · speed and reachability.

**Build-time task (Phase 0):** read each vendor's current publisher documentation (OpenAI crawlers, Perplexity bots, Google's AI-features guidance for site owners, Anthropic crawler docs, Bing Webmaster guidance) and write the entries from those, not from memory. Where behaviour isn't documented, say so ("not published by the vendor").

---

## 8. Off-site authority — digital PR, guest posting, media mentions

**Position:** AI engines weigh what *others* say about a brand. The app can't create that for the owner; it can **find the opportunities, draft the material, track every item to a verified result, and keep the owner compliant.** (D5: nothing is sent by the app.)

### 8.1 Authority baseline and opportunity finder — `/optimize/offpage`
| Source | What we show | Notes |
|---|---|---|
| DataForSEO backlinks (existing `fetchSeo`) | Backlinks, referring domains, domain strength, spam score, for the site **and up to 3 competitors**; month-on-month change from the day cache | Verify the Backlinks API is enabled on the account (R7) |
| **Link gap** | Domains that link to competitors but not to the site (backlinks "domain intersection") | Phase 0 confirms endpoint and cost |
| **AI source map** (from §9) | Pages and domains the engines cite for the tracked prompts that are **not** the site — grouped by type (directory, listicle, news, review site, forum, competitor, government) with the recommended tactic for each type | The strongest off-page signal we have: it is where the engines already look |
| Market directory list | Curated, editable list per market and category (admin data) | India and EU presets |

Each opportunity gets: *why it matters · how to approach · effort · suggested asset*, and a button **Add to my plan** (creates an `OffpageItem`).

### 8.2 Digital PR kit
1. **Angle finder** — from the Brand brief and the owner's **real** data; prompts the owner for up to three proprietary numbers ("what do you know that nobody else publishes?"). Output: 5 angles with a one-line hook, who cares, what proof is needed. No invented statistics.
2. **Press-release / announcement drafter** — inverted pyramid, boilerplate from the brief, **quotes only from text the owner types or approves**; missing facts appear as `[NEEDS: …]` placeholders so it can't be sent half-finished.
3. **Pitch templates** — per outlet type (trade, local news, podcast, newsletter); short, specific, one ask.
4. **Journalist-request platforms** — a checklist of the services that route reporter queries to experts (availability varies by country; verify in Phase 0) and a **response drafter** that answers from the owner's own expertise and bio.
5. **Expert commentary bank** — reusable, owner-approved quotes tied to the named experts (§6.2).

### 8.3 Guest posting kit
- **Fit checklist:** topical match, real audience, editorial standards, author byline with bio, no pay-to-play networks, at most one or two contextual links.
- **Pitch + outline drafter** from the author's expertise and the keyword plan; **author bio** from §6.2.
- **Rules shown on screen:** paid or exchanged links must be marked (`rel="sponsored"`), no private blog networks, no mass-produced posts; these are also the platform's spam rules.
- **After publication:** paste the URL → the tool verifies the page exists, the author/bio is present, the link points to the site, and the `rel` attributes.

### 8.4 Media-mention log and monitor
- **Log** (`OffpageItem`): type (PR, guest post, mention, review, directory, podcast), outlet, URL, date, **link status** (linked / unlinked / nofollow / sponsored — verified by fetch), outlet strength (domain strength, DataForSEO), status.
- **Pipeline** (cards, drag across): *Idea → Drafted → Pitched (sent by you) → Published → Link verified*.
- **Unlinked mentions:** where a mention exists without a link, a **"ask for a link"** template; where DataForSEO content search is enabled, suggested unlinked mentions to review.
- **Monthly report line:** new referring domains, new mentions, link verification rate.

### 8.5 Compliance notes (shown in the tool)
Link-scheme policy of search engines; disclose sponsored content; in the EU, cold email to individuals needs a lawful basis — prefer editors' public contact routes and platform queries; never scrape personal contact data (matches platform rules on spam and profiling).

### 8.6 Data model (`OffpageItem`)
`{ id, kind, outlet, url, status, owner, dueAt?, linkStatus?, rel?, strength?, draftId?, notes, history[] }` — drafts are stored as text in the item, not as files.

---

## 9. AI citation tracker — measurable outcomes

**Why:** the scan says "ready". This says "cited". It is the evidence behind the Guide and the thing a client will pay to see move.

### 9.1 What we measure
| Metric | Definition |
|---|---|
| **Citation rate** | Share of prompt-runs where an answer links to the site's domain (or a subdomain) |
| **Mention rate** | Share of prompt-runs where the brand name or an alias appears in the answer text, linked or not |
| **Share of voice** | Site citations ÷ citations to the site plus up to 3 tracked competitors, per engine and overall |
| **Prompt coverage** | Prompts where the site is absent / mentioned / cited |
| **Source map** | Domains and pages cited most for the prompts (not the site), grouped by type |
| **Accuracy flags** | Answers that describe the brand with facts that conflict with the Brand brief |

### 9.2 Prompt set — `lib/seo-geo/citations/prompts.ts`
10–30 prompts, generated from the Brand brief, keyword plan and business type, **editable**, each tagged by intent and target page:
- **Discovery:** "best `<category>` in `<city>`", "top `<category>` for `<audience>`"
- **Decision:** "how much does `<service>` cost in `<city>`", "how to choose `<service>`"
- **Comparison:** "`<brand>` vs `<competitor>`", "alternatives to `<competitor>`"
- **Brand:** "what is `<brand>`", "is `<brand>` good / legit", "`<brand>` reviews"
- **Local:** "`<service>` near `<area>`"

### 9.3 Engines and providers (adapter pattern) — `lib/seo-geo/citations/providers/*`
One interface: `run(prompt, market) → { engine, answerText, citations[{url,title?}], model, costUsd }`.

| Provider | Engines | Role |
|---|---|---|
| **DataForSEO LLM Responses** (default) | ChatGPT, Gemini, Claude, Perplexity — one request format, structured answers with sources | Runs the tracked prompts. Same vendor and credentials as the current `dataforseo.ts` |
| **DataForSEO LLM Mentions** | ChatGPT and Google AI Overview database; top domains, top pages, mentions by keyword/domain | **Cheap background view**: how often the domain/brand already appears in the vendor's prompt database, and which domains dominate the topic. Does not need a run |
| Google AI Overviews via SERP | AI Overview block in Google results | Verify in Phase 0 whether it is covered by LLM Responses/Mentions or needs the SERP API |
| Direct vendor APIs (Perplexity Sonar, OpenAI Responses + web search, Gemini grounding) | Same engines | **Later / optional.** Each returns citations in a different shape (annotations, grounding metadata, a citations array), so a normaliser is required |

*Vendor-reported pricing is public and per-task (for example, LLM Mentions is listed at $0.10 per task plus $0.001 per returned row). Phase 0 confirms every price and the exact endpoint and parameter names before any number is shown to a user.*

### 9.4 Normalising results (pure, fixture-tested)
- Canonicalise URLs (strip tracking parameters, lower-case host, drop fragments).
- **Resolve redirect wrappers** (some vendors return redirect URLs instead of the source URL) with `safeFetchText` limited to a HEAD/first-hop follow; cache results.
- Registrable-domain matching (public-suffix aware, e.g. `.co.in`, `.co.uk`) so `blog.shop.in` counts for `shop.in`.
- Brand detection: word-boundary, case-insensitive match on name + aliases; guard against common-word brand names with the brief's "not to be confused with" terms.
- Store: prompt, engine, run time, answer text (trimmed), cited URLs, flags. **No raw vendor payloads.**

### 9.5 Sampling and honesty
- Each prompt × engine is run **N times** (default 2, up to 5) because answers vary; metrics are rates with the sample size on screen ("cited in 3 of 6 runs").
- Runs use a stated location and language (the Playbook market).
- A run summary always says **sampled**, shows the date, and never claims a ranking.
- "Possible inaccuracy" flags are produced by the `seo-geo-citation-judge` agent comparing the answer to the Brief; they are labelled *verify* and never auto-acted on.

### 9.6 Outputs — `/optimize/citations`
1. **Baseline** (Phase 1.3) and each later run.
2. **Per-engine bars**, citation vs mention vs absent; a **trend line** with **markers for completed Guide steps** (so "after we fixed robots.txt + FAQ, citation rate went from 1/12 to 4/12"; labelled correlation).
3. **Prompt table**: where you're absent, who is cited instead, one click to **Create a page brief** or **Add to off-page plan**.
4. **Source map** (feeds §8.1).
5. **Accuracy flags** with a suggested fix (usually a clarifying paragraph, an FAQ, or a profile correction).
6. **Client summary** (Markdown/print and a section in the shared report): "AI visibility — before / after".

### 9.7 Cost control
- Show an **estimate in credits before every run** (prompts × engines × runs).
- Daily and monthly caps per workspace (quotas in `lib/admin/access.ts`); cached for 24 h per identical prompt/engine/market.
- Monthly **auto-run** is opt-in and uses a smaller prompt subset; added as one isolated, idempotent step in `lib/cron/tick.ts` next to `runMonthlyRescans`.

### 9.8 Privacy
Prompts contain only business and market terms — never personal data. Vendor processing is disclosed in the tool and in Settings; retention 12 months; deleting a scan/playbook deletes its runs.

### 9.9 Later (not v1)
Referral traffic from AI engines (referrer + UTM) from Search Console/GA4 or Website Builder analytics, to close the loop from citation → visit → enquiry.

---

## 10. Conversion optimization

**Idea:** AI-referred visitors arrive informed and ready for a next step; a page that earns a citation but offers no clear action wastes it.

### 10.1 Checks — `lib/seo-geo/conversion.ts` (separate from the six GEO categories, D4)
Computed from the same fetched HTML and PageSpeed data as the scan; stored as `scan.conversion = { score, checks[] }`, never merged into `scan.checks`, so `parity.test.ts` is unaffected.

| Check | Rule (deterministic, labelled "approximate" where it relies on DOM order) |
|---|---|
| Clear primary action | A button/link with an action verb in the first screen of content (DOM-order proxy) on home and key pages |
| One main action per page | Not more than one distinct primary target |
| Click-to-call / WhatsApp | `tel:` or `wa.me` link present (important for local and mobile) |
| Short form | Field count ≤ 5; labels present; submit text isn't "Submit" |
| Thank-you / confirmation | A confirmation page or message exists |
| Contact visible | Phone/email/address in header or footer |
| Proof next to action | Reviews, ratings, client logos, guarantee or "years in business" near the action |
| Process and price clarity | "How it works" or pricing/"from" present |
| Speed and mobile | Reuses PageSpeed and viewport checks |
| Tracking present | GA4/GTM/Meta/other tag detected → "measurable" |
| **Answer → action** | Pages with answer passages have a next-step block after the answer/FAQ (the AEO ↔ conversion link) |

### 10.2 Fixes
- **Auto (Builder sites):** `cta-block` (a next-step section below the answer/FAQ, using the owner's phone/WhatsApp/email from the profile), `click-to-call` button, sticky contact bar. *Spike:* confirm available elements and how `createSection`/`createElementNode` can express these.
- **Guide:** short-form advice, thank-you page, proof gathering (links to Reviews step), tracking setup.
- **Copy-ready:** CTA wording options per intent (book, call, quote, demo) written from the Brief — no invented offers or discounts.

### 10.3 Output
Phase 8 in the Guide; a **Conversion readiness** score on the Guide home (not in GEO); a section in the roadmap export.

---

## 11. Money keywords and long-tail suggestions

### 11.1 Inputs — workbench `/optimize/keywords`
Seed terms (the owner types 3–10, or "suggest from my site": services/products from the Brief and page headings), **market** (country + language from the Playbook), up to 3 **competitor domains**, and the site's own current rankings.

### 11.2 Data sources (DataForSEO Labs and related; Phase 0 fixes the exact endpoints and costs)
| Need | Source |
|---|---|
| Long-tail expansions and questions from a seed | Keyword suggestions / related keywords |
| What competitors rank for | Keywords for site (competitor domain) |
| Volume, CPC, competition | Keyword data |
| Difficulty | Bulk keyword difficulty |
| Intent (informational / commercial / transactional / navigational) | Search intent |
| Where the site already ranks 4–20 ("striking distance") | Ranked keywords — raise the current limit of 8 to ~100 for the plan |
| **AI prompt volume** (how people phrase queries to AI tools) | AI Optimization → AI Keyword Data (verify availability by market) |

Market default: India (`2356`, already the module default `DATAFORSEO_LOCATION_CODE`); European markets use their own location and language codes. Results are **cached 7 days** per seed+market and metered (`seo-geo-keywords`).

### 11.3 Money score (pure function, `lib/seo-geo/keywords/score.ts`)
`money = intentWeight × volumeNorm × valueNorm × ease × fit`

| Term | Definition |
|---|---|
| `intentWeight` | transactional 1.0 · local (place modifier) 0.9 · commercial 0.8 · informational 0.3 · navigational 0 (brand terms are tracked, not targeted) |
| `volumeNorm` | log-scaled volume within the result set, 0–1 |
| `valueNorm` | CPC within the set (advertisers' willingness to pay as a proxy for value), 0–1 |
| `ease` | `1 − difficulty/100`; for a weak domain (domain strength < 20) difficulty above 40 is penalised further |
| `fit` | Overlap with the services in the Brief and the market; 0 when off-topic |

**Buckets:** *Money* (top 15 by score) · *Long-tail questions* (4+ words or question openers, low volume, low difficulty) · *Support topics* (informational terms that feed a money page) · *Brand* · *Comparison/alternatives*. Each row shows keyword, intent, volume, CPC, difficulty, current rank, **mapped page**, **action** (optimise existing / create page / add FAQ), priority.

### 11.4 Keyword → page map
Cluster by token overlap and intent (AI only names clusters). One page per intent. **Cannibalisation check:** two pages competing for the same cluster are flagged. Each cluster links straight to the Page Optimizer (§5) or to a `new-page` draft.

### 11.5 Long-tail and "AI prompts"
Questions and long-tail phrases are the closest thing we have to what people ask an AI. Step 4.4 converts the top rows into **tracked prompts** (§9.2) so the keyword plan and the citation tracker share one list.

### 11.6 No-key fallback
If DataForSEO isn't configured the tool still produces **ideas** by combining services with modifiers (best, near me, price/cost, vs, alternatives, for `<audience>`, how to, in `<city>`) — clearly labelled **"ideas — volume not measured"**, with no scores. We never show an invented volume.

### 11.7 Exports
CSV and Markdown (keyword, cluster, intent, page, action); "Send plan to roadmap".

---

## 12. Technical — robots.txt, llms.txt and crawl access

Workbench `/optimize/technical` with four tabs. Works for **any URL**; for Builder sites the result can be applied directly.

### 12.1 robots.txt builder and guide
- **Bot catalogue** from `lib/seo-geo/crawlers.ts`, extended with **purpose type**: *search/answer*, *user-triggered fetch*, *training-only*, *other* (for example OAI-SearchBot / ChatGPT-User / GPTBot, PerplexityBot / Perplexity-User, ClaudeBot / Claude-SearchBot / Claude-User, Googlebot / Google-Extended, Bingbot, Applebot-Extended, CCBot). The exact UA list and each vendor's stated purpose are taken from vendor docs at build time (Phase 0), with a `reviewedAt`.
- **Presets:** *Allow all (recommended for visibility)* · *Search & answer only (block training-only)* · *Block training and AI* · *Custom* (per-bot matrix with plain-language effect: "Blocking GPTBot does not remove you from ChatGPT search results").
- **Read before write:** fetch the current robots.txt, parse with `parseGroups`, show **Current vs Proposed** (diff). Existing site-specific rules (admin paths, staging) are **kept**; only AI-bot groups and the `Sitemap:` line are added or changed. Optional `Content-Signal` line.
- **Round-trip test:** the generated file is parsed back with `botStatus`; the intended policy and the parsed result must agree.
- **Install guide by platform** (WordPress SEO plugins, Shopify, Wix, Webflow, Cloudflare managed robots / AI-crawl controls, Next.js, static hosting) as dated guidance entries (D10). Step "**Check live file**" re-fetches `/robots.txt` and re-runs `crawlerReport`.
- **Trap detector:** `Disallow: /` under `*` (a left-over staging block), BOM or encoding problems, groups without a user-agent, relative or dead `Sitemap:` URLs.
- **Builder sites:** extend `SiteProfile.ai` with `policy: "custom"` and `bots: Record<bot, "allow" | "block">` (additive; `normalizeSite` and `robotsTxt()` updated; tests extended). **Apply** writes the draft; Publish serves it.

### 12.2 Bot access test (new check `bot-access` ★)
robots.txt can say "allowed" while a firewall returns 403. The test fetches the home page with the user-agent strings of the main AI bots plus a normal browser and compares status, size and challenge markers (HTTP 403/429/503, captcha or "verify you are human" pages). Result per bot: **Reachable · Possibly blocked · Not tested**. Also reports hints from response headers (for example a CDN or WAF in front → "check its bot / AI-crawler settings").
- **Honesty banner:** some firewalls verify real bots by IP address, so a test from our server can be blocked even when the real bot isn't; "Possibly blocked" is a prompt to check, not proof.
- `safeFetchText` already accepts `userAgent` and `accept`; it does not yet return response headers (see the technical-parameters plan §4.1). SSRF protections stay unchanged; one request per bot, polite delay, no repeats within 10 minutes.

### 12.3 llms.txt creation wizard
1. **Summary** — name and one-line summary from the Brand brief.
2. **Pick pages** — from `scan.pages`, grouped into sections: *Main*, *Services/Products*, *Guides/Resources*, *Company & trust*, *Optional* (the format's own convention).
3. **Descriptions** — page meta description, shortened by the writer agent (facts only), editable.
4. **Preview and score** — the existing llms.txt validator (0/30/50/70/90–100) with plain-language fixes.
5. **Output** — `llms.txt`, and `llms-full.txt` (Builder sites; other sites: text from fetched pages, capped).
6. **Install and check** — upload instructions per platform + **Check live file**.
- **Builder sites:** `site.ai.llms = { enabled, sections[], extraLinks[] }` so the served file follows the curated sections instead of one flat "Pages" list (`llmsTxt()` in `lib/websites/seo.ts` updated; tests extended).
- **Honest note shown to the reseller:** llms.txt is a proposed convention; major engines have not published that they use it for ranking or citation. It is low-cost and harmless, so it is worth doing, but it is **not** a lever to promise results on. The check stays in the scan as today; this note is added next to it.

### 12.4 Sitemap, indexing and rendering
Reuses existing checks (`ssr`, `home-ok`, sitemap, canonical). Adds: stray `noindex` detector (header and meta), sitemap ↔ canonical consistency, `hreflang` suggestions for India/EU multilingual sites, and the **JS-shell** warning (content absent from raw HTML) with the platform-specific remedy.

### 12.5 Structured-data kit
Copy-ready JSON-LD per page type for non-Builder sites (§6.4), validated with the existing detector, with "where to paste" instructions.

---

## 13. Cross-cutting

### 13.1 Access and routing
- Same switch as today (`seo-geo`); all new pages/APIs sit under `/seo-geo` and `/api/seo-geo`, so `lib/admin/access.ts` maps and `proxy.ts` prefixes already cover them. New API routes must be wrapped in `ownerRoute(...)` (`lib/__tests__/route-coverage.test.ts`).
- White-label: stays in `CLIENT_DENIED_PAGES` (D11).

### 13.2 Credits and quotas (proposed — confirm after Phase 0 vendor price check)
| Tool key | Used for | Proposed price | Daily quota (trial / active) |
|---|---|---|---|
| `seo-geo-brief` | Brand brief + people drafts | 3 | 10 / 20 |
| `seo-geo-keywords` | One keyword research run | 15 | 3 / 6 |
| `seo-geo-pages` | Page Optimizer fixes (reuses `seo-geo-fix` at 10) | — | shares `seo-geo-fix` |
| `seo-geo-pr` | PR / pitch / guest-post drafting | 3 | 10 / 20 |
| `seo-geo-citations` | **Per run set**: credits = ceil(prompts × engines × runs × 0.5) | variable; estimate shown first | 2 run sets / day |
| `seo-geo-techcheck` | Bot access test + live-file checks | 2 | 10 / 20 |

Add to `DEFAULT_PRICES` and the labels in `lib/credits/store.ts`, and quotas in `lib/admin/access.ts` plan tables.

### 13.3 Agents (Configuration Center overlay agents)
Register in `lib/agents/defs.ts`, `seed-files.ts`, `wiring.ts` and `OVERLAY_AGENTS` in `use.ts`; each has a built-in fallback so every feature completes without a model:
`seo-geo-brand-brief` (draft the brief from site text) · `seo-geo-keyword-writer` (cluster names, page briefs, long-tail FAQ questions) · `seo-geo-pr-writer` (angles, release, pitch, bios — placeholders for missing facts) · `seo-geo-citation-judge` (how the brand is described; possible inaccuracies).
Existing `seo-geo-fix-writer` gains the new recipes. All use `WRITER_SYSTEM` rules: no invented facts, plain text, owner's phone/email only.

### 13.4 Safety rules (summary)
No invented numbers, quotes, reviews, credentials or awards · no auto-sent outreach · no scraped contact data · nothing published automatically · every AI output is shown before it is stored or applied · all fetches through `safeFetchText` · prompts and answers hold no personal data · the tool never states or implies guaranteed rankings or citations.

### 13.5 Hydration and theming
Server-first pages; browser-only state behind a mounted flag; existing CSS variables only; print CSS for the roadmap (reuse `audit-public.css` look).

---

## 14. Build steps and rollout

| Phase | Work | Output | Effort |
|---|---|---|---|
| **0. Verify** | Vendor price + endpoint check (DataForSEO Labs, LLM Responses, LLM Mentions, AI Keyword Data, Backlinks); read vendor crawler/publisher docs; check `safeFetchText` options (UA); check builder renderer for byline/CTA elements; confirm `parity.test.ts` stays green with a new `scan.conversion` | Written go/no-go per feature; final prices; engine guidance sources | 2 days |
| **A. Guide shell** | Playbook store + API, step catalogue, derivation + next-best-step, Guide UI, evidence check, roadmap export; port existing `GUIDED` text into richer steps (`guidance/steps.ts`) | Optimize tab live over today's checks | 6 days |
| **B. Technical workbench** | Bot matrix, robots builder + diff + live check, bot-access test, llms wizard, trap detector, install guides; `SiteProfile.ai` custom + `llms` sections | Any site gets installable robots.txt/llms.txt | 6 days |
| **C. Brand, people, trust** | Brief + people stores, agent, bios kit, Builder `people`/byline/JSON-LD, trust map, new checks | Entity defined and visible | 6 days |
| **D. Keywords** | Provider calls, score, buckets, clusters, map, fallback, exports | Money + long-tail plan | 6 days |
| **E. Page Optimizer** | Page checks, new recipes (`intro-answer` … `new-page`), facts form, Fix kit for non-Builder sites | Per-page optimisation | 7 days |
| **F. Citation tracker** | Providers, normaliser, prompts, runs, metrics, charts, accuracy flags, cron | Baseline and monthly proof | 8 days |
| **G. Off-page** | Authority baseline, link gap, source map, PR/guest kits, log + pipeline, verification | Off-site workflow | 6 days |
| **H. Conversion** | Checks, `cta-block`/`click-to-call` recipes, guidance | Conversion lens | 5 days |
| **I. Learn hub + hardening** | Engine pages, signals, a11y, mobile, limits, error paths, docs | Release candidate | 4 days |

≈ 56 working days for one developer (about 11 weeks); B, C and D can overlap with A after its store lands.
**Ship order:** **A + B first** (two weeks; reorganises what exists and gives every client installable files, with no vendor cost) → **C** → **D + E** → **F** (the measurable-outcomes differentiator) → **G** → **H** → **I**.

---

## 15. Files touched

**New:** `lib/seo-geo/playbook/{store,steps,derive,roadmap}.ts` · `lib/seo-geo/guidance/{signals,engines,steps,content-standard,trust-map,install}.ts` · `lib/seo-geo/{page-optimizer,conversion,bot-access}.ts` · `lib/seo-geo/keywords/{provider,score,cluster,plan}.ts` · `lib/seo-geo/citations/{prompts,normalise,metrics,store}.ts` and `citations/providers/*` · `lib/seo-geo/offpage/{store,verify,kits}.ts` · `lib/seo-geo/technical/{robots,llms,traps}.ts` · `components/seo-geo/guide/*` and one component per workbench · `app/(console)/seo-geo/[id]/optimize/[[...tool]]/page.tsx` · `app/api/seo-geo/playbook/**`, `/keywords`, `/citations`, `/offpage`, `/technical` routes · tests alongside.

**Modified:** `lib/seo-geo/{types,fixes,recipes,scan,checks,crawlers,ai}.ts` · `lib/websites/seo.ts` · `components/builder/site-seo.ts` · `components/websites/{website-editor,public-site}.tsx` (Team & experts, byline, CTA) · `lib/net/safe-fetch.ts` (optional UA) · `lib/ai-audit/dataforseo.ts` (or a sibling module) · `components/seo-geo/{seo-report,story-report}.tsx` (Optimize button, tabs, before/after section) · `lib/credits/store.ts` · `lib/admin/access.ts` · `lib/agents/{defs,seed-files,wiring,use}.ts` · `lib/cron/tick.ts` · `lib/seo-geo/NOTICE.md`.

---

## 16. Tests and verification

| Area | Test | Asserts |
|---|---|---|
| Parity | existing `parity.test.ts`, `seo-geo.test.ts` | Unchanged GEO/SEO/AEO numbers (D4) |
| Steps | `playbook/derive.test.ts` | Verified vs self-reported; `unknown` gives no verdict; prerequisites and next-best-step order |
| Robots | `technical/robots.test.ts` | Generated file parses back to the chosen policy (`botStatus`); existing rules preserved; trap detector cases |
| llms.txt | `technical/llms.test.ts` | Wizard output scores ≥ 70 on fixtures; sections valid; builder and non-builder paths |
| Bot access | `bot-access.test.ts` | Status classification from canned responses; CDN-header hints; rate limit |
| Keywords | `keywords/score.test.ts` | Golden scores; intent weights; no-key fallback never emits volume |
| Clustering/map | `keywords/cluster.test.ts` | Cannibalisation flagged; one page per intent |
| Page optimizer | `page-optimizer.test.ts` | Placement checks on HTML fixtures; long-tail coverage (exact, near, missing) |
| Recipes | extend `fixes.test.ts` | New recipes idempotent; skipped when text changed; facts-form placeholders; `onlyKnown` drops invented numbers |
| Citations | `citations/normalise.test.ts` | One fixture per vendor shape (annotations / grounding with redirect / citations array / DataForSEO); registrable-domain match; brand detection with aliases and "not to be confused with" |
| Metrics | `citations/metrics.test.ts` | Rates and share of voice from runs; sample sizes; competitor math |
| Conversion | `conversion.test.ts` | Checks on fixtures; `scan.conversion` separate from `scan.checks` |
| Builder | extend `lib/websites/__tests__/seo.test.ts` | Person/`reviewedBy`/`dateModified` JSON-LD escaped; custom robots; llms sections; old docs unaffected |
| Routes/access | `route-coverage.test.ts`, access tests | New routes wrapped; quotas and prices present |
| Agents | agent registry tests | New agents registered; built-in fallback path works with the master switch off |
| UI | Manual in dev server | Guide, each workbench, empty and error states, mobile, print roadmap, no hydration warnings; run `npx tsc --noEmit -p .` and the relevant Vitest folders |

---

## 17. Risks and open questions

| # | Risk | Mitigation |
|---|---|---|
| R1 | Vendor cost and availability (LLM Responses/Mentions, Labs, Backlinks) | Phase 0 price check; estimate before every run; caps; cache; graceful "not measured" states |
| R2 | AI answers vary run to run; API answers may differ from what users see in the chat apps | Sampling, sample sizes on screen, wording "sampled", no ranking claims; later add a scraper-type source for real user-facing results if needed |
| R3 | Engine behaviour and vendor docs change | Dated, source-linked guidance (D10); "needs review" chips; quarterly review task for admin |
| R4 | Over-promising results to clients | Copy rules (D7); no guarantees anywhere; before/after shows correlation only |
| R5 | Off-page tools drift into spam or paid-link schemes | D5, on-screen rules, link verification shows `rel`, no contact scraping |
| R6 | YMYL content (health, finance, legal) | Reviewer requirement and credential honesty (§6.2) |
| R7 | Backlinks API may need a separate DataForSEO subscription | Check in Phase 0; hide link-gap if unavailable, keep manual log |
| R8 | Builder element model may not support byline/CTA cleanly | Spike in Phase 0; fall back to guided steps |
| R9 | Redirect-wrapped citation URLs, public-suffix matching, brand-name collisions | Normaliser with fixtures; aliases and disambiguation terms |
| R10 | Document size growth in `ambientDoc` | Separate capped docs (§4.5), trimmed answers, no raw payloads |
| R11 | EU data handling for prompts and client site text sent to vendors | Disclose; keep prompts free of personal data; retention limit; admin switch to disable a provider |
| R12 | Bot-access test false positives (IP-verified bots) | Amber wording + honesty banner (§12.2) |

**Open questions (defaults in brackets):**
1. Markets in v1: India + which EU countries? [IN, DE, FR; others later]
2. Provider for citations: DataForSEO only at first, or also a direct Perplexity key? [DataForSEO only]
3. Credit prices in §13.2? [as proposed, adjusted after Phase 0]
4. Should the shared client report show "AI visibility — before/after"? [Yes, opt-in per report]
5. Should the Guide be visible to white-label clients later? [Not v1]
6. Do you want the Team & experts byline on **every** Builder page by default, or only where set? [Only where set]

---

## 18. Acceptance checklist

- [ ] Every report has an **Optimize** button; the Guide shows nine phases, a next-best-step, and verified vs self-reported progress that survives re-scans.
- [ ] A reseller can complete Phase 2 (brand brief + people) and see the brief reflected in JSON-LD, llms.txt and a bios kit.
- [ ] For **any URL**: a robots.txt that keeps existing rules, a live-file check, a bot-access test, and an llms.txt generated, scored and checked live.
- [ ] A keyword plan with money score, long-tail questions, page mapping and CSV export; without a DataForSEO key it shows ideas with no invented volumes.
- [ ] The Page Optimizer scores a page for a keyword and proposes fixes; Builder fixes land in the draft only; non-Builder sites get a Fix kit.
- [ ] A baseline citation run and a later run show citation rate, mention rate, share of voice, source map and accuracy flags, with step markers on the trend and sample sizes everywhere.
- [ ] Off-page: opportunities (link gap, AI source map, directories), PR/guest/mention kits, log and pipeline with link verification; the app sends nothing.
- [ ] Conversion readiness score and fixes; GEO/SEO/AEO scores and `parity.test.ts` unchanged.
- [ ] Learn hub entries carry sources and `reviewedAt`.
- [ ] `npx tsc --noEmit -p .` and the relevant Vitest folders pass; new routes wrapped in `ownerRoute`; no hydration warnings.

---

## 19. Sources

- DataForSEO — AI Optimization API overview, LLM Mentions API overview and pricing, LLM Responses / LLM Scraper: `https://docs.dataforseo.com/v3/ai_optimization-overview/`, `https://docs.dataforseo.com/v3/ai_optimization-llm_mentions-overview/`, `https://dataforseo.com/pricing/ai-optimization/llm-mentions`, `https://dataforseo.com/llm-mention-visibility-api`. Prices and endpoints must be re-confirmed in Phase 0.
- Citation response shapes differ by vendor (OpenAI Responses `url_citation` annotations; Gemini grounding metadata, sometimes with redirect URLs; Perplexity `citations` / `search_results`) — summarised from third-party write-ups; confirm against each vendor's own API reference before building adapters.
- GEO-first SEO skill (`CluvexAI/geo-seo-claude`, pinned commit in `lib/seo-geo/NOTICE.md`) — scoring rubric, citability dimensions, crawler list, llms.txt scoring.
- In-repo: `SEO, AEO and GEO Optimizer implementation plan.md`, `AI Audit full report and contact footer implementation plan.md`, `Implementation Plan Agent Configuration Center -Admin Dashboard Only.md`.
