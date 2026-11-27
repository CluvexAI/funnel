# Implementation Plan: Ideal Customer Profiles (ICP) + Claude AI Employee for Viral Social Posts

**Product:** cluvexfunnel (Adoll) · **Module:** Social Media app (`/social-media`) · **Extends:** `Social Media app implementation plan.md` (Phases 0 to 3)
**Agent:** a new **Claude AI Employee** (Class A in the Agent Configuration Center) that studies the audience and the trends, then writes posts built to travel, in the brand's own tone.

---

## 1. Goal, and what "viral" can honestly mean

**Goal.** For every brand in Social Media, the user defines one or more **Ideal Customer Profiles (ICPs)**. The Claude AI Employee reads them, scans what is trending in the brand's niche, and puts the strongest post opportunities in front of the user, drafted in the brand's own voice. The user approves, and the post is scheduled and published through the existing pipeline.

**Honest framing (must be reflected in the UI copy).** No system can promise a post will go viral. What this module does is raise the odds and learn from results:
1. It starts from real audience pain points (ICP), not generic topics.
2. It picks moments when the topic is gaining attention, not stale ones.
3. It uses proven hook structures and platform-native formats.
4. It writes several candidates, critiques them against a rubric, and rewrites the weak ones ("at-most effort" = a multi-pass pipeline, not a single prompt).
5. It measures every post against the account's own baseline and feeds the lessons back.

The score shown to users is called **"Predicted engagement potential"** with a confidence label, never "viral guarantee".

**Non-goals:** fake engagement, buying reach, auto-commenting on other people's posts, scraping platforms against their terms, copying competitors' posts, posting without approval in v1.

---

## 2. Screenshot analysis (3 screens: a 3-step ICP wizard)

The reference is a 3-step "ICP creation" flow (the placeholder `snov.io/email-finder` shows it comes from Snov.io, which you already analysed).

| Step | Screen | Fields and actions | What we build |
|---|---|---|---|
| **1/3** | **Add your company** | Website link of the product/service + language picker + **Generate description with AI**; Product or service name* (0/100); Company name* (0/100); Company description* (0/5,000); Cancel / Next. Text: "the more, the better. This will help our AI generate tailored ICPs…" | Company step. The AI button fetches the site and drafts the descriptions. Reuse the 360° business profile idea (`business-profile-inference`) so nothing is invented. |
| **2/3** | **Add more product details for ICP refinement** | Product or service description* (0/5,000); Key features (0/5,000); Benefits (0/5,000); "Learn more" tips | Product step. Gives the AI differentiators and outcomes to write from. |
| **3/3** | **Create ideal customer profiles** | Banner "Product or service name: digital marketing" + **Generate ICPs**; manual form "Ideal customer profile #1": Name* (0/100), Industry* (0/200), Location* (0/200), Job title* (0/200), Company size* (0/200), Pain Points* (0/500); **Add custom ICP**; Cancel / Save | ICP step. AI proposes several ICPs to choose from; the user can also type their own. |

**Correction to the earlier plan:** the previous plan assumed wizard steps 1 and 2 were "Business details" and "Connect socials". The screenshots show they are **Company** and **Product details**. Connecting socials stays a separate flow (Settings and the Socials button). This plan replaces §5.2 of the earlier plan.

**Adaptations we recommend (not in the reference):**
- The reference is B2B (job title, company size are required). Many of your brands are local or consumer businesses. Add an ICP **type: B2B | B2C**. For B2C, Job title and Company size become optional and **Age range, Interests, Buying triggers** are offered instead. Name, Industry, Location and Pain points stay required.
- Add **Goals / desired outcomes**, **Objections**, **Where they hang out (platforms)** and **Language** as optional fields. These materially improve post quality.
- Show a "Preview what posts this ICP would get" action after saving, so the value is visible straight away.

---

## 3. What already exists (reuse)

