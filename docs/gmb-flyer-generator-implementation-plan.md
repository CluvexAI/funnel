# GMB Flyer Generator + Offer Generator — Implementation Plan (v2)

Status: proposal, nothing built yet. Written against the current `main` of Cluvex Funnel (Next.js 16, InsForge, per-workspace stores).

**Decisions made (v2):**
- **Storage is InsForge Storage**, through `saveUploadBytes` in `src/lib/uploads/storage.ts`. No Cloudflare R2.
- **The tool is built inside Content Studio** (Client Portals → portal → Content Studio) as a new section, **Flyer Studio**. It works end to end there: create, edit, score, export, attach to a post, publish through the existing Google Business queue. The Thumbnail Generator only gets a launcher card that opens it.

## 0. Summary

Flyer Studio is a new Content Studio section next to Calendar, Drafts, Video Studio and Brand Profile. It reuses the thumbnail engine's ideas (typed spec → SVG → sharp, deterministic text, quality report) but has its own workflow, template library and 100-point quality profile. Every flyer belongs to one portal, uses that portal's brand profile and 360° business data, and can be attached to a Google Business post draft in one click.

The Offer Generator is part of Flyer Studio: it proposes grounded offers for the portal's business and feeds the campaign step.

## 1. What already exists (reuse, don't rebuild)

| Need | Existing code | Plan |
|---|---|---|
| Content Studio shell and sections | `src/components/content-studio/content-studio.tsx` (`SECTIONS` list) | Add section **Flyer Studio** |
| Portal-scoped store | `src/lib/content-studio/store.ts` (`mutateCsDb`, `uid`, `listMedia`) | Add `flyers`, `flyerOffers` collections to the Content Studio doc |
| Role checks | `content-studio/rbac.ts` (`owner`, `manager`, `viewer`; `studio.view`, `media.upload`, …) and `guardCs(...)` | Add permissions `flyer.view` and `flyer.edit`; same guard on every route |
| Audit log | `content-studio/audit.ts` (`pushAudit`) | Log create, regenerate, export, attach, delete |
| Brand profile | `BrandProfile` in `content-studio/types.ts`, `brand-profile` API | Pre-fill business step: name, colours, logo, tone, CTA |
| 360° business facts | `client-portals/business-profile.ts` | Limits what products and services an offer or flyer may mention |
| Existing portal offers | `client-portals/offers.ts` | Offer Generator can start from an active offer |
| Auto flyer (1200×900) | `content-studio/creative.ts` (`flyerSvg`, `FLYER_SIZES`), `creative-gen.ts` | Stays as the one-click flyer for drafts. Flyer Studio is the designed, editable version |
| PNG render | `content-studio/render.ts` (`renderPng`, sharp) | Reuse; add JPG and WebP |
| Media library and platform checks | `MediaAsset`, `media.ts` (`readImageDims`, `validateMediaSpec`, `PLATFORM_SPECS`) and `/media` route | Every export becomes a `MediaAsset` (`source: "generated"`) so it appears in the library and is validated for Google Business |
| Post variants and queue | `PostVariant`, `/variants/[variantId]`, publishers (`gbp`) | "Attach to post" sets the flyer as the Google Business variant's image; publishing is unchanged |
| File storage | `uploads/storage.ts` (private InsForge bucket, served as `/api/uploads/<name>`) | Logos, backgrounds and exports all go through `saveUploadBytes` |
| AI background and credits | `thumbnails/generate.ts` (`aiBackground`, `aiImagesAvailable`), `creditsFor(ws, "thumbnail-ai")` | Same image service; new credit key `flyer-ai` |
| Text fitting, outlines, safe-area maths, pixel measuring | `thumbnails/render-svg.ts`, `outline.ts`, `measure.ts` | Import and reuse for layout and quality |

## 2. Remaining decisions (recommended default in bold)

