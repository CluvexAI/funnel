# Implementation Plan: Character ID in AI Video Creation (Tool Library)

Status: proposal, nothing implemented yet. Written against the current codebase (Dec 2026).

## 1. Goal

Let a reseller create a reusable **Character ID** inside *Tool Library > AI Video Creation* and use it in every later image and video. The flow is the Higgsfield "Soul ID" workflow from the reference:

1. Upload 1 photo of a person.
2. Generate a **Character Sheet**: 4 head shots (front, left, right, back) and 3 full-body shots (front, side, back) on white.
3. Save the sheet as a **Character ID** (name, sheet, source photo).
4. Use the Character ID to make talking-head scenes: a prompt builder produces the scene prompt, the image is generated from the sheet, then animated (Kling-style, with speech), with an optional voice swap.
5. Make side-angle shots and first-frame / last-frame videos.
6. Make long-form videos with the character (the HeyGen role).

The reference names Higgsfield for images and video and HeyGen for long-form video. See section 3 for how that maps onto what the app has today.

## 2. What the codebase has today

| Area | Where | Notes |
|---|---|---|
| Tool Library entry | `src/lib/tool-library/catalogue.ts:31` (key `ai-video`, href `/ai-video`) | Active for resellers. |
| White-label grant | `src/lib/white-label/tools.ts:52` | Status `"soon"`: clients cannot be given AI Video because it runs on one shared platform. `/ai-video` is in `CLIENT_DENIED_PAGES`. **Character ID inherits this: reseller-only.** |
| Page shell | `src/components/ai-video/ai-video-shell.tsx` | Two tabs: **Quick Studio** (Kie AI) and **Pro Studio** (the Open-Higgsfield sidecar in an iframe, `src/lib/ai-video/studio.ts`, `supervisor.ts`). |
| Quick Studio | `src/components/ai-video/quick-studio.tsx` | Tabs: `image`, `video`, `images` (image to video), `long`. The tab state is `useState<"image"\|"video"\|"images"\|"long">` (line 35). |
| Jobs | `src/lib/ai-video/quick/jobs.ts`, `run.ts` | `ambientDoc("ai-video-quick")`. Credits are charged up front (`charge`), the Kie task is created, and the browser polls `GET /api/ai-video/quick/jobs/[id]`, which calls `advanceJob`. A failed job refunds. Results are saved as workspace uploads (`/api/uploads/...`). Max 4 running at once, 80 jobs kept. |
| Picture upload | `src/lib/ai-video/quick/images.ts`, `POST /api/ai-video/quick/images` | The file is sniffed (PNG/JPG/WebP, 10 MB), copied to Kie, and returned as an opaque `ref` (`im_...`). **Refs expire after 23 hours** because Kie deletes the file after 24 hours. |
| Model catalogue | `src/lib/ai-images/kie-models.ts` | 33 text-to-image models, including Nano Banana, Nano Banana 2, Nano Banana Pro and Seedream. 30+ text-to-video models, including Kling 3.0, Kling O3 and Veo 3.1. **Only 3 image-to-video models** (Seedance 1, via `kieI2vInput`, a single `image_url`). **No image-edit or reference-image model.** |
| Long video | `src/lib/ai-video/quick/long-plan.ts`, `long-run.ts`, `long-store.ts`, `join.ts` | A Claude-written scene plan, scenes generated a few at a time, then joined. It has modes for an idea and for images. |
| Credits | `src/lib/credits/store.ts:44` | `ai-video-image` = 2, `ai-video-clip` = 10. |
| Route rules | `.claude/rules/api-design.md`, `route-coverage.test.ts` | Owner routes use `ownerRoute(..., ["admin","reseller"])`, then `connection()`, `readJson`, `failure({error,code,status})`. |

Two limits drive the design:

- **Soul ID is a Higgsfield feature (a trained, reusable identity).** The Pro Studio is *Open-Higgsfield*, a separate open-source studio. It does not have Soul ID, and Kie AI has no equivalent training endpoint. The app can therefore only offer **reference-based consistency**: the Character Sheet and the source photo are passed as reference images on every generation. That is the same method the reference uses for Segment #2. Name the feature **Character ID** in the UI, not "Soul ID".
- **Kie-hosted images expire after 24 hours.** A Character ID must outlive that, so the sheet and photo are kept as workspace uploads (`saveUploadBytes`, like job results) and re-sent to Kie when needed.

## 3. Mapping the reference to our providers

