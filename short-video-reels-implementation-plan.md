# Short Video Reels — Implementation Plan (Revised)

Tool: **Short Video Reels** in the cluvexfunnel **Tools Library** (category: *Video & Design*).
Product idea: long video in → captioned, goal-matched vertical clips out → download or schedule to Instagram Reels and YouTube Shorts.
UI reference: `reelforge_ai_studio_workspace.html` (3-column studio workspace).

**What changed from the previous plan**
- Lives under **Tools Library → Short Video Reels** (currently "Locked / Coming Soon"). Section 3 covers unlocking it.
- **Speech-to-text is your own service.** The STT vendor decision is removed; Section 5 defines the contract your service must meet.
- Everything else (Claude analysis, cloud render API, official posting APIs) is unchanged.

---

## 1. Decisions locked in

| Area | Decision |
|---|---|
| Home | Tools Library card **Short Video Reels** → opens the studio workspace |
| Transcription | **Your own STT service**, called through a `TranscriptProvider` adapter (contract in §5) |
| Analysis brain | **Claude**, driven by the `viral-reel-agent` Skill (moments, scoring, edit specs, verify, thumbnail brief, post copy) |
| Editing / graphics | **Cloud render API** (Shotstack / Creatomate / JSON2Video) behind a `RenderProvider` interface |
| Posting | **Official APIs + OAuth**: YouTube Data API v3, Instagram Graph API |
| Platforms (v1) | Instagram Reels, YouTube Shorts |

### Flags

1. **TikTok:** the current card text says "Reels, Shorts and TikTok". This plan ships IG + YT only. Either change the card copy for v1 or add a TikTok adapter later (TikTok Content Posting API needs its own app audit).
2. **YouTube URL as source:** the STT service and render API need the media file, not a watch-page link. Downloading videos the user doesn't own can violate YouTube's ToS. Safe paths: user **uploads the file**, or the video belongs to the user's **connected YouTube channel**. Get a legal check before supporting arbitrary pasted URLs.
3. **Instagram has no native scheduling** in the Graph API. You create a container and publish; scheduling is your own scheduler. YouTube supports `publishAt` natively.
4. **Instagram needs a public `video_url`** at publish time (signed storage URL with short TTL).
5. **TAM score** is Claude's qualitative judgement, not measured data.

---

## 2. User flow

1. Open **Tools Library → Short Video Reels**.
2. Provide the **full video link** or **upload the full video file**.
3. Enter the **AI Agent Goal** (channel goal) and **Target Audience**.
4. Choose **reel length** (30 / 45 / 60 s), **number of reels** (2 / 4 / 6 / 8), **platforms** (IG Reels, YT Shorts).
5. Click **Run AI Reel Agent**. No manual edits after this:
   - **Step 1 Auto-Cut:** transcribe the whole video (your STT) → Claude reads the full transcript → picks and scores viral moments → cuts them to 9:16.
   - **Step 2 Captions:** top-text hook, word-highlight captions, graphics and zooms.
   - **Step 3 Verify Loop:** Claude checks each reel against the goal and loops until it passes or hits the loop cap. User can **Regenerate** or **Approve**.
   - **Step 4 Thumbnail & Post:** cover thumbnail created; **Download**, or **Schedule & Post** to the connected IG + YT accounts.

---

## 3. Tools Library integration

Current state (from your screenshot): card shows lock icon, **LOCKED** badge, **COMING SOON** pill, category chip **VIDEO & DESIGN**. The "All Tools (7)" count and the category filter tabs (Build & Brand, Visibility…) are already driven by a tool list.

| Item | Change |
|---|---|
| Tool registry entry | Set `status: active` (remove locked / coming-soon flags); keep `category: video-design`, title, icon, description |
| Card copy | Update description if TikTok is not in v1 (Flag 1) |
| Card click | Route to `/tools/short-video-reels` (the studio workspace), same pattern as Website Builder |
| Entitlement | Gate by plan or credits using the same check other tools use. Confirm how Website Builder does this and reuse it |
| Rollout | Feature flag `tools.short_video_reels` so you can enable per workspace before general release |
| Empty state | First open shows the empty studio (no project) with the input panel focused |
| Projects list | Add a "Recent projects" strip on the tool page so users can reopen earlier videos and reels |
| Credits | Show estimated cost before **Run AI Reel Agent** (video minutes × reels × loops) and a "budget reached" state |

