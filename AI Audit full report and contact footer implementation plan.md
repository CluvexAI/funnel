# AI Audit: full report, business-specific analysis and contact footer — implementation plan

Status: plan only, no code changed. Written against the code as it stands on 7 Nov 2026.

## 1. Goal

Turn the AI Audit from a local-fame report into a full digital audit that is analysed for the specific business (a restaurant is judged differently from a dentist), and end every report with who prepared it and how to reach them.

Requested content, in the order asked:

1. Google Business Profile reviews, number of reviews, keywords ranked, keyword position in Google
2. Facebook / Instagram visitors, visitors per month, viral social posts, visitor analysis
3. Website rank, website keywords, content ranking
4. AEO / GEO audit, technical audit, domain authority, website structure, backlinks, SEO audit
5. GMB audit, competitor analysis
6. Footer: who generated the audit, WhatsApp, phone, company name, contact person
7. Analysis must fit the business

## 2. What already exists (so we extend, not rebuild)

| Area | Where | State |
|---|---|---|
| Audit run, progress, storage | `lib/ai-audit/store.ts` (`startAudit` → `analyse`, 5 steps, stored in `app_documents` "ai-audits") | Working. Adding steps is cheap. |
| GBP reviews, star split, newest reviews, hours/phone/website flags | `lib/ai-audit/signals.ts` (`gbpFrom`) via Maps scraper engine | Done |
| Keyword rank in Google Maps | `signals.ts` (`keywordsFor`, `rankPositions`, `rankScore`) | Done, but only 4 generic templates ("X in city", "best X in city"…) and Maps only, not organic Google |
| Social links and follower counts | `signals.ts` (`socialCounts`, `parseProfile`) | Done where the public page shows counts |
| Visitors, followers, one viral post | `ManualFigures` + `FiguresModal` + `PATCH /api/ai-audit/[id]` | Single month, one post, typed by reseller |
| Competitors (3 nearby) | `local.ts` `pickCompetitors`, `Competitor` | Reviews, rating, fame score, Maps ranks only |
| Basic on-page SEO and conversion checks | `analyze.ts` `extractFacts` / `buildFindings` | Title, meta, H1, canonical, schema, OG, alt text, viewport, tel/WhatsApp/form, analytics |
| Per-trade guidance for the AI writer | `agent.ts` `typeGuidance` (6 trades) | Text hint only, not used by the checks |
| Section notes written by the agent | `agent.ts` `builtinNotes`, `SectionNotes` (reviews, rankings, social, visitors) | Done for 4 sections |
| Reseller view | `app/(console)/ai-audit/[id]/page.tsx` + `components/ai-audit/signal-sections.tsx` | Done |
| Public owner view | `app/audit/[slug]/page.tsx` + `app/api/audit/[slug]/route.ts` (curated fields only) + `audit-public.css` | Done |
| "Prepared by" | `preparedBy` = logged-in user's name; brand = `{name, slug}` only (`lib/sync/brand.ts`) | No phone, WhatsApp or contact person anywhere |

So items 1 and most of 2 are partly built. The real gaps are: website ranking and keywords, content ranking, AEO/GEO, technical audit, domain authority, backlinks, site structure, a proper GMB audit, richer competitor analysis, monthly visitor trend, and the footer. Analysis is also not yet tailored per business type beyond a text hint.

## 3. What cannot be measured from outside, and how we stay honest

The module header already sets the rule: "Nothing here is guessed: a value that cannot be found is left out and the report says so." Keep it. Three of the requested items need data we cannot scrape reliably:

- **Domain authority and backlinks**: Moz DA and Ahrefs DR are proprietary. We can only get them from a paid API. Without one, show "not measured" rather than an invented number.
- **Organic Google rankings for the website** (website rank, website keywords): needs a SERP or rank-data API. Google Maps position (already built) is not the same as organic position.
- **Visitors, Facebook/Instagram reach, viral posts**: private to the owner. Stays owner-supplied (extended below), with optional Google Analytics / Meta connection later.

DataForSEO credentials and an OpenCode key are now in `.env.local` (section 9). The design below uses a provider interface so the report works with whatever is configured and degrades to "not measured" otherwise.

## 4. Data model (additive, old audits keep rendering)

Add one optional block to `Audit` in `store.ts`; every field optional, nothing existing changes shape.

