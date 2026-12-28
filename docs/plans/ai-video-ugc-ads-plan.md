# Implementation Plan: UGC Ads Video in AI Video Creation (Tool Library)

Status: proposal, nothing implemented yet. Written against the current codebase (Dec 2026). Builds on the Character ID work in `docs/plans/ai-video-character-id-plan.md` (its files are currently uncommitted in the working tree).

## 1. Goal

Let a reseller (or, later, a client) turn **a product / offer + a few inputs** into a finished, downloadable **UGC-style ad video**: a real-looking "creator" talks to the camera about the product, with b-roll cutaways, burned-in captions and a call to action, in 9:16 (also 1:1 and 16:9), ready to post to TikTok / Reels / Shorts / Meta Ads.

"UGC" (user-generated content) style means: handheld, phone-camera feel, casual spoken script, hook in the first 2 seconds, one clear CTA, captions on screen. It is **not** a polished brand film.

Definition of done for a user: pick a product, pick a creator (character), pick a style, press **Make UGC ad**, wait a few minutes, preview, **download the MP4**. Credits are charged up front and refunded on failure, exactly like the existing tools.

## 2. What the codebase has today (the parts UGC reuses)

| Area | Where | What it gives UGC |
|---|---|---|
| Page shell | `src/components/ai-video/ai-video-shell.tsx`, `src/app/(console)/ai-video/page.tsx` | "Quick Studio" (Kie AI) + "Pro Studio" (Open-Higgsfield iframe). UGC goes into Quick Studio. |
| Quick Studio tabs | `src/components/ai-video/quick-studio.tsx:36` | Tab state `"image" \| "video" \| "images" \| "long" \| "characters"`. Add `"ugc"`. |
| Jobs | `src/lib/ai-video/quick/jobs.ts`, `run.ts` | One job = one Kie task. Charge up front, refund on failure, 4 concurrent max (`MAX_RUNNING`), polled by the browser (`advanceJob`). Hidden jobs (`hidden: true`) are not shown in the list. |
| Long video pipeline | `quick/long-store.ts`, `long-run.ts`, `long-plan.ts`, `join.ts` | A project of scenes, run 3 at a time (`LONG_CONCURRENCY`), retried once, then joined with ffmpeg into one MP4 (`joinClips`). Already has `source: "images" \| "character"`. **This is the engine UGC should extend, not replace.** |
| Character ID | `characters/store.ts`, `run.ts`, `prompts.ts`, `voice.ts`, `reference.ts` | Photo -> character sheet -> talking-head picture -> Kling 3.0 clip with speech (`sound: true`) or ElevenLabs voice + Kling AI Avatar lip-sync. `splitScript`, `speechPrompt`, `maxWords`, `SCENE_PRESETS`. |
| Script/prompt AI | `quick/director.ts` (`ai-video-director` agent), `quick/long-plan.ts` (`content-studio-video-ai` agent) | Claude with a built-in fallback when no key / paused / over cap. Pattern: `openAgentCall`, `modelFetch`, `extractJson`, `cleanPlan`. |
| Models | `src/lib/ai-images/kie-models.ts` | `KIE_EDIT_MODEL` (nano-banana-edit, up to 10 reference images), `KIE_CHARACTER_VIDEO` (`kling-3.0/video`, 3-15 s, sound), image-to-video (Seedance 1), text-to-video (30+), TTS (ElevenLabs, 3 preset voices), AI Avatar (`kling/ai-avatar-standard`). |
| Picture uploads | `quick/images.ts`, `POST /api/ai-video/quick/images`, `components/ai-video/image-upload.tsx` | Sniffed PNG/JPG/WebP up to 10 MB, returns an opaque `ref` valid ~23 h. Used for the product photo. |
| ffmpeg helpers | `src/lib/content-studio/video-edit.ts` (`probeVideo`, `mustRun`, `localFileOf`, `captionPng`, `renderEdit`), `quick/join.ts` | Probe, normalise, concat, caption PNG rendering. Basis for the UGC compositor. |
| Credits | `src/lib/credits/store.ts:44,52` | `ai-video-image` 2, `ai-video-clip` 10, `ai-video-voice-clip` 14, `ai-video-character-sheet` 4. Prices are overridable per action. |
| Storage | `saveUploadBytes`, `recordUploadOwner`, `/api/uploads/<name>` | Results are workspace uploads; this is the download URL. |
| Ads | `src/lib/ai-ads/*`, `src/components/ai-ads/*` | Offer/niche copy (`niches.ts`, `offerFor`, `prompts.ts`) that can seed the product brief and script. |
| Route rules | `ownerRoute(..., ["admin","reseller"])`, `route-coverage.test.ts`, `.claude/rules/api-design.md` | Every new route must be wrapped; the coverage test enforces it. |