| Existing piece | Where | How it is used here |
|---|---|---|
| Research with 4 lenses (audience questions, trending topics, competitor angles, local/seasonal), Perplexity call, scoring, dedupe, monthly budget cap, **built-in fallback when no API key** | `lib/content-studio/research.ts` | Trend scan. Extended with ICP-aware and viral-format lenses (§5.2). |
| Draft generation per platform, regenerate, policy guard, platform limits | `generation.ts`, `policy.ts` | Draft and guard stages. |
| `BrandProfile` (voice, audience, banned topics/claims, hashtags, CTAs, languages, `learnings`) | `types.ts`, `store.ts` | Holds voice; `audience` is a single string today and is superseded by ICPs. |
| Analytics sync, `weeklyLearnings`, `preferredHours`, scorecard | `analytics.ts` | Measure and learn. |
| Multi-provider structured LLM calls (`generateStructured`, Anthropic/OpenAI/Gemini/builtin) | `llm.ts` | Model calls with JSON validation. |
| **Agent Configuration Center**: classes (A = "Claude AI Employee"), tiers (automate / human approval / never autonomous), versions, SKILL.md / MEMORY.md / SOP files, test cases and pass threshold, monthly cap, run log, `learnFromData` improvement suggestions | `lib/agents/*` (`defs.ts`, `runtime.ts`, `use.ts`, `improve.ts`, `types.ts`) | The new employee is registered here so admins can edit its instructions, skills and approval tiers without code. |
| Credits metering | `lib/credits/meter.ts` (`metered`) | Every AI action costs credits and respects plan quotas. |
| Video/reel scripts and creative | `video-ai.ts`, `creative-gen.ts`, `lib/ai-video` | Visual briefs and reels. |
| Scheduler, publishers, approvals, kill switch | `scheduler.ts`, `publishers.ts` | Publishing. |

**Gaps this plan fills:** no ICP model; research does not use ICP pain points; no extracted brand-voice profile or tone-match check; no hook strategy; no multi-candidate critique loop; no predicted-potential score; no per-ICP performance tracking; no hook experiments.

**Important existing behaviour to design around:** when `PERPLEXITY_API_KEY` is missing, research falls back to a **built-in** idea generator. That is not live trend analysis. The UI must say "Live trend data unavailable" and the employee must not describe ideas as "trending" in that mode.

---

## 4. Architecture

```
Setup wizard (Company → Product → ICPs)         Voice learning (website + past posts + examples)
          │                                                     │
          ▼                                                     ▼
   Brand + ICP store ───────────────┬──────────────► Voice Profile (editable "voice card")
                                    │
                   Claude AI Employee "Social Viral Strategist"  (lib/social-ai/*, registered in lib/agents)
                                    │
   S1 Trend scan ► S2 Opportunity scoring ► S3 Hooks & angles ► S4 Draft in brand voice
                                                                       │
   S8 Learn ◄ S7 Measure ◄ S6 Schedule & publish ◄ S5 Critic + rewrite loop ► Policy guard ► Approval queue
```

- Code lives in `lib/social-ai/` and calls the shared engine (store, scheduler, publishers) from the Social Media app plan. Routes under `app/api/social/[brand]/…`, wrapped in `ownerRoute(...)`; `lib/__tests__/route-coverage.test.ts` must pass.
- Storage via `ambientDoc("social-ai", …)` per reseller workspace, same as other tools.
- Every model call goes through `metered(ws, "social-ai", …)` and through the agent runtime (`resolveAgent`, `openAgentCall`, `recordAgentRun`) so versions, caps and run logs apply. *Confirm exact signatures in `lib/agents/use.ts` and `runtime.ts` before coding.*

---

## 5. The Claude AI Employee pipeline

### 5.1 Inputs
Company profile, product details, selected ICPs, Voice Profile, brand rules (banned topics and claims, hashtags, CTAs, languages), platform list, last 90 days of own post performance, comment questions from the Comments inbox, and prior `learnings`.

