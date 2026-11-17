# Adoll — Tool Library ▸ Logo Maker: details → icons → colours → slogan → editable branded logo
### Implementation Plan (plan only — no code) · v1.0

**Scope:** Turn the locked **Logo Maker** card in **Tool Library ▸ Tools** into a working tool. Before any logo is made, the reseller confirms **Brand / Business name, Industry and Keywords**. They then pick **multiple Icons**, **multiple Colours** and a **Slogan**. The tool produces a set of **branded logo variations**; the reseller opens one in an **editor**, changes anything, and exports or saves it.

**Builds on (verified in the repo):**
- Tool Library catalogue `lib/tool-library/catalogue.ts` (entry `logo-maker`, currently `status: "soon"`, tint `#60A5FA`) and the shared `ToolCard`.
- **Website Builder** is the pattern to copy end to end: `app/(console)/website-builder/page.tsx`, `components/websites/*`, `lib/websites/store.ts` (`ambientDoc`, revision-checked saves, `claimSlug`), `app/api/websites/*` (`ownerRoute`, `checkTotalCount`, `quotaMessage`, `generate` route with `metered`).
- LLM layer `lib/content-studio/llm.ts` (`generateStructured`, builtin fallback), credits `lib/credits/{meter,store}.ts` (`DEFAULT_PRICES`, `metered`), quotas `lib/workspace-quota.ts`.
- Access: `lib/admin/access.ts` (tool switches + page/API route maps), `proxy.ts` (console prefixes, reseller allow-list), `lib/white-label/tools.ts` (`CLIENT_DENIED_PAGES`).
- Brand colour/name: `lib/sync/brand.ts` (`readBrand`, `brandColour`), `lib/dashboard-colour.ts` (`safeHex`).
- Image helpers: `sharp` (already a dependency); `lib/client-portals/app-icon.ts` (monogram + icon rendering, for reference only).

**Project rules honoured:** server stores use `ambientDoc`; owner routes use `ownerRoute` (enforced by `lib/__tests__/route-coverage.test.ts`); browser-only data must not change the first client render; colours of the tool's own UI via CSS variables; no keys in code; read the Next.js guide in `node_modules/next/dist/docs/` before writing route/page code (AGENTS.md).

---

## 1. The experience in one picture

```
Tool Library ▸ Tools ▸ Logo Maker  →  /logo-maker                 (My Logos list + "Create logo")
                                        └─ /logo-maker/new         (wizard, 5 steps)
                                              1 Brand details  (name*, industry*, keywords*)
                                              2 Icons          (pick 1–6)
                                              3 Colours        (pick 1–4 palettes)
                                              4 Slogan         (pick up to 3, or none)
                                              5 Your logos     (generated variations → choose)
                                        └─ /logo-maker/[id]        (editor: edit, save, export)
```

**Gate:** nothing is generated until step 1 is valid. "Generate" is disabled until at least 1 icon, 1 colour palette are chosen (slogan optional).

---

## 2. Decisions (confirm any you want changed)

