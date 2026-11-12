# Lead Magnet — Design tab: accent colors + template gallery (implementation plan)

Goal: reproduce the attached Design panel and the way the page re-colors itself for each accent (purple, pink, red, orange, yellow, green, cyan, blue, violet, neutral), with the large template gallery and the Aurora toggle.

Nine screenshots were provided. They are identical except for the selected accent, so they show how the preview re-themes. They do not show the template names, so the template catalog in section 5 is built from what the thumbnails look like, not from a list.

---

## 1. What the screenshots show

### 1.1 Design panel (left, about 376px wide)
- Header: round icon tile (palette) + "Design" (bold) + "Colors & template" (muted), divider below.
- **ACCENT** eyebrow (uppercase, 0.7rem, tracking, muted), then round swatches about 30px, gap about 6px:
  purple, pink, red, orange, yellow, green, cyan, blue, violet, and a dark/neutral swatch that wraps to a second row. Selected swatch has a white ring with a small gap. There is no "Theme" swatch.
- **TEMPLATE** eyebrow, then a **4-column grid** of thumbnails: each about 80×50px, 7px gap, radius 8, 1px subtle border. No names, no category tabs. About 154 thumbnails (38 full rows + 2).
- Every thumbnail has a rounded **accent pill** near the bottom (about 70×8, radius 4) that takes the selected accent. This is the only thing on the thumbnails that changes with the accent.
- Selected template: 2px light outline (row 2, column 4, the dark violet one, in all nine shots).
- **Aurora background**: a bordered card (radius 12) with a sparkle icon, bold label, toggle on the right (pink when on); helper text under the card: "Slowly shifting color glow built from your accent, so the page gently breathes. Automatically calms down for visitors who prefer reduced motion."
- "Section backgrounds" is not visible: the panel ends at the Aurora helper text.

### 1.2 Preview (right) when the accent changes
These all follow the accent: the top announcement ticker bar (solid accent, bold uppercase text, "•" separators), badge icon and border tint, the gift card gradient, the creator avatar, the event card header and tile tint, the progress fill, the Continue button, the check circles in "What's inside", and the soft glow on the page (top-left and behind the form card). Stars stay gold.
Text on accent surfaces changes color: dark on yellow, white on the others.

---

## 2. What the code does today (verified)

| Piece | Where | Today |
|---|---|---|
| Accent swatches | `app/(console)/lead-magnets/[id]/editor/page.tsx` → `ACCENT_SWATCHES` (~L74) | 11 entries incl. "Theme" (empty = site pink) and a dark "Neutral" (`var(--bg-panel)`); values are CSS vars |
| Accent value | `components/funnel/state.ts` → `accentOf()` | `designAccentColor \|\| "var(--accent)"` |
| Templates | `PAGE_TEMPLATES` in `state.ts` (~L119) | About 19 hand-written entries: 2 solid, 9 gradient, 4 radial, 4 textured; fields `key, name, category, bg, pattern?, light?, bands?, cards?` |
| Gallery UI | `DesignTab` (~L1534) | 3 columns, 52px tall, category tabs, names under each thumbnail, 3px full-width accent bar, scroll box 320px |
| Aurora | `app/globals.css` `.aurora-overlay` (~L193) | Uses global `--accent-glow`, set only by `data-accent` on `<html>` (a fixed value), so it does **not** follow `designAccentColor` |
| Announcement bar | `landing.tsx` `announcementNode` (~L2197) | Background from `cardBgOf(state,"announcement")`, text always `#fff` |

Gaps against the screenshots:
1. Accent list differs (Theme swatch, CSS-var values, neutral invisible on dark pages).
2. About 19 templates vs about 154; no accent-aware template glows.
3. Gallery layout differs (4 columns, pill, no names or tabs).
4. Aurora glow ignores the chosen accent.
5. No automatic text color on accent surfaces (yellow needs dark text).
6. Announcement bar is not accent-colored.

---

## 3. Accent system

### 3.1 Registry (new `components/funnel/accents.ts`)
Store hex, not CSS vars, so contrast and glow can be computed.

| key | label | hex | text on accent |
|---|---|---|---|
| purple | Purple | `#8B5CF6` | white |
| pink (default) | Pink | `#EC4899` | white |
| red | Red | `#F43F5E` | white |
| orange | Orange | `#F97316` | white |
| yellow | Yellow | `#EAB308` | `#1A1033` |
| green | Green | `#10B981` | white |
| cyan | Cyan | `#06B6D4` | white (use `#06222B` if contrast under 3:1 is judged too low in review) |
| blue | Blue | `#3B82F6` | white |
| violet | Violet | `#A855F7` | white |
| neutral | Neutral | dark swatch `#111827` | see 3.3 |

Each entry also exposes: `light` (accent lightened 18%, for gradients), `dark` (mixed 32% with black), `glow` (accent at 35% alpha).
Custom or unknown values fall back to a luminance rule: relative luminance above 0.45 → dark text, otherwise white.