| Reference step | Reference tool | Our implementation |
|---|---|---|
| Character Sheet | Nano Banana + the sheet prompt | Kie `nano-banana-2` or `nano-banana-pro`, **edit mode with the source photo as the reference image**. **Needs the Kie image-edit model id and its input shape checked against docs.kie.ai** (see Phase 0). |
| Soul ID | Higgsfield Soul | A stored Character ID: sheet, source photo, and the "keep the same hairstyle" guidance. |
| Talking-head scene prompt | Claude plus an MD prompt-book | The Anthropic call already used by `long-plan.ts` (`planScenes`, `modelFetch`) drafts the prompt from the sheet and the user's one-line request. The prompt-book becomes a bundled system prompt. |
| Scene image | Nano Banana 2, 9:16 | Kie Nano Banana 2 in edit mode, with the sheet as the reference. |
| Animate | Kling 3.0, 6 s, speech in the prompt | Kie `kling-3.0/video` with the scene image as `image_urls`. **Needs a new image-to-video spec in `kie-models.ts`.** The current I2V list is Seedance 1 only. |
| Change the voice | Higgsfield Audio or ElevenLabs Sync Lipsync 2 Pro | **Phase 4, optional.** It needs either the Kie lipsync/audio models (if listed) or an ElevenLabs integration. Not available today. |
| Side angle, then first and last frame | Nano Banana edit, then Kling with start and end frames | Edit with an "angle change" preset prompt. Video with `image_url` plus `end_image_url`. The code comment in `kie-models.ts` says the Lite model already takes `end_image_url`, so reuse that for a start/end-frame mode. Kling's own start/end fields need checking. |
| Long-form video (HeyGen role) | HeyGen avatar video | **Decided: existing Long video pipeline.** The character reference is passed to every scene. No HeyGen integration. |

## 4. Data model

New store `src/lib/ai-video/characters/store.ts`, using `ambientDoc("ai-video-characters", "AI_VIDEO_CHARACTERS_STORE_PATH", "ai-video-characters-store.json")`, one document per reseller workspace, the same pattern as `images.ts`.

```ts
export interface Character {
  id: string;            // "ch_" + randomBytes, same style as newImageRef()
  name: string;          // max 60 chars, cleaned
  gender?: "male" | "female" | "other"; // used only to fill the prompt-book
  photoUpload: string;   // /api/uploads/<name>, the original photo, owned by the workspace
  sheetUpload?: string;  // /api/uploads/<name>, the finished character sheet
  sheetJobId?: string;   // the Quick Studio job that made the sheet
  status: "draft" | "making" | "ready" | "failed";
  hairNote?: string;     // free text: "short fade, black"
  createdAt: number;
  updatedAt: number;
}
interface Db { version: 1; characters: Character[] }
```

- Cap at 30 characters per workspace. Reject names that duplicate within the workspace (case-insensitive).
- The photo and sheet are saved with `saveUploadBytes` and `recordUploadOwner(name, ws)`, so the existing upload-ownership checks apply. Nothing public is created, so the global slug registry in `slugs/registry.ts` is not involved.
- **Reference resolver**, `useCharacterRef(ws, characterId)`: loads the sheet bytes (or the photo when there is no sheet), uploads them to Kie with `kieUpload` (free), and returns a fresh short-lived URL. This runs at job start, so a 24-hour expiry never breaks a saved character. It is cached in memory for about 20 minutes to avoid re-uploading on every scene.
- The job record (`jobs.ts`) gets two optional fields: `characterId?: string` and `step?: "sheet" | "scene" | "clip"`.

## 5. Server changes

### 5.1 Kie layer, `src/lib/ai-images/kie-models.ts` and `kie.ts`
- Add `KIE_EDIT_MODELS` (reference-image image generation) and `kieEditInput(model, prompt, imageUrls[], aspect)`. Start with Nano Banana 2 and Nano Banana Pro. Use only the ids and fields read from their pages on docs.kie.ai, as the file header requires. **Do not guess the field names** (the edit models usually take `image_urls` or `image_input`).
- Add Kling 3.0 image-to-video to the I2V list, with an optional `end_image_url` or `image_urls: [start, end]`, whichever the page specifies. Extend `kieI2vInput` for start and end frames and for an `audio`/speech flag if Kling exposes one.
- Unit tests next to the existing tests (`src/lib/ai-images/__tests__`) that check the produced input for each new model.

