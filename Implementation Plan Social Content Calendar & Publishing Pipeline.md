# Implementation Plan: Social Content Calendar & Publishing Pipeline

**Platforms:** Facebook Pages · Instagram (Business/Creator) · Google Business Profile **Location in product:** OWNER DASHBOARD · PRIVATE → Clients Portal → \[Client\] → Content Studio **Research engine:** Perplexity API · **Generation:** multi-LLM provider factory · **Publishing:** official platform APIs only

## 1. Overview and goals

Owners need a single private workspace where, for every client, the system researches what the client's audience is asking about, turns it into a multi-platform content calendar, drafts platform-specific posts with media, gets approval, and publishes automatically at the scheduled time.

**Goals**

- One calendar per client covering Facebook, Instagram and Google Business Profile (GBP).
- Perplexity-backed weekly research that produces specific, question-driven topics rather than generic industry content.
- One idea fans out into platform-native variants (FB post, IG feed/Reel/carousel, GBP update).
- Reliable scheduled publishing with retries, idempotency, status tracking and a kill switch.
- Owner-only access (PRIVATE), full audit trail, and a human-approval gate that can be relaxed per client.
- Performance feedback loop so research and drafts improve over time.

**Non-goals (v1)**

- Auto-joining Facebook groups or auto-commenting in groups. Meta provides no API for this, and automating personal profiles violates Meta's terms and risks client account bans. A human-assisted "Engagement Radar" is offered later instead (Phase 8).
- Paid ads (already covered by Tower).
- Guaranteeing virality. The system optimises through measurement and iteration.

## 2. Platform capability matrix