- **D3. Data store.** Spec asks for ten Postgres tables with RLS. Content Studio already keeps portal data in its own document store. **Add flyer collections to that store, keyed by `portalId`; isolation comes from `guardCs` and the workspace wrapper.** Revisit real tables only if volume requires it.
- **D4. API path.** **`/api/content-studio/[portalId]/flyers/...`**, matching the other Content Studio routes (not `/api/v1/gmb-flyer`).
- **D5. OCR.** Text comes from the brief, so check the layer strings against it deterministically. **OCR on the exported image is an optional later check.**
- **D6. Background work.** **Use the status-polling pattern from `creative-gen.ts`** (job state on the flyer, UI polls), with an idempotency key per variation.
- **D7. Thumbnail Generator entry.** **A "GMB Flyer Generator" card on the Thumbnail Generator home that asks which portal, then opens that portal's Content Studio → Flyer Studio.** No second copy of the tool.

## 3. Product scope

### 3.1 Campaign types
Special offer/discount, product promotion, service promotion, event/announcement, seasonal, new launch.

### 3.2 Creative modes
- **Mode A, promotional flyer**: the generator. Promotional art is labelled as such.
- **Mode B, authentic photography**: not generated. The user can drop in a real photo from the media library as the image layer. AI art is tagged "illustration" and cannot fill the "real photo" slot, and the editor warns against presenting it as real premises, staff or products.

### 3.3 Wizard (inside Flyer Studio)
1. Campaign type.
2. Business: defaults from the portal (name, category, logo, description, website, phone, address, brand colours); every field editable and savable as the portal's flyer profile.
3. Campaign: title, main offer, price or discount, description, audience, start/end dates, CTA, terms.
4. Design: style, colour scheme, typography, layout, mood, number of variations (3 to 5).

### 3.4 Offer Generator
Produces 3 offer ideas from the business profile and a goal: headline, subheadline, offer line, discount/price, CTA, terms, validity window.
- Rules first (works without an AI key); model improves wording when one is configured.
- Guardrails: discounts, prices and numbers only from user input, never invented; no "free", "guaranteed", "best" or "#1" unless typed; services must exist in the 360° profile.
- Result fills Step 3 and can be saved as a reusable offer.

### 3.5 Export presets
| Preset | Size |
|---|---|
| Square | 1200×1200 |
| Landscape (Google Business default) | 1200×900 |
| Portrait | 1080×1350 |
| High-res master | 1600×1200 |

Formats PNG, JPG, WebP; ZIP of all variations. The validator applies Google's published photo limits (JPG/PNG, 10 KB to 5 MB, minimum 250×250, 720×720 recommended) from one config constant with a "last verified" date. WebP is offered for download but flagged as not accepted for Google Business upload; attach-to-post always uses JPG or PNG. These are guidance, not a guarantee.

## 4. Technical design

### 4.1 Files

```
src/lib/content-studio/flyer/
  types.ts           FlyerProject, FlyerCampaign, FlyerProfile, FlyerSpec, Layer, FlyerQuality
  store.ts           helpers over mutateCsDb (flyers, saved offers); revision checks
  validate.ts        brief sanitising, claim guard, date checks
  offers.ts          Offer Generator
  copy.ts            headline / subheadline / CTA (rules + model)
  strategy.ts        template, palette, image direction
  templates.ts       8 templates (promotional, premium, product, service, seasonal, event, before/after, trust)
  background.ts      prompt builder; no text in prompts; falls back to designed art
  compose.ts         brief + template -> layers (deterministic)
  render-svg.ts      layers -> SVG (safe area, logo fit, outlined text)
  export.ts          presets, PNG/JPG/WebP, size-fit compression loop, Google validator, ZIP
  quality.ts         100-point score + mandatory rejections
  generate.ts        pipeline and job state
  __tests__/
src/app/api/content-studio/[portalId]/flyers/
  route.ts                                  list, create
  offers/route.ts                           Offer Generator
  templates/route.ts
  [flyerId]/route.ts                        get, update, delete
  [flyerId]/generate/route.ts               start, status, retry
  [flyerId]/variants/[vid]/route.ts         save layers
  [flyerId]/variants/[vid]/{background,quality,export,duplicate,attach}/route.ts
  [flyerId]/zip/route.ts
src/components/content-studio/flyer/
  flyer-studio.tsx   list and counters
  wizard.tsx  template-gallery.tsx  editor.tsx  layer-panel.tsx
  quality-report.tsx  export-dialog.tsx  mobile-preview.tsx
```

