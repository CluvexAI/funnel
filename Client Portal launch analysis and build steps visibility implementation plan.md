# Client Portal launch — make the analysis and build steps visible, one by one

Status: plan (nothing in this file is implemented yet)
Area: Owner Dashboard → Client Portals → **+ New Client Portal** → *Create Client Portal*
Reference screenshots: `busine.jpg` (build progress) and `scan-business.jpg` (portal audit / analysis)

## 1. Goal

Before a Client Portal is launched the reseller must **see**, step by step, that the AI employee analysed the business (Google listing, website, web, competitors) and then watch the portal being built. Each step must tick only when it has really finished, and the findings must stay on screen long enough to read.

### Target experience

**Screen A — "Analysing {business}…"** (like `scan-business.jpg`)
- Header: `PORTAL AUDIT` tag, business name, `{Google category} · {city}`.
- Badges: `No Online Portal` / `Has website`, `★ 4.4 (103 reviews)`, `Has phone`.
- Progress bar ("BUILDING YOUR REPORT") and steps that tick one at a time:
  1. Checking online presence (Google Business Profile + website)
  2. Searching the web for what they offer
  3. Scoring competitors nearby
  4. Finding revenue gaps
  5. Writing the portal proposal (what will and will not be included)
- Each finished step shows its finding (e.g. "Beauty salon", "No website", "3 competitors within 2 km").

**Screen B — "Building your portal"** (like `busine.jpg`)
- Chip: `{Category} · {business}`; "Credits used" chip; progress bar with %.
- Steps ticking from real server state: Analyzing your business → Understanding your store → Building your storefront → Stocking your products → Applying theme & branding → Setting up ordering → Finalizing & publishing.

## 2. What exists today (verified in the code)

| Piece | State |
|---|---|
| `lib/client-portals/business-profile.ts` | 360° research (Google category, website, web) → what the business offers / doesn't. Works, but returns one result at the end. |
| `POST /api/client-portals/analyze` | One request, one response. No per-step progress. |
| `components/client-portals/launch-progress.tsx` | Draws both screens, but progress is a **timer**, and all analysis steps flip to ✓ at once when the single request returns. |
| `create-wizard.tsx` `submit()` | analyze → wait ~1.8 s → `POST /api/client-portals` (one blocking request). No real build steps. |
| `lib/client-portals/magic.ts` + `GET /api/client-portals/create-jobs/:id` | **Already has real per-stage job tracking** (analyze, classify, research, core, storefront, catalogue, theme, ordering, channels, verify) — but only the prompt-based flow / test page (`magic-test.tsx`) uses it, not the wizard. |

## 3. Why the steps are not visible (root causes)

1. **The overlay is hidden behind the wizard.** `LaunchProgress` uses `z-index: 1000`; the wizard `Modal` uses `z-index: 9000` and stays mounted. The overlay renders *under* it. (Most likely the main reason you see nothing.)
2. **Analysis is one request**, so steps cannot truly tick one by one; they all complete together.
3. **Findings are shown for ~1.8 s** and then replaced by the build screen.
4. **Build progress is an estimate** (timer), not the real stages, and there is no "Credits used" chip.
5. **Competitor scoring and revenue gaps do not exist** in the analysis, so the steps in `scan-business.jpg` cannot be shown honestly yet.
6. Two creation paths exist (wizard vs prompt/magic) with different progress behaviour.

## 4. Design

### 4.1 Stage-based analysis job (real, pollable)
Reuse the pattern of `createJobs` / `create-jobs/:id`.

- `POST /api/client-portals/analyze` → starts a job, returns `{ jobId }` immediately.
- `GET /api/client-portals/analyze/:jobId` → `{ status, stages[], profile?, badges }`.
- Each stage = `{ id, label, status: pending|running|done|skipped|failed, detail, startedAt, finishedAt }`.
- Runner `lib/client-portals/analysis-job.ts` executes the stages in order and writes each result as it completes (in-memory job store like `analysis-cache.ts`, 10-minute TTL, keyed by job id and idempotency key):

| Stage id | Work | Source |
|---|---|---|
| `presence` | Google Business Profile (category, phone, website, rating, reviews) | `fetchGmbDetailed` |
| `website` | Read menu / services pages | `fetchWebsiteText` |
| `web` | What the business offers / doesn't | Perplexity + Claude synthesis (existing) |
| `competitors` | Nearby businesses of the same Google category (Places *Nearby/Text search*, radius ~3 km): count, average rating | new `fetchCompetitors()` |
| `gaps` | Rule-based: no website, few reviews, rating below local average, no online ordering | pure function, unit-tested |
| `proposal` | Final `BusinessProfile` + "will include / won't include" lists | existing profile + `groundingText` |

- Every stage is time-boxed (6–9 s) and failure-tolerant: a failed stage becomes `skipped` with a reason; the launch is never blocked.
- The finished profile is stored with the job and reused by the launch (replaces the `takeAnalysis(idempotencyKey)` hand-off).

