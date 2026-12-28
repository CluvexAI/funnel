# LinkedIn Outreach: Google SERP collected by the OpenMausBot browser. Feasibility and implementation plan

Date: 2026-12-19. Status: plan only, nothing built. Based on reading the code in `E:\Adoll\cluvexfunnel` and `E:\Adoll\OpenMausBot` (branch `demo-browser-api`). OpenMausBot was not run for this plan.

## 1. Goal

When a reseller searches for LinkedIn prospects in Outreach, the Google search (`site:linkedin.com/in/ ...`) runs in the OpenMausBot browser, and OpenMausBot returns every organic result: **title (meta title), description (snippet), link**, plus position and page. Cluvex then reads, filters and saves the people exactly as it does today.

## 2. Verdict

**Technically feasible: yes. Safe as the only or default source: no.**

| Question | Answer |
|---|---|
| Can the pipeline take a new SERP source with little change? | Yes. One seam: `fetchSerp()` in `src/lib/outreach/serp-provider.ts`. Everything after it (agent reading, place filter, save to LinkedIn database, list, counters) already works on `{title, snippet, url}`. |
| Can OpenMausBot open Google and drive a search? | Yes for opening and typing (`goto`, `type`, `press`, `wait` exist in `server/demo-browser.ts`). |
| Can OpenMausBot hand back the results as data? | **Not today.** Its demo-browser API returns only a JPEG frame, `url`, `title`, `loginForm`, `blocker`. No page text or result list. A new "extract" call is needed (the engine already has `eval`, used internally for `READ_PAGE`). |
| Will Google serve results to a headless browser? | **Unreliable.** Expect a cookie/consent page and, quickly at any volume, `google.com/sorry/` (CAPTCHA). The code base already treats this as a hard stop (`rg-browser.ts`: "never solves or bypasses a CAPTCHA") and `serp-provider.ts` states Google "blocks that and forbids it". |
| Is it allowed? | Google's terms forbid automated queries of its result pages. It is a business and account-ban risk for the platform, not only a technical one. Public LinkedIn profile text is personal data (GDPR/CCPA): the legal basis selector in LinkedIn Search must stay. |
| Production fit | OpenMausBot is a second process (:8812 demo-browser, :8799 server). The Cluvex server must reach it. Its branch is uncommitted and the owner has not agreed to push it. |

**Recommendation:** build it as an **opt-in extra provider** ("OpenMausBot browser") behind the existing provider chain, off by default, low volume, with paid SERP APIs (Serpent, Decodo, Bright Data, Google CSE, DataForSEO) remaining first choice or automatic fallback. Never bypass a CAPTCHA; on a block, stop, pause and tell the user. Treat it as a "free, slow, best effort" lane, not the backbone.

## 3. What exists today (reuse, do not rebuild)

- **Query builder:** `buildQuery`, `googleUrl` in `src/lib/outreach/serp.ts`. Filters to Google operators in `serpFromFilters` and `planVariants` (`google-find.ts`, `serp-plan.ts`).
- **Provider chain:** `fetchSerp(q, page, env, fetchImpl, country, size)` returns `SerpFetch = {ok, items: SerpItem[{title, snippet, url}], provider}`; tries providers in order and merges errors.
- **Browser lane already present:** `rg-browser.ts` (Playwright/Chrome on recruitmentgeek.com, 2.5 s gap, 30-minute pause after a robot check, optional headed window so a person ticks the box). Switches: `OUTREACH_BROWSER_FALLBACK`, `OUTREACH_BROWSER_FIRST`, `OUTREACH_BROWSER_HEADED`. This is the pattern to copy.
- **After the SERP:** `enrichWithAgent` (LM Studio reads title and description), `captureProfiles`, `captureToDatabase`, `logSearch`, daily counter `OUTREACH_GOOGLE_SEARCHES_PER_DAY`. UI: `src/components/outreach/li-search.tsx`.
- **OpenMausBot link already built:** `src/lib/ai-meeting/demo-runner-omb.ts` (`ombConfig`, `ombStatus`, bearer key, `OPENMAUSBOT_DEMO_URL`, `OPENMAUSBOT_DEMO_KEY`), and OpenMausBot `server/demo-browser.ts` + `demo-browser-http.ts` (sessions, step, state, frame, egress gate, 45-minute idle close, max sessions, 600 calls/min).

## 4. Design

