# Adoll — SEO, AEO & GEO Optimizer: Technical Parameters Coverage
### Implementation Plan (plan only — no code) · v1.0 · 18 Nov 2026

**Scope:** The skill the optimizer is built on (`CluvexAI/geo-seo-claude`) defines far more technical parameters than the optimizer measures today. This plan adds the missing ones: HTTP and security headers, redirects and URL structure, canonical and indexing signals, crawl files and AI-use directives, Core Web Vitals and page weight, rendering depth, schema validation, content-quality depth, per-platform rubrics, brand-mention sources, and the non-scoring "agent-readiness" signals. It also says how each one is measured, scored, explained and (where possible) fixed.

**Reads with:** `SEO, AEO and GEO Optimizer implementation plan.md` (scan, report, fix engine) and `SEO, AEO and GEO Optimizer - guided optimization playbook implementation plan.md` (the Optimize guide). Where this plan changes something stated there, §2.3 says so.

**Method:** I cloned the skill repo (HEAD `d5535343743332cb9e34085bf01f07ea54871b20`, "chore: update star history chart") and read: `README.md`, `docs/scoring-methodology.md`, all `skills/*/SKILL.md` for technical, crawlers, schema, content, citability, llms.txt, brand mentions, platform optimizer and audit, `agents/geo-technical.md`, `agents/geo-schema.md`, `agents/geo-ai-visibility.md`, `scripts/fetch_page.py`, `tests/test_fetch_page_ssr.py`, and the two `pr-draft-*.md` files. I then compared them with `lib/seo-geo/{checks,scan,score,crawlers,ssr,llmstxt,types}.ts`, `lib/ai-audit/crawl.ts`, `lib/net/safe-fetch.ts`, `next.config.ts`, `proxy.ts` and `lib/seo-geo/NOTICE.md`. Nothing was run, and the skill's scripts were read, not executed.

**Important:** the skill's HEAD is the same commit your `NOTICE.md` already pins. There is **no newer upstream version**. The gap is coverage, not staleness: the first port took the scripts' scoring (citability, SSR, crawler status, llms.txt tiers) and left the model-judged and header-level parts of the skill unimplemented.

---

## 1. Coverage: what the skill defines vs what we measure

"Have" = a check exists today (`lib/seo-geo/checks.ts`). "Partial" = a simpler version exists. "Missing" = not measured. Parameter counts are the rows in §5.

| Skill area (source) | Have | Partial | Missing | Notes |
|---|---|---|---|---|
| **Crawlability** (`geo-technical` §1) | robots present/blocks all, sitemap present, AI-crawler status | sitemap validity, crawl depth (we crawl depth 2, skill says reachable in ≤3 clicks) | robots syntax validity, sitemap lastmod/consistency/size, orphan pages, broken internal links | |
| **Indexability** (§2) | `noindex` in meta, canonical present, www/non-www | duplicate content | canonical self-reference/conflict/chain, `X-Robots-Tag`, hreflang, pagination, index bloat, snippet controls (`nosnippet`, `max-snippet`) | We never read response headers |
| **Security** (§3) | HTTPS yes/no, HTTP→HTTPS redirect | | HSTS, CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, certificate validity, mixed content | The app sends **no** security headers on public pages (`next.config.ts` has none) |
| **URL structure** (§4) | | | clean URLs, lowercase, hyphens, length, depth, parameters/session IDs, trailing slash, redirect chains and 301 vs 302 | |
| **Mobile** (§5) | viewport present | | viewport quality, font size, tap targets | |
| **Core Web Vitals** (§6) | one Lighthouse score | LCP, CLS, TBT, FCP are **parsed but never graded** | INP and field data (CrUX), CWV risk indicators, image format/lazy/dimensions, JS weight, render-blocking, resource hints | |
| **SSR** (§7, agent step 8) | words-in-raw-HTML test (matches `fetch_page.py`) | | meta/links/JSON-LD in raw HTML, noscript fallbacks, framework fingerprint | |
| **Page speed & server** (§8) | | | TTFB, compression, caching, page weight, CDN | |
| **Agent readiness** (§9, non-scoring) | | | Markdown negotiation, RFC 8288 `Link` headers, Content-Signal, well-known files | Not scored in the skill either |
| **Schema** (`geo-schema`, 12-part rubric) | types found, Organization/LocalBusiness, WebSite, FAQ | | JSON-LD validity, required/recommended properties per type, sameAs count and validity, Person/author, speakable, BreadcrumbList, SearchAction, deprecated types, Microdata/RDFa, JS-injected, consistency | **Broken JSON-LD is silently ignored today** (`jsonLdNodes` swallows parse errors) |
| **Content & E-E-A-T** (`geo-content`) | about/contact/policies/author/dates/reviews/sources flags, AI judge | | word-count benchmarks by page type, readability, heading hierarchy, anchor text, internal-link depth, freshness buckets, low-quality-AI-pattern phrases, disclosures, duplicate content, topical authority | |
| **Citability** (`geo-citability`) | Full port of the script (5 dimensions, parity-tested) | | — | Done |
| **llms.txt** (`geo-llmstxt`) | format findings and tiers (parity-tested) | | URLs return 200, Key Facts and Contact sections, missing-pages comparison, length bounds | |
| **Platform rubrics** (`geo-platform-optimizer`, 5 × 9–10 criteria) | | blended into five platform scores from category scores | per-platform criteria (tables, lists, FAQ ≥ 5, Bing Webmaster/IndexNow, Wikipedia/Wikidata depth, Reddit, YouTube, Knowledge Panel, GBP …) | |
| **Brand mentions** (`geo-brand-mentions`) | Wikidata found, YouTube/LinkedIn link on site | | Wikipedia depth, YouTube channel stats, Reddit, review platforms, news, forums | |
| **Audit quality gates** (`geo-audit`) | SSRF-safe fetch, polite delay, robots respected | | 50-page cap (we cap 10/25), ≥ 1 s delay, URL canonical de-dup | |
| **Crawler list** (`geo-crawlers`, `geo-technical`) | 14 bots + Googlebot | | `bingbot` (the skill says ChatGPT and Copilot lean on Bing), meta/`X-Robots-Tag` AI directives | |

Not ported on purpose (covered elsewhere or out of scope): `geo-prospect`, `geo-proposal` (Sales Pipeline, AI Audit), `geo-report-pdf` (print CSS), `white-label` (Settings → Branding), `install.sh`, CRM dashboard.

---

## 2. What the comparison shows

### 2.1 Gaps in our scan engine (they block most of the new checks)
| # | Finding | Evidence | Consequence |
|---|---|---|---|
| F1 | **`safeFetchText` returns no response headers, no per-hop redirect trace and no time-to-first-byte** | `SafeFetchResult` has `finalUrl, status, contentType, body, bytes, truncated, ms, redirects` | Security headers, `X-Robots-Tag`, `Link`, `Content-Encoding`, caching, CDN, 301 vs 302, TTFB are all unmeasurable until this changes. (It already accepts `userAgent` and `accept`.) |
| F2 | **A `Check` carries only a sentence**, no list of affected URLs or values | `detail: string` | "5 of 12 pages lack a canonical" can't say which. Resellers need the list to act. |
| F3 | **Broken JSON-LD is dropped without a trace** | `jsonLdNodes`: `catch { /* ignore */ }` | A syntax error makes a site look like it has no schema, or hides a real defect. |
| F4 | **PageSpeed numbers are parsed and then ignored** | `parsePageSpeed` returns `lcpMs, cls, tbtMs, fcpMs`; only `performance` reaches a check; `field` keeps only the overall category string | LCP/CLS/TBT thresholds from the skill can be graded with no new request; INP and field (CrUX) percentiles need the `loadingExperience.metrics` block. |
| F5 | **Crawl is shallow** | `maxPages` 10/25, queue depth `< 2`, delay 100 ms; skill: ≤ 50 pages, reachable within 3 clicks, ≥ 1 s between fetches | Crawl-depth and orphan checks can't be judged. Politeness and coverage must be balanced (§4.5). |
| F6 | **The `technical` category is one flat list** and scores are weighted per check | `scoreOf(checks)` | Adding ~40 checks would dilute the important ones (SSR, robots). The skill's technical **agent** scores nine weighted groups; we should do the same (§4.3). |
| F7 | **Non-scoring signals have no home** | `Check` always counts | Content-Signal, Markdown negotiation, `Link` headers, well-known files need an "informational" status. |
| F8 | **Platform scores are blends, not the skill's per-platform rubrics** | `PLATFORM_WEIGHTS` in `score.ts` | The skill's per-engine criteria (tables, lists, FAQ ≥ 5, IndexNow, Bing Webmaster …) never show up. |
| F9 | **The app sends no security headers on public pages** | `next.config.ts` and `proxy.ts` set none (only `X-Robots-Tag` in one branch) | For Website Builder sites we can fix whole families of checks once, in the platform. |
| F10 | **Header-dependent checks can't run in a Draft scan** | Draft scans render the working copy with no network | Those checks must say "needs the live site", not pass or fail. |

