# SEO, AEO & GEO Optimizer × open-seo: Redesign and Integration Plan

Status: proposal · Date: 2026-12-19 · Scope: Tool Library → "SEO, AEO & GEO Optimizer" (`/seo-geo`) in `cluvexfunnel`, with features of `open-seo` built in.

---

## 1. Executive summary

The Optimizer today is a strong **on-page / AI-readiness auditor** (scan → scores → fixes → report), but it has **no market data layer**: no rank tracking, no backlinks, no competitor view, no real AI-answer monitoring, no Search Console. open-seo is the opposite: a **data-rich research and monitoring suite** (keywords, rank tracking, backlinks, domain overview, AI visibility, GSC/GA4, site audit) with little of cluvex's *fixing* side (apply changes to a Website Builder site, content studio, white-label share reports).

The two stacks are **not mergeable at code level** (Next.js + InsForge + JSON documents vs TanStack Start + Cloudflare Workers + D1/Postgres + Drizzle + Better Auth). Recommendation:

> **Port, don't embed.** Re-implement open-seo's feature set natively inside cluvex, reusing open-seo's DataForSEO client logic and schemas as the reference (both MIT), and keep cluvex's auth, workspaces, credits, white-label and Website Builder as the spine. Keep an optional self-hosted open-seo sidecar only as a Phase 0 spike / fallback for heavy crawling.

Result: one tool with a **Find → Fix → Track** loop: research (open-seo data) → fix (cluvex fixes/content/page optimizer) → track (rank + AI visibility over time) → report (white-label).

---

## 2. Current state: SEO, AEO & GEO Optimizer (cluvexfunnel)

**Registration:** `src/lib/tool-library/catalogue.ts` (key `seo-aeo-geo`, href `/seo-geo`, group `visibility`); `src/lib/white-label/tools.ts` (access key `seo-geo`); credits in `src/lib/credits/store.ts`; monthly re-scan hook in `src/lib/cron/tick.ts` (`runMonthlyRescans`).

**Routes / UI** (`src/app/(console)/seo-geo/…`, components in `src/components/seo-geo/`): home (scan + history), `[id]` report, `generate` (rank-kit / keywords), `pages` (Page Optimizer), `content` (Content Studio), `technical` (robots/llms.txt workbench), `toolkit`, `guide`, `learn`. Public report: `/seo-report/[slug]`.

**API** (`src/app/api/seo-geo/…`): scans, fixes (+apply to Website Builder), share, draft, keywords, pages, content (+to-page), technical, playbook, rank-kit. All wrapped in `ownerRoute`, throttled, and charged through `metered()`.

**Engine** (`src/lib/seo-geo/`, ~10k lines incl. tests/fixtures):

| Module | Role |
|---|---|
| `scan.ts`, `draft.ts` | Crawl public site (≤10 / 25 pages) or score a Website Builder draft with no network |
| `checks.ts`, `score.ts`, `types.ts` | One set of checks tagged `seo/aeo/geo`; deterministic 0–100 scores; 6 categories; 5 platform scores |
| `citability.ts`, `ssr.ts`, `crawlers.ts`, `llmstxt.ts` | Ported (MIT) from the GEO-SEO skill, parity-tested (`NOTICE.md`) |
| `fixes.ts` | Typed `Change` patches applied to a Website Builder site only after the owner accepts |
| `page-optimizer/`, `content/`, `rank-kit/`, `keywords/`, `technical/`, `playbook/` | Per-page checks, AI content drafts, ranking copy, keyword plan, robots builder, guided playbook |
| `store.ts` | `ambientDoc("seo-geo-scans")` per workspace, max 50 scans, in-process background work + polling |

**Existing partial data layer:** `src/lib/ai-audit/dataforseo.ts` (domain signals) and `seo-geo/keywords/live.ts` (keyword suggestions, one endpoint, 7-day in-memory cache) already call DataForSEO with `DATAFORSEO_LOGIN/PASSWORD`.

**Conventions that constrain the design:** `ambientDoc` stores per workspace; `ownerRoute`/`publicRoute` enforced by `route-coverage.test.ts`; slugs unique via `slugs/registry.ts`; credits charged *before* work and refunded on failure; Next.js 16 breaking changes (read `node_modules/next/dist/docs/` first); `tsc --noEmit` + Vitest before finishing.

