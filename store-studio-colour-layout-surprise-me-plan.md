# Store Studio · Appearance — Colour, Layout & "Surprise me" Implementation Plan

**Location:** Owner Dashboard · Private → Clients Portal → Store Studio → Appearance
**Scope:** Colour system, Layout system, and the **"Surprise me — new store look"** feature
**Out of scope:** Panel structure (accordion, header, Save Changes, Live Preview shell), Products, Marketing, Reviews, Checkout, SEO, Domain. These are already implemented and are only touched where Colour / Layout / Surprise me need a hook.

> **Assumption notice.** This plan is derived from the screenshots only; I have not seen your code. Anything marked **[Confirm]** is an inference from names and visuals and must be checked against the existing implementation before work starts.

---

## 1. Audit: what the screenshots show

### 1.1 Controls that affect the look

| # | Control (as seen) | What it appears to set |
|---|---|---|
| 1 | **Surprise me — new store look** (gradient button) | Randomises the whole look in one click |
| 2 | **Colour — your store's accent** (swatch row, "Template default" + ~10 swatches + colour-wheel) | Brand/accent colour override |
| 3 | **Template — 100 unique store looks** (card grid, one selected) | Bundle: layout, fonts, colours, animated background (per the intro copy) |
| 4 | **Layout — restyle your whole store** (15 cards) | Page/card structure |
| 5 | **Finish — the premium material & texture** (5 options) | Surface treatment |
| 6 | **Background — animated, like your lead page** (~20 tiles) | Animated/pattern background |
| 7 | **Premium theme — 40 luxury palettes** | Full palette |
| 8 | **Classic themes** (~40, behind "Use classic themes instead") | Full palette |
| 9 | Heading font / Body font / Text size / Heading size | Typography |

Intro copy under the button: *"Pick a **color** and a **template** below — each template gives your store its own layout, fonts, colors and animated background, so every store looks unique. Your store restyles instantly in the preview."*

### 1.2 Problems this plan must solve

1. **Colour has five entry points** (accent swatches, template, premium theme, classic theme, plus colour baked into Finish/Background). There is no visible precedence, so users can't predict what a click will overwrite.
2. **Template vs Layout overlap.** The intro says a template sets the layout, yet Layout is a separate section labelled "restyle your whole store". Users don't know which wins.
3. **Surprise me has no defined contract**: what it randomises, what it must never touch, whether it is undoable, whether it is saved.
4. **Layout defects visible in the preview screenshots** (must be fixed as part of the layout work):
   - Mobile card: the price (`₹24,999`) collides with the "Tap to add" label.
   - Laptop card: the product title (`Brand Lift Blueprint`) is clipped by the card body.
   - Mobile card titles truncate to one line with an ellipsis (`SaaS Growth…`), hiding the product name.
   - Cards sit left-aligned in a single column on a 1366px laptop preview, leaving most of the canvas empty (this is Grid at a single-column breakpoint rather than a true multi-column grid) **[Confirm]**.
5. **Panel weight.** ~100 template cards + 40 + ~40 themes + 20 backgrounds render at once in one long scroll; this needs lazy rendering.

---

## 2. Target architecture: a deterministic "look resolver"

All Colour and Layout behaviour should flow through **one pure function**:

```
resolveLook(storeAppearance) -> ResolvedLook
```

The preview, the live store and Surprise me all use the same output. No component reads raw selections directly.

### 2.1 Layers (later wins)

| Layer | Source | Can set |
|---|---|---|
| L0 | System defaults | everything |
| L1 | **Template** | layout, finish, background, fonts, palette, density |
| L2 | **Theme override** (Premium or Classic) | palette (all colour roles) |
| L3 | **Accent override** (swatch / custom) | `accent` role family only |
| L4 | **Explicit pickers** (Layout, Finish, Background, Fonts, Sizes) | their own field only |

The resolver records a **source** for every field (`template`, `theme`, `accent`, `user`, `surprise`, `default`). The UI uses this to:
- show a small "Customised" dot on any section that differs from the template,
- offer **"Reset to template"** per section.

### 2.2 Interaction rules (decide once, enforce in the reducer)