> Open item: confirm where the Tools Library registry lives in the cluvexfunnel codebase and whether the "locked" state is a plan gate or just a coming-soon flag.

---

## 4. Architecture

```
 Tools Library card → Short Video Reels studio (UI)
   │  REST + SSE (progress)
   ▼
 API layer ──► Postgres (projects, transcripts, candidates, reels, loops, posts)
   │         ──► Object storage (source video, audio, clips, thumbnails)
   ▼
 Job queue (your existing runner / BullMQ / Celery)
   │
   ├─ ingest.worker      upload/URL → storage, ffprobe, extract audio
   ├─ transcribe.worker  YOUR STT service (via TranscriptProvider) → word-level transcript
   ├─ analyze.worker     Claude: moments → score → select N reels
   ├─ edit.worker        Claude: edit spec → RenderProvider (cut + 9:16 + captions + toptext)
   ├─ verify.worker      Claude (frames + text): score vs goal → pass / fix instructions
   ├─ thumb.worker       Claude brief → frame pick + RenderProvider overlay
   └─ publish.worker     YouTube Data API / Instagram Graph API + scheduler
```

Each stage persists its result and emits an SSE event so the 4-step stepper updates live.

### Provider interfaces

```ts
interface TranscriptProvider {
  start(input: { audioUrl: string; language?: string; callbackUrl?: string }): Promise<{ jobId: string }>;
  get(jobId: string): Promise<{ status: 'queued'|'processing'|'done'|'failed'; result?: Transcript; error?: string }>;
}
interface RenderProvider {
  render(spec: ReelEditSpec): Promise<{ jobId: string }>;
  poll(jobId: string): Promise<{ status: 'queued'|'rendering'|'done'|'failed'; url?: string; error?: string }>;
}
```

---

## 5. Your speech-to-text service: required contract

The rest of the pipeline only depends on this contract, so your STT can be any model or stack as long as it returns this shape.

**Request** (async job, because a 40+ minute video takes time)

```
POST {STT_BASE_URL}/v1/transcriptions
{ "audio_url": "https://signed-url/audio.wav",
  "language": "auto|en|hi|…",
  "word_timestamps": true,
  "callback_url": "https://app/api/short-reels/webhooks/stt" }   // optional
→ { "job_id": "stt_123", "status": "queued" }

GET {STT_BASE_URL}/v1/transcriptions/stt_123
→ { "status": "done", "language": "en", "duration": 2538.4, "words": [...], "segments": [...] }
```

**Result shape**

```json
{
  "language": "en",
  "duration": 2538.4,
  "words":    [{ "w": "Ship", "start": 252.40, "end": 252.71, "conf": 0.98 }],
  "segments": [{ "start": 252.40, "end": 257.10, "text": "Ship the workflow, not the wrapper.", "speaker": "S1" }]
}
```

**Hard requirements**
- **Word-level timestamps** in seconds (needed for cut snapping and word-highlight captions).
- Handles long audio (2 h+) or the adapter chunks it (see below).
- Returns a stable `language`; supports the languages your users upload (India + Europe: at least English and Hindi; confirm others).
- Auth by API key or signed requests; the adapter stores the key in server config, never in the browser.

**Nice to have**: speaker labels (helps pick the main speaker for face-track), confidence scores, punctuation and casing, a webhook callback instead of polling.

**Adapter responsibilities**
- Extract mono 16 kHz audio with `ffmpeg` and upload to storage with a signed URL.
- If your service has a file-size or duration limit: split into 10-minute chunks with 2 s overlap, send in parallel, then **re-stitch**: add each chunk's offset, drop overlap duplicates by matching word timestamps.
- Normalise to the result shape above, validate that timestamps are monotonic and within `[0, duration]`, and store `words_json` and `segments_json`.
- Retry transient failures with backoff; fail the project with a readable error after N attempts.

**Quality gate**: after transcription, compute a quick sanity score (words per minute, average confidence, empty-gap ratio). If it looks wrong (for example under 40 wpm on a talking video), stop and tell the user instead of letting Claude pick clips from a bad transcript.

---

## 6. Data model