### 2.2 Discrepancies inside the skill (we must choose, not copy)
| # | Discrepancy | Our choice |
|---|---|---|
| S1 | **Two technical rubrics disagree.** `skills/geo-technical/SKILL.md` scores eight categories out of 100 (15/12/10/8/10/15/15/15). `agents/geo-technical.md`, which `/geo audit` actually runs, uses nine weights (SSR 25, Meta & indexability 15, Crawlability 15, Security 10, CWV risk 10, Mobile 10, URL 5, Response headers 5, Additional 5). | Use the **agent's** weights for the technical sub-score (it is what feeds the composite), and keep the SKILL.md points as per-check severity guidance. Record this in `NOTICE.md`. |
| S2 | **Google-Extended and AI Overviews.** The crawlers skill says blocking it doesn't affect Search, yet also says it controls AI Overviews. | Don't copy either sentence. Write this guidance from Google's own publisher documentation (Phase 0). |
| S3 | **Crawler tables differ.** `geo-technical` lists `bingbot` and `FacebookExternalHit`; `geo-crawlers` lists `FacebookBot`, `GoogleOther`, `anthropic-ai`, `cohere-ai`. | Union of both, each with a source link and `reviewedAt`; add `bingbot`. |
| S4 | **IndexNow detection** is described as checking `/.well-known/indexnow-key.txt` "or similar". The protocol's key file name is the key itself. | Not reliably detectable from outside: self-reported/guided, **plus** implemented for Website Builder sites (§9.1). |
| S5 | **Numbers attributed to studies** ("134–167 words", "definitions raise citation 2.1×", "statistics +40%", "brand mentions correlate 3× more than backlinks", YouTube correlation 0.737) are quoted without links. | Treat as heuristics. Keep them in one `thresholds.ts` with the source text, label them "heuristic" in the UI, never print them to clients as facts (§3 D5). |
| S6 | **README statistics** (market size, traffic growth, conversion multiples) are marketing. | Not imported. |

### 2.3 Corrections to the earlier plans
- Playbook plan §12.2 said `safeFetchText` "must accept a custom `User-Agent`". It **already does** (`userAgent`, `accept`). What it lacks is response headers (F1).
- Playbook plan §12.1's bot catalogue should include `bingbot` (S3).
- The playbook's "technical" Guide steps (phase 3) grow by the steps in §10 below.

---

## 3. Decisions (confirm any you want changed)

| # | Decision | Default | Why |
|---|---|---|---|
| D1 | **Agent rubric over SKILL.md** where they disagree (S1). | Yes | The agent is what the audit runs. |
| D2 | **Scoring version 2.** New checks change scores, so each scan records `scoreVersion`. Version-1 scans are never rescored. The "since last scan" panel compares only checks present in both and says "scoring updated" when versions differ. | Yes | Honest history; no silent score drops. |
| D3 | **Quick vs full.** *Quick* = no extra requests beyond pages already fetched (headers and HTML of those pages are free). *Full* = extra probes (asset HEADs, redirect probes, sitemap sampling, TLS, PageSpeed, external APIs). | Yes | Cost and speed predictability; the credit prices stay. |
| D4 | **Non-scoring signals live in their own report section**, never in a score (§6). | Yes | Matches the skill ("pass or recommendation, never a deduction"). |
| D5 | **Heuristic thresholds are labelled and configurable** (`lib/seo-geo/thresholds.ts`, each with its source). Admin can adjust values, not formulas. | Yes | S5. |
| D6 | **Measure what can be measured; otherwise "not measured" or "self-reported".** No model guesses for facts about the outside world (Reddit presence, Knowledge Panel …). The AI only explains and rewrites, as in the first plan. | Yes | Same philosophy as `unknown` checks. |
| D7 | **Evidence on every non-pass check** (affected URLs/values, capped at 20). | Yes | F2. |
| D8 | **Draft scans mark header-dependent checks `unknown`** with "needs the live site". | Yes | F10. |
| D9 | **Platform fingerprint** (WordPress, Shopify, Wix, Squarespace, Webflow, Next.js, Nuxt, React SPA, Angular, static, Cloudflare …) drives which fix instructions are shown. | Yes | One finding, the right advice for the owner's stack. |
| D10 | **No headless browser in v1.** Rendered-DOM comparison (JS-injected content/schema) is a later option. | Yes | Cost, hosting limits, security. |
| D11 | **External data behind provider interfaces** with env keys; missing key → "not measured". | Yes | Same pattern as DataForSEO today. |
| D12 | **Politeness stays.** Identify the crawler, respect robots.txt, adaptive delay, hard caps. | Yes | §4.5. |
| D13 | **Reseller-only**, as before. | Yes | |

---

## 4. Foundation work (build first; everything else depends on it)

### 4.1 `safeFetchText` v2 — `lib/net/safe-fetch.ts`
Add to `SafeFetchResult` (additive; existing callers unaffected):
- `headers: Record<string, string>` — an **allow-list** only (so nothing sensitive is stored): `content-type, content-encoding, content-length, cache-control, etag, last-modified, expires, vary, server, via, x-cache, x-served-by, cf-ray, cf-cache-status, x-vercel-id, x-powered-by, strict-transport-security, content-security-policy, content-security-policy-report-only, x-content-type-options, x-frame-options, referrer-policy, permissions-policy, x-robots-tag, link, location, content-signal, age, alt-svc, retry-after`.
- `trace: { url: string; status: number; location?: string }[]` — every hop (the loop already sees each response); `redirects` stays as the count.
- `ttfbMs: number` — time from request start to response headers on the final hop (the moment `fetch` resolves); `ms` stays total.
- `protocol?: string` where available (HTTP version hint from `alt-svc`/headers only; no separate probing).
Also add an option `method: "GET" | "HEAD"` (HEAD for asset probes; never read a body) and `maxBytes` already exists. SSRF rules, redirect re-validation and the 4-hop cap are unchanged; the `trace` records a loop or a cap hit instead of just throwing.
**Tests:** extend `lib/net/__tests__` with a mocked `fetch` returning headers, a 3-hop chain with 302 then 301, and a redirect loop.

### 4.2 `Check` v2 — `lib/seo-geo/types.ts`
Additive fields (all optional so stored v1 scans still load):
```
Check += {
  group?: TechGroup            // the nine technical groups (4.3); other categories keep `category`
  evidence?: { url?: string; value?: string; note?: string }[]   // ≤ 20
  source?: string              // skill reference, e.g. "geo-technical §3.2"
  heuristic?: boolean          // true when the threshold comes from a cited study (D5)
  informational?: boolean      // D4: shown, never scored
  needs?: "live" | "full"      // why it is unknown in Draft / Quick
}
SeoScan += { scoreVersion?: 1 | 2; agent?: AgentSignals; platformDeep?: PlatformDeep; fingerprint?: Fingerprint }
```
`status: "unknown"` gains a required reason in `detail` ("Preview scan: headers need the live site", "Quick scan: run a Full scan", "Could not be read: 403").

### 4.3 Technical sub-scores — `lib/seo-geo/score.ts`
The `technical` category becomes a weighted blend of nine groups using the **agent's** weights (S1), each group scored with the existing `scoreOf` (pass 1 / warn 0.5 / fail 0 / unknown excluded), weights renormalised over groups that were measured.

