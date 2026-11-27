# Implementation Plan: Social Media App (Planner, Publishing, Comments, Statistics)

**Product:** cluvexfunnel (Adoll reseller platform) · **Location:** new app under **Apps** (`/apps` card + sidebar) at `/social-media`
**Audience:** resellers (and their white-label clients) managing social media for themselves and for client businesses
**Based on:** 11 reference screenshots (analysed in §2) and the existing Content Studio code in this repo (analysed in §3)

---

## 1. Goal and scope

Give every reseller one place to **plan, create, schedule, publish, monitor and analyse** social posts across the channels shown in the screenshots: Facebook, Instagram, Google Business Profile (GBP), LinkedIn, TikTok, YouTube, Pinterest, Threads, Bluesky, plus "Communities".

**In scope (v1 to v3)**
- Connect social accounts (OAuth) and let a client connect their own accounts through an invite link.
- Planner: list and calendar views of all posts, filters, account groups, search, pagination.
- Composer: native posts, media, per-platform variants, schedule, publish now.
- Bulk upload from CSV/XLSX (basic and advanced formats).
- Content automation: Recurring posts, Review-to-post, RSS-to-post, Template library, Approval queue, Category queue.
- Comments inbox per platform.
- Statistics (period vs previous period) and "Social Intelligence" insights.
- Settings: social accounts, categories, watermark, notifications, global settings, invite links.
- AI planning: audience profiles (ICPs), AI content plan, AI captions (reusing Perplexity research and the LLM factory already in the repo).

**Out of scope**
- Paid ads (already in AI Ads Portal).
- Auto-joining groups or auto-commenting on personal profiles (Meta provides no API and it risks account bans). Already ruled out in the existing Content Studio plan.
- Guaranteeing virality. The system measures and iterates.

---

## 2. Screenshot analysis (what each screen tells us to build)

| # | Screenshot | What it shows | Build implication |
|---|---|---|---|
| 1 | **Create ideal customer profiles, Step 3/3** | AI button "Generate ICPs" from a product/service name; manual ICP form: Name (100), Industry (200), Location (200), Job title (200), Company size (200), Pain points (500); "Add custom ICP"; Cancel / Save | Final step of a setup wizard. Gives the **Audience Profile (ICP)** model that feeds AI planning and captions. Steps 1 and 2 are not shown; we assume Business details then Connect socials (inferred, confirm with you). |
| 2, 3 | **Connect socials modal** | 9 buttons: Facebook, Instagram, GBP, LinkedIn, TikTok, YouTube, Pinterest, Threads, Bluesky; "Add a community"; banner "Need your client to connect accounts for you?" with **Send social connect invite** | One reusable `ConnectSocialsDialog`. Platform registry drives the buttons. Invite link flow for clients. |
| 4 | **Settings → Social accounts** | Left menu: Social accounts, Communities, Pinterest, Notifications, Social categories, Watermark, Global settings, Manage links (NEW). Table: Social Account, Status (Connected), Type (Page / Professional), Validity (59 days), Sync posts toggle, delete. Platform filter tabs: All, GBP, Facebook, Instagram, Threads, LinkedIn, TikTok, Pinterest, YouTube, Community. Buttons: Manage invite links, Social connect invite, Connect Social. Connected today: **Cluvex Digital Solutions** (Facebook Page) and **cluvexmarketplace** (Instagram Professional). | Connections table with token validity countdown and a per-account "Sync posts" switch (import posts made outside the app). Settings sub-navigation. |
| 5 | **Planner list + New Post menu** | Tabs: Planner, Content, Comments, Statistics, Social Intelligence (BETA), Settings. Top right: feedback, gear, Socials, **New Post**. Menu: Create New Post, Upload from CSV, Social Planner Templates, Content AI, RSS Posts, Post reviews, Category queue. Table: Caption, Media, Status (Published), Type (Native post), Date, Social. Date range 22/06/2026 to 22/12/2026, list/calendar toggle, Filter views, Filters. Existing posts are AEO/SEO and AI-employee marketing posts. | Main shell and entry points. Every menu item maps to a feature in §5. |
| 6 | **Bulk post upload** | 3-step wizard: Upload file, Select socials, Review Content. **Basic format** (date, text, link, media) vs **Advance format** (stories, reels, shorts, GBP, tags, category, first comment, watermark). Sample CSV and XLSX, "Formatting Tips", 50 MB limit. | CSV/XLSX importer with validation preview. |
| 7 | **Content → Recurring** | Sidebar: CSV, Recurring, Review, RSS, Template library, Approval, Category queue. Columns: Caption, Media, Status, Posts count, Date, Social. Empty state with New Post. | "Content" hub with sub-pages. Recurring = a rule that generates posts. |
| 8 | **Content → Review** | Columns: Caption, Background, Source, Minimum rating, Frequency, Social, Status | **Review-to-post**: turn good customer reviews (GBP, Facebook) into branded posts above a minimum rating. |
| 9 | **Comments** | Per-platform sidebar (Facebook, Instagram, LinkedIn, TikTok, Community, Bluesky, Threads, YouTube, Pinterest), filters: All comments, account picker, start/end date, search by word, mark-read, refresh. Empty: "No comments yet". | Unified comments inbox with reply. |
| 10 | **Statistics** | Account picker; date range **vs** previous range; KPI cards: Number of posts, Total likes, Total followers, Total impressions, Total comments; "Social post performance" line chart with legend per platform; per-platform sidebar. | Analytics dashboard with period comparison. All zeros here means no data synced yet, so we need a sync job and a clear empty/"syncing" state. |
| 11 | **Planner with account filter** | Dropdown: search, **Create new group**, **Add new social**, All accounts with checkboxes, Clear / Select all. Pagination ("1 to 6 of 6", rows per page 10). Search by caption (min 3 chars). | Account groups, multi-select filter, server-side pagination. |