### 3.2 Page-level CSS variables
Add `accentVars(state)` that returns `--accent`, `--accent-light`, `--accent-dark`, `--accent-glow`, `--on-accent` and set it as inline style on the funnel root (live page and builder preview wrapper). Everything already using `accent`, `mix(accent, n)`, `var(--accent)` and the aurora CSS then follows the chosen accent without a global `data-accent` change.

### 3.3 Neutral accent
The swatch is drawn dark, as in the screenshots, but the page accent it produces is chosen by template brightness:
- dark template: accent `#E4E4E7`, text on accent `#18181B`;
- light template: accent `#18181B`, text on accent `#FFFFFF`.
(Assumption: the screenshots never select Neutral. Confirm this behavior.)

### 3.4 Back-compat and migration
- `designAccentColor` keeps storing a string. On read, map old values (`""`, `var(--accent)`, `var(--violet-500)`, `var(--teal-500)`, `var(--purple-500)`, `var(--bg-panel)` …) to registry keys; `""` → pink.
- No DB migration is needed. Write hex going forward.
- "Theme (site accent)" disappears from the picker. Pages that had it selected render pink, as today.

---

## 4. Applying the accent to the page

| Surface | Change |
|---|---|
| Announcement bar | Background `var(--accent)` solid; text `var(--on-accent)`; keep the `AnnouncementMarquee`; "•" separators; per-section override still wins (`designCardBg.announcement`) |
| Buttons (Continue, submit, sticky CTA) | Fill `var(--accent)` (solid in split hero), text `var(--on-accent)`, glow `0 12px 32px accent@40%` |
| Gift card, avatar, check circles, badge, event header and tile, progress fill | Already use `accent`; switch hard-coded `#fff` on accent surfaces to `var(--on-accent)` |
| Aurora overlay | Uses `--accent-glow` from 3.2; no CSS change besides the variable now being per page |
| Dark templates' glows | Build from `var(--accent)` (see 5.2) so the top-left and form-card glow change color with the accent |
| Stars | Keep `STAR_COLOR` |

Check with Aurora off: the template's own accent glow should remain (the last screenshot is pink with Aurora off); confirm this against the original design.

---

## 5. Template catalog (about 154)

### 5.1 Model
Keep `PageTemplate` and existing keys (saved pages must not change). Extend it:
```ts
interface PageTemplate {
  key: string; name: string; category: Category;
  bg: string;            // CSS background, may reference var(--accent) / var(--accent-glow)
  light?: boolean;       // drives text tone, form-card tone, dot grid on/off
  accentAware?: boolean; // true when bg uses var(--accent*)
  thumb?: string;        // optional lighter-weight bg for the 80×50 thumbnail
  bands?, cards?, pattern?  // unchanged
}
```
`name` is kept for accessibility (`aria-label`) and search later, but is not shown.

### 5.2 Build with a generator, not 154 hand-written objects
New `components/funnel/templates.ts` with small builders that return `PageTemplate[]`:

| Family | Count | Builder idea |
|---|---|---|
| Solids (light and dark) | 12 | single color |
| Linear gradients | 36 | 2–3 stops, 135°; 16 light pastel, 14 dark, 6 vivid (sunset, aqua, lime) |
| Radial / spotlight / corner glow | 24 | dark base + `radial-gradient(... var(--accent-glow) ...)` at top, corner or bottom; `accentAware` |
| Grid / graph paper | 14 | two `linear-gradient` line layers on dark or white |
| Dots | 14 | `radial-gradient(color 1px, transparent 1px)` at 22px |
| Diagonal stripes / streaks | 10 | `repeating-linear-gradient` + soft sheen |
| Sunburst / rays | 8 | `repeating-conic-gradient` on dark or warm base |
| Diamond / argyle / lattice | 10 | two layered conic or linear gradients |
| Paper / grain beige | 12 | warm base + fine dot or SVG noise data-URI |
| Aurora mesh (multi-radial) | 14 | 3 radial layers + base, `accentAware` |
| **Total** | **154** | |

Keep the current default (`gradient-navy-violet`) and `gradient-plum-pink` unchanged, and keep the list in a fixed curated order so saved pages and the gallery stay stable. For the order of the visible rows, follow the screenshots row by row (for example row 1: sky-blue solid, white, deep green, hot-pink dots; row 2: cream, sunset gradient, tan dots, dark violet), then continue by family.

### 5.3 Rules for every template
- Mark `light: true` for backgrounds with luminance above 0.6 so the page switches to the light tone.
- No images or network assets; patterns are pure CSS or tiny data-URIs.
- Thumbnails reuse `bg` (or `thumb`); with `background-size` scaled down for patterns so the 80×50 tile looks like the page.

---

## 6. Design tab UI (replace the body of `DesignTab`)