Two gaps the plan has to fill:

1. **No "ad" concept.** Long video is `idea -> scenes` or `script -> one talking head`. There is no product input, no hook/CTA structure, no mix of talking-head and b-roll, no captions.
2. **No finishing step.** `joinClips` concatenates; it does not burn in captions, add a CTA end-card, or mix music. UGC ads depend on captions.

## 3. Design decision: extend the Long video engine

A UGC ad is a Long video project with a fixed ad structure. So:

- Add `source: "ugc"` to `LongVideo` (next to `"images" | "character"`), plus a `ugc` block holding the brief and the script.
- Each **scene** is typed: `"talk"` (creator says a line), `"broll"` (product shot / lifestyle shot), `"cta"` (end card). The existing `Scene` gets optional `kind`, `line` and `imageRef`.
- Re-use `advanceLong` for scheduling, retries, refunds and `runJoin`; extend `runJoin` with a **finish** step for UGC (captions, end-card, music).
- Re-use `startJob` / `startCharacterJob` for every clip. No new Kie plumbing except the product-in-hand image step (section 5.3).

This keeps one status model (`draft -> running -> joining -> done | failed | cancelled`), one polling loop in the browser and one place where credits are refunded.

## 4. User flow

New tab **UGC Ads** in Quick Studio.

1. **Product**: name, one-line offer, 2-4 benefits, price/offer (optional), audience, CTA text ("Shop now", "Book a call"), up to 3 product photos (upload, or "use my lead magnet / portal"). Optional: website URL for the AI to read.
2. **Creator**: choose a saved Character ID (ready sheet) *or* a built-in **stock creator** (AI-generated presets, see 5.5). If the user has no character, a one-step "make a creator from a photo" link opens the Characters tab.
3. **Style**: format (9:16 default), length (15 / 30 / 45 / 60 s), UGC template (see 5.2), voice (3 ElevenLabs presets), caption style, music on/off.
4. **Script**: "Write my script" calls the UGC Director agent and returns 3 variants (hook + body + CTA). The user picks one, edits, and sees a **word-budget meter** per clip (`maxWords`), plus the Director's quality notes (hook strength, claims check).
5. **Review & cost**: shows scenes, the estimated Build Credits, and the balance. Nothing is charged until **Make UGC ad** is pressed.
6. **Progress**: per-scene status (reuses the Long video progress UI), cancel, retry failed scene.
7. **Result**: inline player, **Download MP4**, **Download captions (.srt)**, **Make another version** (new hook / new creator, same product), **Send to AI Ads** (optional phase 4).

## 5. Technical design

### 5.1 Data model (`src/lib/ai-video/quick/long-store.ts`, `src/lib/ai-video/ugc/`)

Extend, do not fork:

