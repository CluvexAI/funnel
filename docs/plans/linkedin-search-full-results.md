# LinkedIn Outreach search: get the full result set

Scope: Outreach > Prospects > LinkedIn database > "Search" (form + plain-words box + AI Employee goal).
Status: plan only, no code changed. Based on a read of the code; nothing was run.

## 1. How the search works today

```
finder.tsx searchForm()  --(1 call per Google page, up to 10)-->  /api/outreach action "googleFind"
  google-find.ts googleFind():
    1. query: LM Studio agent (SERP_SYSTEM) or builtin rules -> SerpQuery -> buildQuery()   (serp.ts)
    2. fetch ONE page of ~10 results:
         browserFirst() default ON -> rg-browser.ts (headless Chromium on recruitmentgeek.com/tools/linkedin)
         else/fallback -> serp-provider.ts (Serpent > Decodo > Bright Data > Google CSE > DataForSEO)
    3. keep only linkedin.com/in|company URLs; agent (or parseSerpResult) reads title+snippet
    4. captureProfiles(): drop results whose own text lacks the asked email / phone / place (missingNeeds)
    5. save to list + LinkedIn DB; UI shows "N people shown (x LinkedIn of y returned), z left out"
```

The screenshot query was `site:linkedin.com/in/ intitle:developer "@gmail.com" "Kolkata" "+91"`:
9 results returned, 3 LinkedIn, 2 shown, 1 left out, 1 Google page, 4/30 searches used.

## 2. Why results are limited (causes found in code)

| # | Cause | Where |
|---|-------|-------|
| 1 | Query is one very narrow AND: `"@gmail.com" "Kolkata" "+91"` must all appear in a Google snippet. LinkedIn snippets rarely show an email or phone, so Google itself returns a handful. | `serp.ts` buildQuery (email/location/phone added as quoted terms) |
| 2 | Only one query is ever run. No synonyms, no looser fallbacks, no place aliases (Kolkata / Calcutta / West Bengal / "Greater Kolkata Area"). | `google-find.ts` step 1 |
| 3 | Email/phone/place are hard filters on what is saved. A real profile whose snippet omits the place or email is dropped ("1 left out") and never shown. | `serp.ts` missingNeeds, `extras.ts` captureProfiles |
| 4 | Non-LinkedIn results (6 of 9) are thrown away with no breakdown, so we cannot tell if the provider ignored `site:` or the pages were company/post URLs. | `google-find.ts:141` |
| 5 | Browser path is the default first choice and is fragile: depends on `.gsc-*` selectors of a third-party page, `#gsc.page` is ignored, the AdSense `#google_vignette` interstitial can cover/redirect the page, a robot check pauses it 30 min, one shared page, serial queue. Zero results on page 0 is returned as a normal empty answer, so a blocked page looks like "no people". | `rg-browser.ts` (`browserFirst()` default true) |
| 6 | Paging costs one counted search per page and the daily limit is 30, so one deep search can burn a third of the day. Only Serpent returns 100 in one call; every other provider is one page per request, driven by 10 sequential browser-to-server round trips that stop silently on the first empty/skipped page. | `serp-provider.ts`, `finder.tsx:287-298`, `OUTREACH_GOOGLE_SEARCHES_PER_DAY` |
| 7 | Providers are tried in order only for the first page; a mid-run failure ends the run instead of switching provider for the remaining pages. | `serp-provider.ts` fetchSerp |
| 8 | The LM Studio agent writes a single query and reads results 10 at a time, sequentially. If LM Studio is off it silently falls back to builtin rules. | `lmstudio.ts`, `serp.ts` enrichWithAgent |

Hard ceiling to be honest about: Google serves at most ~100 results per query and only indexes part of LinkedIn. "The whole result" is reached by running many different queries and merging, not by paging one query further.

## 3. Plan

### Phase 0: Measure first (small, do before anything else)
- Add a `diagnostics` object to `GoogleFound`: returned, per-host counts, LinkedIn `/in` vs `/company`, parse failures, dropped by email / phone / place, duplicates, provider used, pages, ms.
- Persist it through `logSearch` (`li-hub.ts`) and show it in the status line (replaces the long truncated sentence; wrap it in a "Details" disclosure).
- Add a script/test that replays the screenshot query against each configured provider and prints the breakdown. This confirms causes 1, 4 and 5 and shows why the loop stopped at page 1 (the status line in the screenshot is cut off before any "Stopped:" text).