### 5.2 S1 Trend scan (per ICP × platform)
Extends the existing research lenses. New lenses:

| Lens | Question it answers | Source |
|---|---|---|
| `icp_pain_questions` | What is this ICP asking or complaining about right now? (built from each pain point) | Perplexity (existing client) |
| `trending_topics` | What is gaining attention in this niche this week? | Perplexity (existing) |
| `viral_formats` | Which post formats and hooks are overperforming in this niche now (carousel, reel, myth-bust, list)? | Perplexity |
| `competitor_angles` | What are similar businesses posting that earns engagement? (inspiration only, never copied) | Perplexity (existing) |
| `local_seasonal` | Local events, holidays, seasonal hooks | Perplexity (existing) |
| `own_signals` | Which of our own posts and comments overperformed? Which questions do commenters ask? | First-party data |

Rules: each idea must carry **source URLs**, a **date**, and a **freshness label** (≤7 days, ≤30 days, evergreen). Ideas older than the window are labelled evergreen, not "trending". Per-brand monthly research budget already exists (`researchBudgetUsd`); keep it. Optional later sources (platform trend APIs, YouTube search) only through official APIs, checked against current terms.

### 5.3 S2 Opportunity scoring
Each idea gets sub-scores (0 to 100), combined with weights stored per brand so they can be tuned:

| Signal | Default weight | Meaning |
|---|---|---|
| ICP pain fit | 30% | Directly answers a stated pain point or objection |
| Trend momentum | 20% | Recency and rising attention; 0 when no live data |
| Hook potential | 15% | Can it open with a strong first line or visual? |
| Shareability | 15% | Would someone send or save it ("useful", "surprising", "identity-affirming")? |
| Brand and claim fit | 10% | Within what the business really offers; no banned claims |
| Saturation penalty | −10% | Many near-identical posts already out there |
| Effort | tie-break | Cost to produce (video vs text) |

Output: top 5 to 10 opportunities with a one-sentence **"Why this can work"** and the evidence behind it.

### 5.4 S3 Hooks and angles
For the chosen opportunity, generate 8 hook options from a hook taxonomy: curiosity gap, contrarian take, myth-busting, number/list, mini-story, before/after, "stop doing X", question the ICP is already asking, bold specific result (only if true and provable). Rank by the rubric in §5.6 and keep the top 3.

### 5.5 S4 Draft in the brand's tone
Per platform, using the **Voice Profile** (§6) as the style anchor with 3 to 5 real example posts as few-shot samples:
- Facebook: conversational post, native format; Instagram: reel/carousel/single image with caption; LinkedIn: insight-led, line breaks; GBP: short update with CTA button; (later platforms per the main plan).
- Output per variant: caption, hashtags, CTA, visual brief or reel script (shots, on-screen text, first 3 seconds), alt text, best posting time (from `preferredHours`), target ICP, and the idea's sources.

### 5.6 S5 Critic and rewrite loop (the "at-most effort" step)
A second model call acts as an editor and scores each candidate against a rubric. Candidates below the threshold are rewritten with the critic's notes, up to **3 loops**, then the best is kept.

| Rubric item | Weight |
|---|---|
| Hook strength (first line / first 3 seconds) | 25 |
| Specificity (concrete detail, not filler) | 15 |
| Emotional or practical pull for the ICP | 15 |
| Shareability / save-worthiness | 15 |
| **Tone match** to Voice Profile | 20 |
| Platform fit (length, format, hashtags) | 10 |

Hard fails (post is blocked, not just down-scored): invented facts, statistics or testimonials not in the company/product profile; banned claims; engagement bait that platforms penalise ("tag 3 friends to win"); sensitive trend-jacking (tragedy, politics, health scares); copying a competitor's wording. The existing `runPolicyGuard` runs after the critic.

