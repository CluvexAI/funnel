# YouTube Thumbnail Generator (multi-variant) — Implementation Plan

Tool: **Thumbnail Generator** in the cluvexfunnel **Tool Library** (group: *Video & Design*).
Product idea: a video title or idea in → 4–8 different, click-worthy YouTube thumbnails (1280×720) out → tweak any of them → download, or set one as the thumbnail on the reseller's connected YouTube channel.

Today the card exists in `lib/tool-library/catalogue.ts` with `status: "soon"` and no `href`, and its icon is already in `components/apps/tool-visuals.tsx`. This plan turns it on.

---

## 1. Decisions locked in

| Area | Decision |
|---|---|
| Home | Tool Library card **Thumbnail Generator** → `/thumbnail-generator` (list) → `/thumbnail-generator/new` (wizard) → `/thumbnail-generator/[id]` (variant studio) |
| Output | YouTube spec: **1280×720, 16:9, JPG or PNG, under 2 MB** (YouTube's limit). A 1080×1920 Shorts cover is an optional extra export (§11). |
| Variants | Default **6 per run** (user can pick 4, 6 or 8). Each variant differs on purpose along named axes (§4), not by random noise. |
| Copy brain | **Claude** through `generateStructured` (`lib/content-studio/llm.ts`), same pattern as `lib/short-reels/agent.ts`, with a built-in rules fallback when no model is available. |
| Backgrounds | 1) user's own photo / screenshot, 2) a frame from their own uploaded video (ffmpeg, reuse `lib/short-reels/render.ts`), 3) **gpt-image-1** when `OPENAI_API_KEY` is set (reuse the call in `lib/client-portals/ai-content.ts`), 4) designed gradient/SVG art (offline, always works). |
| Text on image | **Never drawn by the image model.** All text is rendered by us (SVG → PNG via `renderPng` + `sharp`), so it is sharp, spelled right and editable. The AI image prompt always ends with "no text, no logos". |
| Storage of designs | A typed **`ThumbnailSpec`** is stored, not raw composited images. The same spec renders in the browser (live preview) and on the server (export). Same approach as Logo Maker (`lib/logos/render-svg.ts`). |
| Images | Background images and exports saved with `saveUploadBytes` (`lib/uploads/storage.ts`) and served from `/api/uploads/...`. |
| Store | `ambientDoc("thumbnails", "THUMBNAILS_STORE_PATH", "thumbnails-store.json")`, per reseller workspace, revision-checked saves (copy `lib/logos/store.ts`). |
| Credits | New price key **`thumbnail-ai`** (§9). Text-only reshuffles are free; AI copy and AI backgrounds cost credits through `metered(...)`. |
| YouTube publish | Optional, via the existing YouTube connection in `lib/social/youtube.ts` (already has `youtube.upload` + `youtube.force-ssl`) and the Data API `thumbnails.set` endpoint. |

### Flags (need a product decision)

1. **YouTube "Test & Compare" has no public API.** YouTube Studio's native A/B test (up to 3 thumbnails) can only be started by hand in Studio. v1: we let the user pick **3 variants → "Download A/B pack"** with a short how-to. A home-grown rotation test (§10, phase 3) is possible but needs the `yt-analytics.readonly` scope and is less accurate than YouTube's.
2. **Custom thumbnails need a verified channel.** `thumbnails.set` returns 403 for unverified channels. Show a clear message instead of a generic error.
3. **Pasted YouTube URLs:** only read **metadata and the current thumbnail** (oEmbed / Data API `videos.list`). Do **not** download the video to grab frames — that can break YouTube's ToS. Frames only come from a file the user uploads or a Short Video Reels project they already own.
4. **Faces / likeness:** only photos the user uploads. No generating real people, celebrities or competitors' logos. Add a line in the upload box: "Only use photos you have the right to use."
5. **Background removal (face cut-out)** is a big quality win for YouTube-style thumbnails but needs a model (e.g. a hosted remove-bg API or `@imgly/background-removal-node`). Proposed as phase 2; v1 uses a soft vignette/feathered mask instead.