| Group id | Label | Weight | Checks (§5) |
|---|---|---|---|
| `render` | Server-side rendering / JS dependency | 25 | R-checks |
| `meta` | Meta tags & indexability | 15 | I-checks |
| `crawl` | Crawlability (robots, sitemap) | 15 | C-checks |
| `security` | Security headers & transport | 10 | H1–H4 |
| `cwv` | Core Web Vitals & weight | 10 | P-checks |
| `mobile` | Mobile | 10 | M-checks |
| `url` | URL structure | 5 | U-checks |
| `response` | Response headers & status | 5 | H5–H9 |
| `extra` | Additional (duplicates, redirects, i18n, structured-data syntax) | 5 | X-checks |

Existing checks are re-homed (no behaviour change): `ssr`→`render`; `canonical, indexable, titles, descriptions, h1, language`→`meta`; `sitemap, robots`→`crawl`; `https`→`security`; `speed`→`cwv`; `mobile`→`mobile`; `home-ok`→`response`; `missing-404, host-agree, alt, internal-links`→`extra`. **The GEO category weights (25/20/20/15/10/10) do not change**; only the inside of `technical` does. SEO/AEO/GEO views stay "filter by tag". `scoreVersion: 2` is set only when the new technical groups are active.

### 4.4 Check registry — `lib/seo-geo/catalogue.ts`
One typed table (id, label, group/category, tags, weight, impact, effort, depth `quick|full`, source reference, guidance key, fix kind `auto|kit|guided|none`). `buildChecks` stays the evaluator; the registry feeds the report, the Guide's verified-by lists (playbook §4.3) and the roadmap export so ids are never duplicated in three places.

### 4.5 Crawl budget and politeness — `lib/seo-geo/scan.ts`, `lib/ai-audit/crawl.ts`
| Setting | Today | Proposed |
|---|---|---|
| Pages | 10 quick / 25 full | **15 quick / 50 full** (skill cap 50) |
| Click depth | queue stops at depth 2 | **depth 3** (to test "reachable in ≤ 3 clicks") |
| Delay between same-host requests | 100 ms | **adaptive**: 300 ms, 1 000 ms after any 429/503 or if TTFB > 1.5 s; per-host concurrency 2 |
| Deadline | 50 s crawl | 50 s quick / **110 s full**; the report lists what was skipped |
| Probes (full only) | 404 test | + http→https, www/non-www, trailing-slash, Markdown negotiation, ≤ 12 asset HEADs, ≤ 10 sitemap URL samples, ≤ 8 sameAs checks, TLS, PageSpeed |
| robots.txt | respected through `disallow` option | unchanged; our identifying user-agent stays |
| URL de-dup | by exact string | **canonicalise** (scheme, host case, trailing slash, `utm_*`, fragment) before queueing |
| Content types | HTML | HTML only for pages; assets only via HEAD |
**Phase 0 must confirm** how long a background scan may run in your hosting (`startScan` runs in-process via `turn(...)`).

### 4.6 Scoring version, history and migration
`scoreVersion` is stored on each scan. `store.ts` keeps reading v1 scans unchanged. `previous` (the earlier scan used for "since last scan") keeps `scoreVersion`; the report compares per-check statuses only for ids that exist in both and shows "Scoring was updated on <date>; scores before and after aren't directly comparable." Admin flag `seo-geo-scoring-v2` controls the switch-on date; the monthly auto re-scan keeps working.

### 4.7 Fingerprint — `lib/seo-geo/fingerprint.ts`
From the home page HTML and headers: platform/CMS (WordPress, Shopify, Wix, Squarespace, Webflow, Ghost, Drupal, Joomla, Framer, Notion-based), framework (`__NEXT_DATA__`, `__NUXT__`, `data-reactroot`, `data-server-rendered`, Angular `ng-version`, SvelteKit), CDN/WAF (`cf-ray`, `x-vercel-id`, `x-served-by`, `server`), analytics tags, webmaster verification meta tags (`msvalidate.01`, `google-site-verification`). Stored as `scan.fingerprint`; drives fix instructions (§9.2) and a few checks (§5).

---

## 5. Parameter catalogue — every new check

Columns: **id** · what is measured · how (data source) · pass / warn / fail rule · depth (Q = quick, F = full) · tags (S SEO, A AEO, G GEO) · fix kind (auto = platform applies it for Website Builder sites, kit = copy-paste snippet, guided = Guide step, none). Thresholds marked † are heuristics (D5) and live in `thresholds.ts`. "Pages" means the crawled pages.

### 5.1 Response headers & transport — groups `security` and `response` (needs F1)
| id | Measures | Rule | D | Tags | Fix |
|---|---|---|---|---|---|
| H1 `hsts` | `Strict-Transport-Security` on the home response | pass: present, `max-age` ≥ 15 552 000 (180 d). warn: present but shorter. fail: absent on an HTTPS site. `includeSubDomains`/`preload` are tips, not scored | Q | S G | auto (builder) / kit |
| H2 `csp` | `Content-Security-Policy` (or report-only) | pass: present without `unsafe-inline`+`unsafe-eval` both in `script-src`. warn: present but permissive, or report-only. fail: absent. Never fail a site for `unsafe-inline` alone — many CMS need it | Q | S | kit |
| H3 `xcto` | `X-Content-Type-Options: nosniff` | pass/fail | Q | S | auto / kit |
| H4 `clickjacking` | `X-Frame-Options` **or** CSP `frame-ancestors` | pass if either; fail if neither | Q | S | auto / kit |
| H5 `referrer-policy` | `Referrer-Policy` present and not `unsafe-url` | pass / warn / fail | Q | S | auto / kit |
| H6 `permissions-policy` | `Permissions-Policy` present | pass / warn (absent = low impact) | Q | S | auto / kit |
| H7 `tls` | certificate valid, days to expiry, protocol ≥ TLS 1.2, chain complete | pass > 30 d. warn ≤ 30 d. fail expired/invalid/old protocol. Node `tls` connect with `servername`, SSRF-guarded | F | S G | guided |
| H8 `mixed-content` | `http://` sub-resources on HTTPS pages (img/script/link/iframe) | fail if scripts/styles, warn if images only; evidence lists URLs | Q | S | guided |
| H9 `compression` | `Content-Encoding` is `br` or `gzip` on HTML | pass br/gzip, warn deflate, fail none (HTML > 2 KB) | Q | S | auto / guided |
| H10 `caching` | `Cache-Control`/`ETag`/`Last-Modified` on HTML and probed static assets | HTML: any validator or sensible `max-age`; assets: `max-age` ≥ 30 d or `immutable` | F | S | auto |
| H11 `server-leak` | `Server` with version, `X-Powered-By` | warn if a version string is shown; informational | Q | S | kit |
| H12 `status-codes` | Status of every crawled URL | pass: all 200/3xx-to-200. warn: some 3xx chains. fail: any 4xx/5xx among internally linked URLs. Evidence lists them | Q | S | guided |
| H13 `soft-404` | `/<random>` returns 200 with a "not found"-like body | fail; exists today as `missing-404`, now also compares body length to the home page | Q | S | auto |
| H14 `ttfb` | `ttfbMs` of the home page and the median of crawled pages | pass < 600 ms†, warn < 1 800 ms, fail ≥ 1 800 ms | Q | S G | guided |
| H15 `cdn` | CDN/WAF fingerprint (`cf-ray`, `x-vercel-id`, `x-served-by` …) | informational + tip when TTFB is high and no CDN | Q | S | guided |
| H16 `bot-wall` | Challenge page or 403/429 served to our user-agent but not a browser-like one | fail if the AI-crawler-looking UA gets a challenge; "security is blocking AI crawlers" is a top GEO finding | F | G | guided |

H16 note: repeat the home request once with the user-agent of GPTBot (a documented, legitimate UA string) and compare status and body size to our own UA. No spoofing of IPs; we only observe what an unauthenticated request sees, and say clearly that real crawlers may be verified differently (reverse DNS).