### 5.2 Generation, `src/lib/ai-video/quick/run.ts`
- `cleanInput` accepts `characterId` (string) and `step`. When `characterId` is present, `kind: "image"` runs in edit mode with the character's reference. It rejects a character that does not belong to this workspace, which is automatic because the store is per workspace.
- `startJob` resolves the reference URL, builds the edit input, and charges as today. Add a credits action `ai-video-character-sheet` to `DEFAULT_PRICES` and its label map in `credits/store.ts` (suggest 4 credits, because the sheet is a larger 2-row image). Scene images stay at `ai-video-image`, clips at `ai-video-clip`.
- Refund and give-up behaviour is unchanged.
- When a sheet job reaches `done` in `advanceJob`, a hook sets `character.sheetUpload = job.url` and `status = "ready"`. If it fails, `status = "failed"` and the credits come back, as today.

### 5.3 Prompts, `src/lib/ai-video/characters/prompts.ts`
- `SHEET_PROMPT`: the exact character-sheet prompt from the reference, stored as a constant. The reference text has OCR-style breaks ("profi le", "outfi t", "fl at"), so write it cleanly.
- `SCENE_PROMPTS`: the talking-head desk setup, offered as editable presets. Do not hard-code "male": fill `{{subject}}` from the character's `gender`.
- `ANGLE_PRESETS`: "slightly elevated side angle, camera to the far right of the desk. Do not change the pose, colour or contrast."
- `speechPrompt(line, gestures[])`: builds "Fixed camera, man looking directly at camera, says: "…"" for Kling. Cap the line length by clip seconds (about 2.5 words per second) and show a warning above that.
- `draftScenePrompt(character, userIdea)`: a Claude call through `modelFetch`, the same safe wrapper as `planScenes`, with the prompt-book as the system text. If the call fails, fall back to a template (the same pattern as `builtinPlan`).

### 5.4 Routes (all `ownerRoute(..., ["admin","reseller"])`, `await connection()` first)

| Route | Purpose |
|---|---|
| `GET/POST /api/ai-video/characters` | List, or create (multipart photo plus name). The photo is sniffed with `sniffImage`, max 10 MB. |
| `GET/PATCH/DELETE /api/ai-video/characters/[id]` | Read, rename or edit the notes, delete. Delete removes the uploads. It is a soft failure if a running job uses it. |
| `POST /api/ai-video/characters/[id]/sheet` | Starts the sheet job (charge, Kie edit task). Returns `{ ok: true, job }`. |
| `POST /api/ai-video/characters/prompt` | Drafts a scene prompt (rate-limited, 10/min per workspace). |

`POST /api/ai-video/quick/jobs` also takes `characterId`, so scene images, angle images and clips reuse it. Update `route-coverage.test.ts` expectations if it lists routes. Answers are `{ ok: false, error, code }` on failure. Responses never include Kie task ids or raw upload paths beyond the public `/api/uploads/...` URL.

## 6. UI

New tab **Characters** in `quick-studio.tsx` (extend the tab union, add a `CharacterPanel` in `src/components/ai-video/characters.tsx`). Keep the existing CSS variables (`--bg-panel`, `--border`, `--accent`). Any browser-only value (for example the last-used character in localStorage) must be read after mount, per the hydration rule in CLAUDE.md.

1. **Characters list**: cards showing the sheet thumbnail, name and status, plus "New character".
2. **Create wizard**
   1. Upload one photo, with the note "Use the same hairstyle in every photo; a different hairstyle changes the result". Add an optional hair note.
   2. "Create character sheet": shows the credit price (as `image-video.tsx` does with `clipPrice`), then job progress, then the sheet with the 7 views. A "Redo" button charges again.
   3. "Save as Character ID".
3. **Character detail page** with three guided tools:
   - **Talking head**: pick a preset or describe a scene, then "Draft prompt with AI", then make the 9:16 image (Nano Banana 2). Then a "Say this line" box and gesture hints, then "Animate" (Kling 3.0, 6 s default).
   - **Side angle and first/last frame**: pick a made image, choose "Side angle", make the end frame, then "Make video from start to end frame" with the line and "turn head while speaking" guidance.
   - **Long video with this character** (Phase 5).
4. **Character picker** (a small select) added to the existing AI Image, AI Video clip and Image to video forms, so any scene can use a character. Results appear in the existing job list.
5. The Quick Studio "Voice" step shows a "Coming soon" note until Phase 4.

Copy goes through plain, non-jargon text that matches the rest of the page ("Add a picture", not "Upload reference").

## 7. Phases