Plus the touch points: add `"Flyer Studio"` to `SECTIONS` and render it in `content-studio.tsx`; add the permissions to `rbac.ts`; add the Thumbnail Generator launcher card; register the credit key and price in `credits/store.ts` and a quota key in `workspace-quota`. Routes follow the Content Studio pattern (`connection()`, `routeParams`, `guardCs`, `pushAudit`). They are not `ownerRoute`, so confirm `route-coverage.test.ts` still passes and extend it to cover the new folder.

### 4.2 Data model (layered)

```ts
FlyerProject { id, portalId, name, campaign, status, rev, variants[], createdAt, updatedAt }
FlyerVariant { id, spec: FlyerSpec, quality?, favourite, exports[], jobKey, attachedTo? }
FlyerSpec    { aspect, templateId, palette, fonts, layers: Layer[], safeArea }
Layer        = Text | Image | Logo | Shape | Badge | Background
               each: { id, kind, x, y, w, h, rotate, z, locked, ...kind fields }
```

Text layers carry a `role` (`headline`, `offer`, `price`, `cta`, `business`, `terms`) so the quality engine can compare them with the brief. Locked layers are never moved or rewritten by auto-improvement.

### 4.3 Generation pipeline
1. Validate the brief; run the claim guard.
2. Copy: headline up to 6 words, subheadline, CTA.
3. Strategy: 3 to 5 distinct templates and palettes.
4. Background: AI image or designed art, text-free.
5. Compose layers; fit text with the bundled font metrics.
6. Score each variant on its own.
7. Improve or regenerate per section 4.4. Credits are charged on success only, once per idempotency key, so a retry never double-charges.

### 4.4 Quality profile (100 points)

| Category | Pts | Measured by |
|---|---|---|
| Visual design and composition | 20 | alignment, hierarchy, whitespace, safe area, contrast |
| Marketing effectiveness | 20 | model review with rules fallback |
| Text and typography | 15 | size at phone preview, line count, word count |
| Business branding | 15 | logo present and undistorted, name correct, brand colours |
| Offer and CTA clarity | 10 | offer and CTA present and prominent |
| Image quality | 10 | resolution, blur, compression artefacts |
| Technical compliance | 10 | dimensions, format, file size, margins |

**Mandatory rejections override the score:** wrong or missing business name, logo missing or distorted, offer/price/discount text different from the brief, misspelled promotional text, missing required field, clipped or unreadable text, invalid size or format. The price check is an exact comparison of the rendered layer strings with the brief, so a 95/100 flyer with a wrong price is rejected.

Actions: 90 to 100 approve; 80 to 89 approve with suggestions; 70 to 79 auto-improve once; under 70 regenerate (max 2 tries, then show the best result with its issues).

### 4.5 Editor
Drag text, logo and badges; font, colour and size; replace logo or background; crop; shapes and badges; edit CTA; undo/redo; duplicate; lock layers; "new background only" (keeps every text layer); preview each aspect and a phone-size preview. Saves use revision checks so a stale tab cannot overwrite newer work.

### 4.6 Working properly inside Content Studio
- **Same portal context.** The section receives `portalId` and `businessName` from `owner-workspace.tsx` like the other sections; nothing is global.
- **Roles.** `viewer` sees flyers; `manager` and `owner` create and edit; the kill switch and approvals rules are untouched.
- **Media library.** Each export is saved as a `MediaAsset` with Google Business validation results, visible in the existing media list.
- **Attach to post.** From a flyer variant: choose a draft or create one, attach the JPG/PNG as the Google Business variant image. The existing approval, calendar, queue and publish flow runs unchanged.
- **Ideas and drafts.** A draft can open "Design a flyer for this" with its topic pre-filled; the auto flyer from `creative-gen.ts` remains the default.
- **Analytics and audit.** Flyer actions appear in the audit log; attached posts keep their normal analytics.
- **Hydration.** Browser-only state (wizard draft) is read after a mounted flag.