Observations worth acting on:
- The reference has **6 published posts** with Facebook and Instagram connected, but the Statistics page shows zeros and Comments is empty. Our build must not hide this: show "Last synced" and a manual refresh.
- Status shows only "Published" and Type "Native post". We need the full status set (§6) and more types (Native post, Reel, Story, Carousel, Imported).
- The planner date window is a 6-month range by default; use the same, with server-side filtering.

---

## 3. What already exists in this repo (reuse, don't rebuild)

An owner-only **Content Studio** already runs under Client Portals. It covers most of the engine:

| Existing piece | Where | Reuse for |
|---|---|---|
| Types: `Platform` (facebook, instagram, gbp, linkedin), `PostFormat`, `ItemStatus`, `CalendarItem`, `PostVariant`, `PublishJob`, `PostMetric`, `SocialConnection`, `CsSettings` | `lib/content-studio/types.ts` | Data model |
| Publishers (FB, IG, GBP, LinkedIn, Sandbox) behind `PlatformPublisher`, IG 50/day quota, error classes | `lib/content-studio/publishers.ts` | Publishing |
| Scheduler: `scheduleItem`, `runDueJobs`, backoff, idempotency, `reconcile`, `retryJob`, `cancelJob`, `rollbackPublished`, kill switch, pause-all, `publishVariantNow` | `lib/content-studio/scheduler.ts` | Scheduling |
| OAuth: Facebook, Instagram login, LinkedIn login, Google (GBP), grant/candidate picker | `social-oauth.ts`, `instagram-login.ts`, `linkedin-login.ts`, `social-grants.ts`, `app/api/auth/{facebook,instagram}` | Connect flow |
| Perplexity research, idea scoring and dedupe | `research.ts` | AI content plan |
| Draft generation, policy guard, media spec validation | `generation.ts`, `policy.ts`, `media.ts` | Composer |
| Analytics sync, scorecard, weekly learnings, preferred hours | `analytics.ts` | Statistics and Intelligence |
| Video and creative generation | `video-ai.ts`, `video-edit.ts`, `creative-gen.ts`, `lib/ai-video` | Reels and flyers |
| UI: calendar, drafts, queue, connections, analytics, previews, item editor | `components/content-studio/*` | Reference/partial reuse |
| Cron: `runContentStudioTick` called from `lib/cron/tick.ts` | `lib/content-studio/tick.ts` | Background jobs |
| App registry and sidebar | `lib/nav/registry.ts` (`APPS`, `NAV`) | New card and nav entry |
| Per-reseller storage | `ambientDoc(...)` in `lib/workspace-context.ts` | Tenant isolation |