### 5.2 Redirects & URL structure — groups `url`, `extra`
| id | Measures | Rule | D | Tags | Fix |
|---|---|---|---|---|---|
| U1 `redirect-chain` | Hops for http→https, www↔apex, trailing slash, and for every redirecting internal link | pass: ≤ 1 hop. warn: 2 hops. fail: ≥ 3, loop, or 302/307 used for a permanent move | Q | S | guided |
| U2 `redirect-type` | 301/308 vs 302/307 on canonical moves | warn when temporary redirects are used for http→https or www | Q | S | auto / guided |
| U3 `url-clean` | Lowercase, hyphens, no spaces/underscores, no uppercase, no encoded junk | pass ≥ 95 % of URLs conform, warn ≥ 80 %, fail below | Q | S | guided |
| U4 `url-length` | URL length and path depth | warn > 100 characters†, > 4 folders†; evidence lists offenders | Q | S | guided |
| U5 `url-params` | Query parameters, session IDs, tracking in internal links | fail for session IDs, warn for >2 params† in internal links | Q | S | guided |
| U6 `trailing-slash` | Consistent trailing-slash policy and redirect between variants | pass when one form redirects to the other | F | S | auto |
| U7 `duplicate-urls` | Same content reachable at several URLs (case, slash, index.html, params) detected by body hash among crawled URLs | warn/fail by number of clusters; evidence lists clusters | Q | S | guided |
| U8 `pagination` | `rel=next/prev` or sensible canonical on paged lists | informational (Google ignores rel=next/prev; do not score) | Q | S | none |
| U9 `broken-internal` | Internal links to 4xx/5xx | pass 0, warn 1–2, fail ≥ 3 | Q | S | guided |
| U10 `orphans` | Sitemap URLs never reached by crawling, and crawled URLs missing from the sitemap | warn when > 10 % mismatch† | F | S | guided |
| U11 `click-depth` | Pages deeper than 3 clicks from home | warn when any important page is deeper (needs 4.5 depth 3) | F | S | guided |
| U12 `www-apex` | Both hosts resolve and one redirects to the other | exists as `host-agree`; add the redirect-type rule | Q | S | auto |

### 5.3 Indexability, canonicals, meta — group `meta`
| id | Measures | Rule | D | Tags | Fix |
|---|---|---|---|---|---|
| I1 `x-robots-tag` | `X-Robots-Tag` response header: `noindex`, `none`, `nosnippet`, `noai`, `noimageai` | fail if `noindex` on an indexable page, warn on snippet/ai directives; evidence lists pages | Q | S G | guided |
| I2 `robots-meta-agents` | Meta `robots`/`googlebot`/`bingbot` and AI-specific meta directives (`noai`) | same as above, plus a conflict note when meta and header disagree | Q | S G | guided |
| I3 `snippet-controls` | `nosnippet`, `max-snippet:0`, `data-nosnippet` on content pages | warn: this reduces AI Overview and answer-engine excerpts; Google documents these controls | Q | A G | guided |
| I4 `canonical-self` | Self-referencing absolute canonical on each page | pass ≥ 95 %. warn missing. fail cross-domain or to a non-200 URL | Q | S | auto |
| I5 `canonical-conflict` | Canonical header vs HTML tag, canonical vs `og:url`, canonical vs sitemap URL | fail when they disagree | Q | S | guided |
| I6 `canonical-chain` | Canonical target redirects, or itself canonicals elsewhere | warn / fail | F | S | guided |
| I7 `hreflang` | Valid language codes, reciprocal links, `x-default`, self-reference, same-host | only evaluated when hreflang exists or several languages are found; else "not applicable" | Q | S | guided |
| I8 `lang-attr` | `<html lang>` valid and matches content language (heuristic) | exists as `language`; add the BCP-47 validity rule | Q | S A | auto |
| I9 `meta-dupes` | Duplicate titles/descriptions across pages | warn when > 10 % duplicated; evidence lists groups | Q | S | guided |
| I10 `og-twitter` | `og:title/description/image/url`, `twitter:card`, image size ≥ 1200 × 630 (only HEAD for dimensions via image header read, F) | warn when missing; informational for GEO | Q | S | auto |
| I11 `title-pixel` | Title pixel width (≈ 580 px) as well as characters | refine `titles`; pass ≤ 580 px | Q | S | guided |
| I12 `heading-hierarchy` | One H1, no skipped levels, H2 sections present | pass / warn / fail by the share of pages with skips | Q | S A | guided |
| I13 `favicon` | `/favicon.ico` or `<link rel=icon>` returns 200 | warn if missing | F | S | auto |
| I14 `structured-breadcrumb-match` | Breadcrumb UI present vs BreadcrumbList JSON-LD | informational | Q | S | guided |