| # | Decision | Default |
|---|---|---|
| D1 | **A logo is data, not an image.** It is stored as a `LogoSpec` (layers: icon, name, slogan, shape, background, each with colour/font/size/position). The SVG is *rendered from the spec*. That is what makes it editable. | Spec → SVG |
| D2 | **Generation is deterministic.** Variations = combinations of the chosen icons × palettes × slogan × layout × font pairing, scored and de-duplicated by our own code. No image-generation model and no model-written SVG ever reaches a page. | Deterministic engine |
| D3 | **AI is optional help only**, returns JSON data (never markup): (a) ranks icons for the industry/keywords, (b) writes slogan suggestions, (c) suggests palettes. Falls back to built-in rules when no provider is configured, so the wizard never dead-ends (same rule as Website Builder). | AI = suggestions |
| D4 | **Icon library is our own, vendored.** ~300 single-colour line/solid icons on a 24×24 grid, grouped by industry and tagged with keywords. Source: vendor an MIT-licensed set (e.g. Lucide/Tabler) with its licence file, plus hand-drawn extras for gaps. No runtime CDN, no external images. | Vendored SVG paths |
| D5 | **Fonts are an allow-list of 12–16 Google fonts**, bundled as files. Exports convert text to **outlines** (paths) so SVG/PNG look identical everywhere. | Allow-list + outlines |
| D6 | **Multiple icons / colours are inputs to a variation grid**, not a combined mark. The reseller picks one variation to edit. (A "combine two icons" option is an editor feature, §6.) | Grid of variations |
| D7 | **Slogan is optional.** Reseller can type their own, pick suggestions (up to 3 → more variations), or skip. | Optional |
| D8 | **Free to generate, credits only for AI suggestions** (`logo-ai`, small price). A **total logos limit** per plan uses `checkTotalCount`. | See §10 (numbers to confirm) |
| D9 | Reseller/admin only in this phase. `/logo-maker` goes into `CLIENT_DENIED_PAGES`. White-label clients later = separate plan. | Reseller/admin |
| D10 | **Trademark honesty:** the result screen says logos are generated from stock icons and shapes and may resemble others; the reseller is responsible for checking trademarks. No names/marks of known brands are offered as presets. | Notice shown |

---

## 3. Step-by-step wizard

### 3.1 Step 1 — Brand details (the gate)
| Field | Rule | Notes |
|---|---|---|
| **Brand / Business name** \* | 2–40 chars, trimmed, letters/digits/space/`& . - '` only | Prefilled from `readBrand().name` if the reseller wants (button "Use my agency name"); editable. Shown live in a preview text. |
| **Industry** \* | pick one from a list; "Other" opens a free text (≤40) | Reuse the white-label `CATEGORIES` in `lib/white-label/tools.ts` so one list serves the platform; extend if a category is missing (Digital Marketing, SaaS, Education, Real Estate, Restaurant, Fitness, Salon, Clinic, Retail, Travel, Construction, Legal, Finance, Photography, Non-profit…). |
| **Keywords** \* | chip input, 1–8 chips, each 2–24 chars, de-duplicated, lower-cased for matching | Examples under the field; "Suggest keywords" button (AI, optional) fills chips from name + industry. Chips drive icon ranking and slogan wording. |

Validation is inline, per field; **Next** stays disabled until all three starred fields are valid. The wizard keeps its state in memory and in `sessionStorage` (read only inside a mounted effect, so the first render is identical on server and client).

### 3.2 Step 2 — Choose icons (multi-select)
- Grid of icon tiles, **ranked**: keyword match (tags) first, then industry set, then general. Top "Suggested for you" row (max 12), then "All icons" with a search box and category filter.
- Select **1–6** (counter "3 of 6 selected"; the 7th click shows a gentle message). Selected tiles show a check and can be reordered by drag (order = priority when variations are capped).
- "No icon (text only)" is a valid choice and adds a wordmark-only family of variations.
- Tiles render with `currentColor` on a neutral background, using theme variables.