### Gaps (what open-seo can fill)
1. No keyword research beyond one suggestion call and idea generation.
2. No rank tracking or SERP view (no history of positions).
3. No backlinks / referring domains / competitor analysis (only a "domain strength" number).
4. GEO score is **inferred from site readiness**; there is no measurement of whether AI engines actually mention/cite the brand.
5. No Google Search Console / GA4 integration (real clicks, impressions, queries).
6. Crawl is shallow (≤25 pages, in-process, 50 s deadline, state in JSON docs) so no scheduled full-site audits with issue history.
7. Scans stored as one JSON doc (cap 50) so poor for time-series.

---

## 3. open-seo codebase analysis

**What it is:** MIT-licensed (© Ben Senescu) "open-source Semrush/Ahrefs alternative", pay-per-use on a DataForSEO key, with a hosted MCP server and agent skills. v0.1.36.

**Stack:** TanStack Start (React 19, Router, Query, Form) · Cloudflare Workers (D1, KV, R2, Durable Objects, Workflows; second "audit" Worker) · Drizzle ORM with **dual dialect** (SQLite/D1 and Postgres: `drizzle/sqlite.config.ts`, `drizzle/pg.config.ts`) · Better Auth (orgs, invitations, API keys, OAuth for MCP) · Autumn/Stripe billing · pnpm · Vitest/Playwright · Zod 4 · standalone Docker self-host mode (`compose.yaml`, `src/standalone-server.ts`).

**Layering:** TanStack server function (`src/serverFunctions/*`) → service (`src/server/features/*/services`) → repository. UI in `src/client/features/*`.

**Feature modules (`src/server/features`) and DB schemas (`src/db`):**

| Feature | Notes | Schema |
|---|---|---|
| keywords | research, suggestions, saved keywords + tags, cached metrics | `app.schema.ts` (`savedKeywords`, `keywordMetrics`, tags) |
| domain | domain overview, ranked keywords, top pages | (live DataForSEO) |
| rank-tracking | configs, keyword sets, scheduled runs, snapshots | `rankTrackingConfigs/Keywords`, `rankCheckRuns`, `rankSnapshots` |
| backlinks | summary, profile, referring domains, snapshots | `backlinkSnapshots` |
| audit | crawler (own Worker), schedules, pages, issues, Lighthouse | `audit.schema.ts` (`audits`, `auditPages`, `auditIssues`, `auditSchedules`, `auditLighthouseResults`) |
| ai-visibility / ai-search | track prompts across LLMs, runs, observations, sources, brand matching, trend, scheduled runs | `ai-visibility.schema.ts` (`aiTrackers`, `aiPrompts`, `aiRuns`, `aiObservations`, `aiSources`, `aiMatches`) |
| gsc / ga4 / plausible / posthog / umami | analytics connections + search performance reports | `gsc.schema.ts`, `ga4.schema.ts` |
| local-seo | local rank grid, Google Business data | `local-seo.schema.ts` |
| indexnow | instant URL submission | none |
| reports / embeds / weekly-report | shareable reports, templates, scheduled email | `reports.schema.ts`, `embeds.schema.ts` |
| mcp | ~60 tools, OAuth/API-key auth, widgets | n/a |

**Reusable core:** `src/server/lib/dataforseo/*` (client, envelope/status+billing parsing, pricing table, labs, serp, backlinks, ai, ai-tracking, lighthouse, google-ads, business, filters, request-slots). It is typed, tested, and meters cost per call. This is the highest-value asset.

**Hard-to-reuse parts:** Cloudflare bindings (D1/KV/DO/Workflows), TanStack server functions, Better Auth organizations, Autumn billing, Every App gateway mode, Optic/shadcn-on-Base-UI components (different design system from cluvex CSS variables).

**Licence:** MIT: copying/adapting code is permitted if the copyright + licence notice is kept. Mirror the existing `src/lib/seo-geo/NOTICE.md` pattern.

---

## 4. Integration options