```ts
interface DeepAudit {
  profile: TradeProfile["id"];              // restaurant | clinic | gym | salon | realty | education | generic
  technical?: TechnicalAudit;               // robots, sitemap, redirects, SSL, broken links, page speed
  structure?: SiteStructure;                // pages found, depth, nav, internal links, orphan/thin pages
  content?: ContentAudit;                   // per page: topic, words, headings, target keyword, rank
  seo?: { keywords: SiteKeyword[]; ranks: OrganicRank[]; score: number };
  authority?: { domainRating: number | null; backlinks: number | null; referringDomains: number | null; topLinks: BackLink[]; source: string };
  aeo?: AeoAudit;                           // AI-search readiness
  gmb?: GmbAudit;                           // profile completeness checklist
  competitorSeo?: CompetitorRow[];          // side-by-side table
  scores?: Record<"seo"|"technical"|"content"|"aeo"|"gmb"|"authority"|"social", number | null>;
  actionPlan?: { when: "week1"|"month1"|"month3"; title: string; why: string; impact: "high"|"medium"|"low" }[];
  measuredAt: number;
}
```

- Scores are `number | null`; null means "not measured" and is excluded from the overall average and shown as a grey "Not measured" tile.
- Do **not** extend `AuditCategory` / `Scores` in `analyze.ts`. Those are a fixed 5-key record used by `scoreFindings`, the initial audit in `startAudit`, and `analyze.test.ts`. A separate `deep.scores` avoids breaking them.
- `ManualFigures` gains: `monthlySeries: {month: "2026-10", visitors: number}[]` (last 6 months), `socialReach: {instagram?: number, facebook?: number}`, and `viralPosts: {url, platform, reach, note}[]` (up to 3). Keep the old fields so saved audits still load; `saveManualFigures` maps them forward.

## 5. New modules (all under `lib/ai-audit/`, each pure parsing + a thin network layer, same pattern as `signals.ts`)

1. **`profiles.ts`: business-type profiles.** One table keyed by trade, replacing the regex in `typeGuidance`. Each profile holds: keyword templates ("family restaurant in {city}", "veg restaurant near {area}", "birthday party venue {city}"), expected schema types (`Restaurant`, `Dentist`…), expected pages (menu, reservations / treatments, appointments / plans, classes), GMB attributes to check (menu link, order link, booking link, services list), the AEO question set ("best {trade} in {city}", "is {name} good for families"), conversion signals that matter (WhatsApp order, table booking, appointment booking), and weight overrides for the overall score. Every other module reads the profile, which is what makes the analysis "as per the business". `agent.ts` keeps using it for the Claude prompt.
2. **`technical.ts`**: fetch `/robots.txt`, `/sitemap.xml`, `/llms.txt`; check www/non-www and http→https redirect, SSL expiry (via TLS peer cert), status of up to 25 internal links (HEAD, capped, through `safeFetchText` so the SSRF guard stays), canonical consistency, mixed content, response headers (caching, compression). Core Web Vitals and mobile speed via the free PageSpeed Insights API when a key is set; otherwise keep the current server-response timing only.
3. **`structure.ts`**: crawl up to ~15 same-host pages breadth-first from the home page (polite delay, `safeFetchText`, size cap). Output: page list with depth, title/H1/word count, internal link counts, orphan pages, thin pages (<150 words), duplicate titles, whether the profile's expected pages exist (e.g. no menu page for a restaurant).
4. **`content.ts` + `seo.ts`**: derive website keywords from titles, H1/H2, anchor text and GBP categories (plain TF-IDF style counting, no model), then check organic rank for the top 8–10 via the rank provider. "Content ranking" = per page: target keyword, position, words, gaps vs the competitor's page.
5. **`authority.ts`**: provider adapter with one function `getAuthority(domain)`. Implementations: DataForSEO or Moz (paid, pick one), Open PageRank (free, a 0–10 domain score only, no backlinks). Returns nulls when no provider is configured.
6. **`aeo.ts`: AEO / GEO.** Checks we can do ourselves, deterministically: AI crawler access in robots.txt (GPTBot, ClaudeBot, PerplexityBot, Google-Extended), `llms.txt`, JSON-LD completeness for the trade's schema type (address, hours, geo, sameAs, aggregateRating, menu/hasOfferCatalog), FAQ / Q&A blocks, answer-style content (direct answer in the first 50 words under question headings), NAP consistency between site and GBP, E-E-A-T signals (about page, named people, credentials, reviews on site), entity links (`sameAs` to GBP, Facebook, Instagram). Optionally ask Claude the profile's question set and record whether the business is named in the answers; if no key is set, skip that part and say so. The `geo-seo` skill available in this environment covers the same ground (citability, AI crawlers, llms.txt, schema) and is the reference for the checklist, though it is not part of this repo.
7. **`gmb.ts`: GMB audit.** Score a checklist from data we already scrape plus the Places API (key already in `.env.local` as `GOOGLE_MAPS_API_KEY`): primary and secondary categories, description present, hours, phone, website, photo count, menu/services listed, booking/order link, attributes, recent review activity (newest review age from `recent[0].when`), owner replies to reviews, Q&A, posts. Each line is pass / fail / unknown with a fix, weighted by the profile.
8. **`competitors.ts` (extend `local.ts`)**: keep the 3 nearby rivals, and for each run the cheap parts of the above: has website, schema present, sitemap, AEO basics, review count/rating/recency, Maps positions for the same keywords. Output a side-by-side table (you vs 3) with a "where they beat you" line per row. Run limited checks only, to keep audit time and engine load bounded.