---

## 2. Unlocking the card (phase 0)

| File | Change |
|---|---|
| `lib/tool-library/catalogue.ts` | `thumbnail-generator`: `status: "active"`, `href: "/thumbnail-generator"`. Tagline can stay, or: "Create several click-worthy YouTube thumbnails at once and pick the winner." |
| `lib/tool-library/__tests__/catalogue.test.ts` | Expect the card to be open (`isLibraryToolOpen` true). |
| `lib/admin/access.ts` | Add `{ key: "thumbnail-generator", label: "Thumbnail Generator" }`; page map `["/thumbnail-generator", "thumbnail-generator"]`; API map `["/api/thumbnails", "thumbnail-generator"]`. Decide whether it is in `OFF_BY_DEFAULT` (recommended **no** — it is cheap; AI images are credit-metered). |
| `lib/white-label/tools.ts` | Add `/thumbnail-generator` to `CLIENT_DENIED_PAGES` (like the other Tool Library tools) unless it should be sold to white-label clients; if so, add `"thumbnail-generator"` to the client app key list instead. |
| `lib/__tests__/route-coverage.test.ts` | Add `/thumbnail-generator` to the `separated` console page list. All new API routes must be `ownerRoute(...)` (the test enforces it). |
| `lib/credits/store.ts` | Add `"thumbnail-ai": 2` to `DEFAULT_PRICES` and a label "Thumbnail Generator (AI copy and AI backgrounds)". |
| `lib/workspace-quota.ts` | Optional total-count limit `thumbnail-generator` (number of saved projects), like `logo-maker`. |

---

## 3. User flow

### 3.1 Wizard (`/thumbnail-generator/new`) — 3 short steps