### 5.7 S6 Approval and publishing
Default tier is **human approval**: suggestions land in the Approval queue with the full explanation (ICP, trend evidence, score breakdown, voice-match score, critic notes). Approve, edit, or reject (with a reason that feeds learning). Approved posts go to the scheduler. Autonomy per brand (draft-only, approve-then-publish, autonomous) already exists; **autonomous stays disabled** until a brand has enough history (see §9).

### 5.8 S7 and S8 Measure and learn
- Metrics sync at 24 h, 72 h and 7 d (existing windows).
- **Overperformance ratio** = post result ÷ the account's median for that format and platform. This is fairer than raw likes for small accounts.
- Weekly job writes learnings to `BrandProfile.learnings` (existing) and per-ICP learnings (new): which hooks, formats, topics and times overperformed.
- **Experiments:** when two similar posts use different hook types, record the pair; after enough pairs, the employee prefers the winning hook type for that brand.
- Calibration: compare predicted potential with actual overperformance once ≥30 posts exist; adjust the brand's weights (start with simple rank correlation reports; automatic weight tuning later).
- Suggested improvements to the employee's own SKILL/MEMORY files go through the existing `learnFromData` review, so a human approves any change to its instructions.

---

## 6. Tone: the Voice Profile

**Goal:** posts that sound like the brand, not like generic AI.

**Sources (in order of trust):** user-provided examples and rules, the brand's own past posts (from connected accounts with "Sync posts" on), website copy, and Brand voice text already in `BrandProfile.voice`.

**Voice card (editable by the user):**
```
tone words (e.g. warm, direct, playful)      formality 1-5            humour 0-5
point of view (we / I / you)                 sentence length (avg)    emoji rate and favourite emojis
hashtag habits (count, style)                 CTA style                language / dialect (e.g. Indian English, Hinglish)
always say / never say lists                  signature phrases        3-5 anchor example posts
```

**How it is used**
1. Injected into every draft prompt with the anchor examples.
2. **Tone-match score** at the critic stage: an LLM judge plus simple measured features (average sentence length, emoji rate, hashtag count, exclamation rate) compared with the card. Below the brand's threshold means rewrite.
3. **Drift guard:** a rolling average of tone scores; if it drops, show a warning and ask the user to refresh the examples.
4. The user can mark any edited draft as "this is how I would say it"; edited-vs-original differences are mined for the card (suggested, approved by the user, never silent).

Multi-language brands get one voice card per language.

---

## 7. ICP feature design

### 7.1 Wizard (Social Media → Strategy → Audience, also shown at first run)
1. **Company:** website link + language + **Generate description with AI** (fetches the site, drafts product name, company name and description; user edits). Limits: name 100, company 100, description 5,000.
2. **Product details:** description (required, 5,000), key features (5,000), benefits (5,000). "Generate from website" fills suggestions where possible.
3. **ICPs:** **Generate ICPs** (3 to 5 proposals from steps 1 and 2) the user can accept, edit or discard; **Add custom ICP**; save. Show character counters as in the reference.

Each step autosaves a draft so closing the dialog loses nothing. The wizard is re-openable from Strategy.

### 7.2 ICP management
- List of ICP cards with Primary badge, edit, duplicate, archive.
- Suggest improvements: "Your best-performing posts mostly answered *X*; add it as a pain point?" (from analytics, user approves).
- Each post is tagged with an ICP so Statistics can show performance per ICP (platform demographic insights are used only where the platform exposes them; verify per platform).

### 7.3 Generate ICPs (AI)
Prompt inputs: company, product, features, benefits, website excerpts, market and language. Output validated as JSON (name, type, industry, location, jobTitle, companySize, painPoints[], goals[], objections[], platforms[]). Reject or retry malformed output; cap to 5; dedupe against existing ICPs. Grounding rule (same spirit as the Client Portals launch rule): do not invent audiences the business could not serve, and do not invent statistics.

---