Everything writes into `DeepAudit` via `patchAudit`, one step at a time, so a failure in one module leaves the rest of the report intact (same "every step has a fallback" rule as today).

## 6. Run pipeline changes (`store.ts`)

Current steps: 8 / 30 / 60 / 75 / 90 %. New order, still capped at two concurrent audits by `turn()`:

| % | Stage label | Work |
|---|---|---|
| 8 | Checking online presence | existing website fetch |
| 20 | Crawling website structure | `structure.ts`, `technical.ts` |
| 35 | Checking Google rankings and competitors | existing `gatherAll` + organic ranks + `competitors.ts` |
| 50 | Checking domain authority and backlinks | `authority.ts` |
| 60 | Checking AI-search readiness | `aeo.ts` |
| 68 | Auditing Google Business Profile | `gmb.ts` |
| 78 | Finding revenue gaps | existing |
| 86 | Writing analysis and action plan | extended `runAgent` |
| 94 | Building portal proposal | existing |

The reseller page `STEPS` array must be updated in step (it matches `audit.stage` by exact string). The 6-minute `STALE_MS` will be too short for a crawl: raise to about 12 minutes and keep per-module timeouts (for example 40 s each) so the total stays bounded. Credits: `POST /api/ai-audit` takes a `depth: "quick" | "deep"` field. Quick keeps today's behaviour and the `ai-audit` price. Deep calls `metered(ws, "ai-audit-deep", ...)`, which needs: a default price in `DEFAULT_PRICES` and its label in `lib/credits/store.ts`; a daily limit in `lib/workspace-quota.ts` and the plan quotas in `lib/admin/access.ts` (suggest 3 a day, since each run spends DataForSEO money); the route-to-tool maps in `access.ts` and the admin credits screen so the price is editable; and `ai-audit-deep` counted with `ai-audit` for the tool on/off switch. Charge happens before the run and is refunded on failure, as `meter.ts` already does. Quick audits skip the crawl, authority, AEO and GMB steps and show a "Run deep audit" button on the finished report.

## 7. AI analysis "as per the business"

- `runAgent` input gains `deep` and the `TradeProfile`. The JSON contract grows `sectionNotes` keys for `seo`, `technical`, `structure`, `content`, `aeo`, `gmb`, `authority`, `competitors`, plus `actionPlan` (6–8 items, ordered by impact for this trade).
- The model call is `askModel` in `agent.ts` (OpenCode first, Claude second, built-in last).
- Prompt rule stays: use only the given facts, never invent numbers; where a section is "not measured", say what is missing and how to get it.
- `builtinNotes` / `builtinAgent` get the same sections written from templates, so the report still completes when no AI service is reachable.
- Each finding is phrased in the trade's terms (restaurant: "no menu page", "no table booking"; clinic: "no appointment booking", "doctor credentials missing").

## 8. Report UI

**Reseller view** (`app/(console)/ai-audit/[id]/page.tsx`): add a third tab, `Audit Report | Deep Audit | Pitch Scripts`, or keep one scrolling report with anchor chips. New components in `components/ai-audit/` next to `signal-sections.tsx`: `SeoSection`, `TechnicalSection`, `StructureSection`, `AuthoritySection`, `AeoSection`, `GmbSection`, `CompetitorTable`, `ActionPlan`, and an extended `FiguresModal` (6-month visitors, reach, up to 3 viral posts).