```sql
reel_projects(
  id, workspace_id, user_id, source_type /* url|upload */, source_url, source_storage_key,
  duration_sec, goal_text, audience_text, reel_length_sec /* 30|45|60 */,
  reel_count /* 2|4|6|8 */, platforms /* ['ig','yt'] */, status, cost_estimate, cost_actual, created_at)

transcripts(
  id, project_id, language, provider, stt_job_id,
  words_json /* [{w,start,end,conf}] */, segments_json /* [{start,end,text,speaker?}] */,
  quality_json, created_at)

moment_candidates(
  id, project_id, start_sec, end_sec, title, summary, hook_text,
  scores_json, virality_score, goal_match, tam /* low|medium|high */, rank, selected bool)

reels(
  id, project_id, candidate_id, index, title, start_sec, end_sec, length_sec,
  status /* queued|editing|verifying|review|approved|failed|posted */,
  loop_count, goal_match, needs_human_review bool, final_url, thumb_url, top_text, caption_style)

reel_loops(
  id, reel_id, loop_no, edit_spec_json, render_job_id, render_url,
  verify_json, passed bool, created_at)

social_accounts(
  id, workspace_id, platform /* ig|yt */, handle, external_id,
  oauth_token_enc, refresh_token_enc, expires_at, scopes)

posts(
  id, reel_id, social_account_id, platform, title, description, hashtags,
  scheduled_at, status /* scheduled|publishing|published|failed */,
  external_post_id, error)
```

---

## 7. Pipeline detail

### Step 0: Ingest
- Upload: resumable multipart upload to object storage (target 2 GB+).
- URL: only per Flag 2; otherwise ask for the file.
- `ffprobe` duration, extract audio, create low-res proxy for the verify step.

### Step 1a: Transcribe
Call your STT through `TranscriptProvider` (§5). Claude reads **segments with timestamps**; the renderer uses **words** for caption highlighting. The transcript appears in the "Full Video Transcript & Auto-Cut" panel.

### Step 1b: Find moments (Claude)
- Whole timestamped transcript in context (for very long videos: ~20-minute windows, then a merge-and-rank pass).
- Prompt = `viral-reel-agent` Skill + goal + audience + length + count.
- Returns up to `reel_count × 2` candidates as JSON with scores, TAM tag, hook and cut points.
- **Server-side validation:** every `start`/`end` must snap to a real word boundary from the STT output; reject or auto-adjust anything else.
- Selection: top `reel_count` by weighted score, no overlaps, spread across the video, at most one near-duplicate topic, length within ±3 s of target, standalone (starts on a hook, ends on a payoff).

### Step 1c + 2: Edit, captions, top-text, graphics (one render pass)
Claude emits a provider-agnostic `ReelEditSpec`:

```json
{
  "source": "https://…/full.mp4",
  "trim": { "start": 252.4, "end": 297.4 },
  "canvas": { "w": 1080, "h": 1920, "fps": 30 },
  "reframe": { "mode": "face-track|center|split", "zoom_beats": [{ "at": 3.2, "scale": 1.15 }] },
  "cuts": [{ "remove": [31.0, 32.4] }],
  "toptext": { "text": "WHY 90% OF AI LAUNCHES FAIL IN WEEK 1", "style": "bar-dark", "from": 0, "to": 4 },
  "captions": { "words": [], "style": "word-highlight", "highlight_color": "#FFB4A6", "position": "lower-third" },
  "graphics": [{ "type": "lower-third|emoji|stat-callout", "at": 12.1, "dur": 2.5, "text": "…" }],
  "audio": { "normalize": true, "music": null }
}
```

A per-provider adapter converts the spec into that provider's JSON (Shotstack timeline or Creatomate template modifications). Style rules: 3–5 words of caption on screen, max 2 lines, one highlighted keyword per phrase, top-text ≤ 8 words, keep clear of IG/Shorts UI safe zones.

### Step 3: Verify loop
1. Extract ~8 evenly spaced frames from the render plus the clip transcript.
2. Claude returns `passed` or `fix_instructions` (schema in §8).
3. If not passed and `loop_count < MAX_LOOPS` (default 3): apply fixes, rebuild the spec, re-render, verify again.
4. At pass or max loops the reel moves to **Review** showing loop count and goal-match % (matches the "Pass 2 / 94% Goal Match" card). Max loops reached sets `needs_human_review`.
5. **Regenerate** resets the loop counter and re-selects a moment for that slot with an "avoid previous" hint. **Approve** unlocks Download and Schedule.