| Phase | Scope | Done when |
|---|---|---|
| **0. Verify providers** (0.5 day) | Read the docs.kie.ai pages for Nano Banana 2 and Pro edit, Kling 3.0 image-to-video, start/end frame and speech. Record the exact ids and fields in the code header comments. | A short table of ids and fields is committed. No code guessed. |
| **1. Character Sheet** (2-3 days) | Store, upload route, edit-mode Kie input, `SHEET_PROMPT`, sheet job, credits action, Characters tab (create, list, delete). | A photo becomes a 7-view sheet, saved on the character, with a refund on failure. |
| **2. Scenes and animation** (2-3 days) | Character picker on jobs, scene prompt drafting, 9:16 scene image, Kling 3.0 image-to-video with a speech prompt. | Photo to talking-head clip works end to end. |
| **3. Angles and first/last frame** (1-2 days) | Angle presets, start/end frame video. | A side-angle image and a start-to-end clip are made from one character. |
| **4. Voice change** (optional, 2-3 days) | Lipsync or voice cloning via a Kie model if listed, otherwise ElevenLabs (new env key, new credits action, 2-minute sample upload with consent text). | A generated clip is re-voiced. |
| **5. Long-form with the character** (2-3 days) | Reuse `long-plan` and `long-run`, passing the character reference to each scene. | A multi-scene video shows the same person throughout. |

## 8. Testing and checks

- Vitest, new files:
  - `src/lib/ai-video/characters/__tests__/store.test.ts`: limits, duplicate names, per-workspace isolation.
  - `.../prompts.test.ts`: `speechPrompt` word cap, gender filling, sheet prompt text unchanged.
  - `src/lib/ai-video/quick/__tests__/run.test.ts` (extend): `characterId` from another workspace is refused, a failed sheet refunds, a sheet marks the character ready.
  - `src/lib/ai-images/__tests__/`: input shape for each new Kie model.
  - `src/components/ai-video/__tests__/ai-video-shell.test.tsx` (extend): the Characters tab renders in preview mode.
- `route-coverage.test.ts` must stay green (all new owner routes are wrapped).
- `npx tsc --noEmit -p .` and the relevant Vitest folders pass.
- Open `/ai-video` in the dev server and walk the wizard: upload, sheet, scene image, animate. Check light and dark themes and a non-default accent. Check there is no hydration warning.
- Next.js here has breaking changes (`AGENTS.md`): read the relevant guide in `node_modules/next/dist/docs/` before writing the route handlers and pages.
- Local dev shares the production InsForge (see the memory note on stale document caches), so test with a throwaway character and delete it afterwards.

## 9. Risks and open decisions

1. **True Soul ID is not available.** The result is consistent through reference images, not a trained identity. Likeness can drift in long videos. Say so in the UI help text.
2. **Model ids and fields must come from docs.kie.ai** (Phase 0). The current catalogue has no edit-mode or Kling image-to-video entries, so that part is new.
3. **HeyGen (decided):** long-form videos use the existing Long video pipeline with the character reference. No HeyGen integration, key or cost is added. If likeness drifts across scenes, revisit this.
4. **Voice cloning** raises consent and misuse concerns: require an on-screen confirmation that the voice owner agreed, and keep the sample private to the workspace. Phase 4 should not start before this is decided.
5. **Photos of real people**: add a consent line on upload ("I have the right to use this person's photo") and keep photos private to the workspace.
6. **Cost**: a sheet (about 4 credits), a scene image (2) and a clip (10) is about 16 credits per finished talking-head clip. Confirm the credit prices before launch.
7. **Clients**: AI Video stays reseller-only (`status: "soon"` in the white-label catalogue). Character ID does not change that.
8. **Storage**: sheets and photos are kept as uploads with no expiry. Decide whether deleting a character should also purge them (the plan says yes).

## 10. Files expected to change or be added

Changed: `src/lib/ai-images/kie-models.ts`, `src/lib/ai-images/kie.ts` (if the upload or create call needs new fields), `src/lib/ai-video/quick/run.ts`, `src/lib/ai-video/quick/jobs.ts`, `src/lib/credits/store.ts`, `src/components/ai-video/quick-studio.tsx`, `src/app/api/ai-video/quick/jobs/route.ts` (via `run.ts`), the long-video files for Phase 5.

Added: `src/lib/ai-video/characters/{store,prompts,reference}.ts`, `src/app/api/ai-video/characters/**/route.ts`, `src/components/ai-video/characters.tsx`, and the matching tests.