```ts
// long-store.ts
export interface Scene {
  // ...existing fields
  kind?: "talk" | "broll" | "cta";
  /** talk: what the creator says (also the caption text). broll/cta: on-screen text, if any. */
  line?: string;
}
export interface LongVideo {
  // ...existing fields
  source?: "images" | "character" | "ugc";
  ugc?: UgcBrief & {
    template: string;          // key into UGC_TEMPLATES
    voice?: string;            // KIE_VOICES id, if voiced mode
    captions: "bold" | "clean" | "none";
    music: boolean;
    srtUrl?: string;           // saved .srt upload
  };
}
```

New folder `src/lib/ai-video/ugc/`:

| File | Purpose |
|---|---|
| `brief.ts` | `UgcBrief` type, `cleanBrief()` (lengths, no HTML, claim limits), product-photo ref check via `getImage`. |
| `templates.ts` | Pure data: `UGC_TEMPLATES` (see 5.2). Importable by the screen and tests, no server imports (same rule as `characters/prompts.ts`). |
| `script.ts` | `writeScripts(brief, template, seconds)` -> 3 variants, Claude + built-in fallback, `cleanScript()` enforcing word budget per clip. |
| `plan.ts` | `planUgc(brief, script, template, seconds)` -> typed scenes (`talk` / `broll` / `cta`) with prompts and per-scene seconds. Pure and unit-tested. |
| `compose.ts` | ffmpeg finish: captions, end card, music bed, loudness, final MP4 + SRT. |
| `run.ts` | `createUgc(ws, input)`, price estimate, glue into `startLong` / `advanceLong`. |
| `__tests__/` | See section 9. |

Persistence stays in `ambientDoc("ai-video-long")` (per reseller workspace). No new table. `publicLong` must strip nothing new (no secrets in `ugc`); `srtUrl` and `url` are workspace uploads.

### 5.2 UGC templates (`templates.ts`)

Each template defines the **scene recipe** (order, kind, seconds, camera/prompt hints) and the **script skeleton** the Director fills in. Ship five, all 9:16:

| Key | Feel | Recipe (30 s example) |
|---|---|---|
| `testimonial` | "I tried this and..." | hook (talk 5 s) -> problem (talk 6 s) -> product b-roll (broll 4 s) -> result (talk 8 s) -> CTA (talk 5 s) -> end card (cta 2 s) |
| `problem-solution` | "Tired of X? Here's what I use" | hook -> pain -> product reveal b-roll -> how it works -> CTA |
| `unboxing` | Product-in-hand, first-reaction | product-in-hand picture -> reaction -> detail b-roll -> verdict -> CTA |
| `before-after` | Two-state contrast | before b-roll -> talk -> after b-roll -> talk -> CTA |
| `service-pitch` | For local/service businesses (no physical product) | hook -> who it is for -> what you get -> social proof line -> CTA |

Rules baked into every template: hook inside the first 2 s, one claim per clip, last clip is the CTA, total length is a sum of the recipe's seconds clamped to the chosen length.

### 5.3 Generation pipeline

For one UGC project (`source: "ugc"`), `advanceLong` runs these stages. All Kie work is ordinary hidden Quick Studio jobs, so charge, refund, give-up (25 min) and the 4-running cap already apply.

1. **Creator picture(s)** (1 image job, `step: "scene"`): from the Character sheet via `KIE_EDIT_MODEL`, prompt = UGC scene preset (phone-camera framing, ring-light or window light, casual room, 9:16). For `unboxing` / "product in hand", pass the **product photo as an extra reference** (`kieEditInput` accepts up to 10 `image_urls`; the character sheet is first so identity wins) and ask for the creator holding the product. This is the one new Kie input shape and it uses an already-listed model.
2. **Talk clips** (`kind: "talk"`): `startCharacterJob` with `step: "clip"`, `sound: true`, `line` = the scene's line, `seconds` from the plan. Reuses `speechPrompt` and the word-budget rules. Optional **voiced mode** (`step: "voiced"`, ElevenLabs preset voice + Kling AI Avatar) for a consistent voice across clips; it costs more (`ai-video-voice-clip` = 14).
3. **B-roll clips** (`kind: "broll"`): `startJob` image-to-video (`KIE_I2V_MODELS`, Seedance 1 Pro Fast by default) from the product photo with a motion prompt ("slow push-in on the product on a kitchen counter, handheld feel"). If the user gave no product photo, fall back to text-to-video with the product description.
4. **End card** (`kind: "cta"`): **not** a Kie job. Rendered locally by ffmpeg from the CTA text and brand colour (see 5.4), so it costs 0 credits and text is always spelled correctly (video models cannot spell).
5. **Join + finish**: when all Kie scenes are `done`, `runJoin` calls `composeUgc` instead of the plain `joinClips`.

