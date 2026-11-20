# Adoll — SEO, AEO & GEO Optimizer (Tool Library → Tools)
### Implementation Plan (plan only — no code) · v1.0 · 17 Nov 2026

**Scope:** Turn the locked **SEO, AEO & GEO Optimizer** tile in Tool Library → Tools into a working tool, in two steps:

1. **Scan.** The reseller picks a website made in **Website Builder** (or types any public URL). The tool scans it for **SEO** (Google), **AEO** (answer engines, featured answers) and **GEO** (ChatGPT, Claude, Perplexity, Gemini, Google AI Overviews) and produces one comprehensive, shareable report.
2. **Optimize.** The scan's action plan is turned into fixes. Fixes to Website Builder sites are proposed as reviewable changes, accepted one by one, applied to the site's draft, and re-scanned to show the score change. The scoring rubric and fix recipes come from the **GEO-first SEO skill** (`CluvexAI/geo-seo-claude`).

**Consistent with:** `Tool Library Tools tab - locked coming soon tools implementation plan.md` (this tool is `seo-aeo-geo`, group *Visibility*, currently `status: "soon"`), `Website Builder - create new website (blank, AI, templates) implementation plan.md`, `AI Audit full report and contact footer implementation plan.md` (same report conventions, same contact footer), `Cluvex-client-portal…` / white-label plans (reseller-only for now), Admin Branding colour plan (CSS variables only).

**Grounded in the code (read for this plan):** `lib/tool-library/catalogue.ts`, `components/tool-library/tools-tab.tsx`, `lib/white-label/tools.ts`, `lib/ai-audit/{crawl,deep,analyze,store,agent,narrative,signals,plan,contact}.ts`, `app/api/ai-audit/route.ts`, `lib/net/safe-fetch.ts`, `lib/websites/{store,ai-plan,site-plan,plan-to-doc,domain}.ts`, `components/websites/public-site.tsx`, `app/site/[slug]/page.tsx`, `app/api/site/[slug]/route.ts`, `lib/link-in-bio/serving.ts` (`decideCustomHost`), `proxy.ts`, `components/builder/model.ts` (`PageDoc`), `app/bio/[slug]/page.tsx`, `lib/credits/{meter,store}.ts`, `lib/admin/access.ts`, `lib/agents/use.ts`, `lib/cron/tick.ts`, `CLAUDE.md`, `AGENTS.md`; and, in the skill repo at commit `d553534` (14 Sep 2026): `geo/SKILL.md`, `docs/scoring-methodology.md`, `skills/*`, `agents/*`, `scripts/*.py`, `schema/*.json`, `white-label/`, `examples/`.

---

## 1. The finding that shapes everything

**A published Website Builder site is invisible to search engines and AI crawlers today, so scanning it would score it near zero and no content fix could help.** What the code shows:

| # | Today | Why it matters |
|---|---|---|
| F1 | `app/site/[slug]/page.tsx` renders a client component (`PublicSite`) that fetches the snapshot from `/api/site/<slug>` in `useEffect`. The server HTML is an empty `<div>`. | Crawlers that don't run JavaScript see nothing. Most AI crawlers (GPTBot, ClaudeBot, PerplexityBot) don't. This is the skill's "SSR" check, and it caps the whole GEO score. |
| F2 | The page title is set with `document.title = …` in the browser. There is no `generateMetadata`, no description, no canonical, no Open Graph tags. (`app/bio/[slug]` already does this correctly; sites don't.) | No snippet, no share preview, no canonical. |
| F3 | `PageDoc` (`components/builder/model.ts`) has `id, name, slug, pageType, tree, popups` and **no SEO fields**. | Nowhere to store a page title, description, social image or "noindex". |
| F4 | Pages are addressed as `/site/<slug>?page=<pageSlug>` (query string). | Query-string pages are weak for indexing; each page needs its own path. |
| F5 | No `robots.txt`, `sitemap.xml` or `llms.txt` for sites. The app has no `robots`/`sitemap`/`llms` routes at all. | Two of the skill's checks (AI-crawler policy, llms.txt) can't pass. |
| F6 | No JSON-LD. | Schema is 10% of the GEO score and the base of AEO. |
| F7 | `decideCustomHost` (`lib/link-in-bio/serving.ts`) for a site's custom domain serves only `/` and files with an extension. `/about` → **404**, and `/robots.txt` would pass through to the *platform's* root, not the site. | Custom domains (the right place to rank) can't have inner pages or their own robots/sitemap. |
| F8 | Sites on the platform host live at `cluvex.in/site/<slug>`, a shared domain. | Ranking on a shared sub-path is weak. The tool should say so and push a custom domain (the existing Domain feature). |

**Consequence:** the plan has two parts. **Part A makes sites crawlable and gives them SEO fields** (this is what lets the optimizer actually move a score). **Part B is the optimizer itself.** Part A is useful on its own and ships first.

The good news: most of the *measuring* already exists. `lib/ai-audit/crawl.ts` already fetches pages, robots.txt, sitemap, llms.txt and PageSpeed through `safeFetchText` (SSRF-safe), and `lib/ai-audit/deep.ts` already has an "AI-search readiness (AEO/GEO)" section. We extend these rather than rebuild.

---

## 2. Decisions (confirm any you want changed)

| # | Decision | Default | Why |
|---|---|---|---|
| D1 | **How the skill is used.** The skill is a Claude Code skill (prompts + Python scripts, installed under `~/.claude/skills/geo`). It cannot run inside the Next.js app for each reseller click. We **port its rubric and scripts to TypeScript** (`lib/seo-geo/`) and use its prompts as the written rubric for the AI steps. | Port, not embed | The app has no Python runtime; the skill needs the Claude Code CLI. Resellers aren't at a terminal. |
| D2 | **The skill is also used at build/QA time**: install it in Claude Code and run `/geo audit` on a fixed set of sites to produce reference scores our TypeScript scorer must match within a tolerance (§9). | Yes | Proves the port is faithful; catches drift when upstream updates (`/geo update`). |
| D3 | **Python sidecar** (like the Google Maps scraper/`scripts/engine.mjs`) as an alternative to porting. | Not in v1 | Extra service to deploy, monitor and secure. Keep as a fallback if a script proves too heavy to port (brand scanner). |
| D4 | **Two scan modes:** *Live scan* (fetch the public URL, authoritative) and *Draft scan* (render the working copy of a Website Builder site on the server, no network, works before publishing). Draft scan is labelled "Preview". | Both | Draft scan is cheap once Part A has a server renderer, and lets a reseller fix problems before going live. |
| D5 | **Fixes never publish.** Accepted fixes change the site's *draft* only (revision-checked with `saveDoc(baseRev)`); the reseller still presses Publish. | Yes | Matches how Website Builder works; no surprise changes to a live client site. |
| D6 | **The AI never invents facts.** Same rule as `lib/websites/ai-plan.ts`: model text is cleaned (no markup, no links, only the owner's own phone/email), and numbers/claims must come from the business profile or the page. | Yes | Hallucinated stats are the fastest way to lose a client; "original statistics" also score in the skill, so the temptation is real. |
| D7 | **Reseller-only in v1.** Add `/seo-geo` to `CLIENT_DENIED_PAGES`. Selling it to white-label clients is a later plan (same step as other `soon` tools). | Yes | Same decision as D5 in the Tools-tab plan. |
| D8 | **Metering:** scans and AI fixes use Build Credits + daily quota through `metered(...)`, like AI Audit. Proposed prices in §7.3 (to confirm). | Yes | The scan makes outbound requests and calls a model. |
| D9 | **Honest claims.** The report says "AI-search *readiness*", never "you will rank / be cited". Scores are deterministic and reproducible; the AI writes the explanations and rewrites only. | Yes | Matches the AI Audit philosophy in `deep.ts`/`narrative.ts`. |
| D10 | **License.** The skill is MIT (© 2026 Zubair Trabzada). Ported code keeps the copyright notice in `lib/seo-geo/NOTICE.md`, and we record the pinned commit. Note the fork's README still points to the upstream repo `zubair-trabzada/geo-seo-claude`. | Yes | Required by the license. |

---

## 3. What the skill gives us (and how each piece maps)

Pinned commit: `d5535343743332cb9e34085bf01f07ea54871b20` (14 Sep 2026).

### 3.1 Scoring model (adopted as-is)

`GEO Score = Citability×0.25 + Brand×0.20 + Content/E-E-A-T×0.20 + Technical×0.15 + Schema×0.10 + Platform×0.10`
Ratings: 90+ Excellent · 75–89 Good · 60–74 Fair · 40–59 Poor · 0–39 Critical.

We keep the six categories and weights so numbers are comparable with the skill and with any report a client has seen elsewhere. We add two **views on the same checks** for the reseller's three words:

| View | Built from | Shown as |
|---|---|---|
| **SEO** | Technical + on-page checks (titles, descriptions, headings, canonicals, indexability, speed, mobile, internal links, sitemap, alt text) | SEO score /100 |
| **AEO** | Answer-block quality, question headings, FAQ + HowTo schema, concise definitions, featured-answer shape | AEO score /100 |
| **GEO** | The skill's composite GEO score | GEO score /100 + per-platform readiness |

Each check carries tags (`seo`, `aeo`, `geo`), so the three views are filters over one set of checks, not three scanners. This follows the existing `Check`/`Section`/`scoreChecks` model in `lib/ai-audit/deep.ts` (pass 1 / warn 0.5 / fail 0 / unknown excluded).

### 3.2 Skill piece → our module

| Skill piece | What it does | Our module (new, `lib/seo-geo/`) |
|---|---|---|
| `scripts/fetch_page.py` (+ `tests/test_fetch_page_ssr.py`) | Fetch page, robots, llms.txt, sitemap; **SSR detection** | `fetch.ts` — wraps existing `safeFetchText`, `crawlSite`, `checkTechnical`; adds "does the raw HTML contain the content?" check |
| `scripts/citability_scorer.py` | Scores each content block 0–100 on 5 dimensions: answer-block quality 30, self-containment 25, structural readability 20, statistical density 15, uniqueness 10; page score = mean of top 5 blocks | `citability.ts` — pure, line-for-line port; golden tests |
| `skills/geo-crawlers` | 14+ AI crawlers (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, anthropic-ai, PerplexityBot, Google-Extended, Applebot-Extended, CCBot, Bytespider, cohere-ai …), `Content-Signal:` directive | `crawlers.ts` — extends today's 5-bot `AI_BOTS` in `crawl.ts`; final list copied from the skill at the pinned commit |
| `scripts/llmstxt_generator.py`, `skills/geo-llmstxt` | Validate llms.txt (0/30/50/70/90–100), generate one | `llmstxt.ts` — validate + generate (also used by Part A to serve the file) |
| `skills/geo-schema`, `schema/*.json` | Detect/validate JSON-LD; templates for Organization, LocalBusiness, Article+Person, SoftwareApplication, Product, WebSite+SearchAction | `schema.ts` + `schema-templates.ts` — detect/validate; **generate** from the business profile (also used by Part A to emit JSON-LD) |
| `skills/geo-technical` | Technical SEO foundations (SSR, security headers, mobile, CWV) | `technical.ts` — reuses PageSpeed already called in `crawl.ts` |
| `skills/geo-content` + `agents/geo-content.md` | Content quality and E-E-A-T | `content.ts` — deterministic signals (author, dates, sources, contact, about page) + one structured AI judgment (§6.4) |
| `scripts/brand_scanner.py`, `skills/geo-brand-mentions` | Brand presence: Wikipedia/Wikidata, YouTube, Reddit, LinkedIn, others | `brand.ts` — Wikipedia/Wikidata API first; the rest "unknown" until a reliable source exists (see risk R4) |
| `skills/geo-platform-optimizer` | Readiness per platform (Google AIO, ChatGPT, Perplexity, Gemini, Bing Copilot) | `platforms.ts` — derives each platform's score from the other categories with the skill's weights |
| `skills/geo-audit` | Orchestration, business-type detection (SaaS, Local, E-commerce, Publisher, Agency) | `scan.ts` — orchestration; business type feeds `lib/ai-audit/profiles.ts` trade profiles |
| `skills/geo-report`, `templates/geo-report-*` | Client-ready report | In-app report page + Markdown download (§5) |
| `skills/geo-report-pdf` (ReportLab) | PDF with charts | **Not ported.** Print-to-PDF from the shared report page (print CSS), as AI Audit already does |
| `white-label/brand.json` | Agency name, contact, colours | Already solved: `AuditContact` + Settings → Branding (`lib/ai-audit/contact.ts`) |
| `skills/geo-prospect`, `geo-proposal`, `geo-compare` | CRM-lite, proposals, monthly deltas | **Prospect/proposal not ported** (Sales Pipeline and AI Audit proposal already exist). **Compare is ported** as scan history + delta (§5.5) |

---

## 4. Part A — Make Website Builder sites crawlable (prerequisite)

All of Part A is data/server work; the editor look is unchanged except a new SEO panel.

### A1. SEO fields in the document — `components/builder/model.ts`
- `PageDoc.seo?: { title: string; description: string; image: string; noindex: boolean; canonical?: string }`.
- `FunnelDoc.site?: SiteProfile` — `{ businessName, legalName?, siteType: "local" | "saas" | "store" | "publisher" | "agency" | "other", language, logo, phone, email, address {street, city, region, postalCode, country}, geo?, hours, sameAs: string[] (social/Maps/LinkedIn/Wikipedia URLs), foundingYear?, serviceArea?, ai: { policy: "allow-all" | "search-only" | "block-training" | "custom"; customRobots?: string } }`.
- Both optional. `migrateDoc` must carry them through (**verify** it does not drop unknown fields; add a test). No `SCHEMA_VERSION` bump needed if purely additive.
- `lib/websites/ai-plan.ts` / `plan-to-doc.ts`: when a site is created with AI, fill `seo` for every page and `site` from the brief (`SiteBrief` already has business name, category, city, phone, email, hours, language). Templates (`neon-gym-template.ts` etc.) get default SEO from their copy.

### A2. SEO panel in the Website Builder editor — `components/websites/website-editor.tsx`
- Per-page **SEO** drawer: title (with 60-char guide), description (155), social image, "hide from search engines", live Google/WhatsApp preview.
- Site-level **Business & AI visibility** drawer: the `SiteProfile` fields above, and the AI-crawler policy with a plain-language explanation of each option.
- The optimizer (Part B) writes to these same fields, so manual and automatic edits share one place.

### A3. Server-render the public site
- `app/site/[slug]/page.tsx` becomes a **server component** modelled on `app/bio/[slug]/page.tsx`: `await connection()`, find the owning workspace (`findWorkspace` / `runInWorkspace`), read `getSiteBySlug(slug)?.published`, `notFound()` when absent (a real 404, not a blank page).
- It passes the snapshot to the client component as **props** (no `useEffect` fetch). A `"use client"` component is still pre-rendered to HTML on the server, so the content is in the first response. The fetch effect, `document.title` effect and the "not available" branch move to the server.
- **Spike first (½ day):** confirm `DocRenderer` (`components/builder/renderer`) renders without browser-only APIs on the server. If a few elements touch `window` at render time, guard them (the CLAUDE.md "mounted flag" rule) rather than skipping SSR.
- `generateMetadata`: title, description, canonical (custom domain if live, else platform URL), `robots` (noindex when the page or site says so, or the site isn't published), Open Graph + Twitter image, `alternates.languages` when a site has several languages. Read `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md` first (AGENTS.md: this Next.js has breaking changes).
- **JSON-LD**: server-rendered `<script type="application/ld+json">` from `schema.ts` (Organization or LocalBusiness + WebSite + BreadcrumbList per page; FAQPage when the page has a FAQ element; Service per service item). Follow `node_modules/next/dist/docs/01-app/02-guides/json-ld.md` (escape `<`).
- Keep the public API `GET /api/site/[slug]` as is (Link-in-Bio-style clients and the editor preview still use it).

### A4. Real page URLs
- New route `app/site/[slug]/[[...page]]/page.tsx` (the home page stays `/site/<slug>`); pages live at `/site/<slug>/<pageSlug>`.
- `?page=<slug>` links keep working: the server answers them with a **308 redirect** to the new path (old shared links and any already-indexed URLs survive).
- In-site navigation (`onNavigate` in `public-site.tsx`) pushes the new path.

### A5. Custom-domain serving — `lib/link-in-bio/serving.ts` + `proxy.ts`
`decideCustomHost` for `kind: "site"` currently returns `notfound` for anything but `/` and `*.ext`. Change, with tests:
1. `/<pageSlug>` where the page exists in the published doc → `rewrite` to `/site/<slug>/<pageSlug>`. (Needs the host entry to know the page slugs, or a cheap lookup by slug at serve time. Keep `HostEntry` small: look the doc up on demand, as the site route already does.)
2. `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt` → `rewrite` to `/api/site/<slug>/seo/<file>`. **These must be matched before** the generic "static asset" rule: today `/robots.txt` matches `\.[a-z0-9]{2,5}$` and is *passed through to the platform root*, which is wrong for a client's domain.
3. Allow `GET /api/site/<slug>/seo/*` for the host (like the existing `/api/site/<slug>` allowance).
4. Platform-host requests to `/site/<slug>` stay as they are; add `X-Robots-Tag` / canonical pointing to the custom domain when one is live (avoid duplicate content).

### A6. Generated crawl files — new `app/api/site/[slug]/seo/[file]/route.ts` (public route, `publicRoute`)
- `robots.txt`: from `site.ai.policy`. Always lists `Sitemap:`. Policies map to the skill's recommendations: *allow-all* (default; recommended for GEO), *search-only* (allow OAI-SearchBot, PerplexityBot, ClaudeBot, Googlebot; disallow training crawlers such as GPTBot/CCBot/Bytespider), *block-training*, *custom*. Optional `Content-Signal:` line (skill's `geo-crawlers`).
- `sitemap.xml`: published, non-noindex pages, `lastmod` = `published.at`.
- `llms.txt` and `llms-full.txt`: generated by `llmstxt.ts` from the published doc (site name, one-line summary, page list with descriptions; full version includes page text).
- `Cache-Control`: short (e.g. 5 min) and purged by version (`published.version`). Never serve for unpublished sites (404).
- Read `…/01-metadata/robots.md` and `sitemap.md` in `node_modules/next/dist/docs/` to decide route-handler vs. metadata-file convention; route handlers are needed because the content depends on the slug and on the custom host.

### A7. Cheap on-page wins inside the editor
- Image **alt text** field on image elements (and AI "Suggest alt text" for images already placed, via the same fix pipeline as Part B).
- One H1 per page check in the editor's Publish dialog (warn, not block).
- On Publish: show "SEO readiness" mini-badge from a *draft scan* (Part B) with link "See full report". This is the natural entry point to the tool from the Website Builder.

**Part A acceptance:** `curl -s https://cluvex.in/site/<slug> | grep -c '<h1'` ≥ 1; page `<title>` and meta description present in raw HTML; `/site/<slug>/about` returns 200; `?page=about` 308-redirects; on a live custom domain `/about`, `/robots.txt`, `/sitemap.xml`, `/llms.txt` all return the site's own content; unpublished site → 404 on all.

---

## 5. Part B — The optimizer tool

### 5.1 Placement, access and routing
- **Catalogue:** `lib/tool-library/catalogue.ts` — the `seo-aeo-geo` entry: `status: "active"`, `href: "/seo-geo"`. (Tagline can be sharpened: "Scan any website for SEO, AEO and GEO, get a full report, and fix what's holding it back.") `isLibraryToolOpen` then returns true and the locked card becomes a link automatically. Update `lib/tool-library/__tests__/catalogue.test.ts`: its "keeps every tool locked except the ones listed as live" test has `const LIVE = ["website-builder", "logo-maker"]`; add `"seo-aeo-geo"` to that list (the other four tools stay `soon`).
- **Page:** `app/(console)/seo-geo/page.tsx` (list + new scan), `app/(console)/seo-geo/[id]/page.tsx` (report). Components in `components/seo-geo/`.
- **Nav:** `lib/nav/registry.ts` entry for the console sidebar, group *Visibility* or Tools (follow how `website-builder` and `logo-maker` were added, since they are also Tool Library tools, not `APPS`).
- **Access:** `lib/admin/access.ts` — new switch `seo-geo` (add to the tool list at line ~11, the page map at line ~123 `["/seo-geo","seo-geo"]`, the API map at line ~128 `["/api/seo-geo","seo-geo"]`), included in `allOn()` plan defaults, with quotas like AI Audit (§7.3).
- **Proxy:** `proxy.ts` — add `/seo-geo` to the console prefixes (line ~25) and the reseller allow-list (line ~39).
- **White-label:** add `/seo-geo` to `CLIENT_DENIED_PAGES` and to `accessFor`'s `all` list as `false` (D7).

### 5.2 Data model — `lib/seo-geo/store.ts`
Per-workspace store with `ambientDoc("seo-geo-scans", "SEO_GEO_STORE_PATH", "seo-geo-scans.json")` (mirrors `lib/ai-audit/store.ts`), capped at N scans (suggest 50) so the document stays small.

```
SeoScan {
  id, createdAt, status: "scanning" | "ready" | "failed", percent, stage,
  target: { kind: "site" | "url"; siteId?: string; url: string; mode: "live" | "draft"; siteRev?: number; publishedVersion?: number },
  businessType: "local" | "saas" | "ecommerce" | "publisher" | "agency" | "other",
  scores: { geo, seo, aeo, categories: { citability, brand, eeat, technical, schema, platform }, platforms: { googleAio, chatgpt, perplexity, gemini, copilot } },
  checks: Check[]            // id, label, status, detail, fix, weight, tags: ("seo"|"aeo"|"geo")[], impact, effort, fixKind: "auto" | "guided" | "none", fixRef?
  pages: PageRow[]           // path, status, title, words, issues
  passages: { path, heading, words, score, dims, text (≤ 300 chars) }[]   // best 5 and worst 5 only
  crawlers: { bot, status: "allowed" | "blocked" | "unknown", purpose, recommend }[]
  llmsTxt: { present, score, issues[] }
  schema: { found: string[], missing: string[], errors: string[] }
  brand: { checks[], score | null }
  narrative: { summary, topOpportunities[], engine }       // AI or built-in, like AI Audit
  actions: Action[]          // the prioritized plan (see below)
  slug?: string              // public share link /seo-report/<slug>
  contact?: AuditContact     // copied from Settings → Branding when created
  previousScanId?: string    // for the delta
}
Action { id, tier: "critical" | "high" | "medium" | "low", title, why, impact: 1–5, effort: 1–5, tags[], checkIds[], fix: { kind: "auto" | "guided", recipe: string, params? }, status: "open" | "proposed" | "applied" | "dismissed" }
```
Rules inherited from AI Audit: a check that can't be measured is `unknown` and never counts for or against a score; a category with nothing measured has no score; the numbers are deterministic, the AI only writes text.

### 5.3 Scan pipeline — `lib/seo-geo/scan.ts`
Progress is reported as `percent` + `stage` and polled by the UI exactly like `startAudit`/`turn()` in `lib/ai-audit/store.ts`.

1. **Resolve target.** Site → live URL (custom domain if live, else platform URL) or the draft doc. URL → `normalizePublicUrl`.
2. **Discover** (live): homepage via `safeFetchText`; business type detection (skill's signal table); sitemap → up to 50 pages, using the existing polite `crawlSite` limits.
3. **Draft mode:** render the working-copy doc with the A3 server renderer (`renderToStaticMarkup`) and feed the HTML into the *same* extractors. No network.
4. **Technical + SSR:** status/redirects/HTTPS/headers, viewport, PageSpeed (already in `checkTechnical`), "content present in raw HTML" check, noindex/canonical, sitemap + robots reachable.
5. **AI crawler access** (`crawlers.ts`): per-bot allowed/blocked; skill's deductions (−15 per blocked critical crawler, −5 secondary, −10 no sitemap in robots) → crawler sub-score.
6. **llms.txt** (`llmstxt.ts`): 0 / 30 / 50 / 70 / 90–100 per the skill.
7. **Schema** (`schema.ts`): detect JSON-LD, validate required properties per type, list missing types for the business type (LocalBusiness for local; SoftwareApplication for SaaS; Product for e-commerce; Article+Person for publishers; always Organization + WebSite; FAQPage where Q&A exist).
8. **Citability** (`citability.ts`): split each page into heading-bounded blocks; score; keep best/worst five; page score = mean of top five blocks.
9. **Content / E-E-A-T** (`content.ts`): deterministic signals (visible author or business owner, dates, sources/citations, about + contact pages, privacy/terms, reviews/testimonials with names, original numbers) plus one **structured AI judgment** returning a fixed JSON shape (§6.4). If the AI is unavailable the deterministic part alone is used and the report says so.
10. **Brand** (`brand.ts`): Wikipedia/Wikidata lookup; sameAs links found on the site; others `unknown` in v1 (R4).
11. **Platforms** (`platforms.ts`): per-platform readiness from the above using the skill's weighting.
12. **Score + actions** (`score.ts`, `actions.ts`): composite and views; actions = failed/warned checks grouped, ranked by `impact × (6 − effort)`, split into the skill's tiers (critical / high / medium / low) with a "Quick wins" flag (effort ≤ 2, impact ≥ 3).
13. **Narrative** (`narrative.ts` in `lib/seo-geo/`, same pattern as `lib/ai-audit/narrative.ts`): AI via the Agent Configuration Center, or a built-in template from the same findings, so a scan always completes.
14. **Persist**, set `status: "ready"`, link `previousScanId` for the same target.

Limits and safety: only `safeFetchText` for outbound (public hosts, redirects re-checked, size/time caps); per-minute start throttle (copy the `MAX_PER_MINUTE` pattern from `app/api/ai-audit/route.ts`); max 50 pages per scan; every network step is allowed to fail without failing the scan (the report says what could not be read).

### 5.4 API — `app/api/seo-geo/…`
All wrapped in `ownerRoute(...)` (CLAUDE.md; `lib/__tests__/route-coverage.test.ts` enforces it). Public report route wrapped in `publicRoute(...)`.

| Route | Purpose |
|---|---|
| `GET /api/seo-geo` | List scans (summary fields only) |
| `POST /api/seo-geo` | Start a scan `{ siteId \| url, mode, depth }`; `metered(ws, "seo-geo-scan" or "seo-geo-scan-deep", …)`; returns `{ id }` |
| `GET /api/seo-geo/[id]` | Full scan, with status/percent for polling |
| `DELETE /api/seo-geo/[id]` | Delete |
| `GET /api/seo-geo/sites` | Website Builder sites for the picker (name, slug, status, live URL, domain status, pages) from `listSites()` |
| `POST /api/seo-geo/[id]/fixes` | Generate proposed fixes for chosen actions (AI; metered `seo-geo-fix`); stores them on the scan, **does not touch the site** |
| `POST /api/seo-geo/[id]/fixes/apply` | Apply accepted fixes to the site draft (`saveDoc` with `baseRev`; conflict → "the site changed, regenerate") |
| `POST /api/seo-geo/[id]/share` | Create/rotate the public slug (`/seo-report/<slug>`) |
| `GET /api/seo-report/[slug]` | Public report data (no auth), contact footer from the snapshot |

Slug uniqueness uses `lib/slugs/registry.ts` (`claimSlug`/`releaseSlug`), as audits do.

### 5.5 UI — `components/seo-geo/`
**Home (`/seo-geo`)**
- Header: "SEO, AEO & GEO Optimizer"; subtitle describing scan → report → fix.
- **Add website** card with two tabs: **From Website Builder** (picker listing sites with status chip *Published / Draft*, domain chip *Custom domain live / Platform address*; selecting a draft offers *Draft scan*; a published site offers *Live scan*) and **Any website** (URL field; Live only).
- Depth: *Quick* (deterministic checks, no AI, no brand lookup) or *Full* (adds AI content judgment, brand lookup, narrative). Show the credit cost on the button.
- Past scans table: site, date, GEO / SEO / AEO scores, trend arrow vs. the previous scan of the same target, status.
- Empty state if the reseller has no Website Builder sites: link to create one.

**Report (`/seo-geo/[id]`)** — sections in this order:
1. **Summary:** three score rings (SEO, AEO, GEO), grade, plain-language summary, "Top 5 quick wins", delta vs. previous scan.
2. **AI search platforms:** ChatGPT, Perplexity, Google AI Overviews, Gemini, Copilot readiness bars, with one-line reason each.
3. **Action plan:** Critical → High → Medium → Low; each item shows why, impact/effort, tags (SEO/AEO/GEO), and a button: **Fix with AI** (auto) or **How to fix** (guided).
4. **Technical:** crawlability, SSR check, speed, mobile, HTTPS, sitemap, redirects.
5. **AI crawler access:** table of bots, allowed/blocked, recommendation.
6. **llms.txt:** status and the generated file preview, with Copy/Download (and, for Website Builder sites, "Enable on my site").
7. **Structured data:** found / missing / errors, with a preview of the JSON-LD we would add.
8. **Content & citability:** best and weakest passages with their five dimension scores; E-E-A-T findings.
9. **Brand & entity:** sameAs links, Wikipedia/Wikidata presence, other platforms marked "not measured" when unknown.
10. **Pages:** page table with per-page issues.
11. **Contact footer:** the reseller's branding (`AuditContact`), identical to AI Audit.
Export: **Share link** (`/seo-report/<slug>`, print CSS for PDF — reuse the look in `app/audit/audit-public.css`), **Download Markdown** (the skill's `geo-report` structure), and **Copy summary** for WhatsApp/email.

**Optimize flow (right-hand drawer on any action)**
1. Reseller selects actions (or "Fix all quick wins").
2. **Generate** → the AI proposes concrete changes, shown as before/after: new page title, description, FAQ block, rewritten intro passage, alt text, JSON-LD preview, robots policy, llms.txt on/off.
3. Reseller accepts/rejects each; **Apply to draft** writes to the site's draft.
4. Banner: "Draft updated — review and Publish." Button **Open in Website Builder**.
5. After Publish, **Re-scan** creates a new scan linked to the previous one; the report shows the score change per category and which actions are now "done".

### 5.6 Scan history and compare (the skill's `geo-compare`)
- Scans for the same target form a history; the home table shows a sparkline of the GEO score.
- The report's header shows "+12 since 3 Nov" and lists checks that flipped from fail to pass.
- Optional later: a monthly auto-re-scan as a new isolated, idempotent step in `lib/cron/tick.ts` (Phase 5).

---

## 6. Part C — Using the skill to optimize (the fix engine)

### 6.1 Fix recipes — `lib/seo-geo/fixes/`
Each recipe is a small pure module: `propose(scan, doc, profile) → Change[]` and `apply(doc, change) → doc`. A `Change` is a typed patch to the Website Builder document, never raw HTML.

| Recipe | Check it clears | Kind | How |
|---|---|---|---|
| `page-title`, `page-description` | Missing/duplicate/too long/short title and description | auto | AI writes from the page's own text + business profile; length-clamped; written to `PageDoc.seo` |
| `og-image` | No social image | auto | Pick the page's hero image or the logo |
| `alt-text` | Images without alt | auto | AI describes only images it is given; flagged "review" |
| `faq-block` | No question-style headings / FAQ schema | auto | Build a FAQ element from questions the site already answers (service pages, hours, pricing, location). **No new facts.** Adds FAQPage JSON-LD automatically (A3) |
| `answer-blocks` | Weak citability passages (the skill's target: 134–167 words, self-contained, definition in the first sentence, question heading) | auto (suggest) | AI rewrites the weakest passages from their own content; shown as a diff, never applied silently |
| `schema-profile` | Missing Organization/LocalBusiness/WebSite | auto | Fill `FunnelDoc.site` (SiteProfile) from the brief and page text; JSON-LD is generated by A3 from it |
| `robots-policy` | AI crawlers blocked / no sitemap | auto | Set `site.ai.policy` (default *allow-all*) |
| `llms-txt` | Missing llms.txt | auto | Enable generation (A6) |
| `heading-structure` | No/multiple H1, skipped levels | auto | Adjust heading levels in the tree |
| `internal-links` | Orphan pages | auto (suggest) | Add links in the nav/footer element |
| `custom-domain` | Platform sub-path (F8) | guided | Deep-link to the site's Domain settings |
| `google-business-profile`, `reviews`, `directories` | Local presence | guided | Checklist with links; ties into AI Audit's GBP section |
| `entity-presence` | No Wikipedia/Wikidata/LinkedIn/YouTube/Reddit mention | guided | Step-by-step instructions; explicitly says this can't be automated and takes weeks |
| `content-depth` | Thin pages | guided | A brief for what to add (a content outline), not generated body text |

### 6.2 Safety rules for AI-written text (D6)
Reuse `cleanModelText` behaviour from `lib/websites/ai-plan.ts`: strip markup/links; phone/email only if they are the owner's; no invented numbers, awards, dates, prices or testimonials. A statistic or claim is allowed only if it appears in the site's own text or the reseller's profile. Output is validated against a closed JSON shape; failure falls back to "no suggestion" for that item rather than a made-up one.

### 6.3 Where the skill's text goes
- **Rubric and thresholds** (citability dimensions, crawler deductions, llms.txt tiers, platform weights, schema type per business type) are copied into typed constants with a comment naming the skill file and commit.
- **Recommendation wording** for "why this matters" and "how to fix" is adapted from `skills/*/SKILL.md` into a single `lib/seo-geo/guidance.ts` table keyed by check id (plain business language, India/EU-friendly examples).

### 6.4 AI agents (Agent Configuration Center)
Register two **overlay** agents (the pattern in `lib/agents/use.ts` `OVERLAY_AGENTS`; built-in prompt always stays, admin text is appended): `seo-geo-content-judge` (returns a fixed JSON: expertise, experience, authority, trust, and 3 concrete gaps, from the page text) and `seo-geo-fix-writer` (writes titles, descriptions, FAQ answers, passage rewrites under the §6.2 rules). Both have deterministic built-in fallbacks. Add them to `lib/agents/defs.ts` and the seed, and cover them with the "parity: pristine seeded version equals built-in behaviour" tests the other agents have.

---

## 7. Cross-cutting

### 7.1 Business-type awareness
The skill detects SaaS / Local / E-commerce / Publisher / Agency / Other and changes recommendations accordingly. Resellers here mostly serve local businesses (restaurants, clinics, gyms, salons), so for *local* the report leads with LocalBusiness schema, Google Business Profile, NAP consistency and reviews; for SaaS/agency it leads with comparison/FAQ content and SoftwareApplication/Organization schema. Map to `lib/ai-audit/profiles.ts` (`TradeId`) where a trade is known so wording matches what AI Audit already says.

### 7.2 Language and market
Sites in `SiteBrief.language` other than English: set `lang`, `hreflang` alternates when several languages exist, and write fixes in the site's language. Report copy is in the reseller's language setting (English first). Currency/phone formats follow the site profile (India and EU examples in guidance text).

### 7.3 Credits, quotas, access (proposed numbers — confirm)
- `lib/credits/store.ts` `DEFAULT_PRICES`: `"seo-geo-scan": 5` (Quick), `"seo-geo-scan-deep": 15` (Full), `"seo-geo-fix": 10` (one batch of proposed fixes). Add display names next to the existing labels (line ~49).
- `lib/admin/access.ts`: quotas per plan modelled on AI Audit (`ai-audit` 10/day, `ai-audit-deep` 3/day) — suggest `seo-geo-scan` 10/day, `seo-geo-scan-deep` 3/day, `seo-geo-fix` 10/day.
- `metered()` charges before the work and refunds on failure (existing behaviour).

### 7.4 Privacy and abuse
- Scanning *any* URL is an SSRF and abuse surface: only `safeFetchText`/`normalizePublicUrl`; no credentials; ports 80/443 only; per-workspace throttle; identify our fetcher with a clear User-Agent and respect `robots.txt` Disallow when crawling (as `crawlSite` already does).
- Reports of third-party sites are private to the workspace unless shared; the public link shows only what the reseller shared and the reseller's own contact footer.
- The AI call receives structured findings and page text excerpts, never cookies, headers with secrets or raw HTML.

### 7.5 Theming and hydration
CSS variables only (`--accent`, `--bg-panel`, …) so themes and accents work. Browser-only data (last-selected site, drawer state) is gated by a mounted flag to avoid hydration errors (CLAUDE.md). The report is mostly server data and polled client state.

---

## 8. Build steps and rollout

| Phase | Work | Output | Effort |
|---|---|---|---|
| **0. Spike & setup** | Pin the skill commit; add `lib/seo-geo/NOTICE.md` (MIT); confirm `DocRenderer` renders on the server; confirm `migrateDoc` keeps new fields; read the Next.js docs listed in §4 | A go/no-go on SSR; list of any `window`-using elements | 1 day |
| **1. Part A (crawlable sites)** | A1–A7: model fields, editor SEO panels, server-rendered site page + `generateMetadata` + JSON-LD, path URLs + 308s, custom-domain routing, generated robots/sitemap/llms.txt | A published site passes the Part A acceptance checks | 5–6 days |
| **2. Scanner core** | `lib/seo-geo/` pure modules (`citability`, `crawlers`, `llmstxt`, `schema`, `technical`, `platforms`, `score`) + fixtures; extend `AI_BOTS` | Deterministic scores on fixtures that match the skill's reference output (§9) | 5 days |
| **3. Scan pipeline, store, API, access** | `scan.ts`, `store.ts`, routes, metering, access switch, nav, proxy, catalogue flip | A scan can be started and read via API; Tool Library tile opens | 4 days |
| **4. Report UI + share** | Home, picker, report sections, delta, share page, Markdown download, print CSS | Full report from the UI | 5 days |
| **5. Optimize** | Fix recipes, the two agents, propose/apply flow, re-scan loop | Accepted fixes change the draft; re-scan shows the lift | 6 days |
| **6. Hardening** | Rate limits, failure paths, empty/partial data, accessibility, mobile, docs; optional monthly re-scan step in `tick.ts` | Release candidate | 3 days |

Total ≈ 6–7 weeks for one developer; Phases 1 and 2 can run in parallel. **Ship order:** Phase 1 alone is already a user-visible win (every published site gets proper titles, schema and files), so release it first, then the scan and report (Phases 2–4), then the fixes (Phase 5).

---

## 9. Tests and verification

| Area | Test | Asserts |
|---|---|---|
| Citability | `lib/seo-geo/__tests__/citability.test.ts` | Passage fixtures score the same as `scripts/citability_scorer.py` (±1) for each of the five dimensions |
| Crawlers | `crawlers.test.ts` | Allow/block per bot from sample robots files (incl. `Allow` overrides, wildcard blocks, `Content-Signal`); deductions match the skill |
| llms.txt | `llmstxt.test.ts` | Tiers 0/30/50/70/90+; generated file validates against our own validator |
| Schema | `schema.test.ts` | Detection of nested/`@graph` JSON-LD; required-property errors; generated LocalBusiness validates |
| Scoring | `score.test.ts` | Weights sum to 1; unknown checks excluded; category with nothing measured has no score; composite equals the skill formula |
| **Golden parity** | `scripts/geo-parity.ts` + `lib/seo-geo/__fixtures__/` | For ≥ 6 saved HTML snapshots (a local-service site, a SaaS, an e-commerce shop, a publisher, a blocked/403 site, one of our own Website Builder sites before and after Part A), our composite is within **±5** of the skill's `/geo audit` output and every category within **±10**; run when the pinned commit changes. The repo's `examples/electron-srl.com-audit.json` is the reference shape |
| SSR | `ssr-detect.test.ts` (mirrors `tests/test_fetch_page_ssr.py`) | Empty-shell page flagged; server-rendered page passes |
| Part A | `lib/websites/__tests__/seo.test.ts`, `lib/link-in-bio/__tests__/serving.test.ts` (extend) | Metadata/JSON-LD from a doc; `?page=` 308; `/about`, `/robots.txt`, `/sitemap.xml`, `/llms.txt` rewrites for a live custom domain; unpublished → 404; nothing leaks across workspaces |
| API/security | `lib/__tests__/route-coverage.test.ts` | New routes are wrapped in `ownerRoute`/`publicRoute`; SSRF cases (private IP, `localhost`, credentials in URL, non-80/443 port) refused |
| Metering | `lib/credits/__tests__` (extend) | Charge before, refund on failure, quota exhaustion message |
| Fixes | `fixes/__tests__/*.test.ts` | Each recipe's `apply` is pure and idempotent; AI text containing links/markup/foreign phone numbers is cleaned; a stale `baseRev` returns "changed" instead of overwriting |
| Agents | `lib/agents/__tests__` (extend) | New overlay agents produce built-in behaviour with a pristine seeded version |
| UI | Vitest + RTL; `npm run e2e:parity` | Picker lists sites; report renders with partial data; locked→open card; one new screenshot each for home and report |
| Manual | Dev server, desktop + mobile ≤ 400px | Scan a Website Builder site before/after Part A; apply fixes; publish; re-scan; open the share link logged out |

**Before finishing (CLAUDE.md):** `npx tsc --noEmit -p .`, relevant Vitest files, then open `/seo-geo` and `/site/<slug>` in the dev server.

### 9.1 Using the skill during QA (D2)
1. Install the skill where Claude Code runs. On Windows the README requires **Git Bash** (`install-win.sh`); it creates a venv at `~/.claude/skills/geo/.venv` and does not touch system Python.
2. Run `/geo audit <url>` and `/geo schema`, `/geo crawlers`, `/geo llmstxt` on the parity set; save each JSON next to the fixture.
3. Compare to our scanner with `scripts/geo-parity.ts`; investigate any score outside tolerance (usually a rubric mismatch to fix in our port, occasionally a legitimate difference to document).
4. After optimizing, run `/geo audit` on the *published* result as an independent check that the real-world score rose, not just ours.

---

## 10. Files touched

| New | Changed |
|---|---|
| `lib/seo-geo/{fetch,citability,crawlers,llmstxt,schema,schema-templates,technical,content,brand,platforms,score,actions,guidance,narrative,scan,store}.ts`, `NOTICE.md` | `lib/tool-library/catalogue.ts` (activate tile) + its test |
| `lib/seo-geo/fixes/*.ts` | `lib/nav/registry.ts`, `app/(console)/layout.tsx` (nav + icon if needed) |
| `lib/seo-geo/__tests__/*`, `__fixtures__/*`, `scripts/geo-parity.ts` | `proxy.ts` (console prefixes, reseller allow-list) |
| `app/(console)/seo-geo/{page,[id]/page}.tsx` | `lib/admin/access.ts` (switch, page/API maps, quotas) |
| `components/seo-geo/*` (home, picker, report, drawer) | `lib/white-label/tools.ts` (`CLIENT_DENIED_PAGES`, `accessFor`) |
| `app/api/seo-geo/**`, `app/api/seo-report/[slug]/route.ts`, `app/seo-report/[slug]/page.tsx` + CSS | `lib/credits/store.ts` (prices, labels) |
| `app/api/site/[slug]/seo/[file]/route.ts` | `components/builder/model.ts` (`PageDoc.seo`, `FunnelDoc.site`, `migrateDoc`) |
| `app/site/[slug]/[[...page]]/page.tsx` | `app/site/[slug]/page.tsx` (server component), `components/websites/public-site.tsx` (props, path navigation) |
| `lib/websites/seo.ts` (metadata + JSON-LD from a doc) | `components/websites/website-editor.tsx` (SEO + Business panels, Publish badge), `lib/websites/{ai-plan,plan-to-doc,templates,neon-gym-template}.ts` (default SEO) |
| Agent defs/seed for `seo-geo-content-judge`, `seo-geo-fix-writer` | `lib/link-in-bio/serving.ts` (custom-host rules), `lib/agents/{defs,use}.ts`, `lib/cron/tick.ts` (Phase 6 optional) |

No database migration is needed (documents are stored through `ambientDoc`). New environment variables: none required; reuse the existing model keys and the optional `PAGESPEED_API_KEY` already read by `checkTechnical` in `lib/ai-audit/crawl.ts`.

---

## 11. Risks and open questions

| # | Risk / question | Mitigation or default |
|---|---|---|
| R1 | `DocRenderer` may use browser-only APIs at render time, blocking SSR | Phase 0 spike; guard offending elements with the mounted-flag rule; worst case, pre-render a semantic HTML snapshot (headings, text, lists, FAQ, images) for crawlers and hydrate the interactive layer after |
| R2 | Custom-domain routing changes can break existing sites/Link-in-Bio | Extend `serving` tests first; change only the `kind: "site"` branch; keep Link-in-Bio behaviour untouched |
| R3 | Port drift from upstream (`/geo update` changes weights) | Pin the commit; parity script is the alarm; update deliberately |
| R4 | Brand scanner depends on third-party sites (Reddit, YouTube, LinkedIn restrict anonymous access) | v1 measures Wikipedia/Wikidata and on-site `sameAs`; the rest is `unknown` and excluded from the score (never guessed). Revisit with a licensed data source or a sidecar (D3) |
| R5 | AI-citation outcomes can't be guaranteed or measured from outside | Copy says "readiness"; optional later feature: sample real prompts through connected models and record whether the brand appears (clearly separate from the score) |
| R6 | Platform-subpath sites rank poorly regardless of content (F8) | Report states it plainly with the custom-domain fix as a top action; scores are still computed |
| R7 | Stored scans can bloat the workspace document | Cap scans; store only best/worst passages, truncated; drop page text after scoring |
| R8 | AI cost | Quick scans use no model; Full scans make two structured calls; fixes are metered per batch |

**Decisions I need from you** (defaults above if you don't change them):
1. Port to TypeScript (D1) vs. a Python sidecar (D3)?
2. Reseller-only in v1 (D7), or sell to white-label clients straight away?
3. Credit prices in §7.3 OK?
4. Is it fine to ship Phase 1 (crawlable sites) before the scanner, as its own release?
5. Should "Draft scan" (D4) be in v1, or only Live scan?

---

## 12. Acceptance checklist
1. A published Website Builder site returns real HTML (title, description, one H1, JSON-LD) on first response; `?page=` redirects; custom-domain inner pages, robots, sitemap, llms.txt work; unpublished sites 404.
2. Tool Library → Tools shows **SEO, AEO & GEO Optimizer** as open; it lists the reseller's Website Builder sites and accepts any URL.
3. A scan finishes with SEO, AEO and GEO scores, six categories, five platforms, a prioritized plan, and every unmeasurable item marked "not measured".
4. Scores match the skill's reference output on the golden set within the stated tolerances.
5. The report can be shared by link, printed to PDF and downloaded as Markdown, with the reseller's contact footer.
6. "Fix with AI" proposes changes, nothing is applied without acceptance, nothing is published automatically, text never contains invented facts or foreign contact details, and a stale revision is refused cleanly.
7. Re-scan after publishing shows a higher score and the checks that changed.
8. Credits and quotas are charged and refunded correctly; non-owners and white-label clients are refused; SSRF cases are refused.
9. `npx tsc --noEmit -p .`, `npm test`, `npm run e2e:parity` pass; checked in the dev server on desktop and mobile.

---

## 13. Sources
- Skill repository (fork): https://github.com/CluvexAI/geo-seo-claude — commit `d5535343743332cb9e34085bf01f07ea54871b20`; upstream named in its README: `zubair-trabzada/geo-seo-claude`; MIT license.
- Skill files used: `geo/SKILL.md`, `docs/scoring-methodology.md`, `skills/geo-audit`, `geo-citability`, `geo-crawlers`, `geo-llmstxt`, `geo-schema`, `geo-technical`, `geo-content`, `geo-brand-mentions`, `geo-platform-optimizer`, `geo-report`, `geo-compare`, `agents/*`, `scripts/*.py`, `schema/*.json`, `white-label/`, `examples/`.
- Next.js (this repo's version) docs to read before coding, under `node_modules/next/dist/docs/01-app/`: `03-api-reference/04-functions/generate-metadata.md`, `03-api-reference/03-file-conventions/01-metadata/robots.md`, `…/sitemap.md`, `02-guides/json-ld.md`.