### Step 4: Thumbnail
Claude picks the best frame (face visible, expressive, high contrast) and writes a title (≤ 5 words); the render API composes the cover (1080×1920, optional 1280×720 for YouTube). **Regenerate Thumbnail** picks a different frame and title.

### Step 4b: Schedule and post
- **YouTube:** resumable `videos.insert` with `privacyStatus=private` + `publishAt`; `#Shorts` in the description; `thumbnails.set` for the cover. Uploads from unaudited API projects are locked to private, so complete the YouTube API compliance audit.
- **Instagram:** `POST /{ig-user-id}/media` (`media_type=REELS`, `video_url`, `caption`, `cover_url`) → poll container `status_code` until `FINISHED` → `POST /{ig-user-id}/media_publish`. Your scheduler fires this at `scheduled_at`. Requires an IG Business or Creator account and Meta app review.
- Per-platform title, description, hashtags and first comment written by Claude, editable before scheduling.
- Retries with backoff; failures show in the UI and are never silently dropped.

---

## 8. Scoring rubric and verify checklist (inside the Skill)

| Dimension | Weight | Measures |
|---|---|---|
| Hook strength (first 3 s) | 25% | Counter-intuitive claim, question, number, conflict; no intro language |
| Goal match | 20% | Fit with the goal the user entered |
| Audience relevance (TAM) | 20% | How many people in the stated audience share this exact problem or curiosity |
| Standalone clarity | 15% | Makes sense with zero prior context |
| Payoff & retention | 10% | Clear takeaway, pacing, no dead air |
| Shareability | 10% | Quotable, actionable, contrarian, or story-driven |

Hard filters: starts mid-sentence, says "as I said earlier", sponsor or housekeeping segments, outside the length window, inside a user-blocked time range.

**Verify passes only if all hold:** goal match ≥ 85% (configurable), hook lands in 3 s, length within ±2 s, captions in sync and inside safe zones, top-text ≤ 8 words with no typos, no cut mid-word, ends on a payoff.

```json
{ "passed": false, "goal_match": 88, "issues": [{ "type": "caption-overflow", "at": 14.2 }],
  "fix_instructions": ["shorten caption at 14.2s", "move top-text to 0–3s"] }
```

---

## 9. API surface

```
POST   /api/short-reels/projects                   create (url|upload, goal, audience, length, count, platforms)
POST   /api/short-reels/projects/:id/run           start agent (returns cost estimate first if not confirmed)
GET    /api/short-reels/projects                   recent projects
GET    /api/short-reels/projects/:id               status + stepper state
GET    /api/short-reels/projects/:id/events        SSE progress
GET    /api/short-reels/projects/:id/transcript
GET    /api/short-reels/projects/:id/reels
POST   /api/short-reels/reels/:id/regenerate
POST   /api/short-reels/reels/:id/approve
GET    /api/short-reels/reels/:id/download         signed URL
POST   /api/short-reels/reels/:id/thumbnail/regenerate
POST   /api/short-reels/reels/:id/schedule         { platforms, publish_at, timezone, copy overrides }
POST   /api/short-reels/webhooks/stt               STT completion callback (signed)
GET    /api/short-reels/oauth/:platform/start | /callback
```

---

## 10. UI wiring (your HTML → real behaviour)

| Element in HTML | Becomes |
|---|---|
| `Full Video Link` input / `Replace` upload | `source_url` / upload to storage |
| `AI Agent Goal`, `Target Audience` | `goal_text`, `audience_text` for the Skill |
| `.length-btn` 30/45/60 | `reel_length_sec` |
| `.count-btn` 2/4/6/8 + `#reel-count-display` | `reel_count`; "Generated Reels (N)" follows it |
| Platform checkboxes | `platforms` |
| `#run-agent-btn` | cost estimate → confirm → `POST …/run`, disable, stream SSE |
| 4-step stepper | SSE `stage` events: pending / running / done / failed |
| `.reel-card` list | `GET …/reels`, states Pass N / Approved / Review |
| `#transcript-highlight`, `#meta-toptext` | selected reel's transcript range and top-text |
| 9:16 preview + scrubber | real `<video>` of `final_url`; replace the static `<img>`, wire Play |
| `#regenerate-btn`, `#approve-btn` | regenerate / approve |
| `#download-btn` | signed URL, enabled only when a render exists |
| Thumbnail card + `Regenerate Thumbnail` | thumbnail endpoints |
| Publish Date / Post Time + `#schedule-btn` | real date/time pickers with timezone; schedule endpoint |
| Header `IG @… / YT @…` chips | `social_accounts`, with **Connect** when missing |