### 3.3 Step 3 — Choose colours (multi-select)
- **Palettes**, not single colours: each palette = `{ primary, secondary, accent, ink, bg }` with a name. Sections: **Suggested** (industry-aware + the reseller's `brandColour` as palette #1 if set), **Popular**, **Custom**.
- Select **1–4** palettes. Custom: colour picker + hex input for primary; secondary/accent derived automatically (reuse the `deriveSecondary` idea in `app-icon.ts`) and editable.
- **Contrast guard:** every palette is checked (WCAG ratio) for name text vs background; failing combos are auto-adjusted or filtered at generation time.

### 3.4 Step 4 — Slogan
- Three ways: **type your own** (≤60 chars), **pick from suggestions** (6 shown; "More" regenerates), or **no slogan**.
- Pick up to **3** slogans (each becomes extra variations).
- Suggestions come from `POST /api/logos/suggest` (AI, metered) or, on failure/no provider, from built-in templates filled with industry + keywords ("{Keyword} that works for you", "Your {industry} partner"). All suggestions are plain text, stripped of HTML, length-capped.
- Offer a **tone** toggle (Friendly · Professional · Bold · Luxury) used only by suggestions.

### 3.5 Step 5 — Your logos (generation + choice)
- Click **Generate logos** → engine builds up to **24 variations** (cap by quality score), shown in a grid with lazy rendering. Filters: layout (Icon + name · Stacked · Icon inside badge · Wordmark), light/dark preview toggle.
- Every card: **Edit**, ♡ **Shortlist**, **Quick download (PNG)**. Shortlisted ones are saved with the project even if the wizard is closed.
- **Regenerate** reshuffles with a new seed (free). Changing steps 1–4 and regenerating keeps the same project.
- Saving: **Save to My Logos** creates a `LogoRecord`; **Edit** goes to `/logo-maker/[id]`.

---

## 4. The generation engine (`lib/logos/engine.ts`, pure functions)

Inputs: `{ name, industry, keywords[], icons[], palettes[], slogans[], seed }` → outputs `LogoSpec[]`.

1. **Layout set** (`lib/logos/layouts.ts`): `horizontal` (icon left, text right), `stacked` (icon over text), `badge` (icon inside circle/rounded square/shield, name beside/below), `monogram` (initials in a shape + name), `wordmark` (no icon), `emblem` (circle ring with name on a path, optional). Each layout is a function from spec → positioned layers, using measured text widths.
2. **Font pairings** (`lib/logos/fonts.ts`): 10–12 curated name+slogan pairs by mood (modern, classic, bold, elegant, playful, tech). Picked by industry tone + seed.
3. **Combination:** for each `icon × palette × layout × pairing`, plus each slogan (or none) → candidate. Prune with deterministic seeded sampling to 24, ensuring each chosen icon and each chosen palette appears at least once.
4. **Scoring:** contrast ≥ 4.5 for name; minimum text size at 64 px height; slogan not longer than ~1.4 × name width (else drop slogan on that layout); icon visual weight vs text weight; reject overlaps via measured bounding boxes.
5. **Text measurement without a browser:** `opentype.js` on the bundled font files (new dependency, small; it must run on the server and in the browser so previews and exports agree). Fallback: approximate widths per font; flagged in tests.
6. **Seed:** stored in the spec so "same logo" always renders identically.

Engine is dependency-light, unit-tested, no network.

---

## 5. Data model (`lib/logos/types.ts`)

```ts
interface LogoSpec {
  v: 1;
  canvas: { w: 1000; h: 1000 | 600 };           // artboard
  bg: { kind: "none" | "solid" | "gradient"; a: string; b?: string };
  layers: LogoLayer[];                            // ordered, back to front
  palette: PaletteRef;                            // the palette it came from (editable)
  seed: number; layout: LayoutKey; pairing: string;
}
type LogoLayer =
  | { id; kind: "icon";   iconKey: string; fill: string; x; y; size; rotate?: number; flip?: boolean }
  | { id; kind: "shape";  shape: "circle"|"rounded"|"shield"|"hex"|"ring"; fill: string; stroke?: string; x; y; w; h }
  | { id; kind: "text";   role: "name"|"slogan"|"free"; text: string; font: FontKey; weight; size; tracking; fill: string; x; y; anchor: "start"|"middle"|"end"; case?: "upper"|"title" }
```
```ts
interface LogoRecord {
  id: string;                  // "logo_xxxxxxxx"
  name: string;                // project name (defaults to brand name)
  brief: { name; industry; keywords: string[]; slogans: string[]; iconKeys: string[]; paletteIds: string[] };
  spec: LogoSpec;              // the chosen, editable logo
  shortlist: LogoSpec[];       // up to 12 saved variations
  rev: number;                 // bumped on each save (stale-tab protection)
  createdAt: number; updatedAt: number;
  exported?: { at: number; format: string }[];   // optional light history
}
```
- **Store:** `lib/logos/store.ts` using `ambientDoc("logos", "LOGOS_STORE_PATH", "logos-store.json")`, same shape as `lib/websites/store.ts`: `listLogos`, `getLogo`, `createLogo`, `saveLogo(id, spec, baseRev)` (409 on stale rev), `deleteLogo`, `countLogos`.
- **No slug** and no public page, so no `claimSlug`.
- Specs are validated on every write by `validateSpec()`: known layer kinds only, `iconKey` must exist in the library, `font` in the allow-list, colours via `safeHex`, numbers clamped, text length capped and stripped of control characters, at most 12 layers. The server never stores raw SVG from the client.

---

## 6. The editor (`/logo-maker/[id]`)

**Layout:** left = layer list + tool tabs, centre = artboard, right = properties. On mobile it collapses to bottom sheets.

| Area | Capabilities |
|---|---|
| **Text** | Edit brand name and slogan inline; font (allow-list), weight, size, letter-spacing, case, colour; add a free text layer |
| **Icon** | Replace icon (opens the same picker, with "your selected icons" first); colour, size, rotate, flip; **add a second icon** (combine) |
| **Shape / badge** | Change or remove the container shape; fill/stroke; corner radius |
| **Colours** | Switch among the palettes chosen in step 3; per-layer colour with hex; "Apply palette" recolours all layers by role |
| **Layout** | One-click re-layout (horizontal / stacked / badge / monogram / wordmark) keeping text and colours |
| **Background** | None (transparent), solid, gradient; light/dark preview toggle (preview only, does not change the logo) |
| **Arrange** | Drag to move, handles to scale, arrow-key nudge, snap to centre/guide lines, bring forward/back, lock, duplicate, delete |
| **History** | Undo / redo (in memory, 50 steps); autosave to server, debounced (about 1.5 s) with "Saved" indicator |
| **Versions** | "Duplicate logo" and "Revert to generated" |

Implementation notes:
- Editor state is a plain `LogoSpec` + undo stack (a small reducer); rendering uses **one shared function** `renderSvg(spec)` used by the editor, thumbnails, gallery, export and server-side PNG, so there is only one source of truth.
- Selection handles are an overlay div, not part of the SVG, so exports are clean.
- Autosave: `PUT /api/logos/[id] { spec, baseRev }`; on 409 show "Changed in another tab. Reload?" (pattern from the website editor).
- Accessibility: all controls labelled, keyboard operable (Tab through layers, arrows to nudge), focus ring from existing CSS, artboard has `role="img"` with the brand name.

---

## 7. Export and "use it elsewhere"

| Action | How |
|---|---|
| **SVG** (text as outlines) | Client builds from `renderSvg(spec, { outlines: true })`; download |
| **PNG** (transparent / on brand bg), sizes 512, 1024, 2048 | Client canvas draw of the SVG; fallback server route using `sharp` if a browser blocks canvas (`POST /api/logos/[id]/png?size=`) |
| **Favicon / app icon set** (32, 180, 512) | Square monogram or icon-only crop from the spec; same code path as PNG |
| **Brand kit PDF/ZIP (phase 3)** | Logo variants + palette + fonts on one page |
| **Set as my brand logo** | Writes the PNG to the existing agency-logo sync (`/api/sync/agency-logo`, already in `lib/admin/access.ts`) so it appears in Settings ▸ Branding and in AI Audit |
| **Use in a website** (phase 3) | "Insert logo" in the Website Builder header block pulls from My Logos |
| **Copy brand colours** | Copies palette hex codes |

Exports are generated from the stored spec, so a future "re-export after edit" is always consistent.

---

## 8. My Logos list (`/logo-maker`)
- Card grid: thumbnail on checkerboard, name, last edited, ⋯ menu (Edit, Rename, Duplicate, Download PNG/SVG, Set as brand logo, Delete with confirm).
- Search by name; empty state explains the five steps and has **Create logo**.
- Header shows `n of limit` and disables **Create logo** with `quotaMessage(...)` when over the limit (`checkTotalCount(ws, "logo-maker", count)`), as in `app/api/websites/route.ts` GET.

---

## 9. API surface (all new; owner routes wrapped)

| Route | Method | Wrapper | Purpose |
|---|---|---|---|
| `/api/logos` | GET | `ownerRoute` | list + `limit`, `canCreate`, `blockedReason` |
| `/api/logos` | POST | `ownerRoute` | create from `{ name, brief, spec, shortlist? }`; validates spec; quota check |
| `/api/logos/suggest` | POST | `ownerRoute` + `metered(ws,"logo-ai",…)` | `{ kind: "keywords" \| "icons" \| "slogans" \| "palettes", brief }` → JSON lists. Falls back to built-ins on provider failure; **charge only on a successful AI result** (verify `metered` refund path) |
| `/api/logos/[id]` | GET / PUT / DELETE | `ownerRoute` | load; autosave with `baseRev` (409 on stale); delete |
| `/api/logos/[id]/duplicate` | POST | `ownerRoute` | copy |
| `/api/logos/[id]/png` | POST | `ownerRoute` | optional server PNG via `sharp` |

Wiring, copied from Website Builder:
- `lib/admin/access.ts`: add `{ key: "logo-maker", label: "Logo Maker" }` to the tool switches; page map `["/logo-maker", "logo-maker"]`; API map `["/api/logos", "logo-maker"]`. The admin can then turn the tool off per reseller.
- `proxy.ts`: add `"/logo-maker"` to the console prefixes (line ~25) and to the reseller allow-list (line ~39).
- `lib/white-label/tools.ts`: add `"/logo-maker"` to `CLIENT_DENIED_PAGES`; add `"logo-maker"` to the full `all` list where `website-builder` appears so the access switch is consistent.
- `lib/__tests__/route-coverage.test.ts`: register the new owner routes.
- Catalogue: flip `logo-maker` to `status: "active", href: "/logo-maker"`.
- Sidebar: no change (the tool is reached through Tool Library, like Website Builder).

---

## 10. Credits, quotas, safety

| Item | Rule (numbers to confirm) |
|---|---|
| Logos per workspace | `checkTotalCount(ws, "logo-maker", n)`; proposed trial 3, paid 20, partner 100 |
| Generating variations / editing / exporting | Free |
| AI suggestions (`logo-ai`) | add `"logo-ai": 3` to `DEFAULT_PRICES` and a label ("AI logo ideas") in `lib/credits/store.ts`; daily cap `DAILY_LIMITS["logo-ai"] = 30` in `lib/workspace-quota.ts` |
| Prompt injection | Name/keywords are inserted as quoted data; output must match a JSON schema; plain-text strings only, HTML stripped, length capped; no URLs |
| Content safety | Reject names/keywords containing prohibited terms with the checks other AI tools use; offer built-in fallbacks otherwise |
| SVG safety | We **generate** SVG from validated primitives; user text is escaped; no `<script>`, `<foreignObject>`, external `href`, or CSS imports are ever emitted |
| Fonts/icons licensing | Keep licence files for the vendored icon set and fonts under `assets/licenses/`; only SIL OFL / MIT items |
| Privacy | Name, industry and keywords go to the configured LLM provider only for suggestion calls; one-line notice under the "Suggest" buttons |

---

## 11. Files

| New | Changed |
|---|---|
| `lib/logos/{types,validate,store,engine,layouts,fonts,palettes,slogans,render-svg}.ts` | `lib/tool-library/catalogue.ts` (activate) |
| `lib/logos/icons/` (index + vendored paths + tags) | `lib/admin/access.ts` |
| `lib/logos/__tests__/*` | `proxy.ts` |
| `app/(console)/logo-maker/page.tsx`, `new/page.tsx`, `[id]/page.tsx` | `lib/white-label/tools.ts` |
| `app/api/logos/{route,suggest/route,[id]/route,[id]/duplicate/route,[id]/png/route}.ts` | `lib/credits/store.ts`, `lib/workspace-quota.ts` |
| `components/logos/{logos-home,wizard,step-brand,step-icons,step-colours,step-slogan,step-results,logo-card,editor,layer-panel,props-panel,artboard}.tsx` | `lib/__tests__/route-coverage.test.ts` |
| `assets/fonts/*` (allow-listed font files), `assets/licenses/*` | `lib/tool-library/__tests__/catalogue.test.ts` |
| | `package.json` (+ `opentype.js`) |

---

## 12. Tests

| Test | File | Asserts |
|---|---|---|
| Spec validation | `lib/logos/__tests__/validate.test.ts` | unknown layer/icon/font rejected; colours sanitised; text stripped/capped; >12 layers rejected |
| Engine | `…/engine.test.ts` | same seed → same output; every chosen icon and palette appears; max 24; no overlaps; contrast ≥ 4.5; slogan dropped when too long |
| SVG render | `…/render-svg.test.ts` | no `<script>`, `foreignObject`, external href; text escaped (`<`, `&`, quotes); outlines mode has no `<text>` |
| Store | `…/store.test.ts` | create/list/delete; stale `baseRev` → 409; limit enforced |
| Suggest route | `…/suggest.test.ts` | schema-valid output; fallback on provider error; **no charge on failure**; quota 429 |
| Wizard gate | RTL | Next disabled until name, industry, ≥1 keyword valid; Generate disabled without icon + palette; 7th icon blocked |
| Editor | RTL | text edit updates SVG; undo/redo; autosave called once per burst; 409 banner |
| Catalogue | update existing | Logo Maker open with `href`; the other five tools still locked |
| Route coverage | existing | new owner routes registered |
| Visual | `npm run e2e:parity` | one screenshot each: wizard step 2, results grid, editor |

Before finishing (CLAUDE.md): `npx tsc --noEmit -p .`, relevant Vitest files, then open `/logo-maker` in the dev server and walk the wizard on desktop and mobile.

---

## 13. Phases and effort

| Phase | Deliverable | Est. |
|---|---|---|
| 1 | Types, validation, store, palettes, icon library (~300, tagged), fonts + `opentype.js`, `renderSvg`, engine with tests | 2.5 days |
| 2 | Wizard (5 steps) with built-in suggestions (no AI yet), My Logos list, create/list APIs, catalogue activation, access wiring | 2 days |
| 3 | Editor (text, icon, colour, layout, arrange, undo/redo, autosave) | 3 days |
| 4 | Export (SVG/PNG/favicon), "Set as my brand logo", AI suggestions route with credits | 1.5 days |
| 5 | Polish, a11y, parity screenshots, mobile pass | 1 day |
| Later | Brand kit ZIP/PDF, insert into Website Builder / Lead Magnets / portals, white-label clients | separate plan |

Total about **10 working days**. No database migration (document store), no environment variables beyond the existing LLM keys.

---

## 14. Risks
- **Icon quality and variety** decide how good the output looks. Budget time to curate tags and test across 10 industries; a weak icon set cannot be fixed by the engine.
- **Text width accuracy** (outlines and overlap checks) depends on bundled fonts + `opentype.js`; keep a test that renders every font × layout without overflow.
- **Look-alike logos / trademarks:** stock icons will repeat across resellers; the notice in D10 and variation by palette/layout/font mitigates it but does not remove it.
- **Editor scope creep:** hold to the capabilities in §6; anything else (paths editing, image upload, effects) is a later plan.
- **Hydration:** wizard state restored from `sessionStorage` only after mount.
- **Large grids:** render thumbnails as inline SVG with lazy mounting (IntersectionObserver) to keep 24+ cards smooth.

## 15. Open questions
1. Is the **deterministic engine + AI suggestions only** approach (D2/D3) acceptable, or do you want AI-generated logo artwork (an image model, higher cost, not editable as layers)?
2. Icon source (D4): vendor an open-source set plus hand-drawn extras, or do you have a licensed set to use?
3. Limits and credit prices in §10 (logos per plan, `logo-ai` cost).
4. Should "Set as my brand logo" also update the AI Audit / client-portal branding automatically?
5. Should white-label clients ever get Logo Maker (D9)?