**Gaps between Content Studio and what the screenshots need**
1. **Audience and tenant:** Content Studio is keyed by `portalId`, gated by an Owner/Manager/Viewer matrix, and stored in a **single global document** (`store.ts` uses `docIO`, not `ambientDoc`). The new app is reseller-facing and must be isolated per reseller workspace.
2. **Platforms:** only 4 of the 9 channels exist. TikTok, YouTube, Pinterest, Threads, Bluesky and Communities are missing.
3. **Missing features:** bulk CSV/XLSX upload, recurring rules, review-to-post, RSS-to-post, template library, category queue, groups, watermark, comments inbox, client invite links, ICP profiles, period-over-period statistics, list/calendar planner with filter views.
4. **Content Studio assumes an approved-then-published flow per portal**, with research that auto-fills the calendar. The reference planner is manual-first with automation as add-ons.

---

## 4. Architecture decision

**Recommended (Option A): extract the Content Studio engine into a tenant-agnostic module and put the new app on top.**

- Treat the engine's `portalId` as a generic **`tenantId`**. In the new app a tenant is a **Brand** (one business the reseller posts for: their own company or a client). Existing Client Portals keep working with `tenantId = portalId`.
- Change `store.ts` from `docIO(...)` to `ambientDoc("content-studio", "CONTENT_STUDIO_STORE_PATH", "content-studio-store.json")`. Per `lib/workspace-doc.ts`, the agency workspace keeps the original file and name, so **existing Content Studio data is untouched**, and each reseller gets its own document. Verify the exact `ambientDoc` signature and test env var handling before the change.
- Update `runContentStudioTick` to loop `allWorkspaces()` with `runInWorkspace(...)`, the same pattern other tools use in `lib/cron/tick.ts`.
- Add a second guard, `guardSm(request, brandId)`, that resolves the signed-in reseller, checks the brand belongs to that workspace, and maps the reseller to the engine's `owner` role. Keep `guardCs` for the owner-only Client Portal studio.
- New routes under `app/api/social/...` wrapped in `ownerRoute(...)` (per CLAUDE.md; `lib/__tests__/route-coverage.test.ts` enforces this). Public invite routes use `publicRoute(...)`.

**Why not Option B (copy Content Studio into a new `lib/social/`)?** It doubles the publisher, scheduler and token code, which is the highest-risk code (API quotas, retries, double-posting). Two copies will drift.

**Why not Option C (just add tabs to Content Studio)?** It stays owner-only and per-portal, so resellers could not use it.

**Risk to check first:** the global JSON doc may already be large; moving to per-workspace documents needs a one-time check that the agency's data is read from the same file name. Write a test that loads a fixture of the current file and reads it back through the new store.

---

## 5. Feature design