| Element | Spec |
|---|---|
| Header | 36px rounded tile (palette icon, accent tint) + "Design" 1rem/700 + "Colors & template" 0.78rem muted; divider |
| ACCENT label | 0.7rem / 700 / tracking .12em / uppercase / muted; margin 1rem 0 .6rem |
| Swatches | 30px circles, gap 8px, wrap; selected = 2px white ring with 2px gap; hover scale 1.08; `aria-label` + `aria-pressed`; keyboard arrows move between swatches |
| TEMPLATE label | same as above |
| Grid | `grid-template-columns: repeat(4, 1fr)`, gap 7px; thumb height 50px, radius 8, border `1px rgba(255,255,255,.08)`; selected `outline: 2px solid #fff; outline-offset: 1px` |
| Accent pill | absolutely positioned, `bottom: 8px`, centered, `width: 70%`, `height: 8px`, radius 4, `background: var(--accent)`, soft shadow |
| Aurora card | bordered (1px), radius 12, padding .75rem 1rem, sparkle icon 18px, label 0.9rem/600, toggle right; helper 0.72rem muted under it |
| Performance | CSS-only thumbnails; add `content-visibility: auto; contain-intrinsic-size: 50px` on each thumb button so 154 tiles stay cheap |
| Removed | category tabs, template names under thumbs, 320px scroll box (the panel itself scrolls) |
| Section backgrounds | keep the feature; move it under Aurora inside a collapsed "Section backgrounds (advanced)" block. (Assumption: it is not shown in the screenshots.) |

---

## 7. Files to change

| File | Change |
|---|---|
| `components/funnel/accents.ts` (new) | Registry, `onAccent`, light/dark/glow helpers, `accentVars()`, legacy-value mapping |
| `components/funnel/templates.ts` (new) | Generators and the 154-entry list; `PAGE_TEMPLATES` re-exported from `state.ts` |
| `components/funnel/state.ts` | `accentOf()` uses the registry; keep `templateBg`, `templateIsLight`; export `accentVars` use |
| `components/funnel/landing.tsx` | Apply `accentVars` on root (live and preview); announcement bar uses accent + on-accent; replace `#fff` on accent surfaces with `var(--on-accent)` |
| `app/(console)/lead-magnets/[id]/editor/page.tsx` | New `DesignTab` UI; remove `ACCENT_SWATCHES` (use registry) |
| `app/globals.css` | `.template-thumb`, `.accent-pill`, `.accent-swatch` styles; no change to aurora keyframes |
| `components/funnel/presets.ts` | Presets keep `accent` and `templateKey`; map old CSS-var accents to registry keys |
| `app/f/[slug]/page.tsx`, thank-you page | Apply `accentVars` so the thank-you view matches |

---

## 8. Build order
1. Accent registry, `accentVars`, legacy mapping, on-accent text; wire into landing root (preview + live).
2. Announcement bar and buttons use accent/on-accent; check yellow and neutral.
3. New Design tab UI (header, swatches, 4-column grid with accent pill, Aurora card) using the existing 19 templates.
4. Template generator: first the solids, gradients and radial families, then patterns, then the rest, up to 154.
5. Accent-aware template glows; verify with Aurora on and off.
6. Collapsed "Section backgrounds" block; responsive and keyboard checks.

---

## 9. Acceptance checklist
- Ten swatches in the order purple, pink, red, orange, yellow, green, cyan, blue, violet, neutral; selected ring visible; no "Theme" swatch.
- Picking each accent re-colors: ticker bar, badge, gift card, avatar, event header/tile, progress, Continue button, check circles and page glow, matching the nine screenshots; stars stay gold.
- Yellow shows dark text on the ticker, button and badge; other accents show white. Neutral is readable on both dark and light templates.
- Gallery shows 4 columns of 80×50 thumbnails with an accent pill; the pill changes color with the accent, the backgrounds do not.
- About 154 templates; the 19 existing keys still render exactly as before; a saved page with an old accent value opens with the right color.
- Aurora toggle works; glow follows the accent; no animation with reduced motion.
- Light templates keep readable text and card tones.
- Panel scrolls smoothly with all thumbnails (no jank) and is keyboard accessible.
- Existing layouts (spotlight, bold, showcase, minimal, cinematic, gradient) and the thank-you page still look right with every accent.

## 10. Tests
- Unit: registry (`onAccent` for each swatch, luminance fallback, legacy mapping), `templateIsLight` for every template (no template marked dark but light by luminance).
- Visual: Playwright screenshots of the split hero for the ten accents on the default dark template and on one light template (compare against the nine provided screenshots).
- Contrast check script: every accent × on-accent pair, and every template × text tone, reports ratios; fail below 3:1 for buttons and 4.5:1 for body text.
- Regression: run existing `e2e` funnel tests and lint/type-check.

## 11. Open questions
1. Neutral accent behavior (section 3.3).
2. Where "Section backgrounds" should live now that the panel ends at Aurora.
3. Whether the template glow should stay accent-colored with Aurora off (section 4).
4. Template names: not shown in the UI, but should the 135 new ones get names for search and accessibility later? (Default: yes, short generated names.)