## 8. Data model (new, workspace-scoped)

```ts
CompanyProfile   { brandId, productName, companyName, companyDescription, websiteUrl, language, updatedAt }
ProductDetails   { brandId, description, features, benefits, updatedAt }
Icp              { id, brandId, type: "b2b"|"b2c", name, industry, location, jobTitle?, companySize?, ageRange?, interests?,
                   painPoints, goals?, objections?, platforms[], language, source: "ai"|"manual", primary, status, createdAt }
VoiceProfile     { brandId, language, toneWords[], formality, humour, pov, avgSentenceLen, emojiRate, hashtagStyle, ctaStyle,
                   always[], never[], phrases[], anchorPostIds[], approvedAt, drift: { score, updatedAt } }
TrendSignal      { id, brandId, icpId?, lens, topic, whyNow, sourceUrls[], publishedAt?, freshness, capturedAt }
Opportunity      { id, brandId, icpId, signalIds[], scores{...}, potential, confidence, why, status: new|drafted|dismissed }
PostCandidate    { id, opportunityId, platform, hooks[], draft, critique{ rubric, notes, loops }, toneScore, policy, status }
PostMeta         // added to PostVariant.extra: { icpId, opportunityId, hookType, format, predictedPotential, toneScore }
Experiment       { id, brandId, hookTypeA, hookTypeB, postIds[], winner?, decidedAt? }
AgentLearning    // reuses BrandProfile.learnings + per-ICP learnings
```

Add the SQL contract in `migrations/015_social_ai.sql` in the style of `006_content_studio.sql`.

---

## 9. Claude AI Employee registration (Agent Configuration Center)

Add a seed to `lib/agents/defs.ts`:

| Field | Value |
|---|---|
| slug / name | `social-viral-strategist` / "Social Media AI Employee" |
| class | **A** ("Claude AI Employee") |
| codePath | `lib/social-ai/employee.ts` |
| model | Sonnet-class default (`DEFAULT_MODELS`), admin-changeable; `maxTokens` per stage |
| actions | `scan_trends` (automate), `rank_opportunities` (automate), `draft_post` (automate), `critique_post` (automate), `schedule_post` (**human approval**), `publish_post` (**human approval**), `update_voice_profile` (**human approval**), `reply_to_comment` (**never autonomous** in v1), `high_risk_claims` (**never autonomous**) |
| role spec | Responsibilities, inputs, output standard (JSON per stage), stop rules (no invented facts, no sensitive trend-jacking, stop if live trend data is unavailable and say so), handoff (approval queue) |
| skill files (SKILL.md) | `viral-hooks` (hook taxonomy and examples), `platform-playbooks` (per-platform norms), `tone-matching` (how to apply the voice card), `trend-judgement` (fresh vs evergreen; what to ignore) |
| MEMORY.md | Brand-neutral lessons; brand-specific lessons stay in `BrandProfile.learnings` |
| test cases | Golden fixtures: JSON shape valid; banned claim blocked; invented stat blocked; tone score ≥ threshold on a sample voice card; no "trending" claim when live data is off. Set `passThreshold` so a bad version cannot be published |
| caps | `monthlyCapUsd` per the Admin; per-brand research budget already in settings |

Tiers mean: automate = runs without a human click (drafting only), human approval = needs a person, never autonomous = blocked. Use `gateAction` before scheduling or publishing. Every run is logged with `recordAgentRun`. Admins can edit instructions and skill files and publish new versions without a deploy; the existing `learnFromData` flow proposes improvements for review.

---

## 10. UX

New **Strategy** area in the Social Media tabs (or the "AI Employee" tab):