### Phase 1: Query planner (biggest gain)
New `src/lib/outreach/serp-plan.ts`:
- Input: `Filters` + sentence. Output: ordered list of query variants, strict to loose:
  1. strict (today's query),
  2. drop email/phone terms (kept as soft signals),
  3. title synonyms via OR (developer / engineer / programmer / full stack ...),
  4. place aliases and parents (city, old name, state, "Greater X Area", country),
  5. skills in `intext`, then no `intext`.
- Each variant goes through `cleanSerp` + `buildQuery` (respect the 32-word cap).
- `googleFind` runs variants until the target (default 100 people) is reached or variants run out; merge by profile URL, dedupe, remember which variant found each person.
- LM Studio: change `SERP_SYSTEM` to return `{ "variants": [ ... up to 6 ] }`, validate each, fall back to rule-based variants when the agent is off or returns junk.

### Phase 2: Filters stay strict (decision: keep strict)
- Email, phone, title and place all remain hard filters: a profile is saved only if its own text shows each one asked for.
- Strictness is kept honest, not removed: place gets aliases (Kolkata / Calcutta, West Bengal, "Greater Kolkata Area") via `dial-codes.ts` / `locationTerms`, so valid people are not dropped on spelling.
- Dropped rows are still counted and listed with the reason in a collapsible "Left out" list (read-only, no "Add anyway"), so nothing disappears silently.
- Because email/phone must appear in the snippet, the query planner (Phase 1) keeps them in every variant and widens only title synonyms, place aliases and skills. Expect fewer, but exactly matching, people.

### Phase 3: Deep paging, server side
- One new action `googleFindDeep` (or extend `googleFind`) that loops pages/variants on the server with a time and result budget, so the browser makes one request instead of 10.
- Return progress through polling (job id + `/api/outreach` status) or a streamed response, so long runs do not hit request timeouts.
- Provider layer: ask for up to 100 per call where supported (Serpent `num`, DataForSEO `depth`, Google CSE `start`, Bright Data parallel pages with concurrency 3); fall back to the next provider per page, not per run.
- Count the daily limit per query, not per page; add `OUTREACH_GOOGLE_SEARCHES_PER_DAY` guidance to `.env.example`.

### Phase 4: Harden or demote the browser path
- Default `OUTREACH_BROWSER_FIRST` to off: paid providers first, browser only as fallback. (Scraping a third-party widget is the least reliable path and a terms-of-service grey area.)
- If kept: block ad hosts with `page.route` (googlesyndication, doubleclick, adservice), strip the `#google_vignette` hash and overlay, take a screenshot and page text on failure, and run a selector health check.
- Distinguish "no results" from "blocked / selector missing / vignette" and return an error for the latter so the paid provider takes over for the same query. Keep the rule that it never solves or bypasses a CAPTCHA.

### Phase 5: AI reading
- Read batches in parallel (2-3 at once) in `enrichWithAgent`.
- Show an "AI agent offline, rules used" banner when LM Studio is unreachable (`why` from `askLmStudio` is already available).
- Keep `applyAi`'s rule that every extracted value must appear in the result text.

### Phase 6: UI (`finder.tsx`, `li-search.tsx`)
- Progress per variant/page, funnel line: returned > LinkedIn > parsed > passed > new saved.
- Buttons: "Widen search" (next variant), "Find more" (continue), "Stop".
- Do not stop on a single empty page; stop on the target, exhausted variants, daily limit, or a named error.
- Hydration rule: any localStorage-backed state stays behind the mounted flag.

### Phase 7: Tests and checks
- `serp.test.ts`, `serp-plan.test.ts` (new), `google-find.test.ts`, `serp-kolkata.test.ts`, `serpent.test.ts`: variants, merge/dedupe, soft filters, per-page provider fallback.
- `rg-browser` test with a fake page: vignette present, robot check, zero results vs blocked.
- `npx tsc --noEmit -p .`, `npx vitest run src/lib/outreach`, then try the screenshot query in the dev server.

## 4. Acceptance
- The screenshot query (developer, @gmail.com, Kolkata, +91) returns clearly more than 2 people; every returned LinkedIn result is either saved or listed with a reason.
- A blocked or failed fetch never shows as "no results".
- One Search click reads until ~100 people, variants run out, or the limit is hit, and says which.
- Daily usage reflects queries, not pages.

## 5. Files touched
`src/lib/outreach/`: `google-find.ts`, `serp.ts`, `serp-provider.ts`, `rg-browser.ts`, `extras.ts`, `lmstudio.ts`, new `serp-plan.ts`; `src/app/api/outreach/route.ts`; `src/components/outreach/finder.tsx`, `li-search.tsx`; `.env.example`; tests listed above.

## 6. Risks and open items
- Not verified by running: why the screenshot run stopped after page 1, and how often the vignette blocks the browser path. Phase 0 answers both.
- Provider costs rise with more variants; cap variants (6) and keep the daily limit.
- Emails and phones in LinkedIn snippets are rare; expect most contact data to come from enrichment, not Google.