```
Outreach > LinkedIn Search (li-search.tsx)  -> runGoal / googleFind (google-find.ts)
      -> fetchSerp()  [serp-provider.ts]
           providers: serpent, decodo, brightdata, google-cse, dataforseo,
                      + "openmausbot" (new)           <-- this plan
      -> src/lib/outreach/omb-serp.ts (new)  -- HTTP, server to server, bearer key
      -> OpenMausBot :8812  /demo-browser/v1/sessions/:id/serp   (new route)
           headless browser, temporary profile, egress gate
           open google.com/search?q=...&hl=..&gl=..&start=..
           detect consent / sorry page -> return {blocked:"captcha"}
           else run the extractor -> [{position, title, snippet, url, displayUrl}]
```

Why a dedicated `serp` route and not a generic "eval" route: a generic page-eval endpoint would let anyone with the key run arbitrary script in a browser that sits inside the platform's network. A fixed, reviewed extractor limits the surface to "read the organic results of a Google results page".

### Contract (new, OpenMausBot)

`POST /demo-browser/v1/sessions/:id/serp` body `{ q, page, hl?, gl? }` (page counted from 0, start = page x 10).

Responses:
- `200 {ok:true, items:[{position, title, snippet, url}], page, hasNext}`
- `200 {ok:false, blocked:"captcha"|"consent"|"empty", error}` (never retried automatically)
- `422/502` with the existing error shape

The session stays open between pages of one search (same cookies, as a person browsing), closed after 90 s idle or at the end of the goal.

### Cluvex side

- New `src/lib/outreach/omb-serp.ts`: `ombSerpConfig()` (reuses `ombConfig`), `fetchOmbSerp(q, page, country)` returning `SerpFetch`. Pacing like `rg-browser.ts` (2.5 s minimum gap, one search at a time through a queue), a block pause (30 minutes after `captcha`), and a per-day cap `OUTREACH_OMB_SEARCHES_PER_DAY` (default 40, separate from the paid counter).
- `serp-provider.ts`: add `"openmausbot"` to `Provider`, `LABEL`, `serpProviders()` (only when `OUTREACH_OMB_SERP=1` and the key is set), and a branch in `fetchOne`. Ordering by env: `OUTREACH_OMB_SERP_FIRST=1` puts it first; default last, so it is used when paid services are not set up or fail.
- `google-find.ts`: nothing structural. The label map gets `openmausbot: "OpenMausBot (browser)"`; a browser lane search is not counted against the paid daily number.
- Language/location: pass `googleCountry(...)` as `gl` and `hl=en`, as the paid lanes do.
- Status for the UI: extend `status()` in `linkedin.ts` with `ombSerpSet`, `ombSerpReachable`, `ombSerpPausedUntil`; show a small chip in `li-search.tsx` ("OpenMausBot browser: ready / paused until 14:20 / not set up") using existing CSS variables.

### What "collect all SERP data" means here

Per result: position, page, meta title, meta description, URL (unwrapped from any Google redirect, reusing `unwrapGoogleRedirectUrls`), and the query and provider. Store the raw rows in the existing search log so a run can be audited and re-read without searching again. Result types other than organic (People also ask, ads, maps, images) are not collected. They are not needed for profiles and add parsing risk.

## 5. Phases

### Phase 0: feasibility spike (0.5 day, decides go/no-go)
1. Start OpenMausBot with `OMB_DEMO_BROWSER_KEY`; open a session to `https://www.google.com/search?q=site:linkedin.com/in/ "marketing manager" London&hl=en&gl=gb`.
2. Record: is there a consent page; does it need a click (decline cookies) before results; do 10 results show for page 0 and page 1; what happens after about 10, 25, 50 searches with 2.5-5 s gaps from this IP.
3. Write down the result-page selectors that work (title `h3`, link, snippet block) and what a blocked page looks like.
4. **Go** only if page 0 and page 1 load without a block for 20+ searches from the production IP type. Otherwise stop here and use the paid providers; the rest of this plan is then not worth building.