| | A. Iframe / link-out to hosted or self-hosted open-seo | B. Sidecar service behind a cluvex adapter | **C. Native port (recommended)** | 
|---|---|---|---|
| Effort | Days | 3–5 weeks | 8–12 weeks (phased) |
| "Seamless" | No (second login, second design, no white-label) | Mostly (BFF hides it) | Yes |
| Multi-tenant fit (reseller workspaces) | Poor | Needs workspace→project mapping + API-key mgmt | Native (`ambientDoc`, `ownerRoute`) |
| Credits / billing | Separate (Autumn) | Must reconcile two ledgers | Native `metered()` |
| White-label share reports | No | Partial | Yes |
| Ops cost | Low | Extra service, DB, Cloudflare/Docker | None extra |
| Upgrade path from upstream | Easy | Easy | Manual cherry-pick |
| Risk | Brand/UX | Auth + data-sync complexity | Larger build |

**Decision:** C, with a time-boxed **Phase 0 spike of B** only to compare crawl quality; drop it if native crawl meets the bar. B remains the fallback for site-audit crawling if the native crawler proves too heavy for the Next.js runtime.

---

## 5. Target product design

### 5.1 Information architecture (redesign)

Replace the current flat button row on `/seo-geo` with a **project-centric workspace** (one project = one website), left sub-nav:

1. **Overview**: one dashboard: SEO / AEO / GEO scores, trend, rank movers, AI mentions, top actions, GSC clicks.
2. **Audit**: existing scan + new scheduled site audit (issues by severity, page table, Lighthouse).
3. **Keywords**: research, saved lists/tags, clusters (existing money-keyword plan + live metrics).
4. **Rankings**: rank tracker (+ local grid later), competitors, SERP snapshot.
5. **Backlinks**: summary, referring domains, gap.
6. **AI Visibility**: tracked prompts × engines (ChatGPT, Gemini, Perplexity, AI Overviews), mention/citation share, sources, trend. This feeds the **measured** GEO score.
7. **Fix**: existing Fixes, Page Optimizer, Content Studio, Technical workbench (robots/llms.txt), IndexNow.
8. **Reports**: white-label share links (`/seo-report/[slug]`), scheduled email, PDF.
9. **Connections**: Google Search Console / GA4, domain, competitors, market (country/language).
10. **Learn / Playbook**: existing.

Mapping SEO / AEO / GEO onto the data: **SEO** = audit + rankings + backlinks + GSC; **AEO** = answer-block/FAQ/schema checks + featured-snippet/PAA presence from SERP data; **GEO** = readiness checks (today) **+ measured AI visibility** (new).