**Public owner view** (`app/audit/[slug]/page.tsx`): keep the existing look (`pa-` classes in `audit-public.css`: cream paper, black outlines, hard shadows). Section order:

1. What is holding you back (existing)
2. Proof of the gap (existing)
3. Your numbers: GBP reviews, Maps keyword positions, social, visitors and viral posts (existing, extended with the monthly bars and viral list)
4. Website health: SEO, technical, structure, content ranking, domain authority and backlinks
5. AI search readiness (AEO / GEO)
6. Google Business Profile audit
7. You vs competitors (table)
8. Your 30-60-90 day action plan
9. What fixes it (existing proposal)
10. **Contact footer** (section 10)

`GET /api/audit/[slug]` returns curated fields only. Extend `publicSignals`-style helpers for each new block: scores, pass/fail lines, counts. Never return raw crawled HTML, internal URLs beyond the owner's own site, or reviewer text. Mobile first: this is opened from WhatsApp on a phone.

Sections whose score is null render a one-line "Not measured, here is why" card instead of disappearing, so the owner is not shown a half-empty report without explanation.

## 9. Decisions (confirmed 7 Nov 2026)

1. **Rank, authority and backlink provider: DataForSEO.** Already in `.env.local` as `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` (HTTP Basic auth, server only). One adapter (`authority.ts` plus the rank calls in `seo.ts`) supplies organic Google positions for the website's keywords, ranked keywords, backlinks, referring domains and a domain rank. DataForSEO's rank is its own score, not Moz DA, so the report labels it "Domain strength (DataForSEO)". Check current per-request prices on their site and set the deep-audit credit price (below) from real cost. If the credentials are missing or a call fails, the section shows "Not measured".
2. **AI writer: OpenCode, with Claude as backup.** `OPENCODE_API_KEY` is set, and `lib/ai-audit/agent.ts` already tries OpenCode first (`https://opencode.ai/zen/v1/chat/completions`, model from `OPENCODE_MODEL`, default `deepseek-v4.1-flash`), then `ANTHROPIC_API_KEY` if present, then the built-in writer, and records `aiProblem` so the reseller page says why AI was not used. The new sections reuse this same `askModel` path, so no new AI plumbing. Two consequences: (a) the larger deep-audit JSON needs a higher `max_tokens` and may be better split into two calls (analysis, then action plan) so a long answer is not cut off; (b) the optional AEO check "is the business named in AI answers" would be asking the OpenCode model, not ChatGPT, Perplexity or Google AI Overviews, so it must be labelled "asked an AI model", never "appears in ChatGPT". Until you confirm which model should write the report, the default stays as is. Check the `OPENCODE_MODEL` value you want in production.
3. **Branding and contact details.** You said branding is platform-wide, but in the code `agency-brand` is stored once per reseller workspace (`perWorkspace: true` in `lib/sync/store.ts`; the agency/admin uses the original). Built as: the contact fields live in that same record, so the platform owner fills them once for the agency and each reseller fills their own for theirs. A report always shows the workspace that made it, and there is deliberately no fallback to the agency's details for a reseller who left them empty, because that would send their prospects to the platform owner. An empty reseller gets a banner on the report instead. If you want one fixed contact for every reseller, say so; it is a small change.
4. **Deeper audit costs more credits.** Credits are already per tool and admin-editable (`DEFAULT_PRICES` in `lib/credits/store.ts`: `ai-audit` = 5). Add a second tool key `ai-audit-deep` with a higher default (suggest 15; adjust once DataForSEO cost per audit is known) and let the reseller choose "Quick audit (5)" or "Deep audit (15)" on the AI Audit page. See section 6.
5. **"Visitors per pay month" = visitors per month**, entered as a 6-month series (assumption; shout if you meant paid-ad visitors).

## 10. Contact footer (who generated the audit)

Fields: company name, contact person, WhatsApp number, phone number (optionally email and website).