| User action | Effect |
|---|---|
| Pick a **Template** | Resets L2 and L4 (layout, finish, background, fonts, theme). **Keeps** accent override and text/heading size. Toast: "Template applied · Undo". |
| Pick a **Premium/Classic theme** | Replaces palette; **clears** accent override (theme brings its own accent). Accent can be re-applied on top afterwards. |
| Pick an **Accent** | Sets L3 only; palette neutrals/surfaces unchanged; accent role family re-derived. |
| Pick **"Template default"** accent | Clears L3. |
| Pick a **Layout** | Sets layout only. If it conflicts with current background/finish (see §5.4), show a gentle auto-adjust notice, not a block. |
| **Surprise me** | See §6. Treated as a single transaction. |
| **Save Changes** | Persists the object; nothing persists before this. **[Confirm]** this matches the current behaviour of the header button. |

### 2.3 Data model

```jsonc
{
  "schemaVersion": 2,
  "templateId": "tpl-045",
  "accent": { "mode": "template" | "custom", "hex": "#3b82f6" },
  "theme":  { "group": "premium" | "classic" | null, "id": "obsidian-gold" },
  "layout": "grid",
  "finish": "aurora-glass",
  "background": "aurora-drift",
  "fonts":  { "heading": "space-grotesk", "body": "inter" },
  "sizes":  { "text": "default", "heading": "default" },
  "meta":   { "origin": "manual" | "surprise", "seed": 2918374651, "updatedAt": "ISO-8601" }
}
```

- Registries (`templates`, `themes`, `layouts`, `finishes`, `backgrounds`, `fontPairs`) are **static data files** referenced by id. Never store resolved values.
- Write a **migration** from the existing saved shape to `schemaVersion: 2`; keep all existing ids stable.

---

## 3. Colour implementation

### 3.1 Token contract

Every storefront surface must use only these CSS variables (no hardcoded colours anywhere in layouts):

```
--bg  --bg-elevated  --surface  --surface-2  --border
--text  --text-muted  --text-on-accent
--accent  --accent-hover  --accent-soft  --accent-strong
--success  --warning  --danger        (semantic, NOT derived from accent)
--shadow  --radius  --glow
```

Semantic colours stay fixed so "Open now", "17% OFF" and stock warnings keep their meaning regardless of accent.

### 3.2 Accent derivation

Work in **OKLCH**, not HSL, so derived shades look even:

- `accent-hover`: lightness ±6%, same hue/chroma.
- `accent-soft`: accent at 12–16% alpha over `--surface`.
- `accent-strong`: lightness −10% for text-on-light usage.
- `text-on-accent`: choose white or near-black, whichever gives the higher contrast; require **≥ 4.5:1**.
- **Gamut clamp:** reduce chroma until the colour fits sRGB (avoid clipped neon on cheap displays).
- **Surface check:** accent against `--surface` must be **≥ 3:1** for UI components and **≥ 4.5:1** where it is used as text (links, "Tap to add"). If it fails, auto-nudge lightness and show a small hint under the swatch row ("Adjusted for readability").

### 3.3 Palette registry

One schema for Templates, Premium and Classic:

```jsonc
{
  "id": "obsidian-gold",
  "name": "Obsidian Gold",
  "group": "premium",
  "mode": "dark",
  "tokens": { "bg": "...", "surface": "...", "text": "...", "accent": "..." },
  "preview": ["#0b0b10", "#c9a24b", "#e8e1d0"]
}
```

- **Thumbnails are generated from tokens** (the little bars/dots on each card), never exported images. This guarantees the thumbnail always matches what the store renders.
- `mode` (`dark` | `light`) is required and drives background compatibility (§5.4).

### 3.4 Accent swatch row

- Items: "Template default" chip, 8–10 curated swatches, colour-wheel button.
- Custom picker: HEX input + wheel, validated, with live contrast readout.
- Remember the last 5 custom colours per store.
- Each swatch has an `aria-label` (colour name) and a visible selected ring. Selected state must not rely on colour alone.

### 3.5 Where tokens must be applied (checklist)