| Capability | Facebook Page | Instagram | Google Business Profile |
| --- | --- | --- | --- |
| Text post | Yes | No (media required) | Yes (What's New / Event / Offer) |
| Image | Yes | Yes (JPEG) | Yes |
| Video | Yes | Yes (as Reels) | Limited (verify current support) |
| Reels | Yes | Yes | No |
| Carousel | Yes (multi-photo) | Yes (up to 10 items) | No |
| Stories | Possible, lower priority | Possible, lower priority | No |
| Call-to-action button | Link posts | No | Yes (Book, Order, Learn more, Sign up, Call, etc.) |
| Native scheduling via API | Yes (about 10 min to 30 days ahead) | No | No |
| Approval to use API | Meta App Review + Business Verification | Same Meta app | Separate Google access request for Business Profile APIs |

Because only Facebook offers native scheduling, the system runs **its own scheduler** for all three platforms. This gives one consistent behaviour for retries, pausing and rollback.

*Items marked "verify" and all rate limits should be rechecked against current Meta and Google documentation at build start, since limits and product rules change.*

## 3. Where it lives in the product

```
OWNER DASHBOARD · PRIVATE
 └─ Clients Portal
     └─ [Client]
         ├─ Overview
         ├─ Ads (Tower)
         └─ Content Studio   <-- new
             ├─ Calendar        (month / week / list)
             ├─ Ideas Inbox     (Perplexity research output)
             ├─ Drafts & Approvals
             ├─ Publishing Queue (scheduled / published / failed)
             ├─ Connections     (FB Page, IG account, GBP locations)
             ├─ Brand Profile   (voice, audience, banned claims, hashtags)
             ├─ Analytics
             └─ Settings        (autonomy level, frequency, time windows)
```

**Access control:** Content Studio is visible only to Owner role (and optionally delegated Manager role per client). Every API route enforces tenant (client) scoping and role checks server-side, not just in the UI.

## 4. System architecture

```
 Owner UI (Content Studio)
        │
        ▼
 API layer (auth, RBAC, tenant scoping)
        │
        ├── Research Service ──► Perplexity API
        ├── Content Service  ──► LLM provider factory (Claude/OpenAI/Gemini)
        ├── Media Service    ──► object storage (S3/R2), transcoding, validation
        ├── Policy Guard     ──► rules + LLM check before approval and before publish
        ├── Scheduler        ──► Redis queue (BullMQ/Celery), delayed jobs
        ├── Publishers       ──► Meta Graph API (FB + IG) · Business Profile API
        ├── Webhooks         ◄── Meta (status, comments) 
        ├── Analytics Sync   ◄── FB/IG Insights · GBP performance data
        └── Audit log, metrics, alerting, kill switch

 Postgres (system of record) · Redis (queues) · S3/R2 (media) · KMS/Vault (tokens)
```

Reuse from Tower where possible: multi-LLM provider factory, RBAC, tamper-evident audit log, observability stack, kill switch, and the principle that AI can suggest anything but only approved actions execute.

## 5. Platform integrations

### 5.1 Meta (Facebook and Instagram)

**Setup**

1. Create a Meta App (Business type) and complete Business Verification.
2. Use Facebook Login for Business so each client approves access to their Page and linked Instagram account.
3. Request via App Review: `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_manage_engagement`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights`, `business_management`, and insights permissions. Prepare a screencast of the connect flow and a privacy policy URL.
4. Requirement: the Instagram account must be a Professional (Business or Creator) account linked to the client's Facebook Page.

**Facebook publishing**

- Photos: `POST /{page-id}/photos`
- Video: resumable upload to `/{page-id}/videos`
- Reels: Reels publishing flow (`/{page-id}/video_reels`)
- Text/link: `POST /{page-id}/feed`

**Instagram publishing (container flow)**

1. Create a media container: `POST /{ig-user-id}/media` with `image_url` or `video_url` (must be publicly reachable), `caption`, and `media_type` (`REELS`, carousel items, etc.).
2. Poll container status until `FINISHED` (video processing can take minutes).
3. Publish: `POST /{ig-user-id}/media_publish` with the container id.
4. Check the daily API-publishing quota per account before enqueueing (there is a per-24h cap; verify current number).

**Tokens:** store long-lived Page tokens encrypted (KMS/Vault); detect expiry or revoked permissions and surface "Reconnect needed" in Connections.

### 5.2 Google Business Profile

- Access: Business Profile APIs require applying for access with Google; budget lead time for approval.
- Auth: OAuth 2.0 with the `business.manage` scope. Each client authorises the Google account that manages their locations.
- Posting: Local Posts endpoints for post types What's New, Event and Offer, with optional CTA button and photo.
- Constraints to design for: short text limit (about 1,500 characters), photo-centric content, post lifetime/expiry rules that differ by type, and per-location posting. Verify current limits at build start.
- Multi-location clients: calendar items target one or many locations; the publisher fans out per location.

## 6. Data model (Postgres)

| Table | Key fields |
| --- | --- |
| `clients` | id, name, timezone, locale, markets |
| `brand_profiles` | client\_id, industry, audience, voice, banned\_topics, banned\_claims, hashtags, CTA defaults, languages |
| `social_connections` | id, client\_id, platform (fb/ig/gbp), external\_id (page/ig/location), encrypted\_token, scopes, status, expires\_at |
| `research_runs` | id, client\_id, prompt\_version, perplexity\_model, raw\_response, citations, created\_at |
| `content_ideas` | id, research\_run\_id, client\_id, topic, audience\_question, angle, source\_urls, score, status |
| `calendar_items` | id, client\_id, idea\_id, title, scheduled\_at (UTC), status, autonomy\_level, created\_by |
| `post_variants` | id, calendar\_item\_id, platform, connection\_id, format (image/video/reel/carousel/text/offer/event), caption, hashtags, cta, media\_ids, policy\_status |
| `media_assets` | id, client\_id, type, storage\_url, spec\_validation, source (upload/generated), alt\_text |
| `publish_jobs` | id, post\_variant\_id, idempotency\_key, state, attempts, next\_attempt\_at, external\_post\_id, error |
| `post_metrics` | post\_variant\_id, captured\_at, reach, impressions, engagement, clicks, video\_views, shares |
| `audit_log` | id, actor, action, entity, before/after, hash chain, created\_at |

**Status flow (calendar\_items / post\_variants):** `idea → drafted → pending_approval → approved → scheduled → publishing → published` with side states `failed`, `paused`, `rejected`.

## 7. Perplexity research pipeline

**Cadence:** weekly per client (configurable), plus on-demand "Research now".

**Inputs:** brand profile, past top/bottom posts (from analytics), upcoming dates (holidays, local events, seasonality) in the client's markets, and competitor or niche handles supplied by the owner.

**Prompt design** (one prompt per research lens, run separately for better depth):

1. *Audience questions:* the specific questions people in this niche and market are asking right now.
2. *Trending topics:* what is gaining attention in the niche this week.
3. *Competitor angles:* what similar businesses are posting and what is getting engagement.
4. *Local and seasonal hooks:* events, holidays, local news (especially important for GBP).

**Structured output:** request JSON conforming to a schema: `topic`, `audience_question`, `why_now`, `suggested_angle`, `best_platforms[]`, `format_suggestion`, `source_urls[]`. Validate the response, store raw output and citations, and reject or retry malformed responses.

**Post-processing**

- Deduplicate against the last N weeks of ideas and published posts.
- Score ideas (relevance to brand, recency, estimated engagement from past data).
- Keep citations so the owner can verify facts before approval.
- Use the current Perplexity model names and pricing from their docs; cap spend per client per month.

## 8. Content generation

For each approved idea the Content Agent produces **platform-native variants**, not copies:

- **Facebook:** conversational caption, question or story hook, link or native media.
- **Instagram:** strong first line, caption with hashtag set, format recommendation (Reel / carousel / single image), Reel script with on-screen text and shot list, alt text.
- **Google Business Profile:** concise, local, benefit-led update, CTA button choice, offer or event details where relevant.

**Media**

- Owner or client uploads assets, or the pipeline generates image/video briefs and (optionally, later phase) generates visuals via an image API or templated video tool.
- Media Service validates dimensions, aspect ratio, duration, codec and file size per platform, transcodes where needed, and stores publicly reachable signed URLs for Instagram ingestion.

**Policy Guard (runs at draft and again at publish)**

- Banned claims and topics per brand profile, regulated-industry rules, copyright and trademark checks, link safety, and AI-content labelling where required.
- Failing items go to `pending_approval` with the reason, never straight to publish.

## 9. Calendar UI

- **Views:** month, week, list; filter by platform, status and campaign.
- **Interactions:** drag-and-drop rescheduling, inline edit of each platform variant, side-by-side preview per platform, bulk approve/reject, duplicate, pause.
- **Ideas Inbox:** ranked Perplexity ideas with citations; one click to "Draft for FB/IG/GBP" or "Add to calendar".
- **Smart slots:** suggested posting times per platform from the client's historical performance; manual override always allowed.
- **Timezone handling:** store UTC, display in the client's timezone, and allow the owner to toggle to their own (India vs Europe clients).
- **Autonomy levels per client or per platform:** Draft only · Approve then publish · Autonomous within guardrails.

## 10. Scheduling and publishing pipeline

**Scheduler**

- When an item reaches `scheduled`, create a `publish_job` with a deterministic `idempotency_key` (variant id + scheduled time) and a delayed queue job.
- A reconciler runs every minute to catch missed or stuck jobs.

**Publisher worker (per platform)**

1. Re-check: connection healthy, token valid, kill switch off, item still approved, Policy Guard passes.
2. Check platform quota (Instagram daily cap, general rate limits).
3. Publish via the platform API.
   - Instagram: create container → poll until ready → `media_publish`.
   - Facebook: photo/video/feed endpoints; resumable upload for large videos.
   - GBP: create local post per target location.
4. Save `external_post_id` and permalink, set `published`, write an audit entry.

**Failure handling**

- Exponential backoff with jitter on rate limits and transient errors.
- Classified errors: *retryable* (rate limit, network), *needs-attention* (expired token, permission revoked, media rejected), *fatal* (policy violation).
- Failed items are flagged in the Publishing Queue and trigger an alert (email/Slack/WhatsApp) to the owner with a one-click retry or edit.
- Idempotency prevents double posts if a retry follows an ambiguous timeout; before retrying, query the platform for an existing post if the API allows.

**Controls**

- Global and per-client **kill switch**, per-agent daily post caps, and a "pause all scheduled" button.
- Rollback: delete or hide a published post from the dashboard where the API permits.

## 11. Analytics and feedback loop

- Sync Facebook and Instagram Insights (reach, impressions, engagement, video views, shares, saves) and GBP performance data (views, clicks, calls, direction requests) on a schedule (for example at 24h, 72h and 7d after publish).
- Tag every post with topic, hook type, format, platform and time slot.
- Weekly analysis job summarises winners and losers and writes learnings back into the brand profile context, which is fed into the next research and generation prompts.
- Dashboard: per-client scorecards, best formats and times, topic performance, and a monthly exportable report for the client.
- A/B testing: alternate hooks or thumbnails for comparable slots and compare results.

## 12. Security, privacy and compliance

- **PRIVATE access:** Owner role only, server-side enforcement, per-client data isolation, and session security (MFA recommended).
- **Secrets:** tokens encrypted with KMS/Vault, never logged, never returned to the browser; rotate and revoke on disconnect.
- **Audit:** tamper-evident log for generation, edits, approvals, publishes, deletions and connection changes.
- **Platform compliance:** official APIs only, no scraping or profile automation, honour rate limits, follow Meta Platform Terms and Google API policies, and keep a privacy policy and data-deletion endpoint (Meta requires one).
- **Client consent:** clear authorisation record when a client connects an account, with easy disconnect.
- **Data protection:** for European clients, document GDPR basis, data retention and subprocessors (Perplexity, LLM providers, storage).

## 13. API surface (internal)

| Endpoint | Purpose |
| --- | --- |
| `POST /clients/:id/connections/:platform/start` and `/callback` | OAuth connect flows |
| `GET /clients/:id/connections` | Connection health |
| `PUT /clients/:id/brand-profile` | Brand voice, guardrails |
| `POST /clients/:id/research-runs` | Trigger Perplexity research |
| `GET /clients/:id/ideas` | Ideas Inbox |
| `POST /ideas/:id/draft` | Generate platform variants |
| `GET/POST/PATCH /clients/:id/calendar-items` | Calendar CRUD |
| `PATCH /post-variants/:id` | Edit variant |
| `POST /post-variants/:id/approve` and `/reject` | Approval flow |
| `POST /media` | Upload and validate media |
| `GET /clients/:id/publish-jobs` | Queue status |
| `POST /publish-jobs/:id/retry` | Manual retry |
| `POST /clients/:id/kill-switch` | Pause all publishing |
| `GET /clients/:id/analytics` | Metrics and reports |
| `POST /webhooks/meta` | Meta webhook receiver |

## 14. Recommended tech stack

Adjust to match your existing platform:

- **Frontend:** React/Next.js, a calendar component (FullCalendar or similar), shared design system with the Owner Dashboard.
- **Backend:** Node (TypeScript) or Python (FastAPI); worker processes for research, generation, media and publishing.
- **Queue/scheduler:** Redis with BullMQ (Node) or Celery/Arq (Python).
- **Database:** PostgreSQL. **Storage:** S3 or Cloudflare R2 with signed URLs. **Secrets:** AWS KMS or Vault.
- **Media processing:** FFmpeg workers. **Observability:** structured logs, metrics, alerts (reuse Tower's stack).

## 15. Phased roadmap

| Phase | Scope | Exit criteria |
| --- | --- | --- |
| **0. Foundations** (parallel, start immediately) | Meta app and Business Verification, App Review submission, Google Business Profile API access request, privacy policy and data-deletion page | Submissions filed; test accounts and sandbox Pages/locations ready |
| **1. Skeleton** (about 1 week) | Content Studio shell in Owner Dashboard · Private, RBAC, client scoping, DB schema, audit log | Owner can open Content Studio for a client; role checks pass tests |
| **2. Connections** (about 1 week) | OAuth for Meta (FB Page + IG) and Google; encrypted token storage; health checks and reconnect UX | Test client connects all three platforms; revoked token shows "Reconnect needed" |
| **3. Research and ideas** (about 1 week) | Perplexity service, schema validation, weekly job, Ideas Inbox with citations, dedupe and scoring | Weekly run produces ranked, cited ideas for a test client |
| **4. Drafting and media** (about 1–2 weeks) | Content Agent per-platform variants, media upload and validation, Policy Guard, approvals | Idea → three platform drafts → approved item, with spec validation passing |
| **5. Calendar UI** (about 1 week) | Month/week/list views, drag-and-drop, previews, bulk actions, timezone toggle | Owner can plan a month visually and edit variants inline |
| **6. Publishing pipeline** (about 2 weeks) | Scheduler, FB/IG/GBP publishers, retries, idempotency, reconciler, alerts, kill switch | Scheduled posts publish on all three platforms in the sandbox with correct timing; forced failures recover without duplicates |
| **7. Analytics loop** (about 1 week) | Insights sync, tagging, scorecards, weekly learnings fed back into prompts, monthly report export | Dashboard shows per-post and per-client metrics; learnings visibly change next week's ideas |
| **8. Enhancements** | Engagement Radar (human-in-the-loop commenting suggestions), Page comment reply assistant via webhooks, Stories, AI-generated visuals/video templates, A/B testing automation | Prioritised after pilot feedback |

Approx. total: 8–10 weeks of build, with App Review and Google access approvals running in parallel and potentially being the critical path.

## 16. Testing and rollout

- **Unit/integration tests:** research schema validation, status transitions, idempotency, token expiry handling, RBAC and tenant isolation.
- **Sandbox:** dedicated test Facebook Page, Instagram Professional account and GBP test location before any real client.
- **Failure drills:** revoke a token mid-queue, force 429s, simulate Instagram container errors, kill-switch during a publish window.
- **Pilot:** one friendly client in *Approve then publish* mode for 2–4 weeks, review every post, then relax autonomy gradually.
- **Monitoring:** publish success rate, time-to-publish drift, queue depth, API error rates, cost per client (LLM + Perplexity), and token-health alerts.

## 17. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| App Review or GBP access delays | File in Phase 0; build against test accounts; keep scope to permissions actually used |
| API policy or limit changes | Abstract each platform behind a publisher interface; recheck docs at each phase start |
| Low-quality or off-brand AI content | Brand profile, Policy Guard, approval gate by default, citations on research |
| Factual errors from research | Show sources; require approval for claim-heavy posts |
| Duplicate or missed posts | Idempotency keys, reconciler, alerts |
| Token expiry or revoked access | Health checks, proactive alerts, simple reconnect flow |
| Cost growth | Per-client budgets for LLM and Perplexity calls; cache research |
| Client account risk | Official APIs only; no profile automation; no group automation |

## 18. Open questions to settle before build

1. Single-owner tool, or will client users also get limited access later?
2. Expected number of clients, Pages and GBP locations (drives rate-limit and queue design).
3. Who supplies media: clients, owner, or generated by AI?
4. Languages and markets per client (affects prompts, hashtags and compliance).
5. Default autonomy level, and which client types require manual approval always.
6. Preferred alert channel for failures (email, Slack, WhatsApp).

## 19. Definition of done (v1)

- Owner opens Clients Portal → client → Content Studio inside OWNER DASHBOARD · PRIVATE.
- Weekly Perplexity research produces cited ideas; owner turns them into FB, IG and GBP drafts.
- Items are approved, scheduled in the client's timezone, and publish automatically on all three platforms.
- Failures are retried safely, surfaced with alerts, and never produce duplicate posts.
- Metrics flow back and inform the next research cycle.
- Everything is access-controlled, audited, and can be halted instantly with the kill switch.