**Gaps to add to the mock:** the dark theme of the Tools Library vs the light studio (match the app's theme), failed and empty states, per-step progress %, connect-account flow, max-loops-reached state, cost estimate dialog, "Approve all".

---

## 11. Build phases

| Phase | Scope | Exit criteria |
|---|---|---|
| **P0 Spike (3–4 d)** | Wire your STT via the adapter; one video through transcript → Claude moments → one rendered reel on 2 candidate render APIs | One watchable 9:16 reel with captions; render vendor chosen |
| **P1 Tool shell + core pipeline (1.5–2 wk)** | Unlock the Tools Library card, route, empty studio; ingest, transcribe, moment finder, edit spec, render adapter, DB, queue | N reels from a 40-min video, no manual steps |
| **P2 Verify loop + review UI (1 wk)** | Verify worker, loops, regenerate/approve, SSE stepper, wire the HTML | A reel reaches Approved via the loop |
| **P3 Thumbnail + download (3–4 d)** | Thumbnail worker, signed downloads | Cover and MP4 downloadable |
| **P4 Publishing (1–1.5 wk)** | OAuth for YT/IG, YT upload + publishAt, IG container/publish, scheduler | Scheduled reel appears on both accounts |
| **P5 Hardening + release (1 wk)** | Retries, quotas, cost caps, logging, permissions, feature flag rollout, API audits | Soak test of 10 videos; flag on for all |

Start the Meta app review and YouTube API audit in **P0**; they take longest and are outside your control. If Meta review is late, ship download-only first and enable posting afterwards.

---

## 12. Cost and limits to model

- **STT:** your own compute per audio minute; track GPU/CPU time per job and queue depth.
- **Claude:** full transcript per analysis pass plus verify passes per reel per loop. Cap loops and cache the transcript prompt.
- **Render API:** billed per output minute; every loop re-renders. `MAX_LOOPS=3` and a per-project cost ceiling with a "budget reached" state.
- **Storage and egress:** source video, clips, thumbnails; auto-expire intermediates after N days.
- Map these to credits or plan limits in the Tools Library entitlement.

---

## 13. Risks

| Risk | Mitigation |
|---|---|
| URL download legality or blocking | Upload-first; own-channel access only (Flag 2) |
| Own STT slower or less accurate than hosted | Async jobs, chunking, quality gate (§5); keep the adapter swappable |
| STT timestamps drift | Validate monotonic timestamps; snap every cut to a word boundary |
| IG app review delay | Start in P0; ship download-only first |
| Render provider lacks word-highlight captions or face-tracking | Verify in P0 spike; adapter stays swappable |
| Loops never converge | `MAX_LOOPS` plus "best attempt, needs human review" |
| Hallucinated timestamps | Server-side range validation against transcript |
| Sponsor or copyrighted segments | Skill filter + optional blocklist of time ranges |
| Token cost on 2 h videos | Windowed analysis + merge pass |
| OAuth token security | Encrypt at rest, least scopes, per-workspace isolation |

---

## 14. The Claude Skill: `viral-reel-agent`

Delivered separately as a ready-to-save skill. Workers use its instructions as the system prompt, so reel-picking behaviour is edited in one place. It defines: inputs, the scoring rubric and hard filters, JSON schemas for `moments`, `edit_spec`, `verify_report`, `thumbnail_brief`, `post_copy`, caption/top-text style and safe zones, and the verify checklist and loop policy.

---

## 15. Open items before P0

1. Where the Tools Library registry lives and how the "locked" state and plan gating work.
2. Your STT service: base URL, auth method, max audio length, languages, whether it supports word timestamps and webhooks (contract in §5).
3. Render vendor (P0 spike on two candidates).
4. TikTok in v1 or not (Flag 1).
5. Legal check on URL-sourced downloads.
6. IG and YT test accounts for review.
7. Defaults: goal-match threshold 85%, `MAX_LOOPS` 3, credit pricing.