Hero overlay and gradients · logo tile fallback · category pills (active/inactive) · product card surface, border and hover · discount/bestseller/new badges · price box and "Tap to add" · share button · section headings and muted text · About block · Reviews button · Install App button and install banner · footer · focus rings · scrollbars · the animated background tint.

### 3.6 Contrast gate

- **Build-time script** iterates every palette and checks required token pairs (text/bg, text-muted/surface, text-on-accent/accent, accent/surface). CI fails on violations.
- **Runtime guard** corrects custom accents only (palettes are already validated).
- Muted text target **≥ 4.5:1** (the muted grey on the product cards in the screenshots looks borderline; verify it).

### 3.7 Colour tasks

| ID | Task | Size |
|---|---|---|
| C1 | Define token contract, refactor storefront CSS to tokens only | M |
| C2 | OKLCH derivation utility + unit tests | S |
| C3 | Unified palette registry + migration of the 100 templates / 40 premium / ~40 classic | L |
| C4 | Generated thumbnails from tokens | S |
| C5 | Accent swatch row: custom picker, recents, auto-correct hint | M |
| C6 | Precedence reducer (§2.2) + source tracking + "Customised" dots + Reset to template | M |
| C7 | CI contrast gate | S |
| C8 | Semantic colours isolated from accent | S |

---

## 4. Preview sync (needed by both Colour and Layout)

- Preview renders in an **iframe or shadow root** so the dashboard's cream theme cannot leak into the store.
- Apply a look by sending the **resolved tokens + layout id** via `postMessage`; update CSS variables on `<html>` without reloading.
- Coalesce rapid changes with `requestAnimationFrame` (one paint per frame).
- Before swapping fonts, wait for `document.fonts.load()` (max ~600 ms) to avoid a flash of fallback text.
- Laptop/Mobile toggle changes only the frame width (≈1280 / ≈390), never the look.

---

## 5. Layout implementation

### 5.1 Layout contract

Each of the 15 layouts is a module with the same interface so Surprise me and the resolver can reason about it:

```ts
interface LayoutDef {
  id: string;                 // "grid", "editorial", ...
  name: string;
  description: string;
  hero: "compact" | "full" | "split" | "centered";
  card: React.ComponentType<CardProps>;      // or equivalent
  grid: { mobile: Cols; tablet: Cols; laptop: Cols; gap: string };
  density: "airy" | "normal" | "dense";
  needsImages: boolean;
  minProducts: number;        // below this, fall back gracefully
  maxMotion: "none" | "low" | "medium" | "high";
  compatible: { finishes?: string[]; backgrounds?: string[]; modes?: ("dark"|"light")[] };
  fallback: string;           // layout id used when unsupported
  thumbnail: SchematicSpec;   // used to generate the layout card wireframe
}
```

- Layout thumbnails (the grey wireframes) should be **generated from `thumbnail` schematic specs**, so they stay accurate when a layout changes.
- Layout CSS/JS is **code-split per layout**; only the active layout loads.

### 5.2 The 15 layouts (proposed behaviour) **[Confirm against current implementation]**

Names are from the screenshot; behaviours are inferred and should be reconciled with what is already built.

| Layout | Intent | Hero | Cards / grid | Phase |
|---|---|---|---|---|
| Grid | Default, balanced | full | uniform image-top cards; 1 / 2 / 3–4 cols | A |
| Editorial | Magazine-like storytelling | split | large first card, mixed sizes | A |
| Showcase | Image-led, big visuals | full | large 16:10 cards, 1 / 2 cols | A |
| Magazine | Dense editorial grid | compact | mixed 1x/2x tiles | A |
| Compact | Many products, small cards | compact | small cards, 2 / 3 / 5 cols | A |
| Catalog | Spec/price-forward listing | compact | list rows with thumbnail | A |
| Spotlight | One featured + the rest | centered | hero product + small grid | B |
| Boutique | Elegant, airy, few items | centered | generous spacing, 1–3 items ideal | B |
| Minimal | Text-forward, no heavy imagery | compact | borderless list/grid | B |
| Kiosk | Big touch targets, tap-to-add | full | large cards, big CTA | B |
| Menu Card | Restaurant/service menu | compact | sectioned list, price right-aligned | B |
| 3D Store | Depth/tilt cards | full | CSS-3D tilt cards | C |
| 3D Menu | 3D + menu structure | compact | layered menu cards | C |
| Playful Pop | Bold, rounded, sticker feel | full | chunky cards, offset shadows | C |
| Big & Bold | Huge type, high contrast | full | oversized headings, full-width cards | C |