Concurrency, retry-once and refund-on-failure are unchanged. A UGC project of 6 scenes is ~1 picture + 5 clips.

### 5.4 Finishing (`ugc/compose.ts`)

Built on `video-edit.ts` and `join.ts` (`segmentArgs` already normalises size, 30 fps, stereo audio):

- **Captions**: split each talk line into 3-6 word chunks, time them evenly across the clip (word count / measured clip duration; no speech-to-text needed in v1). Render each chunk with `captionPng` (already exists) and overlay with ffmpeg `overlay=enable='between(t,a,b)'`. Styles: `bold` (large, highlighted current word is phase 2), `clean`, `none`. Keep captions inside the platform safe zone (centre-lower third, 9:16 margins).
- **SRT**: write the same timings as `.srt`, saved as a workspace upload, offered as a second download.
- **End card**: solid or brand-colour frame, CTA text from `captionPng`, 2 s, with a short fade.
- **Music** (optional): a small bundled royalty-free loop set (3 tracks, checked into `public/` or storage with licence notes), mixed at -22 dB under speech with `amix` + `loudnorm`. Off by default. **Do not ship tracks we are not licensed to redistribute**; if no licensed tracks are available, drop music from v1.
- **Output**: H.264 + AAC, `+faststart`, max 1080x1920. Saved with `saveUploadBytes` + `recordUploadOwner`, URL `/api/uploads/<name>`.

Phase 2 upgrade: speech-to-text on the final audio for exact word timing (see section 11).

### 5.5 Creators

- **Own creator**: any ready Character ID (existing).
- **Stock creators**: 6-8 generated presets (varied age / look) made once through `KIE_EDIT_MODEL` or text-to-image, stored as platform-owned uploads and listed read-only in the UGC tab. A stock creator is *synthetic*, never a real person. Choosing one skips the "needs a photo" barrier. Decide whether stock creators are generated on demand per workspace (costs credits, avoids shared assets) or shipped as static assets (free, shared). Recommended: static assets generated once by an admin script.

### 5.6 UGC Director agent (script + quality)

Add `ugc-director` alongside `ai-video-director` (same pattern as `director.ts`: `openAgentCall`, `agentCanCall`, JSON-only reply, `extractJson`, built-in fallback so the buttons always work).

- `writeScripts`: input is the brief + template + length; output is 3 variants of `{ hook, lines[], cta }`, each line within `maxWords(seconds)`.
- System prompt rules: casual first-person spoken English, hook in the first sentence, **no invented claims, prices, awards, reviews, health or income results** (only what the brief states), no competitor or celebrity names, no medical claims.
- `reviewScript`: flags unsupported claims, lines that are too long for the clip, "testimonial" language that implies a real customer said it when the creator is synthetic (see section 8), and weak hooks. Returns `{ score, issues[] }` like `builtinReview`.
- Built-in fallback: a deterministic template filler (`"I've been using {product} for {n} days and..."`) so the feature works without `ANTHROPIC_API_KEY`.
- Register the new agent in the agents config where `ai-video-director` is registered (`src/lib/agents/`; update `__tests__/tool-config.test.ts` accordingly).

## 6. API