1. **Audience** (ICP cards and wizard), **Voice** (voice card with "paste 3 posts to learn"), **Trends** (radar: ranked opportunities with freshness badges, sources and "Why this can work"), **Suggestions** (weekly queue), **Learnings** (what worked, per ICP).
2. **Create viral post** flow: choose ICP → platform → opportunity (or let the employee pick) → see 3 candidates side by side with predicted potential, voice-match, and critique notes → edit → schedule or send to approval.
3. **Auto-suggest weekly:** a per-brand switch. Uses the existing `researchCadenceDays`; the employee fills the Approval queue and notifies the user (email now). It never publishes without approval in v1.
4. **Explain panel** on every suggestion: ICP, evidence links, score breakdown, what the critic changed.
5. Empty and degraded states: "Add at least one ICP", "Live trend data unavailable (add Perplexity key / try later)", "Not enough history to calibrate yet".
6. Use existing CSS variables for theming; gate any browser-only state behind a mounted flag (CLAUDE.md).

---

## 11. API (all `ownerRoute`)

```
/api/social/[brand]/company            GET PATCH        /api/social/[brand]/company/generate   POST (from website)
/api/social/[brand]/product            GET PATCH
/api/social/[brand]/icps               GET POST         /icps/[id] PATCH DELETE   /icps/generate POST   /icps/[id]/preview POST
/api/social/[brand]/voice              GET PATCH        /voice/learn POST (from posts/examples)   /voice/check POST (score a text)
/api/social/[brand]/trends             GET              /trends/scan POST
/api/social/[brand]/opportunities      GET              /opportunities/[id]/draft POST   /dismiss POST
/api/social/[brand]/candidates/[id]    GET PATCH POST rewrite
/api/social/[brand]/suggestions        GET (approval queue items from the employee)
/api/social/[brand]/ai-settings        GET PATCH (weekly auto-suggest, weights, thresholds, autonomy)
/api/social/[brand]/learnings          GET
```

---

## 12. Cost, credits and performance
- Every generate/scan/draft call is metered (`metered`) and shown to the user as credits; plan quotas apply (`workspace-quota`).
- Cache trend scans per brand and ICP for a short window to avoid paying twice; run scans in the background and show "Last scanned".
- Critic loops capped at 3; hooks generated in one call; batch platform variants to limit calls.
- Per-brand research budget (exists) plus a per-brand monthly AI spend cap.

---

## 13. Safety and compliance
- **Grounding:** facts come only from the company/product profile and cited sources. Claims outside them are blocked.
- **No fake proof:** no invented testimonials, numbers, awards, or "customers say".
- **Platform rules:** avoid engagement bait and misleading content; add AI-generated-media labels where platforms require them (verify current rules per platform).
- **Trend sensitivity:** filter tragedies, conflicts, elections, health scares and similar topics; do not ride them.
- **Originality:** competitor and trend content is inspiration; never copy wording; cite sources in the notes, not in the post unless wanted.
- **Privacy:** ICPs describe segments, not real people; do not store personal data about individuals.
- **Human in the loop:** approval by default; kill switch and pause-all (existing) stop the employee too.
- **Audit:** log every suggestion, approval, rejection and publish (existing tamper-evident audit).
- **Secrets:** API keys only from `.env.local`; never in code or reseller UI.

---

## 14. Phased delivery (after Phases 0 to 2 of the main plan)