- **Where entered:** Settings → Branding (platform-wide, so entered once), next to the existing name and slug. Extend `Brand` in `lib/sync/brand.ts` with `contactPerson`, `phone`, `whatsapp`, `email?`; `readBrand` fills safe defaults so existing saved brands still load. Validate the numbers with the existing `whatsappDigits()` (adds +91 to 10-digit numbers) and require at least a company name and one of WhatsApp or phone.
- **Snapshot at creation:** copy the contact block into the audit as `preparedByInfo {company, person, whatsapp, phone}` when `startAudit` runs, so editing the brand later does not silently change a report that was already sent. `preparedBy` (the user's name) stays for old audits and as the fallback for contact person.
- **Public footer:** a closing block on the public page: "Prepared by {company}", "Contact: {person}", a **Chat on WhatsApp** button (`https://wa.me/<digits>?text=` with a prefilled "Hi, I saw the audit for {business}"), a **Call** button (`tel:`), and the numbers in plain text. Also shown in print (`@media print`) and at the end of the reseller report. `GET /api/audit/[slug]` returns `contact` explicitly.
- **Guard:** if the contact fields are empty when an audit finishes, the reseller page shows a banner "Add your contact details so the owner can reach you" linking to Settings, and the public footer falls back to the company name only (never an empty or fake number).
- Old audits without a snapshot render the footer from the current brand.

## 11. Build phases

| Phase | Scope | Result |
|---|---|---|
| 1 | **Built 7 Nov:** contact footer (Brand fields + Settings form, audit snapshot, public footer, reseller banner, "Update contact" button) and the `profiles.ts` table. | Shippable alone; footer is the most visible ask |
| 2 | `technical.ts`, `structure.ts`, extended on-page SEO, `seo.ts` keyword extraction (no ranks yet), `aeo.ts` deterministic checks, `gmb.ts`. UI sections 4–6. | Full audit without paid data; authority and organic ranks show "not measured" |
| 3 | `competitors.ts` side-by-side, action plan, trade-specific agent notes (builtin + Claude), monthly visitors / reach / viral posts in `FiguresModal` and public view. | Business-specific analysis complete |
| 4 | DataForSEO adapter (organic ranks, ranked keywords, backlinks, domain strength), deep-audit credit price and quota; optional Google Analytics and Meta Insights connection using the existing Google and Facebook sign-in so visitors and reach need no typing; optional Claude "named in AI answers" test. | Filled authority, backlinks, organic positions |

## 12. Tests and verification

- Unit tests next to the existing ones in `lib/ai-audit/__tests__/`: robots.txt parsing and AI-bot rules, sitemap parsing, structure metrics from fixture HTML, keyword extraction, GMB checklist scoring, AEO scoring, authority adapter returning nulls, contact-block validation and the `wa.me` link. Pure-function style like `signals.test.ts`.
- Fixture: a restaurant with a thin site, using the Anushree's Fine Dine, Badlapur case from your screenshots (4.7 rating, 133 reviews, no website) and one with a full site, to check both the "no website" and "full site" paths and that no section crashes when a module returns nothing.
- Route tests: `GET /api/audit/[slug]` exposes only the curated fields and never raw crawl data (extend the checks in `lib/__tests__/route-coverage.test.ts` and workspace isolation).
- Safety: all crawling goes through `safeFetchText` (private-address blocking, redirect checks, size and time caps); add a per-audit request budget and a polite delay.
- Manual: run an audit on a real site with no sitemap, a blocked robots.txt, and a slow server; confirm progress labels match the reseller `STEPS`, old saved audits still open, and the public page reads well at phone width and in print.

## 13. Risks

- Crawling adds time and load on the Maps engine host; keep the two-at-once cap, per-module timeouts and the page budget.
- Social follower counts parse from public meta tags and break when platforms change them; they already degrade to "not public".
- Estimated rupee loss (`estimateLoss`) is a rough baseline; keep the "not a promise" disclaimer and do not tie it to the new scores.
- Showing many sections to a business owner can overwhelm them: lead with the score summary and the action plan, keep details collapsible on the public page.

> **Phase 2 built:** website crawl, technical, structure, SEO, AI-search (AEO/GEO) and Google Business Profile audits (`lib/ai-audit/crawl.ts`, `deep.ts`, `deep-meta.ts`), wired into the pipeline (7 steps), public report and reseller view. Credit split (quick vs deep) is Phase 4.

> **Phase 3 built:** competitor table, 30-60-90 plan (`lib/ai-audit/plan.ts`), visitors by month, audit results fed to the AI writer.
> **Phase 4 built:** quick (5 credits) vs deep (15 credits, 3 a day, tool `ai-audit-deep`). Quick skips the crawl and DataForSEO. Deep audits record crawl time, DataForSEO time and cost on the audit (agency view only). Existing saved plan presets keep their old quota rows; add an `ai-audit-deep` row in the admin screen.

> **Social profiles built:** `lib/ai-audit/social.ts`. Profiles are found on the Google listing and the website, read from public page tags, and judged in a new "Facebook and Instagram" section (also in quick audits).