All new routes use `ownerRoute(handler, ["admin", "reseller"])`, call `connection()`, read the body with `readJson`, and return `done(...)` / `failure({ error, code, status })`, like `src/app/api/ai-video/quick/long/route.ts`. Slugs are not involved (no public pages), so `publicRoute` and the slug registry are not needed.

| Route | Method | Purpose |
|---|---|---|
| `/api/ai-video/ugc/script` | POST | `{ brief, template, seconds }` -> 3 script variants + review. No charge for the built-in; Claude use goes through the agent's spend cap. |
| `/api/ai-video/ugc/review` | POST | `{ script, brief }` -> quality issues. |
| `/api/ai-video/ugc/estimate` | POST | `{ brief, template, seconds, voiced }` -> scene list + credit estimate + balance. Used by the Review step. |
| `/api/ai-video/quick/long` | POST | Add `mode: "ugc"` (same style as the existing `mode: "images"` / `"character"` branches): create the project and call `startLong` straight away. |
| `/api/ai-video/quick/long/[id]` | GET / POST / DELETE | Existing: poll (`advanceLong`), cancel, retry, delete. No change except `publicLong` includes the `ugc` block. |
| `/api/ai-video/ugc/stock-creators` | GET | List stock creators (read-only). |

Download uses the existing `/api/uploads/<name>` URL; add `?download=1` support only if the uploads route does not already send `Content-Disposition` (verify before adding).

Input rules for `mode: "ugc"` (server re-validates everything, as `cleanInput` does today): brief field lengths, benefit count, CTA length, template key from the list, seconds from `[15, 30, 45, 60]`, voice id from `KIE_VOICES`, character id belongs to the workspace and has a ready sheet, product `ref`s exist in `getImage`. The browser never sends a model id, a Kie URL or a price.

## 7. UI (`src/components/ai-video/ugc-ads.tsx`)

- New component `UgcAds`, added as a tab in `quick-studio.tsx` (`"ugc"`, label "UGC Ads"), gated by the same `cfg` flag style as `cfg.long` / `cfg.images` (add `cfg.ugc` in `GET /api/ai-video/quick`).
- Steps as one scrolling page with a sticky cost bar: **1 Product -> 2 Creator -> 3 Style -> 4 Script -> 5 Review**. Reuse `image-upload.tsx` for product photos and the Characters list for creators.
- Progress and result reuse the Long video project list/poll code in `long-video.tsx` (extract the shared poll hook rather than copying it).
- Result card: `<video controls playsInline>`, **Download MP4**, **Download .srt**, **Make another version**.
- Hydration rule from `CLAUDE.md`: anything read from localStorage or the URL (for example a `?ugc=1` deep link, like the existing `?long=1`) must be read after mount behind a mounted flag so the first client render matches the server.
- Styling only with the existing CSS variables (`--accent`, `--bg-panel`, `--border`, `--text-muted`) and the `card` / `muted` patterns already used in `ai-video-shell.tsx`.
- Accessibility: tab roles as in `quick-studio.tsx:127`, labelled inputs, captions preview readable at 4.5:1 contrast.

## 8. Safety, compliance and honesty

UGC ads are an advertising-regulation risk; build the guard rails in, not on:

- **Synthetic disclosure.** Label the result "AI-generated creator" in the UI and add a downloadable note. Offer a one-click **"AI-generated" on-screen tag** in the finish step (on by default for stock creators; configurable for the reseller's own character). Several ad platforms (Meta, TikTok, YouTube) require disclosure of realistic AI-generated people. Surface this in the UI copy; do not claim legal advice.
- **No fake testimonials.** The Director must not write a "customer review" voiced as a real customer or imply a real person's experience when the creator is synthetic. The `testimonial` template is worded as a *creator demo / first impressions*, and `reviewScript` flags "I'm a verified buyer" style lines.
- **Claims.** Only claims present in the brief; block or flag health, income, before/after-results and "guaranteed" language (reuse the pattern list approach in `director.ts`).
- **Likeness consent.** A Character ID made from a real person's photo needs that person's consent. Add a required checkbox on character creation ("I have permission to use this person's likeness") if one does not already exist, and refuse celebrity/real-name prompts (`BRANDS` pattern in `director.ts`).
- **Brand/IP.** Same `BRANDS` / `TEXT` checks as the existing Director on all b-roll prompts; text is rendered by ffmpeg, never requested from the video model.
- **Music licensing.** Only licensed, redistributable tracks (see 5.4).
- **Data.** Product photos and briefs are workspace data (ambientDoc, workspace uploads). The brief is sent to Claude and Kie only as needed for the job; do not log full briefs in agent logs (truncate like `input.slice(0, 80)`).
- **Isolation.** Every store read/write goes through `ambientDoc` (per reseller workspace); upload ownership via `recordUploadOwner`.

## 9. Testing

Vitest, in `src/lib/ai-video/ugc/__tests__/` and extending the existing ones:

- `plan.test.ts`: each template yields the right scene kinds/order, total seconds equals the chosen length (clamped), the first scene is the hook, the last is the CTA, no talk line exceeds `maxWords(seconds)`.
- `brief.test.ts`: `cleanBrief` trims, rejects empty/overlong fields, caps benefits, rejects unknown template / voice / aspect, rejects another workspace's character and expired product refs.
- `script.test.ts`: built-in fallback works with no key; `cleanScript` drops over-budget lines and returns usable output; the claims checker flags invented prices/results; the testimonial-honesty rule triggers.
- `compose.test.ts`: caption chunking and timing (pure functions), SRT output format, ffmpeg argument builders (like `segmentArgs` tests); one integration test behind an ffmpeg-available guard.
- `long-run` tests: `createUgc` estimate = 1 picture + clips (and 0 for the agency), `startLong` refuses when credits are short, a failed scene refunds and retries once, a UGC project reaches `joining` and then `done` with `url` and `srtUrl` set (mock `fetcher` like the existing `long.test.ts`).
- Route tests: `route-coverage.test.ts` must pass (new routes wrapped in `ownerRoute`), invalid bodies return 400 with `code: "invalid"`, insufficient credits return 402.
- `tool-config.test.ts`: the `ugc-director` agent is registered with the same shape as `ai-video-director`.
- UI: component test for step gating (Make button disabled until product + creator + script are valid), cost bar, and the disclosure label (follow `__tests__/ai-video-shell.test.tsx`).

Before finishing each phase (from `CLAUDE.md`): `npx tsc --noEmit -p .`, the relevant Vitest folders, and open `/ai-video` in the dev server to click through the new tab.

## 10. Credits and pricing

Add actions to `DEFAULT_PRICES` and the label map in `src/lib/credits/store.ts`:

| Action | Suggested default | Notes |
|---|---|---|
| `ai-video-ugc-script` | 1 | Only if Claude is used; built-in is free. Optional: leave unpriced and rely on the agent spend cap. |
| `ai-video-image` | 2 (existing) | Creator picture. |
| `ai-video-clip` | 10 (existing) | Each talk (Kling, with sound) or b-roll clip. |
| `ai-video-voice-clip` | 14 (existing) | Voiced mode instead of Kling's own speech. |
| compose / end card | 0 | Local ffmpeg only; or a flat `ai-video-ugc-finish` of 2 to cover server time. |

Example: 30 s ad, 6 scenes (1 picture + 4 clips + local end card) = 2 + 40 = **42 credits** (about 66 with voiced mode). The Review step shows the exact number from `/api/ai-video/ugc/estimate` before charging. Reseller admins can override prices through the existing price settings; add the new keys there. `startLong` already refuses to start when the balance does not cover the remaining scenes; extend its `needed` calculation with the UGC picture and finish costs.

## 11. Phased delivery

| Phase | Scope | Result |
|---|---|---|
| **1. Core (MVP)** | `source: "ugc"`, brief + templates + `plan.ts`, built-in script, talking-head scenes only (Character ID + Kling speech), plain join, **Download MP4**, UI tab, credits, tests | A creator speaks the script; one downloadable ad. |
| **2. Look** | Product photo b-roll (image-to-video), product-in-hand picture, captions + `.srt`, end card, disclosure tag | Looks like a real UGC ad. |
| **3. Smart** | `ugc-director` with Claude (3 script variants, review), claims/honesty checks, "make another version", stock creators | Faster, safer, scalable. |
| **4. Polish** | Voiced mode (ElevenLabs + AI Avatar), licensed music, speech-to-text for exact caption timing, word-by-word highlight, "Send to AI Ads" / lead magnet attach, batch variants (A/B hooks) | Production-grade. |

Each phase ships behind `cfg.ugc` and is independently releasable. Phase 1 touches only existing patterns, so risk is low.

## 12. Files to add / change

Add:
- `src/lib/ai-video/ugc/{brief,templates,script,plan,compose,run}.ts` and `__tests__/`
- `src/lib/agents/` entry for `ugc-director` (next to `ai-video-director`)
- `src/app/api/ai-video/ugc/{script,review,estimate,stock-creators}/route.ts`
- `src/components/ai-video/ugc-ads.tsx` (+ `__tests__/ugc-ads.test.tsx`)

Change:
- `src/lib/ai-video/quick/long-store.ts` (Scene `kind`/`line`, LongVideo `source: "ugc"` + `ugc`, `publicLong`)
- `src/lib/ai-video/quick/long-run.ts` (`createUgc`, scene dispatch by `kind`, `startLong` cost, `runJoin` calls `composeUgc`)
- `src/app/api/ai-video/quick/long/route.ts` (`mode: "ugc"`), `src/app/api/ai-video/quick/route.ts` (`cfg.ugc`)
- `src/components/ai-video/quick-studio.tsx` (new tab), `long-video.tsx` (extract shared poll hook)
- `src/lib/credits/store.ts` (prices + labels)
- `src/lib/ai-images/kie-models.ts` (only if a product-reference helper is added; no new model ids)

Heads-up: `quick-studio.tsx`, `long-run.ts`, `long-store.ts`, `run.ts`, `jobs.ts` and `quick/long/route.ts` already have **uncommitted changes** (Character ID work). Land or commit that first so UGC is built on a stable base and the diffs stay reviewable.

## 13. Risks and open questions

| Risk / question | Mitigation / decision needed |
|---|---|
| Kling speech and lip-sync quality vary clip to clip; the creator's face/voice can drift between clips | Use one shared talking-head picture for all talk clips (already how `createFromScript` works); offer voiced mode for a stable voice; allow per-scene retry. |
| Only 3 ElevenLabs preset voices are listed; no cloning on Kie | Add the other preset ids from the Kie docs page before launch (noted in `kie-models.ts`); do not promise cloned voices. |
| Cost per ad is meaningful (about 40-70 credits) | Show cost before charging; make 15 s the default; add an "economy" mode (Seedance Fast b-roll, Kling `std`). |
| Caption timing without speech-to-text is approximate | Acceptable for v1; upgrade in phase 4. |
| Kie queue time (up to 25 min give-up) and 4-job cap | Existing behaviour; show per-scene progress, allow leaving the page (state is server-side). |
| Music licensing | Decide: ship licensed loops, or no music in v1. |
| Are clients (white-label) allowed to use UGC? | Today `ai-video` is `"soon"` for white-label clients and `/ai-video` is in `CLIENT_DENIED_PAGES`. Plan assumes reseller-only for now. |
| Stock creators: shared static assets vs per-workspace generation | Recommend shared static assets generated once by an admin script. |
| Ad-platform AI disclosure rules change | Keep the disclosure tag on by default and the copy generic; review rules before launch. |
| Does `/api/uploads/<name>` already set a download filename? | Verify; add `Content-Disposition` handling only if missing. |