| Phase | Deliverable | Acceptance criteria |
|---|---|---|
| **A. ICP foundation** (about 4-5 days) | Company/Product/ICP models, 3-step wizard, AI generate (company, ICPs), manual ICP CRUD, B2B/B2C types | Wizard saves drafts; Generate ICPs returns 3-5 valid ICPs; character limits enforced; works without AI (manual path) |
| **B. Voice profile** (about 3-4 days) | Voice card, learn from posts/examples, tone-match scorer | Scorer ranks an on-voice sample above an off-voice one on fixtures; user can edit and approve the card |
| **C. Trend scan + scoring** (about 5-6 days) | ICP-aware lenses, freshness labels, opportunity scoring, Trends radar | Every idea has sources and a date; no "trending" label when live data is off; scores reproducible |
| **D. Draft + critic loop** (about 6-7 days) | Hooks, per-platform drafts in voice, critic rubric, rewrite loop, policy guard, explain panel | Hard-fail fixtures are blocked (invented stat, banned claim, engagement bait); loops stop at 3; output JSON always valid |
| **E. Agent registration** (about 2-3 days) | Seed in `lib/agents/defs.ts`, skill files, tiers, test cases, run logging, caps | Appears in Agent Configuration Center; publish blocked below pass threshold; runs logged |
| **F. Suggestions queue + weekly auto-suggest** (about 3-4 days) | Approval-queue integration, notifications, cadence | Weekly run fills the queue; nothing publishes without approval |
| **G. Measure and learn** (about 5-6 days) | Overperformance ratio, per-ICP stats, learnings, hook experiments, calibration report | Ratio matches a hand-calculated fixture; learnings appear in prompts; experiment winners recorded |
| **H. Hardening** (about 3-4 days) | Cost caps, caching, e2e tests, docs, admin controls | Cap stops spend; e2e: wizard → scan → draft → approve → publish (sandbox) |

Roughly 5-7 working weeks for one developer, depending on how much of Phases 0 to 2 of the main plan is done first.

---

## 15. Testing plan
- **Unit (Vitest):** ICP validation and limits, JSON schema validators for each stage, opportunity scoring math, freshness labelling, hard-fail detectors (invented numbers, banned claims, engagement bait), tone-feature extraction, overperformance ratio, experiment winner logic.
- **Fixtures:** recorded Perplexity responses and model outputs; no live calls in CI.
- **Agent tests:** the Configuration Center test cases from §9.
- **Isolation:** two resellers and two brands cannot see each other's ICPs, voice cards, signals or suggestions.
- **Route coverage test** passes for all new routes.
- **Manual:** run with and without `PERPLEXITY_API_KEY`; check degraded-state messages; dark mode and mobile; `npx tsc --noEmit -p .` and the relevant Vitest files before finishing each phase.

---

## 16. Success metrics
- Suggestion acceptance rate and average edit distance (lower is better).
- Tone-match score trend and drift alerts.
- Overperformance ratio of AI-suggested posts vs the account's other posts.
- Share and save rate, not only likes.
- Predicted vs actual rank correlation once ≥30 posts exist.
- Credits and dollars per accepted post.

---

## 17. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Users expect guaranteed virality | Wording ("predicted potential", confidence), show baseline comparisons, explain limits in onboarding |
| Built-in fallback mistaken for live trends | Explicit "live data unavailable" state; employee told to stop trend claims |
| Generic or off-tone output | Voice card with real examples, tone score, critic loop, drift guard |
| Hallucinated facts or stats | Grounding to profile and sources; hard-fail detectors; human approval |
| Cost growth | Metering, caching, loop caps, monthly caps, per-brand budgets |
| Trend-jacking backlash | Sensitivity filter and human approval |
| Small accounts give weak learning signal | Use ratio to own median; need minimum sample before changing weights; show "not enough data" |
| Platform API changes | Keep platform details behind the publisher/registry; recheck terms each phase |

---

## 18. Open questions
1. **B2B vs B2C:** are most of your brands B2B (like the reference) or local/consumer businesses? This decides the default ICP form.
2. **Languages:** should the employee write in English only, or also Hindi/Hinglish and European languages per brand?
3. **Autonomy:** is "approval required for every AI post" the right default for all plans, or should trusted brands be able to switch to auto-publish later?
4. **Trend sources:** is Perplexity the only live source you want, or should we plan connectors (for example your Windsor.ai connection for own-account performance data)?
5. **Visuals:** should the employee also generate the image or reel for each post automatically (credits cost higher), or only write the caption and a visual brief at first?
6. **Where the employee appears:** only inside Social Media, or also as an AI Employee card in the Agent Configuration Center for admins (recommended, as in §9)?