### 4.7 Google Business publishing
Downloading needs no Google connection. Publishing goes through the existing Content Studio Google Business connection and queue, with its explicit approval step. No new OAuth code. Any later direct-post features (location picker, status tracking) extend that connection.

## 5. Phases

| Phase | Work | Result | Est. |
|---|---|---|---|
| 0 | Sign off D3 to D7; register section, permissions, credit key, quota | Skeleton visible in Content Studio | 1 d |
| 1 | Types, store, flyer list API, wizard, portal pre-fill | Create and save campaigns | 4 d |
| 2 | Copy engine, **Offer Generator**, strategy, 8 templates, gallery | Real copy and layout choices | 5 d |
| 3 | Background generation, compose, SVG render, 3 to 5 variations, exports to InsForge Storage and media library | Downloadable flyers | 5 d |
| 4 | 100-point quality, mandatory rejections, auto-improve and regenerate | Scored flyers | 4 d |
| 5 | Layer editor, history and duplicate, ZIP, attach to Google Business post, Thumbnail Generator launcher | Full workflow | 6 d |
| 6 | Direct Google Business extras (location picker, publish status) | Optional, separate | 4 d |

Phases 0 to 5 are about 4 weeks.

## 6. Testing

- `offers.test.ts`: claim guard blocks invented discounts; works without an AI key.
- `compose.test.ts`, `render-svg.test.ts`: every template and aspect stays inside safe areas; long names and prices do not overflow.
- `quality.test.ts`: weights sum to 100; wrong price, wrong name, missing logo each reject regardless of score; grade bands.
- `export.test.ts`: preset sizes, format conversion, fits 5 MB, rejects under 250×250, WebP not attachable to Google Business.
- `store.test.ts`: revision conflicts, one portal cannot read another portal's flyers, retry does not double-charge.
- Route tests: `viewer` cannot create or edit; every new route calls `guardCs`; `route-coverage.test.ts` passes.
- Integration: export creates a `MediaAsset`; attach sets the Google Business variant image; file lands in the InsForge bucket and loads via `/api/uploads/<name>`.
- Dev-server check of wizard, editor, phone preview and attach flow (per CLAUDE.md).
- Before finishing each phase: `npx tsc --noEmit -p .`, relevant `npx vitest run`, `npm run lint`.
- Client Portals rule: the flyer business step reads the 360° profile. If the launch pipeline (`magic.ts`, `catalogue.ts`) is touched, add the test in `business-profile.test.ts`.

## 7. Acceptance criteria

- Flyer Studio appears as a Content Studio section for each portal, and the Thumbnail Generator links to it.
- Wizard supports all campaign types; 3 to 5 variations; each scored independently.
- Text is rendered by our renderer, never by the image model; logo and business info stay consistent.
- Wrong offer data triggers rejection regardless of score.
- Layers are editable; the background can be regenerated alone.
- Exports pass validation, are stored in InsForge Storage, and appear in the media library.
- A flyer can be attached to a Google Business draft and published through the existing approval flow.
- Portal and role isolation tested; failed jobs retry without double charge.

## 8. Risks

- **Google image rules change.** One config constant with a verified date; shown as guidance.
- **Misleading AI imagery.** Mode B, "illustration" label, no AI art in the real-photo slot.
- **Text fitting on the server.** Reuse the thumbnail font metrics and outliner.
- **Credit abuse on retries.** Idempotency key; charge on success only.
- **Content Studio coupling.** The flyer code lives in its own `flyer/` folder with narrow touch points, so the section can be disabled without side effects.
- **Scope.** Bulk agency generation, scheduling and performance comparison come after release.

## 9. Open questions

1. Credit price for `flyer-ai`, and which image provider to use.
2. Should the Offer Generator also appear as its own saved-offers list, or only as a wizard step?
3. Is OCR on exports needed at launch, or is the deterministic text check enough?