### 5.1 App shell and navigation
- Add `{ id: "t14", key: "social-media", name: "Social Media", category: "growth", emoji: "📣", unlock: "always", href: "/social-media", description: "Plan, schedule and publish posts to Facebook, Instagram, Google Business Profile, LinkedIn and more, with comments and statistics in one place." }` to `APPS` in `lib/nav/registry.ts`.
- Add a `NAV` entry in the Platform group with an icon.
- Because `APPS` also drives white-label client app keys and the admin "Apps and tools" page (`/control/tools`), confirm the new key shows up there and can be enabled/disabled per plan.
- Route group: `app/(console)/social-media/` with a `layout.tsx` containing the top tab bar **Planner · Content · Comments · Statistics · Intelligence (BETA) · Settings**, a **Socials** button (opens the connect dialog) and a primary **New Post** menu.
- Brand switcher in the header (a Brand is a client or the reseller's own company), because a reseller often manages several.
- Hydration rule from CLAUDE.md: anything read from localStorage (last brand, view mode) is applied after a mounted flag.
- Theme: use existing CSS variables (`--accent`, `--bg-panel`, …) so themes and accents keep working. Do not copy the reference's colours.

### 5.2 Setup wizard (first run, 3 steps)
1. **Business:** name, website, industry, location, languages, timezone. (Inferred; confirm.)
2. **Connect socials:** the connect dialog, plus "Send social connect invite".
3. **Audience (ICP):** matches screenshot 1. "Generate ICPs" calls the LLM with the business name/service; manual form fields: Name ≤100, Industry ≤200, Location ≤200, Job title ≤200, Company size ≤200, Pain points ≤500; "Add custom ICP"; Save.
   - ICPs are saved on the Brand and passed to caption generation and research prompts.
   - Use the existing LLM factory (`lib/content-studio/llm.ts`) and the credits system (`lib/credits`) for the generate button.

Wizard is skippable and re-openable from Settings.

### 5.3 Connect socials
- `ConnectSocialsDialog` renders from a **platform registry** (`lib/social/platforms.ts`): key, label, icon, auth type, capabilities, status (`live` | `soon`). Buttons for platforms not yet live show "Coming soon" rather than failing.
- v1 live: Facebook, Instagram, GBP, LinkedIn (existing OAuth). Then Threads, Bluesky, YouTube, Pinterest, TikTok per §8.
- **Account picker** after OAuth (existing grant/candidate flow in `social-grants.ts`): pick which Page, IG account or GBP location to attach.
- **Settings → Social accounts** table: account, status, type (Page, Professional, Location, Profile…), validity ("59 days" = days to token expiry, computed from `expiresAt`), **Sync posts** switch, delete. Filter tabs per platform plus All/Active/Expired.
- **Reconnect needed** state is set by `refreshHealth` (already exists) and shown as "Expired" with a Reconnect button.
- **Client invite:** "Send social connect invite" creates a single-use, expiring token. The client opens `/social-connect/[token]` (public page, branded with the reseller's branding), connects their own accounts, and the accounts land on the reseller's brand. The client never sees other accounts or the reseller dashboard. "Manage invite links" lists, copies, revokes and shows expiry. Register the slug in `lib/slugs/registry.ts`.
- Tokens stay encrypted (existing `encrypted_token` field); never log tokens; never return them to the browser.

### 5.4 Planner
- **List view** with columns Caption, Media (thumbnail), Status, Type, Date, Social (account avatars), row menu (Edit, Duplicate, Reschedule, Publish now, Cancel, Delete).
- **Calendar view** (month/week) with drag-to-reschedule; can build on `calendar-view.tsx`.
- Filters: date range (default today minus 0 to +6 months), status, type, platform, category, **Filter views** (saved filters), search by caption (min 3 chars, as in the reference), checkbox multi-select with bulk actions (delete, reschedule, move to category).
- **Account/group selector** (screenshot 11): search, Create new group, Add new social, All accounts, Clear / Select all. A **group** is a named set of accounts (for example "All Facebook pages of Client X") usable in the composer and filters.
- Server-side pagination (rows per page 10/25/50) with "1 to 6 of 6 result(s)".

### 5.5 Composer ("New Post")
- Select accounts or a group; caption editor with emoji, hashtags, link, first comment, alt text; media picker/upload (images, video; reuse `media.ts` spec checks for aspect ratio, size and duration per platform).
- Post types: Native post, Reel/Short, Story, Carousel, plus platform-specific options: GBP post type (What's New / Event / Offer) and CTA button (existing `extra.gbpPostType`, `ctaButton`), IG format.
- **Per-platform variants** (existing `PostVariant`): one idea, separate caption/media/hashtags per channel, live preview per platform (reuse `previews.tsx`).
- **Content AI** button: AI caption, hashtags and alt text using Brand voice, ICP pain points and the research ideas inbox. Uses credits.
- Actions: Save draft, Submit for approval, Schedule (pick date/time in brand timezone), Publish now (existing `publishVariantNow`), Add to category queue.
- Policy guard (`policy.ts`) runs before approval and before publish, and the result is shown inline.
- Watermark applied from Settings if enabled for the account.

### 5.6 Content hub (sidebar: CSV, Recurring, Review, RSS, Template library, Approval, Category queue)

| Sub-page | Behaviour | Data |
|---|---|---|
| **CSV** | Bulk upload wizard: 1 Upload (Basic or Advance; sample CSV/XLSX download; ≤50 MB), 2 Select socials, 3 Review (row-level validation, errors highlighted, fix in place, then Schedule all). Basic columns: date, text, link, media URL. Advance adds: type (story/reel/short), GBP fields, tags, category, first comment, watermark flag. Parse server-side, cap rows per import, store the import as a batch so it can be undone. | `ImportBatch`, `CalendarItem` |
| **Recurring** | A rule that creates posts on a schedule: caption template, media, accounts, start date, frequency (daily/weekly/monthly, days, time), end date or count. Table shows Posts count. Generates concrete calendar items N days ahead through the cron tick so each is editable. | `RecurringRule` |
| **Review** | Review-to-post: pick source (GBP, Facebook), **minimum rating**, background image/template, frequency, accounts. Pulls new reviews, makes an image post, goes to approval by default. Only reviews the business is allowed to quote; never auto-post without approval in v1. | `ReviewRule` |
| **RSS** | Feed URL, accounts, frequency, template (title + link + image), dedupe by GUID, optional AI rewrite. SSRF-safe fetcher (block private IPs, timeouts, size cap). | `RssFeed` |
| **Template library** | Saved post templates (caption + hashtags + media + type); starter set; "Social Planner Templates" menu item opens it; "Save as template" in composer. | `PostTemplate` |
| **Approval** | Queue of posts awaiting approval; approve/reject with comment; optional client approver via a secure link; autonomy per brand (draft-only, approve-then-publish, autonomous) already exists in `CsSettings`. | existing `ItemStatus` |
| **Category queue** | Social categories (Settings) with a time-slot schedule; posts added to a category are published in the next free slot and can recycle (evergreen). Reuse `slots.ts` for slot math. | `SocialCategory`, `QueueSlot` |

### 5.7 Comments
- Sync comments from Facebook, Instagram, LinkedIn, YouTube, Threads, Bluesky (platform APIs permitting) into a normalized `SocialComment` (platform, account, post, author, text, createdAt, read, repliedAt).
- UI: per-platform sidebar, filters (All/Unread/Replied, account, date range, search by word), mark read, refresh, reply inline. Empty state "No comments yet".
- Facebook/Instagram comment webhooks where permitted (the existing plan lists Meta webhooks); polling fallback every 15 minutes through the cron tick.
- Hide/delete and reply are explicit user actions. No auto-reply in v1. Later: AI-suggested reply that the user approves.
- Optional link to Inbox (`/inbox`) so DMs and comments can be unified later.

### 5.8 Statistics
- Filters: account picker and **date range compared with previous period** (as in the reference: "Nov 15 to Nov 21 vs Nov 8 to Nov 14").
- KPI cards: Number of posts, Total likes, Total followers, Total impressions, Total comments, each with delta vs previous period.
- "Social post performance" line chart per platform (use the repo's existing chart components; check `components/` for a charting convention and the `dataviz` guidance before choosing). Per-platform sidebar. Top posts table. Best times heatmap.
- Data from `analytics.ts` `syncMetrics` plus follower snapshots (new daily `FollowerSnapshot`). Show "Last synced <time>" and a Refresh button, so zeros are explained instead of looking broken.
- Export CSV and a monthly report (existing `monthlyReport`), optionally branded for client delivery.

### 5.9 Social Intelligence (BETA)
- Built on `weeklyLearnings` and `preferredHours`: best days/times, top formats, top hashtags, topics that drive comments, and AI-written recommendations ("Post reels on Tuesdays at 7 pm").
- "Apply" buttons feed back into Settings (posting windows) and the research prompts.
- Label as Beta; show the data window and sample size so weak signals are not oversold.

### 5.10 Settings
Left menu from screenshot 4:
- **Social accounts** (§5.3), **Communities** (§5.11), **Pinterest** (boards per account), **Notifications** (publish failures, token expiring in 7 days, comment digest, approval needed; email now, WhatsApp/Slack later via existing `alertChannel`), **Social categories**, **Watermark** (image upload, position, opacity, size, per-account on/off; rendered server-side with `sharp`, already a dependency), **Global settings** (timezone, default autonomy, posting windows and days, per-platform daily caps, kill switch, pause all: these map to `CsSettings`), **Manage links** (invite links).

### 5.11 Communities
A "community" in the reference is a generic destination (for example a group or channel) added next to accounts. Treat as a **manual/export destination** in v1: posts are prepared and the user copies or opens them, since most group APIs are unavailable. Confirm with you what "Add a community" should do before building (open question 3).

---

## 6. Data model

Extend the Content Studio types; new records are workspace-scoped through `ambientDoc`. Prefix `tenantId` for brands. Add a SQL contract migration (`migrations/014_social_media.sql`) in the style of `006_content_studio.sql`, which documents the shapes while the JSON store runs.

```ts
Brand            { id, workspace, name, website, industry, location, languages[], timezone, voice, logoUrl, createdAt }
AudienceProfile  { id, brandId, name, industry, location, jobTitle, companySize, painPoints, source: "ai"|"manual" }   // ICP, screenshot 1
SocialConnection  // existing + { type: "page"|"professional"|"location"|"profile"|"board"|"channel", syncPosts: boolean, groupIds[] }
AccountGroup     { id, brandId, name, connectionIds[] }
SocialCategory   { id, brandId, name, colour, slots: {day, time}[], recycle: boolean }
CalendarItem     // existing + { categoryId?, source: "manual"|"csv"|"recurring"|"review"|"rss"|"imported", batchId?, template? }
PostVariant      // existing + { firstComment?, watermark: boolean, type: "native"|"reel"|"story"|"carousel"|"short"|"imported" }
ImportBatch      { id, brandId, format: "basic"|"advance", fileName, rows, ok, errors[], createdAt, undoneAt? }
RecurringRule    { id, brandId, template, connectionIds[], rrule, endsAt?, postsCount, status }
ReviewRule       { id, brandId, source: "gbp"|"facebook", minRating, backgroundId, frequency, connectionIds[], status }
RssFeed          { id, brandId, url, connectionIds[], frequency, template, lastGuid, status }
PostTemplate     { id, brandId?, name, caption, hashtags[], mediaIds[], type }
SocialComment    { id, brandId, connectionId, platform, postId, externalId, author, text, createdAt, readAt?, repliedAt? }
FollowerSnapshot { id, connectionId, date, followers }
InviteLink       { id, brandId, tokenHash, platforms[], expiresAt, usedAt?, revokedAt?, createdBy }
Watermark        { brandId, assetId, position, opacity, scale, enabledConnectionIds[] }
```

Status set: `idea, drafted, pending_approval, approved, scheduled, publishing, published, failed, paused, rejected, rolled_back` (existing `ItemStatus`). Add `imported` as a source, not a status.

---

## 7. API surface (all `ownerRoute` unless noted)

```
/api/social/brands                     GET POST            /api/social/brands/[id]            GET PATCH DELETE
/api/social/[brand]/setup              GET PATCH           /api/social/[brand]/icps           GET POST PATCH DELETE, POST generate
/api/social/[brand]/connections        GET                 /api/social/[brand]/connections/[id]  PATCH(sync) DELETE
/api/auth/{facebook,instagram,linkedin,google,threads,...}/start|callback   (extend existing)
/api/social/[brand]/groups             CRUD                /api/social/[brand]/categories     CRUD
/api/social/[brand]/posts              GET(list, filters, pagination) POST
/api/social/[brand]/posts/[id]         GET PATCH DELETE    /…/[id]/schedule  /publish-now  /approve  /reject  /duplicate
/api/social/[brand]/imports            POST(preview) POST(commit) GET, DELETE(undo)    /imports/sample?format=basic|advance&type=csv|xlsx
/api/social/[brand]/recurring | review-rules | rss | templates   CRUD
/api/social/[brand]/comments           GET, POST reply, PATCH read, POST sync
/api/social/[brand]/stats              GET ?from&to&compare&accounts
/api/social/[brand]/intelligence       GET, POST apply
/api/social/[brand]/invites            GET POST DELETE
/api/social/[brand]/settings | watermark | notifications | kill-switch
/api/social/invite/[token]             GET (public, publicRoute) · /connect/[platform] start
/api/social/cron                       called from lib/cron/tick.ts
```

`lib/__tests__/route-coverage.test.ts` must pass for every new route.

---

## 8. Platform integration matrix and order

Rate limits, scopes and review requirements change often; **verify each against current official docs at the start of its phase.**

| Platform | v | Auth / API | Notes |
|---|---|---|---|
| Facebook Pages | 1 | Meta Graph (existing) | Existing publisher. Needs Meta App Review for scopes. |
| Instagram | 1 | Instagram Login (existing) | Container flow, daily publish cap (50 in code, verify). Media must be a public URL. |
| Google Business Profile | 1 | Business Profile API (existing) | Separate Google access approval; short text limit. |
| LinkedIn | 1 | `w_member_social` (existing) | Member posting exists; company pages need extra product approval. |
| Threads | 2 | Threads API (Meta) | Same Meta app family; text/image/video. |
| Bluesky | 2 | AT Protocol (app password or OAuth) | No review process, good early win. Treat app passwords as secrets. |
| YouTube | 3 | YouTube Data API v3 | Upload quota per project is small by default; needs quota audit for volume. |
| Pinterest | 3 | Pinterest API v5 | Needs boards; trial vs standard access approval. |
| TikTok | 3 | Content Posting API | Requires app audit; unaudited apps post privately only. |
| Community | 2 | Manual / export | See open question 3. |

Platform app credentials (Meta app, Google OAuth client, etc.) are **platform-wide secrets set by you as admin** in `.env.local`, never in the repo or the reseller UI. (The workspace currently contains a Google `client_secret_*.json` at the repo root: confirm it is git-ignored.)

---

## 9. Security, privacy and compliance
- Tenant isolation: every query filters by `workspace` and `brandId`; test with two resellers that A can never read or post as B.
- Tokens encrypted at rest; rotate via the existing `secrets:rotate` script pattern; never sent to the browser or logs.
- Invite tokens: random, hashed in storage, single use, expiry (default 7 days), revocable, rate-limited. The public page shows only the reseller's branding and the platforms requested.
- OAuth `state` bound to the session; PKCE where supported; validate redirect URIs.
- RSS and media URL fetchers: SSRF protection (block private/link-local ranges, redirects re-validated, size/time limits).
- CSV/XLSX: size limit, row limit, formula-injection safe export, MIME/extension checks, parse server-side in a bounded worker.
- Policy guard before approval and before publish (existing); per-brand banned claims.
- Idempotency keys for publish jobs (existing) to prevent double posts; kill switch and pause-all per brand (existing).
- Audit log for connect, disconnect, publish, delete (existing tamper-evident audit).
- Data deletion: disconnect removes the token immediately; deleting a brand removes its posts, comments and snapshots.
- Respect platform terms: official APIs only; no scraping, no personal-profile automation.

---

## 10. Phased delivery

| Phase | Deliverable | Acceptance criteria |
|---|---|---|
| **0. Foundations** (about 3-4 days) | Engine made tenant-agnostic; `store.ts` on `ambientDoc`; tick iterates workspaces; `guardSm`; `Brand` model; migration `014`; existing Content Studio tests still pass | Agency data reads identically; two-reseller isolation test passes; `npx tsc --noEmit -p .` and Vitest clean |
| **1. Shell + connections** (about 4-5 days) | `/social-media` shell with tabs, brand switcher, APPS/NAV entry, platform registry, Connect dialog, Settings → Social accounts table, account picker | Connect FB Page and IG; table shows status, type, validity, Sync switch; disconnect works; "Coming soon" for unbuilt platforms |
| **2. Planner + composer** (about 6-8 days) | List/calendar planner, filters, saved views, groups, pagination; composer with variants, preview, schedule, publish now, approval | Schedule a post and see it publish at the right time; failed post shows reason and Retry; timezone correct |
| **3. Setup wizard + AI** (about 3-4 days) | 3-step wizard, ICP generate/manual, Content AI captions, credits | ICPs saved and used in prompts; AI buttons deduct credits and handle failures |
| **4. Content hub** (about 8-10 days) | CSV import, Recurring, Template library, Category queue, Approval page | 200-row CSV imports with row errors shown; recurring rule generates editable future posts; undo import works |
| **5. Comments + Statistics + Intelligence** (about 6-8 days) | Comments inbox with reply; Statistics with compare; follower snapshots; Intelligence Beta | KPI deltas match a hand-calculated fixture; comments sync and reply; "Last synced" visible |
| **6. Client invites + watermark + notifications** (about 4-5 days) | Invite links and public connect page; watermark; notifications | Client connects via link without an account; revoked/expired links refused; watermark appears on published media |
| **7. Review-to-post + RSS** (about 4-5 days) | Review and RSS automations | New 5-star GBP review creates a pending post; RSS dedupes by GUID |
| **8. More platforms** (about 3-5 days each) | Threads, Bluesky, then YouTube, Pinterest, TikTok | Each passes its own publish/refresh/disconnect tests; limits documented |

Total: roughly 9-12 working weeks for one developer, excluding Meta/Google/TikTok review wait times, which can run in parallel and should be started in Phase 1.

---

## 11. Testing plan
- **Unit (Vitest):** tenant-scoped store, scheduler status transitions, CSV parser and validator, recurrence expansion, slot math, token-validity calculation, stats period comparison, invite token lifecycle, watermark placement.
- **Contract:** each publisher against the existing Sandbox publisher plus recorded fixtures; no live calls in CI.
- **Isolation:** two resellers and two brands; attempt cross-tenant reads and writes on every route.
- **Route coverage:** `lib/__tests__/route-coverage.test.ts` passes.
- **E2E (Playwright):** connect (sandbox) → compose → schedule → tick → published → stats; CSV import; invite link flow.
- **Manual before finishing each phase (from CLAUDE.md):** `npx tsc --noEmit -p .`, relevant Vitest files, open the page in the dev server and check it, including dark mode and mobile width.

---

## 12. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Meta, Google, TikTok app review delays | Start submissions in Phase 1 with screencasts and privacy policy; ship with Sandbox publisher meanwhile |
| Refactor breaks existing Content Studio | Phase 0 keeps agency file/format; regression tests on fixture data before touching UI |
| Double posting or missed posts | Existing idempotency, reconciler and retry; add alert when a job is late by more than N minutes |
| Token expiry (screenshot shows 59 days) | Daily health check, refresh where supported, notification 7 days before expiry, clear Reconnect state |
| API quota limits (IG daily cap, YouTube uploads) | Per-platform caps in settings, pre-flight checks, queue spillover to next day |
| Empty stats look like a bug | "Last synced", refresh, onboarding hint, backfill on first connect where the API allows |
| AI cost abuse | Credits per generation, per-brand rate limits, plan quotas via `workspace-quota` |
| Scope creep from 9 platforms | Platform registry and phases; "Coming soon" buttons instead of half-built ones |

---

## 13. Open questions (please confirm)
1. **Steps 1 and 2 of the wizard** are not in the screenshots. Is Business details then Connect socials correct?
2. **Who uses it?** Resellers only, or also white-label clients inside their own client portal (which would need a per-client view and permissions)?
3. **Communities:** what should "Add a community" do for you (Facebook groups, Telegram/WhatsApp channels, something else)?
4. **Relationship to the existing Content Studio:** keep it as the owner-only Client Portal tab, or later replace it with this app?
5. **Platform priority:** are TikTok, YouTube and Pinterest needed at launch, or are Facebook, Instagram, GBP, LinkedIn, Threads and Bluesky enough for v1?
6. **Pricing/limits:** should Social Media be on all plans, with caps on brands, connected accounts and AI credits per plan?
7. **Review-to-post:** should it always require approval, or can resellers enable auto-publish?

---

## 14. Suggested first steps
1. Confirm the open questions above (especially 1, 2 and 5).
2. Start Meta, Google Business Profile and LinkedIn review submissions.
3. Do Phase 0 on a branch and run the full Content Studio test suite before building UI.
4. Build Phase 1 and Phase 2 for a vertical slice: connect Facebook and Instagram, schedule a post, see it in the Planner.