### Phase 1: OpenMausBot (about 1.5 days; branch `demo-browser-api`, agree with the owner before any push)
5. `server/demo-browser-serp.ts`: `runSerp(session, {q,page,hl,gl})`. Opens the Google URL with the `goto` step (https only, already enforced), handles the consent page with the "Reject all" choice only, detects blocks (`/sorry/`, "unusual traffic", reCAPTCHA frame) and returns `blocked`, otherwise extracts organic results with a fixed script through the engine's `eval --stdin`.
6. Route in `demo-browser-http.ts`, same bearer key, same rate limit; allow `google.com` only for this route (a hard-coded host check, `google.<tld>` allow-list), so the route cannot become a generic fetcher.
7. Tests (`server/demo-browser-serp.test.ts`) with saved HTML fixtures (normal page, consent page, sorry page, no results, last page). No live Google in CI (OpenMausBot `AGENTS.md` asks for fixture-based verification).
8. Optional later: a take-over link so a person can solve a CAPTCHA once in the live view (that is Phase 5 of the existing OpenMausBot plan; not required here).

### Phase 2: Cluvex adapter (about 1 day)
9. `omb-serp.ts` as above, with a fake-server test `src/lib/outreach/__tests__/omb-serp.test.ts`: ok page, blocked page (pause starts, next call returns the pause message without calling the server), key refused, server down, timeout, pacing, daily cap, URL unwrapping.
10. Wire into `serp-provider.ts` and `google-find.ts` labels; extend `serp-provider` tests for ordering (`OUTREACH_OMB_SERP`, `_FIRST`) and the "paid failed, browser answers" and "browser blocked, paid answers" paths.
11. Env docs in `.env.example`: `OUTREACH_OMB_SERP`, `OUTREACH_OMB_SERP_FIRST`, `OUTREACH_OMB_SEARCHES_PER_DAY`. No keys committed; `OPENMAUSBOT_DEMO_KEY` stays server-side only.

### Phase 3: UI and status (about 0.5 day)
12. Status chip and a plain-language note in `li-search.tsx` when a run stopped because the browser lane was blocked ("Google asked for a check. The OpenMausBot browser is paused for 30 minutes. Paid search is used if it is set up").
13. Show provider per search in the history table (already has `engine`; add the provider name).

### Phase 4: hardening and rollout (about 1 day)
14. Run 3 real goals (for example "Find 50 freelance digital marketers in India") with the lane on; compare found/added counts and result quality with the paid provider on the same query.
15. Check: `npx tsc --noEmit -p .`, `npx vitest run src/lib/outreach`, route coverage test unaffected (no new Cluvex route is needed, only a lib), open LinkedIn Search in the dev server and run one goal end to end.
16. Rollout flag per workspace (owner only at first). Document the two-process setup and the IP guidance (see risks).

Total: about 4.5 days after a go from Phase 0.

## 6. Risks and how the plan handles them

| Risk | Handling |
|---|---|
| **CAPTCHA / "unusual traffic" blocks** (likely) | Detect, stop, pause 30 min, fall back to paid providers, tell the user. No solving, no bypass. Pace requests and cap per day. |
| **Google terms of service** | Opt-in, off by default, documented. Prefer paid SERP APIs for customers' volume. Decide with the owner whether the browser lane is allowed in the multi-tenant product or only for the owner's own workspace. |
| **Selector drift** (Google changes markup often) | One extractor in one file, fixture tests, a "zero results but page loaded" check that reports `empty` rather than a silent 0. |
| **Shared IP gets flagged**, also affecting other tools on the same server | Run OpenMausBot on its own egress (separate machine or proxy). A residential/proxy setting for the engine is a later option, not part of this plan. |
| **Personal data** | Keep the legal-basis selector and DNC/erase flows (`linkedin.ts` `erase`). Store only what the snippet shows. |
| **Second process in production** | Health via `ombStatus`-style check; clear message when down; the search never fails because of it (fallback chain). |
| **Concurrency** | One SERP session at a time per server (queue), `OMB_DEMO_BROWSER_MAX` shared with AI Meeting demos; SERP sessions release first. |
| **Quality** | The title/description is only what Google shows; the existing agent reader and place filter stay. No claim of completeness: Google returns at most about 10 results per page and stops after roughly 100 per query. |

## 7. Decisions needed from the owner

1. Is a browser-driven Google lane acceptable at all, given Google's terms? (If no, stop; use paid providers.)
2. May the OpenMausBot `demo-browser-api` branch be committed and shipped alongside Cluvex?
3. Where does OpenMausBot run in production, and on which IP/proxy?
4. Daily cap and whether it is owner-only or available to every reseller workspace.

## 8. Out of scope

Logging into LinkedIn, scraping linkedin.com directly, CAPTCHA solving, scraping non-organic Google blocks, and any change to how profiles are read, filtered or saved after the SERP step.