### 5.3 Responsive rules (all layouts)

| Width | Behaviour |
|---|---|
| ≤ 480 (Mobile preview ≈ 390) | 1–2 columns max, sticky category pills, full-width CTA |
| 481–1023 | 2–3 columns |
| ≥ 1024 (Laptop preview ≈ 1280) | 3–4 columns, max content width ~1200px, **centered** |

Use **container queries** for the card component so it adapts to its own width, not just the viewport.

### 5.4 Compatibility matrix (shared by manual changes and Surprise me)

Rules (data-driven in the layout's `compatible` field):

- Background `mode` must match palette `mode` (no light palette on a dark animated background).
- `maxMotion: "high"` backgrounds are disabled with 3D layouts and with Kiosk.
- Heavy finishes (Neon Depth, Aurora Glass) are disallowed on Minimal and Catalog (readability, density).
- Menu Card / Catalog require text-first cards, so image-only finishes are blocked.
- `needsImages: true` layouts (Showcase, Editorial, Spotlight, 3D Store) are not offered by Surprise me when < 60% of products have images. In manual mode, allow with a "Looks best with product images" hint.

**Manual behaviour on conflict:** never block; auto-adjust the conflicting field and show a toast with Undo.

### 5.5 Content-adaptive behaviour (fixes the screenshot defects)

- **Card footer:** price block and "Tap to add" use `display:flex; gap; flex-wrap:wrap` (or a container query) so they stack when narrow. No overlap at any width.
- **Titles:** clamp to **2 lines** with `line-clamp`, never clipped by the card body; the card body grows with content (`min-height`, not fixed height).
- **Strike-through price + discount** stays on one baseline and wraps cleanly.
- **Cards align with the grid** (no single left-aligned card on wide screens): grid columns are fixed per breakpoint, and items can't exceed `max-content-width`.
- Edge-case fixtures: 0 products, 1 product, 3 products, 60 products, no images, very long name, 7-digit price, missing rating, missing discount.

### 5.6 3D layouts

- CSS transforms only (`transform: perspective() rotate…`), no WebGL in v1.
- Disabled (fallback to `Grid`) when `prefers-reduced-motion`, on low-memory devices, or without 3D transform support.
- Cap effect work to visible cards (IntersectionObserver).

### 5.7 Switching UX

- Layout changes crossfade in ~150 ms; scroll position preserved; no layout shift in the panel itself.
- The selected layout card shows a check and its "from template / customised" source dot.

### 5.8 Layout tasks

| ID | Task | Size |
|---|---|---|
| L1 | Layout contract + registry + generated thumbnails | M |
| L2 | Fix card defects (price/CTA overlap, title clipping, truncation) in the shared card | S |
| L3 | Container-query responsive grid, centered max width | M |
| L4 | Phase A layouts reconciled to the contract (Grid, Editorial, Showcase, Magazine, Compact, Catalog) | M |
| L5 | Phase B layouts (Spotlight, Boutique, Minimal, Kiosk, Menu Card) | M |
| L6 | Phase C layouts (3D Store, 3D Menu, Playful Pop, Big & Bold) + fallbacks | L |
| L7 | Compatibility matrix + auto-adjust toast | M |
| L8 | Per-layout code splitting | S |

---

## 6. "Surprise me — new store look"

### 6.1 Behaviour spec

- **One click** produces a coherent, good-looking new look and applies it to the preview immediately.
- **Not saved** until the owner presses **Save Changes**.
- Shows a toast: **"New look applied: *Midnight · Magazine · Aurora* — Undo"**.
- **Clicking again shuffles again** (always a different look).
- **Undo** reverts the last Surprise me in one step; a small history keeps the **last 10 looks**.
- **Keyboard accessible**, focus stays on the button, result announced through `aria-live="polite"`.

### 6.2 What it changes and what it never touches

| Changes | Never changes |
|---|---|
| Template / palette (or theme) | Store name, logo, tagline, products, prices, copy |
| Accent (only via the chosen look; custom accent is cleared unless locked) | Text size and Heading size (accessibility choices) |
| Layout | Checkout, marketing, SEO, domain settings |
| Finish | Any content or business data |
| Background | |
| Font pair | |

**Locks (Phase 2):** small lock icons next to Colour and Layout. A locked group is excluded from randomisation ("Surprise me, keep my colours").

### 6.3 Algorithm

Hybrid approach: **70% curated** (start from a template, which is already a coherent look) and **30% composed** (assemble from registries under compatibility rules). This keeps results reliably good while still feeling varied.

```
function surprise(current, ctx, locks, history):
  seed = random32()
  rng  = mulberry32(seed)

  candidates = []
  if rng() < 0.70:
      candidates = templates.map(t => lookFromTemplate(t, rng))   // may add accent/finish variation
  else:
      candidates = composeLooks(registries, rng, N = 60)

  candidates = candidates
    .filter(c => passesContrast(c))
    .filter(c => layoutFits(c.layout, ctx.productCount, ctx.imageRatio))
    .filter(c => compatible(c))                                    // §5.4
    .filter(c => !history.recent(5).includes(fingerprint(c)))
    .filter(c => differsIn(c, current, minDimensions = 2))         // palette, layout, finish, background, fonts

  apply locks: keep locked fields from `current`, re-validate

  if candidates.empty: relax "differsIn" to 1, then relax history; if still empty -> toast "No new looks available"

  pick = weightedPick(candidates, weights(ctx.category, rng))
  return { look: pick, seed }
```

**Composed-look harmony rules**

- Palette `mode` matches background `mode`.
- Font pairs come from a **curated pair list** (heading + body), never two independent random fonts.
- Accent comes from the palette's own accent, or a hue within ±30° / complementary to it, then run through the contrast gate.
- Finish must be in the layout's `compatible.finishes`.
- At most one "loud" element (neon finish **or** high-motion background **or** very saturated accent), not all three.

**Category weighting (optional, Phase 2):** if the store has a category (e.g. food, digital products, services), up-weight suitable layouts (Menu Card for food, Catalog/Grid for digital products, Boutique for premium services).

**Determinism:** the seed is stored in `meta.seed`, so a look can be reproduced and debugged. "Shuffle again" always draws a new seed.

### 6.4 UX details

| Element | Spec |
|---|---|
| Button states | idle · applying (≈400 ms shimmer, respects reduced motion) · disabled while a save is in flight |
| Debounce | Ignore clicks within 250 ms; queue at most one |
| Preview | Single `postMessage` per look (one repaint) |
| Font loading | Preload fonts first (max 600 ms), then apply, so the preview doesn't flash |
| Toast | Names the palette, layout and background; contains Undo |
| History | "Previous looks" popover (last 10) with generated mini thumbnails |
| Mobile | Button full width; toast above the preview |
| Copy | Keep the existing intro text; add a one-line hint "Not saved until you press Save Changes" under the button |

### 6.5 Persistence and analytics

- Draft state lives client-side; **Save Changes** writes `appearance` with `meta.origin = "surprise"` and the seed.
- Events: `surprise_clicked`, `surprise_undo`, `surprise_saved` (look fingerprint), `surprise_shuffles_before_save`. Use the "kept" rate per template/layout to tune weights.

### 6.6 Edge cases

- No eligible candidates → relax constraints in order (differs-in → history → category weights); final fallback: no change + toast.
- Rapid clicks → debounce/queue, never stack transforms.
- Store with 0–1 products → exclude layouts with `minProducts` > count.
- Preview not yet loaded → queue the look until the preview signals ready.
- Unsaved manual edits exist → Surprise me still works, and Undo restores the manual state exactly.
- Two admins editing the same store → on save, compare `updatedAt`; warn on conflict.
- Slow network / font failure → apply with fallback font stack, never block the look.

### 6.7 Surprise me tasks

| ID | Task | Size |
|---|---|---|
| S1 | Seeded RNG + candidate generator (curated + composed) | M |
| S2 | Constraint filters (contrast, layout fit, compatibility, history, differs-in) | M |
| S3 | Single-transaction reducer action + undo history (10) | M |
| S4 | UX: button states, toast with Undo, aria-live, history popover | M |
| S5 | Font preload + preview sync, one repaint | S |
| S6 | Persist seed/origin, analytics events | S |
| S7 | Locks (Colour / Layout) | S |
| S8 | Category weighting | S |

---

## 7. Performance and accessibility budgets

- **Panel:** lazy-render palette grids per group when expanded (or virtualise); target < 100 ms to open the Appearance section.
- **Preview update:** < 100 ms from click to paint (excluding font download).
- **Live store:** load only the chosen layout chunk and fonts; backgrounds pause off-screen and when the tab is hidden.
- **Motion:** every animated background and 3D effect respects `prefers-reduced-motion`.
- **A11y:** all swatches/cards are real buttons with labels; selection is communicated by more than colour; focus rings use `--accent` with a guaranteed 3:1 contrast against the surface; touch targets ≥ 44px on mobile.

---

## 8. Test plan

| Level | What |
|---|---|
| Unit | OKLCH derivation, contrast function, precedence reducer, seeded RNG determinism (same seed → same look) |
| Property | 10,000 Surprise me runs: 0 contrast failures, 0 incompatible combinations, always differs from current in ≥ 2 dimensions (unless relaxed), never touches locked/never-change fields |
| Data | Every palette passes the contrast gate; every layout has a thumbnail, fallback and valid compatibility rules |
| Visual regression | 15 layouts × 3 widths (390 / 768 / 1280) × 3 representative palettes (dark, light, high-chroma) × 3 content fixtures (1, 6, 60 products) |
| E2E | Surprise → Undo → Surprise → Save → reload shows the same look; template pick resets overrides but keeps accent; premium theme clears accent |
| Manual | Real devices (low-end Android), reduced-motion on, 200% zoom |

---

## 9. Delivery order

| Phase | Contents | Exit criteria |
|---|---|---|
| **1. Foundations** | C1, C2, C6, C8, L1, L2 | Tokens-only CSS; resolver + precedence reducer live; card overlap/clipping bugs fixed |
| **2. Colour system** | C3, C4, C5, C7 | One palette registry; thumbnails generated; contrast gate green in CI |
| **3. Layout system** | L3, L4, L7, L8 | Phase A layouts on the contract; responsive grid centered; compatibility matrix active |
| **4. Surprise me v1** | S1–S6 | Click → coherent look → Undo → Save; property tests pass |
| **5. Remaining layouts** | L5, L6 | All 15 layouts pass visual regression with fallbacks |
| **6. Surprise me v2** | S7, S8 | Locks and category weighting; analytics-based tuning |

---

## 10. Acceptance checklist

- [ ] Every colour in the store resolves from tokens; no hardcoded colours in layouts.
- [ ] Picking Template / Theme / Accent follows the §2.2 rules and shows "Customised" and "Reset to template".
- [ ] All palettes and any custom accent pass contrast; auto-correction is explained to the user.
- [ ] All 15 layouts render correctly at 390 / 768 / 1280 with the edge-case fixtures.
- [ ] Price and "Tap to add" never overlap; titles are never clipped.
- [ ] Surprise me always produces a look that differs from the current one in ≥ 2 dimensions, passes all rules, and is undoable.
- [ ] Surprise me never changes content, text size or heading size.
- [ ] Nothing persists until Save Changes; reload after save reproduces the exact look.
- [ ] Reduced-motion users get no animated background and no 3D effects.

---

## 11. Open questions **[Confirm]**

1. Does the existing **template** actually bundle layout + fonts + palette + background, or is it palette + background only? (Affects §2.2 reset rules.)
2. Should selecting a template keep the owner's custom accent (recommended) or reset it?
3. Are **Premium** and **Classic** themes meant to override the template's palette completely (assumed), or only tint it?
4. Is the "Save Changes" button the only persistence point today, or is there autosave?
5. Does each store have a category/industry field available to Surprise me for weighting?
6. Which of the 15 layouts are fully built today vs. placeholders?
7. What is the minimum supported device/browser for 3D layouts?