### 4.2 Real build job for the wizard
- Extend `MagicInput` so `startMagicCreate`/`executeMagicJob` accept the wizard's explicit fields (snapshot, category, address, phone, website, owner, slug, code digits, sample-data flag) in addition to the free-text prompt.
- `POST /api/client-portals` (wizard) returns `{ jobId }` right away and runs `executeMagicJob` in the background (Next.js `after()`), exactly like `/api/client-portals/magic`.
- The UI polls `GET /api/client-portals/create-jobs/:jobId` (already exists) and renders the real stages; "Credits used" comes from `job.dueCredits`/billing.
- Keep idempotency: the same key returns the same job.

### 4.3 One shared progress UI
- `components/client-portals/stage-progress.tsx`: renders a list of `{label, status, detail}` + progress bar. Used by Screen A, Screen B and `magic-test.tsx`.
- `launch-progress.tsx` becomes a thin wrapper: phase `analysis` → phase `build`.
- Rendered through a **portal to `document.body`** with `z-index` above the Modal (≥ 9500), and the wizard Modal is hidden (not unmounted) while it shows.
- Minimum dwell: a step is displayed as "running" for ≥ 600 ms even if it finishes instantly, so the reseller can follow it. After the last analysis step the findings stay until the reseller clicks **Continue** (or auto-continue after 4 s with a visible countdown and a *Pause* control).
- Accessibility: `role="status"`, `aria-live="polite"`, reduced-motion respected.

## 5. Implementation phases

**Phase 0 — quick visibility fix (≈ 0.5 h)**
- Render `LaunchProgress` via a portal with a higher z-index and hide the wizard Modal while it runs.
- Keep findings visible until *Continue*.
- Acceptance: clicking *Create Client Portal* shows Screen A on top of everything.

**Phase 1 — analysis job (≈ 1 day)**
- `analysis-job.ts`, `fetchCompetitors()`, `computeGaps()`; routes `analyze` (start) and `analyze/[jobId]` (poll); route-coverage compliance (`ownerRoute`).
- Unit tests: each stage success / failure / timeout; gaps rules; job TTL.

**Phase 2 — Screen A wired to the job (≈ 0.5 day)**
- `stage-progress.tsx`; poll every 500 ms; badges from `badges`; findings per step.

**Phase 3 — real build steps for the wizard (≈ 1 day)**
- Extend `MagicInput`; wizard POST returns `jobId`; Screen B polls `create-jobs/:jobId`; credits chip; error state with *Retry* (fresh idempotency key).
- Tests: wizard path creates a portal with sample data grounded in the profile; replay returns the same job.

**Phase 4 — polish and verification (≈ 0.5 day)**
- Mobile layout, reduced motion, timeouts copy ("Taking longer than usual…").
- Playwright screenshots of both screens (`npm run e2e:parity`) compared to `busine.jpg` / `scan-business.jpg`.

## 6. Files

New: `lib/client-portals/analysis-job.ts`, `lib/client-portals/competitors.ts`, `app/api/client-portals/analyze/[jobId]/route.ts`, `components/client-portals/stage-progress.tsx`, tests in `lib/client-portals/__tests__/`.
Changed: `app/api/client-portals/analyze/route.ts`, `app/api/client-portals/route.ts`, `lib/client-portals/magic.ts`, `components/client-portals/launch-progress.tsx`, `create-wizard.tsx`, `magic-test.tsx`, `api.ts`.
Retired: `analysis-cache.ts` (replaced by the job store).

## 7. Risks and decisions

- **Google key**: competitor search and ratings need a *server* key with Places API (New) enabled; without it those steps show "skipped" with the reason, and the rest still works.
- **Cost / quota**: one analysis = ~3 Places calls + optional Perplexity + one Claude call. Keep the rate limit (20/min) and cache by business name + city for 24 h.
- **Honesty**: never tick a step that did not run; skipped steps are shown as skipped.
- **Background execution**: in-memory jobs are lost on server restart — the UI shows "interrupted, please retry" (same stale-job rule as `STALE_JOB_MS` in `magic.ts`).
- **Decision needed**: auto-continue after the findings (4 s) or wait for a *Continue* click.

## 8. Acceptance criteria

1. Clicking *Create Client Portal* immediately shows Screen A above the wizard.
2. Steps appear and tick one at a time, each with its real finding; skipped steps say why.
3. Badges show Google category, rating/reviews, phone and website status from real data.
4. Findings remain readable before the build starts.
5. Screen B steps follow the real build stages and end only when the portal exists; credits used is shown.
6. A failed analysis step never blocks the launch; a failed build shows the error and a working *Retry*.
7. `npx tsc --noEmit -p .` and the relevant Vitest files pass; Playwright screenshots match the references.