1. **Video** — Title (required, ≤100 chars), what the video is about (1–3 sentences, optional), audience/niche (optional), language. Optional "Import from YouTube" (URL of the user's own video → fills title, description and shows the current thumbnail as "Current" for comparison). Optional "Import from Short Video Reels" (pick a project → offers its frames and transcript-derived title).
2. **Look** — Style preset (§5), brand kit toggle (uses agency brand colours + logo from `/api/sync/agency-brand` and `/api/sync/agency-logo`), background source (Upload photo / Video frame / AI image / Designed art), optional face photo, number of variants (4 / 6 / 8).
3. **Generate** — shows the credit cost before the click (from `creditsFor(ws, "thumbnail-ai")`), then a progress view: "Writing hooks… Making backgrounds… Rendering variants…".

### 3.2 Variant studio (`/thumbnail-generator/[id]`)

- **Grid of variants** at real YouTube sizes, with a toggle to preview each one **in a mock YouTube feed** (desktop home grid 360×202, mobile 168×94 search result, with title, channel name and a fake duration badge in the bottom-right). This is the single most useful view: thumbnails are judged at small size.
- Each card: hook text, layout name, a **score badge** (§7), and actions: ★ Favourite, ✎ Edit, ⟳ Regenerate this one, ⧉ Duplicate, 🗑 Remove.
- **"More like this"** on a variant: 3 new variants that keep its layout and palette but change the hook/background.
- **Editor drawer** (right side): hook text (lines), font, text colour/stroke, highlight word, layout, palette, background (swap / reposition / zoom / blur / darken), face position, badges (number, arrow, circle, "NEW", emoji off by default), logo on/off. Live preview updates in the browser with no server call.
- **Export**: download one (JPG < 2 MB or PNG), download selected as `.zip`, "A/B pack" (3 selected + how-to), "Set on YouTube" (§10).

---

## 4. The variant engine

A run makes N variants by crossing a small set of **axes**, then letting the copy agent fill each slot. This guarantees real diversity instead of 6 near-copies.

| Axis | Values (v1) |
|---|---|
| **Hook angle** | curiosity gap, bold claim/result, number/list, before→after, question, warning/mistake, "how to" |
| **Layout** | `face-left-text-right`, `text-left-face-right`, `big-text-center`, `split-before-after`, `number-badge`, `object-hero` (product/screen with arrow), `minimal-word` (1–2 huge words) |
| **Palette** | brand kit, high-contrast (yellow/black), warm (red/orange), cool (blue/cyan), dark premium, light clean |
| **Background** | the chosen source; AI backgrounds get a different scene prompt per variant |
| **Emphasis** | one highlighted word (colour box / underline / outline) or none |

**Slot planner** (`lib/thumbnails/variants.ts`, pure function, fully tested):
- Input: `{ count, preset, hasFace, backgroundSource, brandKit }`.
- Output: `count` slots, each `{ angle, layout, palette, emphasis }`, chosen so that no two slots share both angle and layout, at least 3 different layouts appear when `count ≥ 4`, and layouts needing a face are skipped when there is no face photo.
- Deterministic for a given seed, so tests and "regenerate" are predictable.

**Copy agent** (`lib/thumbnails/agent.ts`), one model call per run:
- Prompt gets title, description, niche, language and the slot list; returns JSON `{ variants: [{ slot, hook: string[] (1–3 lines), highlight?: string, scenePrompt?: string, reason: string }] }`.
- Rules in the prompt: max **5 words** on the image (hook ≠ title — it should add to the title, not repeat it), no emojis, no ALL-CAPS paragraphs, no invented numbers/results that are not in the title or description, no clickbait claims that the video can't back up (YouTube policy).
- Output is cleaned and validated (word count, characters, no URLs). Anything invalid falls back to the built-in rules.
- **Built-in fallback** (no key / model down / bad JSON): templates per angle built from the title's keywords (e.g. number found in title → number angle; "how to X" → "X in minutes"; "mistakes" → "STOP doing this"). Every result says whether it came from the model or the rules, like Short Video Reels does.

---

## 5. Style presets

Each preset is a bundle of defaults (fonts, stroke, shadow, palettes, preferred layouts):

| Preset | Look |
|---|---|
| **Creator Bold** | Huge heavy sans, thick black stroke, yellow highlight, face large |
| **Clean Tutorial** | Light background, screen/product hero, arrow + circle callout |
| **Business / Finance** | Dark premium, gold or green accent, number badge |
| **Podcast / Interview** | Two-face split, name labels, minimal text |
| **Gaming / Energy** | Saturated colours, glow, angled text |
| **Minimal** | 1–2 words, lots of space, single colour |

Fonts: reuse the bundled SIL OFL families and metrics from `lib/logos/fonts.ts` / `font-metrics.ts` so text can be measured and auto-fitted before drawing; add 2–3 heavy display families (e.g. Anton, Bebas Neue, Montserrat Black — all OFL) to that set.

---

## 6. Data model (`lib/thumbnails/types.ts`)

```ts
export type BackgroundSource = "upload" | "frame" | "ai" | "designed";

export interface ThumbnailBrief {
  title: string; description: string; niche: string; language: string;
  preset: PresetKey; brandKit: boolean;
  background: BackgroundSource;
  faceImage?: string;          // /api/uploads/... (user upload only)
  sourceImages: string[];      // uploads or extracted frames
  youtube?: { videoId: string; currentThumb: string }; // own video, metadata only
}

export interface ThumbnailSpec {        // everything needed to draw one variant
  layout: LayoutKey; palette: PaletteKey | CustomPalette;
  hook: string[]; highlight?: string; font: FontKey;
  text: { color: string; stroke: string; strokeWidth: number; shadow: boolean; align: "left" | "center" | "right" };
  background: { src: string; x: number; y: number; zoom: number; blur: number; darken: number } | { designed: DesignedArtKey; seed: number };
  face?: { src: string; side: "left" | "right"; scale: number; offsetY: number };
  badges: Badge[];             // number, arrow, circle, label
  logo: boolean;
}

export interface ThumbnailVariant {
  id: string; spec: ThumbnailSpec;
  angle: HookAngle; origin: "model" | "rules";
  score: VariantScore; favourite: boolean;
  exportUrl?: string;          // last rendered JPG
  createdAt: number;
}

export interface ThumbnailProject {
  id: string; name: string; brief: ThumbnailBrief;
  variants: ThumbnailVariant[]; // max 24 kept; older non-favourites pruned
  status: "draft" | "generating" | "ready" | "failed"; error?: string;
  published?: { videoId: string; variantId: string; at: number };
  rev: number; createdAt: number; updatedAt: number;
}
```

Validation lives in `lib/thumbnails/validate.ts`: every spec coming from the browser is rebuilt from known keys and clamped numbers (no raw SVG/HTML ever stored), image `src` must be an `/api/uploads/...` path owned by this workspace, colours must be hex.

---

## 7. Quality checks (score per variant)

`lib/thumbnails/score.ts`, pure, runs on the spec + measured layout (no model needed):

| Check | Rule | Effect |
|---|---|---|
| Word count | ≤ 5 words on image | warn at 6–7, fail at 8+ |
| Mobile legibility | text cap height ≥ ~9 % of image height (still readable at 168×94) | warn / fail |
| Contrast | WCAG contrast of text vs. sampled background ≥ 4.5 (with stroke counted) | warn |
| Safe zone | nothing important in the bottom-right 18 %×14 % (YouTube duration badge) | warn |
| Repeat of title | hook is not just the title's first words | warn |
| Clutter | ≤ 3 elements besides background (text block, face, 1 badge) | warn |
| File size | export < 2 MB (auto-lower JPEG quality until it fits) | auto-fix |

Shown as a 0–100 badge plus tips ("Text too small on mobile — try 2 lines"). Optional phase 2: a Claude vision pass that rates the rendered 168×94 preview for "clarity at a glance".

---

## 8. Rendering

- `lib/thumbnails/render-svg.ts` — **shared** (browser + server): `specToSvg(spec, { width: 1280, height: 720 })`. Text sized with font metrics, auto-fit to the layout's text box, max 3 lines. Same idea as `lib/logos/render-svg.ts`.
- **Browser**: inline `<svg>` for the live preview and the feed mock; no server round-trip while editing.
- **Server export** `lib/thumbnails/render.ts`: load background with `sharp` (resize/cover, blur, darken), optional face layer, composite the SVG overlay rendered with `renderPng` from `lib/content-studio/render.ts`, encode JPEG (start quality 90, step down until < 2 MB) or PNG. Save with `saveUploadBytes`.
- **Video frames**: reuse ffmpeg frame grab from `lib/short-reels/render.ts`; offer 8 candidate frames spread across the video, skipping dark/blurry ones (simple sharpness + brightness check with `sharp.stats()`).
- **AI backgrounds**: extract the gpt-image-1 call from `lib/client-portals/ai-content.ts` into a small shared helper (`lib/ai-images/openai.ts`) rather than copying it; size `1536x1024`, then crop to 16:9. Returns null on any failure → fall back to designed art, and the variant says so.
- Respect the Turbopack note in memory: no computed `fs` paths that make Turbopack trace the whole project (use `turbopackIgnore` where font/asset paths are built at runtime).

---

## 9. API routes (`app/api/thumbnails/...`) — all `ownerRoute(..., ["admin", "reseller"])`

| Route | Method | Does | Credits |
|---|---|---|---|
| `/api/thumbnails` | GET | list projects, count, limit, canCreate | — |
| `/api/thumbnails` | POST | create project from brief (`checkTotalCount`) | — |
| `/api/thumbnails/[id]` | GET / PATCH / DELETE | read, rename / edit brief or a variant spec (needs `baseRev`), delete | — |
| `/api/thumbnails/[id]/generate` | POST `{count}` | run slot planner + copy agent + backgrounds, add variants | `thumbnail-ai` × (1 for copy + 1 per AI background) |
| `/api/thumbnails/[id]/variants/[vid]/regenerate` | POST `{keep: ["layout","palette"]}` | new hook/background for one variant ("more like this" uses `count`) | 1 (+1 if AI background) |
| `/api/thumbnails/[id]/variants/[vid]/export` | POST `{format}` | server render → `/api/uploads/...` URL | — |
| `/api/thumbnails/[id]/export.zip` | POST `{variantIds}` | zip of selected exports (reuse `lib/logos/zip.ts`) | — |
| `/api/thumbnails/frames` | POST `{upload}` | candidate frames from an uploaded video | — |
| `/api/thumbnails/youtube/preview` | POST `{url}` | metadata + current thumbnail of the user's own video | — |
| `/api/thumbnails/[id]/publish` | POST `{variantId, videoId}` | `thumbnails.set` on the connected channel | — |

Charging follows `app/api/short-reels/reels/[id]/thumbnail/regenerate/route.ts`: wrap the work in `metered(currentWorkspace(), "thumbnail-ai", run, { units })`, refund happens automatically on failure, 402/429 mapped through `failure(...)`. Show the exact cost in the UI before the click.

Uploads go through the existing `/api/upload` limits (images ≤ 10 MB, jpg/png/webp). Any server-side fetch of a remote image goes through `lib/net/safe-fetch.ts`.

---

## 10. YouTube integration

**Set thumbnail (phase 1):**
- If the workspace has a connected YouTube account (`lib/social/youtube.ts`), list the user's recent videos (`search.list` / `playlistItems` on uploads, `youtube.readonly`) for picking.
- `POST https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=...` with the exported JPG (< 2 MB). Quota cost 50 units per call.
- Map errors: 403 `forbidden` → "Your channel must be verified to use custom thumbnails"; 401 → reconnect prompt (same `needs_attention` handling as `lib/social/publish.ts`).
- Save `published` on the project; show "Live on YouTube" on that variant.

**A/B (phase 1):** "A/B pack" download of 3 variants + steps for YouTube Studio → *Test & compare*.

**Rotation test (phase 3, optional):** user picks 2–3 variants and a period; a cron job (`lib/cron/tick.ts`) swaps the thumbnail every N days and reads `impressions` / `impressionClickThroughRate` from the YouTube Analytics API (needs the extra `yt-analytics.readonly` scope → re-consent). Report the winner with a clear "this is an estimate; traffic changes day to day" note.

**Short Video Reels hand-off:** a "Make thumbnails" button on a reel (`components/short-reels/reels-panel.tsx`) opens the wizard pre-filled with the reel's title and frames.

---

## 11. Files to add

```
app/(console)/thumbnail-generator/page.tsx            list ("My thumbnails")
app/(console)/thumbnail-generator/new/page.tsx        wizard
app/(console)/thumbnail-generator/[id]/page.tsx       variant studio
app/api/thumbnails/...                                routes in §9
components/thumbnails/thumbnails-home.tsx
components/thumbnails/wizard.tsx
components/thumbnails/studio.tsx                      grid, feed mock, selection
components/thumbnails/variant-card.tsx
components/thumbnails/editor-drawer.tsx
components/thumbnails/feed-preview.tsx                YouTube desktop/mobile mock
components/thumbnails/api.ts                          typed fetch helpers
lib/thumbnails/types.ts
lib/thumbnails/store.ts                               ambientDoc + rev checks
lib/thumbnails/validate.ts
lib/thumbnails/presets.ts  layouts.ts  palettes.ts
lib/thumbnails/variants.ts                            slot planner
lib/thumbnails/agent.ts                               Claude copy + rules fallback
lib/thumbnails/render-svg.ts                          shared SVG
lib/thumbnails/render.ts                              server export (sharp)
lib/thumbnails/score.ts
lib/thumbnails/youtube.ts                             preview, list videos, thumbnails.set
lib/ai-images/openai.ts                               shared gpt-image-1 helper (extracted)
lib/thumbnails/__tests__/*.test.ts
```

Optional extra export: **Shorts cover 1080×1920** using the same spec with a vertical layout map (text moved to the top third).

UI rules: use the existing CSS variables (`--accent`, `--bg-panel`, …) so themes and accents work; anything from localStorage (last preset, feed-preview toggle) gated behind a mounted flag to avoid hydration errors.

---

## 12. Tests (Vitest)

| File | Covers |
|---|---|
| `variants.test.ts` | slot diversity rules, no face layouts without a face, deterministic per seed, count 4/6/8 |
| `agent.test.ts` | JSON parsing/cleaning, word-limit enforcement, no invented numbers, fallback when model fails |
| `validate.test.ts` | rejects unknown keys, foreign upload paths, bad colours, oversized text; clamps numbers |
| `render-svg.test.ts` | text auto-fit stays inside the box, escaping of `& < >`, max 3 lines, safe-zone respected |
| `render.test.ts` | output is 1280×720 and < 2 MB (with a stub background) |
| `score.test.ts` | each check fires at its threshold |
| `store.test.ts` | per-workspace isolation, rev conflict, variant pruning keeps favourites |
| `youtube.test.ts` | `thumbnails.set` error mapping (401, 403 unverified, quota) with a mocked fetch |
| `catalogue.test.ts`, `route-coverage.test.ts`, `control.test.ts` | card open, routes wrapped, access keys present |

Plus one Playwright parity screenshot of the studio grid (`npm run e2e:parity`).

---

## 13. Phases & acceptance criteria

**Phase 0 — Unlock (½ day).** Card opens an empty "My thumbnails" page; access, white-label and route-coverage entries in place; tests green.

**Phase 1 — MVP (5–7 days).**
- Wizard → 6 variants in < 40 s with AI backgrounds, < 5 s with upload/designed backgrounds.
- At least 3 different layouts and 3 different hook angles per run of 6.
- Live editor; download JPG/PNG/zip; every export 1280×720 and < 2 MB.
- Feed preview (desktop + mobile); score badge with tips.
- Credits charged as shown, refunded on failure; works with no OpenAI key (designed art) and no Claude key (rules).
- "Set on YouTube" for verified channels; clear message otherwise.

**Phase 2 — Quality (3–5 days).** Face cut-out (background removal), video-frame picker with sharpness filter, "More like this", Claude vision rating of the mobile preview, Short Video Reels hand-off, Shorts cover export.

**Phase 3 — Testing (3–4 days, optional).** Rotation A/B test with YouTube Analytics, winner report, scheduled swaps via cron.

---

## 14. Risks

| Risk | Mitigation |
|---|---|
| AI images with garbled text or logos | prompt forbids text; we draw all text ourselves |
| Misleading / policy-breaking thumbnails | agent rules + "no invented results" check; user confirms before publishing |
| Rights to faces/photos | user uploads only; notice in the upload box; no AI people of real persons |
| Cost blow-up from AI images | per-image credits, cap of 8 variants per run, cost shown before generating |
| YouTube quota (50 units per `thumbnails.set`) | publish only on explicit click; no automatic re-uploads outside phase 3 |
| Font rendering differs browser vs. server | bundled OFL fonts and shared metrics; parity screenshot test |
| Turbopack reload loop from runtime asset paths | `turbopackIgnore` on computed font/asset paths; clear `.next` if it starts |

---

## 15. Before finishing each phase

1. `npx tsc --noEmit -p .` passes.
2. `npx vitest run lib/thumbnails lib/tool-library lib/__tests__/route-coverage.test.ts` passes.
3. Open `/tool-library` → Thumbnail Generator in the dev server (`npm run dev`) and check the wizard, studio, editor and exports by hand.