### 5.4 Crawl files — group `crawl`
| id | Measures | Rule | D | Tags | Fix |
|---|---|---|---|---|---|
| C1 `robots-syntax` | Parse errors: unknown directives, `Disallow` without a `User-agent`, BOM, wrong content-type, > 500 KiB, non-200 responses (4xx = "allow all", 5xx = "treated as disallow all" per Google's documented behaviour) | pass clean; warn minor; fail when it blocks everything or is unreadable | Q | S G | auto / guided |
| C2 `robots-blocks-assets` | `Disallow` on CSS/JS/image paths used by the pages | fail when render-critical assets are blocked (Googlebot can't render) | F | S | guided |
| C3 `robots-sitemap-directive` | `Sitemap:` line present and reachable | exists as `sitemap-robots`; add reachability | Q | S | auto |
| C4 `robots-ai-scope` | Pattern in robots.txt: blanket `User-agent: *` block vs per-bot rules, and `Content-Signal` presence | informational summary of intent (training vs search vs user-agent bots) | Q | G | auto / kit |
| C5 `sitemap-valid` | Well-formed XML, correct namespace, only 200 URLs, ≤ 50 000 URLs and ≤ 50 MB, absolute same-host URLs | pass / warn / fail | Q | S | auto |
| C6 `sitemap-sample` | Probe ≤ 10 sampled sitemap URLs for status, `noindex`, canonical to another URL | fail when ≥ 20 %† are errors, redirects or non-canonical | F | S | guided |
| C7 `sitemap-lastmod` | `lastmod` present and not all identical / not every page "today" | warn when absent or when all values are the same (a documented crawl-budget signal) | Q | S G | auto |
| C8 `sitemap-index` | Index files resolve, no nesting beyond one level | pass / warn | Q | S | auto |
| C9 `sitemap-coverage` | Share of crawled indexable URLs found in the sitemap | warn < 90 %† | F | S | auto |
| C10 `llms-valid-links` | Every URL listed in `llms.txt` returns 200 | warn ≥ 1 dead link, fail > 20 % dead (probe ≤ 25 URLs) | F | G | guided |
| C11 `llms-completeness` | Key Facts, Contact, key pages section vs the actual sitemap's top pages | informational + generator suggestions (Website Builder generator already exists) | Q | G | auto |
| C12 `ai-txt` | `/ai.txt` presence | informational only: no vendor documents honouring it | Q | G | none |
| C13 `well-known` | `/.well-known/security.txt`, `/.well-known/ai-plugin.json`, `/humans.txt` | informational; `security.txt` is a real standard (RFC 9116) so it may be a tip | F | S | kit |
| C14 `bingbot` | `bingbot` allowed in robots.txt (add to the crawler catalogue) | fail/pass; ties to ChatGPT/Copilot reliance on Bing | Q | A G | guided |
| C15 `indexnow` | IndexNow key file present on the host and listed | detect only for Website Builder sites (we create the key); otherwise self-reported (S4) | F | S A | auto / guided |

### 5.5 Core Web Vitals, weight, rendering — groups `cwv`, `mobile`, `render`
| id | Measures | Rule | D | Tags | Fix |
|---|---|---|---|---|---|
| P1 `lcp` | Lab LCP from PSI (already fetched, never graded) | Google "good" ≤ 2.5 s, "poor" > 4 s | F | S G | guided |
| P2 `cls` | Lab CLS | good ≤ 0.1, poor > 0.25 | F | S | guided |
| P3 `tbt` | Total Blocking Time (INP proxy in the lab) | good ≤ 200 ms, poor > 600 ms | F | S | guided |
| P4 `inp-field` | **Field** INP, LCP, CLS p75 from `loadingExperience.metrics` (CrUX); fall back to origin-level; "no field data" when the site is too small | graded with the same Google thresholds; **a lab pass never hides a field fail** | F | S G | guided |
| P5 `fcp` | Lab FCP | good ≤ 1.8 s | F | S | guided |
| P6 `page-weight` | HTML bytes, plus total transfer from PSI `total-byte-weight` | warn > 1.6 MB, fail > 3 MB† | F | S | guided |
| P7 `images` | Modern formats (`webp`/`avif`), `width`/`height` present, `loading=lazy` below the fold, `fetchpriority` on the LCP image, oversize images (PSI audits `uses-optimized-images`, `uses-responsive-images`, `modern-image-formats`) | counts by issue; evidence lists files | F | S | auto (builder) / guided |
| P8 `render-blocking` | `render-blocking-resources` audit, number of blocking CSS/JS in `<head>` (Q: from HTML) | pass ≤ 2, warn ≤ 5, fail more† | Q | S | guided |
| P9 `js-weight` | Total JS (PSI `bootup-time`, `unused-javascript`) | warn/fail by size† | F | S | guided |
| P10 `font-loading` | `font-display`, preloaded critical fonts | warn when `font-display` absent | Q | S | guided |
| P11 `resource-hints` | `preconnect`, `dns-prefetch`, `preload` use and misuse (many preloads) | informational | Q | S | guided |
| P12 `cwv-risk` | The skill's "risk indicators" without PSI: images without dimensions, late-injected iframes/ads, many third-party scripts, large hero image, `document.write` | risk list (Quick scan stand-in when PSI is not run) | Q | S | guided |
| M1 `viewport-quality` | `width=device-width, initial-scale=1`, no `user-scalable=no`/`maximum-scale=1` | pass / warn (blocks zoom is an accessibility fail) | Q | S | auto |
| M2 `tap-targets-fonts` | PSI `tap-targets`, `font-size` audits | pass/warn/fail | F | S | guided |
| M3 `mobile-parity` | Same title, H1 and structured data when fetched with a mobile UA | warn on differences (fetch twice, F) | F | S G | guided |
| R1 `ssr-core` | Existing SSR word-count test (parity with `fetch_page.py`) | unchanged | Q | A G | guided |
| R2 `ssr-meta` | `<title>`, description, canonical, headings, internal links all present in **raw HTML** | fail when any is JS-only | Q | S A G | guided |
| R3 `ssr-schema` | JSON-LD present in raw HTML (not injected) | fail when a JS-only site shows schema only after render (detected through framework fingerprint + absence in raw HTML while `__NEXT_DATA__`/hydration markers hold JSON-LD props) | Q | G | guided |
| R4 `noscript` | Useful `<noscript>` fallback for SPA shells | warn / pass | Q | A G | guided |
| R5 `lazy-content` | Core text behind `loading` placeholders or "load more" only | informational | Q | G | guided |
| R6 `framework` | Detected rendering model (static, SSR, SSG, client-only SPA) | informational; chooses the fix wording | Q | all | — |

Every PSI-derived check uses the **mobile** strategy first; desktop is added in a later phase if the credit price allows.

### 5.6 Schema validation — group `extra` (syntax) and category `schema`
Schema checks are specified in §7 because they need their own validator.

### 5.7 Mapping to the existing check ids
New ids never replace existing ones; they refine them. Existing ids and their group: see §4.3. `speed` stays as the PSI performance score and becomes the lead check of `cwv`; P1–P5 sit beside it.

---

## 6. Agent readiness (non-scoring, informational)
Per the skill these are "pass or recommendation, never a deduction". They appear in a separate **Agent readiness** card in the report and as Guide "advanced" steps (playbook §4.1).

| id | Probe (F only) | Output |
|---|---|---|
| A1 `markdown-negotiation` | Repeat the home request with `Accept: text/markdown`; record `Content-Type` and whether a `.md` variant of a page is linked or served | "Supported / Not supported / Partially (.md files)" |
| A2 `link-headers` | RFC 8288 `Link` response header: `rel=canonical`, `rel=alternate` (markdown), `rel=sitemap`, `rel=api-catalog`, `rel=describedby` | found list |
| A3 `content-signal` | `Content-Signal` in robots.txt or response header: `search=`, `ai-input=`, `ai-train=` | parsed values; compared with the actual crawler rules (C4) |
| A4 `api-discovery` | `/.well-known/api-catalog`, `/openapi.json`, `/.well-known/mcp` | found / not found |
| A5 `schema-actions` | `potentialAction` / `SearchAction` for agents | found / not found |
Wording rule: none of these is promised to improve citations. The report says "emerging; no major AI engine has documented using this for ranking".
Implementation: one function `probeAgentReadiness(origin)` in `lib/seo-geo/agent.ts`, 3–5 requests, results stored in `scan.agent`.

---

## 7. Schema validator — `lib/seo-geo/schema/`
**Why:** F3 (broken JSON-LD vanishes) and the skill's 12-part rubric. Today we only know *types found*.

### 7.1 Extraction
Replace `jsonLdNodes` use with `extractStructuredData(html)` returning, per page: `blocks[]` each with `{ source: "jsonld"|"microdata"|"rdfa", raw, parsed?, error?, line? }`. JSON-LD parse errors are kept (message + snippet); `@graph`, arrays and nested `@id` references are flattened into nodes. The old helper is kept for callers that only need types.

### 7.2 Rules (table-driven: `lib/seo-geo/schema/rules.ts`)
For each type: **required**, **recommended**, and deprecated flags. Initial table (verify each against Google's structured-data documentation in Phase 0 and record the page in `source`):
- `Organization`: name, url (required); logo, sameAs, contactPoint, description, foundingDate (recommended).
- `LocalBusiness` (and subtypes): name, address, telephone (required); openingHoursSpecification, geo, priceRange, image, areaServed (recommended).
- `WebSite`: url, name; `potentialAction` SearchAction only when the site has search.
- `Article`/`BlogPosting`/`NewsArticle`: headline, datePublished, author; dateModified, image, publisher (recommended).
- `Person`: name; jobTitle, sameAs, worksFor, knowsAbout, url.
- `Product`/`Offer`/`AggregateRating`/`Review`: Google's required fields.
- `FAQPage`/`Question`/`Answer`; `HowTo`; `BreadcrumbList`; `VideoObject`; `Event`; `Service`; `ProfilePage`.
- Deprecated or restricted (do **not** recommend): HowTo rich results and FAQ rich results are now restricted/limited by Google, so FAQPage stays **recommended for AEO/answer extraction only, not for "rich results"**; `SpecialAnnouncement` and similar retired types are flagged. Phase 0 re-verifies this list from Google documentation, because the skill's list may be dated.

### 7.3 Checks
| id | Measures | Rule | Tags | Fix |
|---|---|---|---|---|
| SC1 `jsonld-valid` | All JSON-LD blocks parse; `@context` is schema.org (https) | fail on any syntax error (evidence: page + message), warn on `http://` context | S A G | guided / auto |
| SC2 `schema-required` | Required properties present per detected type | pass all, warn recommended missing, fail required missing | S A G | guided |
| SC3 `schema-consistency` | Name/phone/address in schema match the visible page and each other (NAP) | warn/fail on mismatch | S G | guided |
| SC4 `schema-ids` | `@id` values stable and referenced (Organization ↔ WebSite ↔ WebPage graph) | pass / warn | G | auto |
| SC5 `sameas-count` | `sameAs` links on the Organization/Person: ≥ 4 pass†, 1–3 warn, 0 fail | counts only reachable, same-entity URLs | G | guided |
| SC6 `sameas-valid` | ≤ 8 sameAs URLs return 200 and are the expected platform (LinkedIn company, YouTube, X, Facebook, Wikipedia, Wikidata, Crunchbase, GitHub) | warn on 4xx/redirect to login | G | guided |
| SC7 `person-author` | Person schema for authors: name, jobTitle, `sameAs` ≥ 1, linked from Article `author` | pass / warn / fail | A G | guided |
| SC8 `speakable` | `SpeakableSpecification` present on answer pages | informational (Google only supports it for news, US) | A | kit |
| SC9 `breadcrumbs` | `BreadcrumbList` on inner pages, matches UI | pass / warn | S | auto |
| SC10 `webpage-nodes` | `WebPage`/`AboutPage`/`ContactPage` with `isPartOf` | warn | G | auto |
| SC11 `schema-js-injected` | Schema present in raw HTML vs only after JS (R3) | fail when JS-only | G | guided |
| SC12 `schema-microdata` | Microdata/RDFa present without JSON-LD | informational "prefer JSON-LD" | S | kit |
| SC13 `schema-deprecated` | Deprecated types, `AggregateRating` self-serving on the home page, hidden-content markup | warn (policy-risk, cited to Google guidelines) | S | guided |
| SC14 `schema-richness` | Number of distinct meaningful types vs the page type | informational score only | G | guided |

### 7.4 Fix integration
Website Builder sites: the existing JSON-LD generator (`lib/websites/seo.ts`) is extended to emit the missing required/recommended properties, `@id` graph, `sameAs` from Brand brief, `Person` author nodes, and `BreadcrumbList`. Pre-publish validation runs the same rules against the generated output, so the platform never ships invalid schema. External sites get a validated JSON-LD snippet to paste (the existing "kit" recipe type).

---

## 8. Content, platforms and brand — the model-judged parts

### 8.1 Content & E-E-A-T depth (`geo-content`)
Mostly deterministic additions; the AI judge only explains.
| id | Measures | Rule | Notes |
|---|---|---|---|
| E1 `word-count` | Words by page type (home, service, blog, product, FAQ, about, location) | benchmark table† in `thresholds.ts` (the skill gives type-specific minima) ; warn below, no reward above | Page type from URL patterns + schema type |
| E2 `readability` | Flesch Reading Ease and mean sentence length | informational unless extreme; **English only** — skip other languages (we already detect `lang`) | |
| E3 `paragraph-shape` | Paragraph length distribution; share of paragraphs 40–150 words (the citability script already scores passages) | feeds existing `citability` | Not a new score |
| E4 `internal-anchor-text` | Generic anchors ("click here", "read more") share; descriptive anchors | warn > 20 %† | Q |
| E5 `content-freshness` | `datePublished` / `dateModified` / visible date; age buckets | pass < 12 months for time-sensitive pages†, warn 12–24, fail > 24; evergreen pages exempt via page-type setting | exists as `dates`; add buckets |
| E6 `author-signals` | Byline + author page + credentials + Person schema (links to SC7) | pass / warn / fail | exists as `author`; add credentials |
| E7 `experience-signals` | First-person experience cues, original images, case studies, numbers | informational (AI-assisted) | |
| E8 `trust-signals` | Reviews, certifications, policies, contact, physical address, privacy | extends existing flags | |
| E9 `disclosures` | Sponsored/affiliate disclosures where affiliate links exist (`rel=sponsored`) | warn when affiliate patterns appear without disclosure | |
| E10 `ai-pattern-flags` | Repeated generic phrases, template-like intros, repeated H2 sets across pages | **warn only**, wording: "reads as templated"; never "AI-written" — detection is unreliable and the claim could harm a client | |
| E11 `duplicate-content` | Near-duplicate pages (shingle similarity ≥ 0.8†) | warn; evidence lists pairs | |
| E12 `topical-coverage` | Pages per topic cluster found from headings/links | informational; links to Playbook keyword plan | |

### 8.2 Per-platform rubrics (`geo-platform-optimizer`)
Today platform scores are a blend of category scores (F8). Add a **second view**, `platformDeep`, with the skill's per-platform criteria scored from checks that already exist or are added here, so no new crawling is needed.

| Platform | Criteria (each maps to existing/new check ids) |
|---|---|
| **Google AI Overviews** | passage-level citability, FAQ/How-to structure, tables/lists, schema validity (SC1–2), E-E-A-T, snippet controls (I3), Core Web Vitals field data (P4), `Googlebot` allowed, freshness |
| **ChatGPT / OpenAI** | `OAI-SearchBot` + `ChatGPT-User` allowed, Bing indexing (C14, C15), entity recognition (Wikipedia/Wikidata/brand), llms.txt, answer-first structure |
| **Perplexity** | `PerplexityBot` allowed, source-rich pages (external citations), Reddit/community presence (brand), freshness, direct-answer paragraphs |
| **Gemini** | Google index health, Knowledge Graph signals (Wikidata, sameAs), YouTube presence, multimodal (images with alt, video schema) |
| **Bing Copilot** | `bingbot` allowed, Bing Webmaster Tools verification meta (`msvalidate.01`, fingerprint), IndexNow (C15), clean sitemaps |
Output: five scores (0–100) with the criteria list, the failing criteria linked to Guide steps. `platformDeep` replaces nothing; the old blended numbers stay in v1 scans. Whether the UI shows both or only the new one is Q3.

### 8.3 Brand and off-site measurements (`geo-brand-mentions`)
Only what an API can verify (D6). All behind provider interfaces, keyed per workspace, with a `not measured` fallback.
| id | Source | Measures |
|---|---|---|
| B1 `wikipedia` | MediaWiki API (no key) | article exists, page length, references count, last edited |
| B2 `wikidata` | Wikidata API | item exists; has official website, social IDs, `instance of` (exists today as a boolean — extend) |
| B3 `youtube` | YouTube Data API (key) | channel exists, subscribers, video count, brand-name search hits |
| B4 `reddit` | Reddit API or DataForSEO SERP for `site:reddit.com "<brand>"` | mention count in top results (heuristic, labelled) |
| B5 `reviews` | Link detection on the site (G2, Capterra, Trustpilot, Google reviews) + SERP check | present / not found |
| B6 `news` | DataForSEO SERP news (credits) | mention count in last 12 months |
| B7 `linkedin` | Link only (we can't read LinkedIn) | presence on site + sameAs; "not measured" for follower counts |
| B8 `knowledge-panel` | DataForSEO SERP | Knowledge Panel present for the brand query |
| B9 `ai-mentions` | DataForSEO LLM Responses/Mentions (already planned in the citation tracker) | brand named in AI answers — **reuses the playbook's citation tracker**; no second implementation |
The skill's "brand mentions correlate 3× more than backlinks" and "YouTube 0.737" figures are not shown to clients (S5). Credit cost: each external source is a metered full-scan add-on, priced in `lib/credits/store.ts` as `seo-geo-brand-deep` (suggest 10 credits) and gated by `lib/admin/access.ts` quota.

### 8.4 Citability and llms.txt (already ported)
No change to the parity-tested scoring. Additions: `C10`/`C11` for llms.txt link health and completeness; passage-level evidence (the 3 best and 3 weakest passages with URL) stored in `Check.evidence` so the Guide's rewrite step can open the weakest passage directly.

---

## 9. Fixing what we find

### 9.1 Website Builder sites: fix once, in the platform (auto)
Because the app serves Website Builder sites itself (F9), many failures are fixed centrally rather than per site:
| Fix | Where | Closes |
|---|---|---|
| Security headers (HSTS, `nosniff`, `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy`, `Permissions-Policy`) on the public site renderer | `next.config.ts` `headers()` scoped to the public-site routes (`app/f/[slug]` and site routes), **not** the console, whose CSP needs a separate review | H1, H3–H6 |
| A conservative CSP (report-only first, then enforce) for public sites | same | H2 |
| Compression and cache headers for generated assets | renderer / hosting config | H9, H10 |
| `robots.txt` with correct AI-crawler groups, `Sitemap:` line, optional `Content-Signal` | existing `robotsTxt()` extended | C1–C4, C14 |
| `sitemap.xml` with real `lastmod` from page `updatedAt` | existing `sitemapXml()` | C5, C7 |
| Canonical self-reference, `lang`, viewport, OG/Twitter tags | renderer | I4, I8, I10, M1 |
| IndexNow key file + ping on publish | new `lib/websites/indexnow.ts`, key in the site's settings (not committed) | C15 |
| `llms.txt` generator (exists) + link-health guard on publish | existing | C10–C11 |
| JSON-LD graph | §7.4 | SC1–SC10 |
| Markdown twin (`page.md`) and `Link: rel=alternate` header — **optional toggle**, off by default | renderer | A1, A2 |
**Read `node_modules/next/dist/docs/` before touching `headers()` or `proxy.ts`** (AGENTS.md: this Next.js has breaking changes). Phase 0 records what Next 16 supports for per-route headers and for the proxy file.
Each auto-fix goes through the existing fix engine: preview → apply → rescan, with `Change`/`FixSet` records so it is reversible.

### 9.2 External sites: guided fixes by platform (kit / guided)
`recipes.ts` gains a **fingerprint-aware instruction table**: the same finding shows steps for the owner's stack (D9).
| Finding | WordPress | Shopify | Wix / Squarespace | Next.js / static | Nginx / Apache | Cloudflare |
|---|---|---|---|---|---|---|
| Security headers | plugin or `functions.php` snippet | theme + app limits, say what's not possible | not editable; say so | `headers()` snippet | config snippet | Transform Rule |
| robots.txt | SEO plugin | `robots.txt.liquid` | built-in editor | file | file | — |
| Redirect chains | redirect plugin | URL redirects | built-in | `redirects()` | rewrite rule | Bulk Redirects |
| Compression / caching | caching plugin | automatic (say so) | automatic | host setting | config | automatic |
Each snippet carries its documentation link and a "limits" line (some hosted builders can't set headers). Snippets are static templates reviewed by a person; the AI doesn't invent configuration at request time.
**Safe-by-default rule:** header snippets that can break a site (CSP, `X-Frame-Options: DENY`, HSTS preload) are shown as *report-only* first with a warning, and HSTS `includeSubDomains`/`preload` are never auto-recommended.

### 9.3 What we never auto-fix
CSP enforcement on third-party sites, HSTS preload, redirects on the user's own domain, DNS, robots changes that block anything, and any change requiring credentials. These are always guided.

---

## 10. How the playbook (Guide) uses this
The playbook plan's derived step status reads check results, so new checks plug into existing phases without new UI concepts:
| Guide phase | Steps added or sharpened | Verified by |
|---|---|---|
| Technical foundation | "Add the security headers", "Fix redirect chains", "Make the HTML complete without JavaScript" (R1–R3), "Fix Core Web Vitals field failures" | H1–H6, U1–U2, R1–R3, P4 |
| Crawl & AI access | "Validate robots.txt", "Allow Bing and the AI search bots", "Make your sitemap trustworthy", "Fix your llms.txt links", "Turn on IndexNow" | C1–C15 |
| Structured data | "Repair broken JSON-LD", "Complete Organization/Person/Article properties", "Connect your sameAs profiles" | SC1–SC7 |
| Content quality | "Fix duplicate titles", "Refresh outdated pages", "Add visible authors" | I9, E5, E6, E11 |
| Brand & entity | "Create/repair Wikidata", "Publish YouTube channel", "Review profiles" | B1–B8 |
| Advanced (optional) | "Agent readiness" | A1–A5 (informational; never marks a phase complete) |
Rules unchanged: *verified* means a check shows it; *self-reported* is the owner's word; a failing check re-opens its step.

---

## 11. Report and UI
- **Technical tab** shows the nine groups as expandable rows (score, weight, top 3 issues), each check with evidence list ("5 pages — show"), a source line ("geo-technical §3"), a "heuristic" pill where D5 applies, a "Why it matters" line from `guidance.ts` and the fix action (auto / kit / guided).
- **Unknown** checks show *why* (§4.2) with a "Run a Full scan" button.
- **Agent readiness** card (§6), separate from scores.
- **Platform deep view** (§8.2): five engine cards with criteria checklists.
- **Delta panel** respects `scoreVersion` (§4.6).
- **Export**: the Markdown/PDF report gains the new groups; the roadmap export (playbook §13) orders items by impact × effort × weight.
- All UI uses the existing CSS variables (`--accent`, `--bg-panel` …). No browser-only data in the first render (mounted flag for any `localStorage` filters).
- Copy rule: every client-facing sentence about a ranking or citation effect is conditional ("can", "may help") unless backed by a vendor document linked in the sources.

---

## 12. Phased delivery
| Phase | Goal | Contents | Ships |
|---|---|---|---|
| **0 — Verify** (½–1 d) | Remove assumptions | Read Next 16 docs on `headers()`/proxy; confirm hosting time limits for scans; list PSI audits actually returned; re-verify Google schema/robots/snippet facts (S2, §7.2); decide Q1–Q6 | Notes in `NOTICE.md` |
| **1 — Engine foundation** | F1–F7 | `safeFetchText` v2, `Check` v2, `catalogue.ts`, groups scoring v2 (flag off), polite crawl settings, evidence plumbing, `scoreVersion` | Behaviour-neutral; tests |
| **2 — Headers, redirects, URLs** | §5.1–5.2 | H1–H16, U1–U12, TLS probe, fingerprint | Quick+Full |
| **3 — Crawl files & indexing** | §5.3–5.4 | C1–C15, I1–I14, bingbot, robots/sitemap validators, llms.txt link health | |
| **4 — Performance & rendering** | §5.5 | P1–P12 from PSI (lab + field), M1–M3, R2–R6 | Full |
| **5 — Schema validator** | §7 | extraction, rules table, SC1–SC14, builder generator upgrades | |
| **6 — Content & platform rubrics** | §8.1–8.2 | E1–E12, `platformDeep` | |
| **7 — Brand sources** | §8.3 | B1–B9 providers, credit price, quotas | |
| **8 — Platform fixes** | §9.1 | security headers, IndexNow, compression/cache, sitemap `lastmod`, robots/Content-Signal, Markdown twin toggle | Website Builder |
| **9 — Agent readiness & UI polish** | §6, §11 | A1–A5, report sections, export | |
| **10 — Switch-on** | | enable `seo-geo-scoring-v2`, announce, monitor, calibrate thresholds | |
Phases 2–7 are independent once Phase 1 lands and can be reordered; Phase 8 depends on the matching checks (2, 3). Turn on v2 scoring only after Phases 1–5 are done, so the technical sub-score has all groups.

---

## 13. Files

**New**
```
lib/seo-geo/catalogue.ts            check registry (4.4)
lib/seo-geo/thresholds.ts           heuristic numbers with sources (D5)
lib/seo-geo/guidance.ts             "why it matters" text per check id
lib/seo-geo/fingerprint.ts          platform / framework / CDN detection
lib/seo-geo/probes/headers.ts       security + response header checks
lib/seo-geo/probes/redirects.ts     redirect traces and policies
lib/seo-geo/probes/urls.ts          URL structure + duplicates
lib/seo-geo/probes/indexing.ts      X-Robots-Tag, meta, canonical, hreflang
lib/seo-geo/probes/crawlfiles.ts    robots syntax, sitemap validity/sampling
lib/seo-geo/probes/tls.ts           certificate + protocol
lib/seo-geo/probes/vitals.ts        PSI lab+field grading
lib/seo-geo/probes/rendering.ts     raw-HTML completeness
lib/seo-geo/probes/content.ts       E-checks
lib/seo-geo/probes/agent.ts         agent readiness
lib/seo-geo/schema/{extract,rules,validate}.ts
lib/seo-geo/platforms.ts            platformDeep rubrics
lib/seo-geo/brand/{wikipedia,wikidata,youtube,reddit,serp}.ts   provider interfaces
lib/websites/indexnow.ts
lib/seo-geo/__tests__/{headers,redirects,urls,indexing,crawlfiles,vitals,schema,rendering,content,platforms,agent,scoring-v2,fingerprint}.test.ts
lib/net/__tests__/safe-fetch-headers.test.ts
```
**Changed**
```
lib/net/safe-fetch.ts               headers, trace, ttfb, HEAD
lib/ai-audit/crawl.ts               keep schema errors, expose PSI metrics + field block, canonical URL de-dup, depth
lib/seo-geo/{types,checks,score,scan,crawlers,recipes,store}.ts
lib/seo-geo/NOTICE.md               S1, S3 decisions; new "ported" rows
lib/websites/seo.ts                 JSON-LD graph, robots/sitemap/llms upgrades
next.config.ts / proxy.ts           public-site headers (after Phase 0)
lib/credits/store.ts, lib/admin/access.ts   seo-geo-brand-deep price + quota
lib/agents/{defs,seed-files,wiring,use}.ts   overlay agents (§14)
components/…/seo-geo/*              Technical tab, agent-readiness card, platform deep view
```
`lib/__tests__/route-coverage.test.ts` still applies: any new route stays wrapped in `ownerRoute(...)`/`publicRoute(...)`.

---

## 14. Agent Configuration Center
Overlay agents, so wording and rubric tuning don't need a deploy:
- `seo-geo-technical-explainer` — turns a group's failing checks and evidence into plain-language fixes. **Input is the structured evidence only; the agent can't change a status.**
- `seo-geo-schema-fixer` — proposes the corrected JSON-LD for a failing block; output is validated by §7 before it is shown.
- `seo-geo-platform-advisor` — wording for `platformDeep`.
Their seed prompts mirror the skill's `agents/geo-technical.md`, `agents/geo-schema.md`, `agents/geo-ai-visibility.md` (rewritten, not copied verbatim; MIT notice kept in `NOTICE.md`).

---

## 15. Tests
- **Header/transport:** a mocked `fetch` per case — each header present/absent/weak; HSTS `max-age` boundary; redirect chain with 301→302→200; loop; TTFB measured.
- **Scoring v2:** group weights sum to 100; unknowns excluded and weights renormalised; adding a failing low-weight check cannot drop `render` below its own score; v1 scans load and are not rescored; delta across versions shows the notice.
- **Parity (must stay green):** citability, SSR, 14-bot crawler status, llms.txt tier. If adding `bingbot` changes the pinned crawler test, update the pin deliberately and note it in `NOTICE.md`.
- **Robots/sitemap fixtures:** BOM, no `User-agent`, 4xx and 5xx behaviour, oversized, wrong content-type; sitemap with 50 001 URLs, relative URLs, mixed hosts, identical `lastmod`.
- **Schema:** broken JSON, `@graph`, nested `@id`, missing required property per type, `http://` context, JS-only schema, deprecated type.
- **Rendering:** SPA shell vs SSR page vs hybrid.
- **PSI:** lab-pass/field-fail case yields a fail; no field data yields "not available" not "pass".
- **Politeness:** adaptive delay increases after a 429; deadline stops the crawl and reports skipped URLs.
- **SSRF:** header/redirect probes and TLS probe reject private, loopback and link-local targets; redirects to private IPs are blocked; `HEAD` never reads a body.
- **Draft scan:** header-dependent checks are `unknown` with the right reason.
- **Fingerprint:** fixtures for WordPress, Shopify, Wix, Next.js, Cloudflare.
- **Route coverage:** unchanged.
- **UI:** first-render hydration safe; evidence lists collapse; unknown explanations show. Open the page in the dev server and check it (CLAUDE.md "Before finishing" step 3).
Before finishing each phase: `npx tsc --noEmit -p .` and the relevant Vitest folder.

---

## 16. Risks
| Risk | Mitigation |
|---|---|
| Score drops after v2 and clients panic | `scoreVersion`, delta notice, admin switch-on date, a "what changed" banner and rescoring only on the next scan |
| A stricter crawl harms small sites or gets us blocked | adaptive delay, hard caps, identifying UA, robots respected, Full scans only for the heavy probes |
| Scan time exceeds hosting limits | Phase 0 measurement; split Full scans into stages persisted in `store.ts` (resume) |
| Thresholds from the skill are unsourced (S5) | `heuristic` flag, UI label, configurable, never stated as fact |
| Wrong "fail" from a CDN/WAF challenge | H16 detects challenge pages; evidence shown; unknown rather than fail on 403/429 |
| Header changes break the Website Builder (CSP, framing) | report-only first, scoped to public-site routes, feature-flagged, builder preview excluded from `X-Frame-Options` |
| HSTS applied wrongly locks users out | never auto-add `preload`/`includeSubDomains`; builder sets HSTS only on HTTPS custom domains |
| External APIs cost money or change | provider interfaces, per-workspace keys, credit price, `not measured` fallback, cache for 24 h |
| Claims about AI-citation effects overreach | copy rule (§11); informational-only for agent readiness; sources listed |
| AI-pattern flags (E10) misread as accusations | wording "templated", warn only, off in client PDF by default |
| Scope creep (≈ 130 checks) | phases are independently shippable; Quick scan only runs the cheap subset |
| Secrets | provider keys only in `.env.local` / workspace settings; IndexNow key stored per site; nothing committed |

---

## 17. Acceptance criteria
1. A Full scan of a live site returns all nine technical groups, each with evidence for every non-pass check.
2. Security-header, redirect, `X-Robots-Tag`, TTFB and compression findings match `curl -sI` for ten test sites.
3. Broken JSON-LD on a test page is reported with the page and error; the site no longer appears "schema-less".
4. A page with passing lab performance and failing field INP shows a **fail**.
5. Draft scans never fail a header check; they show "needs the live site".
6. A site that blocks AI user-agents at the WAF is flagged (H16).
7. v1 scans open unchanged; the delta panel states the scoring change.
8. A Website Builder site after "Apply platform fixes" scores pass on H1, H3–H6, C1–C5, C7, I4, I8, M1, SC1–SC4 on the next scan; all changes are reversible.
9. Agent readiness never changes a score.
10. Parity tests green; `npx tsc --noEmit -p .` clean; route-coverage test green.
11. A Quick scan is no slower than today by more than 10 %.
12. External-source checks say "not measured" when a key is missing.

---

## 18. Open questions (defaults in brackets)
- **Q1** Scoring switch: ship v2 for all sites on a date [yes, with banner], or only new scans?
- **Q2** Should Website Builder public sites get a **CSP** at all in v1 [report-only only]?
- **Q3** Platform view: show both blended and deep scores [show deep, keep blended in history only].
- **Q4** Brand sources: which keys do you hold — YouTube Data API, DataForSEO (already)? [Wikipedia/Wikidata first, no key needed].
- **Q5** Full scan credit price after adding probes [keep 15; brand-deep as a separate 10-credit add-on].
- **Q6** Markdown twin pages for builder sites [off by default, toggle per site].
- **Q7** Mobile PSI only, or desktop as well [mobile only].

---

## 19. Sources
Skill repo, pinned commit `d5535343743332cb9e34085bf01f07ea54871b20`: `skills/geo-technical/SKILL.md`, `agents/geo-technical.md`, `skills/geo-crawlers/SKILL.md`, `skills/geo-schema/SKILL.md`, `agents/geo-schema.md`, `skills/geo-content/SKILL.md`, `skills/geo-platform-optimizer/SKILL.md`, `skills/geo-llmstxt/SKILL.md`, `skills/geo-brand-mentions/SKILL.md`, `skills/geo-citability/SKILL.md`, `skills/geo-audit/SKILL.md`, `docs/scoring-methodology.md`, `scripts/fetch_page.py`, `tests/test_fetch_page_ssr.py`.
App: `lib/seo-geo/{checks,types,score,scan,crawlers,ssr,store,NOTICE.md}`, `lib/ai-audit/crawl.ts`, `lib/net/safe-fetch.ts`, `lib/websites/seo.ts`, `lib/credits/store.ts`, `lib/admin/access.ts`, `next.config.ts`, `proxy.ts`.
To verify in Phase 0 from primary documentation (not from the skill): Google Search Central (robots.txt behaviour and status codes, robots meta/`X-Robots-Tag`, snippet controls, structured-data requirements and restrictions, Core Web Vitals thresholds, sitemap limits), web.dev (CWV), RFC 9116 (security.txt), RFC 8288 (Link header), the IndexNow protocol, OpenAI/Anthropic/Perplexity/Google crawler documentation pages, MDN (security headers).