### 5.2 Scoring evolution
Keep deterministic scoring. Add a `measured` input set to `scoreAll`:
- GEO = existing readiness blend, with the *Brand mention* sub-score upgraded from Wikidata-only to **AI mention share** from AI Visibility runs (`NOTICE.md` item 5 documents this gap).
- Show "Readiness" vs "Measured" as two labelled numbers; never invent a measured value when no run exists (matches the repo's "not measured" principle).

---

## 6. Feature mapping: open-seo → cluvex

| open-seo feature | Cluvex destination | Approach |
|---|---|---|
| DataForSEO client (`lib/dataforseo/*`) | `src/lib/seo-geo/providers/dataforseo/` | Port + Zod-validate; unify with `ai-audit/dataforseo.ts` and `keywords/live.ts` (replace them) |
| Keyword research / suggestions / saved keywords | Keywords tab | Port services; persist in new tables (see §7) |
| Domain overview, ranked keywords, top pages | Overview + Keywords | Port; replaces "domain strength" only number |
| Rank tracking (+ scheduler) | Rankings tab + cron | Port; run from `cron/tick.ts` step, not Workers cron |
| Backlinks | Backlinks tab | Port |
| AI Visibility | AI Visibility tab; feeds GEO score | Port prompts/runs/observations/matching; schedule via cron |
| Site audit crawler | Audit tab | Extend `scan.ts` to a queued, resumable crawler (or sidecar B) |
| Lighthouse | Audit | Replace the Google PageSpeed call or keep both; cache |
| GSC / GA4 | Connections + Overview | OAuth via existing Google auth (`002_google_auth.sql`, `social-connect`); port `gscClient` |
| Local SEO grid | Phase 5 (optional) | Maps to local-business resellers |
| IndexNow | Fix tab | Small; port |
| Reports / embeds / weekly email | Reports | Rebuild on `/seo-report` + existing email + branding contact |
| MCP tools + skills | Agents | Expose as tools in `src/lib/agents` (plugins-extra) so Cluvex agents can use SEO data |
| Better Auth / orgs / Autumn billing | **Not ported** | Replaced by cluvex auth, workspaces, `metered()` |

---

## 7. Data model and storage

Today: JSON docs via `ambientDoc` (fine for ≤50 scans, **not** for rank snapshots, observations, backlink history).

Plan: add relational tables in InsForge Postgres via new files in `migrations/` (continue the numbering), accessed with `@insforge/sdk` (inserts take arrays). Keep per-workspace isolation explicit with a `workspace_id` column on every table and enforce it in one repository helper (open-seo's review guidelines call tenant scoping a hard invariant; do the same).

Proposed tables (names indicative; derive columns from open-seo's Drizzle schemas, which are already dialect-neutral):

- `seo_projects` (workspace_id, host, site_id?, market, language, competitors[])
- `seo_keywords`, `seo_keyword_tags`, `seo_keyword_metrics` (cached, with fetched_at)
- `seo_rank_configs`, `seo_rank_keywords`, `seo_rank_runs`, `seo_rank_snapshots`
- `seo_backlink_snapshots`
- `seo_audits`, `seo_audit_pages`, `seo_audit_issues`, `seo_audit_schedules`
- `ai_trackers`, `ai_prompts`, `ai_runs`, `ai_observations`, `ai_sources`, `ai_matches`
- `seo_google_connections` (encrypted tokens), `seo_gsc_snapshots`
- `seo_usage_ledger` (provider cost USD per call → credits, for margin reporting)

Existing `SeoScan` JSON stays readable; a one-time lazy migration links old scans to a `seo_projects` row by host. Retention/cleanup jobs follow the existing `retention` cron step.

---

## 8. Backend architecture

```
UI (Next.js client components)
  └─ /api/seo-geo/** (ownerRoute, throttle, metered)
       └─ src/lib/seo-geo/<feature>/service.ts      ← business logic (pure where possible)
            ├─ repository.ts                         ← InsForge tables, workspace-scoped
            └─ providers/dataforseo/*                ← ported client, one metering seam
cron/tick.ts → rank runs, AI visibility runs, scheduled audits, monthly rescans, GSC sync
```

Rules to carry over from open-seo (they fit cluvex too): service → repository layering; Zod at trust boundaries; **one metering seam** where provider USD becomes credits; free-to-collect async tasks (DataForSEO task GET) are not billed twice.

Long jobs: cluvex runs background work in-process (`startScan`) and marks stale scans failed after 6 minutes. Rank/AI/audit runs need **resumable** state (run row + status + cursor) so a restart does not lose work; use DataForSEO's task_post / task_get where available (open-seo already does this) rather than holding requests open.

Reuse, don't duplicate: `net/safe-fetch` for all fetches; `credits/meter.ts` for charges; `workspace-quota` for caps; `slugs/registry` for share links; `admin/audit` for quota refusals.

---

## 9. Credits, pricing and margin

Current prices (`DEFAULT_PRICES`): scan 5, deep scan 15, fix 10, content 8, page 2, techcheck 2, keywords 5.

Add priced actions (credits are placeholders; set after measuring real DataForSEO cost per call):

`seo-geo-keyword-research`, `seo-geo-domain-overview`, `seo-geo-backlinks`, `seo-geo-rank-check` (per keyword-batch), `seo-geo-ai-run` (per prompt×engine), `seo-geo-audit-full` (per page tier), `seo-geo-gsc-sync` (free).

Mechanics:
- Quote cost **before** run (open-seo has `estimate-rank-tracker-cost`, `aiVisibilityCost`; port these), charge via `metered()` with `units`.
- Record provider USD in `seo_usage_ledger` to verify margin per workspace.
- Scheduled runs (rank, AI) must respect workspace quota and a **monthly credit cap per tracker**; pause with a clear state when balance is insufficient, never silently overspend.
- One platform-level DataForSEO key (`DATAFORSEO_LOGIN/PASSWORD`, already in `.env.example`). Optional later: reseller BYO key.

---

## 10. Auth, white-label and sharing

- Everything stays behind `ownerRoute(..., ["admin","reseller"])`; public views only through `publicRoute` + `/seo-report/[slug]`.
- Extend the public report with Rankings, AI Visibility and Backlinks sections, branded from Settings → Branding (existing `brandContactFor`). Public shapes must expose derived data only (no provider raw payloads, no costs).
- Add the new tabs to `white-label/tools.ts` `access` so resellers can toggle sub-features per client.
- Google connection tokens: encrypt at rest (open-seo's `apiKeyEncryption.ts` is a reference), never return them to the client.

---

## 11. Phased implementation plan

Estimates assume one full-stack engineer familiar with the repo; parallelisable after Phase 1.

### Phase 0: Spike and decisions (3–5 days)
- [ ] Run open-seo locally (`docs/LOCAL_DEVELOPMENT.md`, Docker mode) with a DataForSEO sandbox/test key; capture real response samples and per-call costs.
- [ ] Spike: sidecar crawl quality vs `scan.ts` on 5 representative sites.
- [ ] Decide: native crawler vs sidecar for Audit. Decide BYO-key policy. Confirm DataForSEO plan limits.
- Exit: written decision + cost table for §9.

### Phase 1: Foundation (1–1.5 weeks)
- [ ] `providers/dataforseo` ported from open-seo (client, envelope, pricing, labs, serp) with its unit tests adapted; delete duplicate calls in `ai-audit/dataforseo.ts` and `keywords/live.ts` behind the new provider.
- [ ] Migration `0xx_seo_projects.sql` + repository helper enforcing `workspace_id`.
- [ ] `seo_usage_ledger` + metering seam; new credit keys and labels in `credits/store.ts`.
- [ ] `NOTICE.md` entry for open-seo (MIT, © Ben Senescu, pinned commit).
- [ ] New project-centric shell + sub-nav (`seo-geo/layout.tsx`), existing pages moved under it with **redirects from current URLs**.
- Exit: existing features unchanged and green; `tsc`, Vitest, `route-coverage` pass.

### Phase 2: Keywords + Domain overview (1.5 weeks)
- [ ] Keyword research/suggestions with volume, CPC, difficulty, intent; saved lists + tags; persistent metric cache (replace the in-memory 7-day Map).
- [ ] Domain overview (ranked keywords, top pages, traffic estimate); feeds `domainStrength` used by `keywords/plan.ts`.
- [ ] Wire into the existing money-keyword plan and Content Studio (one click "write this keyword").
- Exit: Keywords tab live; plan uses persisted measured data.

### Phase 3: Rank tracking + Backlinks (2 weeks)
- [ ] Rank tracker: configs, keyword sets, schedule (daily/weekly), snapshots, history chart, movers; cost estimate before enabling.
- [ ] Cron step in `cron/tick.ts` with idempotent run rows and held-workspace skip (mirror `runMonthlyRescans`).
- [ ] Backlinks summary/profile/referring domains with periodic snapshots.
- [ ] Competitors list per project; side-by-side position view.
- Exit: scheduled runs survive restarts; credit pause behaviour tested.

### Phase 4: AI Visibility, the GEO differentiator (2 weeks)
- [ ] Port prompt research, trackers, runs, observations, sources, brand matching, trend.
- [ ] Engines: start with what DataForSEO exposes (as open-seo does); label each engine honestly.
- [ ] Feed AI mention share into `scoreAll` as the measured brand/citation input; show Readiness vs Measured.
- [ ] AI Visibility panel in the public report.
- Exit: measured GEO shown only when a run exists; tests for "not measured" paths.

### Phase 5: Audit upgrade + Search Console (2 weeks)
- [ ] Resumable queued crawler (or sidecar per Phase 0), page/issue tables, schedules, issue diff between audits, Lighthouse.
- [ ] Reuse existing checks so audit issues and Fixes share one vocabulary (`Check` → `Action` → `Change`).
- [ ] GSC connection (OAuth), query/page reports, sync job; GA4 optional.
- [ ] IndexNow submit after Fixes are applied to a Website Builder site.
- Exit: scheduled audit on a 200-page site completes without a request timeout.

### Phase 6: Reports, agents, polish (1–1.5 weeks)
- [ ] Unified Overview dashboard; extended public report + PDF/print (`print-report.ts`); scheduled email digest.
- [ ] Expose SEO tools to Cluvex agents (`agents/plugins-extra.ts`) mirroring open-seo's MCP tool set.
- [ ] Optional: local rank grid for local-business resellers.
- [ ] Accessibility, empty/loading/error states, theme variables only (`--accent`, `--bg-panel`).

---

## 12. Testing and quality gates

- Port open-seo's provider/envelope/pricing tests; use recorded fixtures (like `__fixtures__/parity`) so CI never calls DataForSEO.
- Unit: scoring changes (measured vs not measured), cost estimation, metering refund-on-failure, tenant scoping (a workspace can never read another's rows; add an explicit cross-tenant test per repository).
- Route: `route-coverage.test.ts` must pass; throttle + input validation per route.
- Integration: cron step idempotency (run twice → one snapshot); restart mid-run → resumes or marks failed.
- UI: Playwright smoke for each tab; open each changed page in the dev server (repo rule).
- Every PR: `npx tsc --noEmit -p .`, relevant `npx vitest run <path>`, `npm run lint`.

---

## 13. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| DataForSEO cost overruns (scheduled jobs) | Margin loss | Pre-run estimates, per-tracker caps, ledger, pause-on-low-credits, aggressive caching |
| Single provider dependency / rate limits | Feature outage | Provider interface + request-slot limiter (port `request-slots`), clear degraded states |
| In-process background jobs lost on deploy | Half-finished runs | Run rows with status + resume; stale-run reaper |
| JSON-doc storage doesn't scale to time-series | Slow, 50-row caps | Relational tables (§7) |
| Cross-tenant data leak in new tables | Severe | Single scoped repository helper + cross-tenant tests |
| Porting drift from upstream open-seo | Missed fixes | Pin commit in `NOTICE.md`; quarterly diff review of `lib/dataforseo` |
| Scope creep (full Semrush clone) | Never ships | Phase gates; each phase independently shippable behind a tool-access flag |
| AI-engine results are non-deterministic | Confusing trends | Show sample counts and confidence; average over multiple runs; label as "measured sample" |
| Google OAuth verification / token storage | Launch delay | Start verification early; encrypt tokens; least-privilege read-only scopes |
| Legal: licence, scraping | Compliance | MIT notice kept; data via DataForSEO API, not scraping |

---

## 14. Open questions for the owner

1. One shared DataForSEO account (platform margin) or reseller BYO key, or both?
2. Target markets: is India (location 2356) still the default, or per-project market selection from day one?
3. Which phases are launch-critical: is AI Visibility (Phase 4) the headline?
4. Should end-clients (not only resellers) see Rankings/AI Visibility in client portals?
5. Is a sidecar acceptable operationally if Phase 0 shows the native crawler is insufficient?

---

## 15. Suggested first PRs

1. `docs`: this plan + Phase 0 findings.
2. `feat(seo-geo): dataforseo provider port + NOTICE` (no UI change).
3. `feat(seo-geo): project shell + redirects`.
4. `feat(seo-geo): keywords tab on persisted metrics`.

---

*Basis of this plan:* direct reading of `cluvexfunnel/src/lib/seo-geo`, API routes, UI, credits, cron and workspace code, and of `open-seo`'s `package.json`, `AGENTS.md`, README, `src/db/*.schema.ts`, `src/server/features/*`, `src/server/lib/dataforseo/*` and `src/server/mcp/tools`. Table/column designs, credit prices and effort estimates are proposals, not measurements. Internals of individual open-seo services (e.g. crawl algorithm, AI-engine coverage) were listed but not read line-by-line, so Phase 0 should verify them.
