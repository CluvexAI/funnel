# Lead Magnet — Split Hero Layout: pixel-parity implementation plan

Goal: make `layoutKey === "split-hero"` (live page `/f/[slug]` and builder preview) look and behave like the reference screenshot ("Free download" page, Adoll).

## 0. How to read the numbers

The reference screenshot is 1366×704 but was captured at about **70% scale** (the badge text of 0.72rem measures about 8px, card padding of 36px measures about 25px). So:

- **CSS px** = screenshot px ÷ 0.70. All values below are in CSS px/rem, which is what goes into code.
- To compare 1:1, open the page at **1950×1005 CSS viewport** (Chrome at 1366 wide with 70% zoom) and overlay the screenshot.
- Measurements are estimates from the image. Round to the token values given and verify with the overlay.

## 1. Where the code lives (components/funnel/landing.tsx)

| Piece | Location | Status vs screenshot |
|---|---|---|
| Size tokens | `SCALE` (~L39) | Generic; split hero needs its own tokens |
| Save-the-date card | `eventCardNode` (~L154–330) | Emoji header, filled tile; needs restyle |
| Opt-in card | `OptInForm` (~L590–700) | Wrong heading and extra paragraph, label shown, accent % |
| What's inside | `whatsInsideNode` (~L1532) | Close; tweak spacing/size |
| Split body | `case "split-hero"` (~L1594) | Grid, gaps, gift card, creator row need tuning |
| Page wrapper / dot grid / footer | ~L2140–2212 | Needs glow backgrounds, wider container |
| Presets | `components/funnel/presets.ts` (L33/51/69) | Check default headline/sub text |

No Poppins reference exists in `app/` or `components/`, but the screenshot is Poppins. Add it (see 2.1).

## 2. Global spec

### 2.1 Font
- Poppins, weights 400/500/600/700/800 via `next/font/google`.
- Apply as a CSS variable class on the split-hero root only, so other layouts are untouched.
- Headline 800, labels/eyebrows 700-800, subtext 400.

### 2.2 Page background (dark templates only)
- Base: `#13091f` (very dark violet).
- Glow 1 (pink, top-left): `radial-gradient(ellipse 60% 55% at 12% 8%, rgba(236,72,153,.28), transparent 70%)`.
- Glow 2 (violet, behind form card): `radial-gradient(ellipse 45% 50% at 62% 40%, rgba(124,58,237,.16), transparent 70%)`.
- Glow 3 (warm orange/brown, bottom-right): `radial-gradient(ellipse 40% 45% at 88% 98%, rgba(234,88,12,.22), transparent 70%)`.
- Dot grid: keep existing `dotGrid` (22px, white 7%).
- Remove the faint lighter band that ends at about y=222 on the left (hero band background). The hero band must be transparent in split-hero.

### 2.3 Container and grid (live ≥ 900px)
- Page padding: `4.5rem 1.5rem 2rem` (card top sits about 73px from the top).
- Container `max-width: 1280px`, centered (currently 960px; this is the biggest layout gap).
- Grid: `grid-template-columns: repeat(2, minmax(0, 1fr))`, `column-gap: 4rem`, `align-items: start`. Replace the current `auto-fit minmax(320px)` so columns stay equal.
- Below 900px: single column, left content first, then form; gap 2rem.

## 3. Left column (top to bottom)
Flex column, `align-items: flex-start`, `padding-top: 2.25rem` (badge top about 52px below card top).

| # | Element | Spec (CSS px) |
|---|---|---|
| 1 | **Badge** "⚡ FREE FOR A LIMITED TIME" | Pill about 214×34; padding `.38rem .85rem`; bg accent 14%; border 1px accent 45%; text 0.72rem / 800 / tracking .05em / uppercase / white; bolt icon 13px in accent. (Current code matches.) |
| 2 | **H1** "Free download" | 3.25rem (≈52px) at ≥1280 viewport, weight 800, line-height 1.05, letter-spacing -0.02em, white. Use `clamp(2.4rem, 3.6vw, 3.25rem)`. Gap above: 1.5rem from badge. Single line unless it wraps naturally. |
| 3 | **Subheadline** | 1.1rem (≈18px), weight 400, line-height 1.6, color `rgba(255,255,255,.55)`, max-width 46ch. Gap above: 1.25rem. |
| 4 | **Counter** "👥 0 already grabbed this" | 0.8rem; users icon 15px accent; number bold white, rest muted `rgba(255,255,255,.55)`. Gap above: 1rem. **Must show when "Show signup counter" is on, even at 0** (screenshot shows "0"). Current code hides it when `headStartCount <= 0`. |
| 5 | **Visual card** (default gift card) | See 3.1. Margin-top 1.75rem. |
| 6 | **Creator row** | Avatar 48px round (use owner profile photo; initial-letter gradient as fallback); name 0.95rem / 700 / white; gap .75rem; margin-top 1.5rem. |

Benefits list sits between 3 and 4 when the user has benefits. The screenshot has none, so no extra spacing is needed when empty.

### 3.1 Default gift card (when no media uploaded)
- Width 100%, `max-width: 520px`; `aspect-ratio: 16 / 10` (current 4 / 3.1 is too tall).
- `transform: rotate(-3deg)`; radius 26px.
- Background `linear-gradient(135deg, accent 0%, color-mix(in srgb, accent 68%, #000) 100%)`; shadow `0 28px 60px accent@30%`, inset 1px `rgba(255,255,255,.12)`.
- Centered column, gap 1.1rem:
  - Icon tile 90×90, radius 26px, bg `rgba(255,255,255,.22)`, gift icon 44px, stroke 2.
  - Label row: document icon 16px + "Free download" (the headline), 1rem / 800 / white, ellipsis on overflow.
- If media is uploaded: `mediaNode()` replaces this card inside the same box, keeping the -3deg tilt off (tilt only for the placeholder).

## 4. Right column
Flex column, gap 2rem, starting at the same top as the grid (not padded).

### 4.1 Opt-in card (new `variant="split"` on `OptInForm`)
- Size: about 600px wide (column width), padding 2.25rem, radius 28px.
- Glass look: bg `rgba(255,255,255,.06)`, `backdrop-filter: blur(18px)`, border 1px `rgba(255,255,255,.12)`, shadow `0 30px 80px rgba(0,0,0,.35)`.
- **Header** (replaces "Get Instant Free Access" + paragraph):
  - Eyebrow "GET INSTANT ACCESS": 0.68rem / 800 / tracking .16em / uppercase / accent.
  - Title "Enter your details below": 1.25rem / 700 / white, margin-top .3rem. No description line.
  - Margin-bottom 1.25rem.

### 4.2 Save-the-date card (`eventCardNode`)
- Container: radius 16px, bg `rgba(236,72,153,.12)` over the glass card, border 1px accent 30%, overflow hidden, margin-bottom 1.5rem (≈221px tall total).
- **Header strip**: full width, bg `rgba(236,72,153,.22)` (darker band), padding `.6rem 0`, centered. Calendar **SVG** icon 13px + "SAVE THE DATE" 0.68rem / 800 / tracking .16em / white. (Replace the 📅 emoji.)
- **Body** padding `1.25rem 1rem`, centered:
  - Calendar tile 76×80: border 1px accent 70%, radius 12px, bg `rgba(255,255,255,.04)`.
    - Top bar: solid accent, "MON" 0.62rem / 800 / tracking .14em / white, height 20px.
    - Middle: day number "9" 1.6rem / 800 / white.
    - Bottom: "NOV" 0.6rem / 700 / tracking .12em / `rgba(255,255,255,.55)` (no fill). This replaces the full gradient-filled tile and the shadow.
  - Full date "Monday, 9 November 2026": 0.95rem / 700 / white; margin-top .75rem.
  - Time pill "🕐 20:00": clock **SVG** 12px; padding `.3rem .8rem`; radius pill; bg accent 12%; border 1px accent 40%; text 0.78rem / 700 / white; margin-top .5rem.
- Countdown row (if enabled) stays below the pill, unchanged.

### 4.3 Step progress (one-step-at-a-time mode)
- Row: "Step 1 of 4" 0.78rem / 600 / `rgba(255,255,255,.65)` left; "25%" 0.78rem / 700 / `rgba(255,255,255,.65)` right. **Change % from accent color to muted** (screenshot is gray-white).
- Bar: height 8px (was 5), radius 999, track `rgba(255,255,255,.12)`, fill accent→accent-light gradient. Margin-top .5rem.
- Question "What's your name?": 1.1rem / 700 / white; margin-top 1rem.

### 4.4 Input
- **No label above the field in split-hero step mode** (current code passes "Full Name *"; pass an empty label and keep `aria-label`).
- Height ≈56px: padding `1rem 1.1rem`; radius 14px; font 0.95rem; bg `rgba(255,255,255,.08)`; border 1px `rgba(255,255,255,.5)` on focus (`.18` idle); placeholder `rgba(255,255,255,.5)` ("Your name").
- Focus ring: `0 0 0 3px accent@25%`.

### 4.5 Continue button
- Full width, height ≈58px: padding `1.05rem 1.5rem`, radius 16px.
- Solid accent (`#EC4899`), text white 1rem / 700, **arrow SVG icon** (16px) after "Continue" with gap .5rem instead of the "→" character.
- Shadow `0 12px 32px accent@40%`; hover: brightness 1.08 and translateY(-1px).
- Margin-top 1rem. Last step label uses `state.buttonText`.

### 4.6 What's inside (outside the card, below it)
- Gap from card: 2rem.
- Heading "WHAT'S INSIDE": 0.68rem / 800 / tracking .14em / uppercase / `rgba(255,255,255,.5)`.
- Rows: gap .85rem; check circle 18px accent with white ✓ (0.65rem / 900); text 0.88rem / 700 / white; row pitch about 36px.
- Default items: "Instant access, no waiting", "Actionable and easy to follow", "100% free — yours to keep".

## 5. Footer
"Made with + Adoll": centered, 0.68rem / 700 / `rgba(255,255,255,.45)`, "+" in accent; padding `3rem 0 1.5rem` (about 80px below content). Already rendered via `madeWithNode`; only adjust padding.

## 6. Preview mode (builder)
Preview uses the same structure at about 55% of live sizes (iframe-less panel, `s = SCALE.preview`).

- Introduce `SPLIT = { live: {...}, preview: {...} }` token object (h1, sub, badge, cardPad, gaps, tile sizes) so every value in sections 3–5 has a live and preview twin; preview = live × 0.55, rounded.
- Preview container `100%`, columns `1fr 1fr`, gap 1.25rem; `stacked` flag keeps single column.
- Do not use hard-coded `live ? x : y` ternaries for new values; read from `SPLIT[mode]`.

## 7. Implementation steps (in order)
1. Add Poppins via `next/font` and a `.split-hero-root` class; wrap the split-hero page in it.
2. Add `SPLIT` tokens (section 6) next to `SCALE`.
3. Wrapper (~L2140–2212): split-specific padding, 1280px container, glow backgrounds, transparent hero band, footer padding.
4. `case "split-hero"`: fixed 2-column grid + 4rem gap, left-column spacing table (section 3), gift card (3.1), creator row with profile photo.
5. `counterNode`: show at 0 when enabled.
6. `OptInForm`: add `CardVariant "split"` (glass card, eyebrow+title header); call `formNode("split")` from split-hero.
7. `eventCardNode`: header strip, SVG icons, outlined tile, time pill (apply only when `variant === "split"` or `layout === "split-hero"` so other layouts are unchanged).
8. Step progress and input/button restyle for the split variant (4.3–4.5), hide label in step mode.
9. `whatsInsideNode`: spacing/size tweaks (4.6).
10. Responsive: single column <900px, h1 clamp, gift card max-width 340px, card padding 1.5rem.
11. Presets (`presets.ts`): confirm the three split-hero presets' default headline/sub/inside items render sensibly in the new spacing (long headlines wrap to 2 lines).

## 8. Verification
- Overlay the screenshot on the live page at 1950×1005 and check: container edges (left 340px / right 1610px CSS), card top (≈73px), gift card, What's inside baseline, footer.
- Check at 1440, 1024, 768 and 390px widths; headline with 2 and 3 lines; no uploaded media vs uploaded media; counter 0 and 25; event card on/off; one-step vs full form.
- Builder preview vs live: same proportions side by side.
- Light-template variant: glows and dot grid off, card uses `rgba(15,23,42,.04)` bg with 10% dark border, text tokens switch to LIGHT_TONE.
- Regression: other layouts (spotlight, bold, showcase, minimal, cinematic, gradient) unchanged; run `npm run lint`, type check and existing `e2e` funnel tests; add a Playwright screenshot test for split-hero at 1950×1005.

---

# Part 2 — Matching Image 2 exactly (builder preview + live) and extra cases

Image 2 is the **builder preview** (panel about 640px wide inside the "EDITING: MAIN PAGE" frame), so the preview tokens must be first-class, not a rough fraction of live. Values below are estimates from the image; confirm by overlaying the screenshot on the preview panel.

## A. Preview tokens (`SPLIT.preview`)

| Token | Live | Preview |
|---|---|---|
| Panel padding | 4.5rem 1.5rem | 2rem 1.25rem 1rem |
| Column gap | 4rem | 1.75rem |
| Left col top padding | 2.25rem | 1.1rem |
| Badge text / padding | 0.72rem / .38rem .85rem | 0.5rem / .22rem .55rem, bolt icon 9px |
| H1 | 3.25rem (clamp) | 1.65rem, weight 800, lh 1.05 |
| Subtext | 1.1rem | 0.66rem, color `rgba(255,255,255,.55)` |
| Counter | 0.8rem, icon 15px | 0.55rem, icon 10px |
| Gift card | max 520px, 16/10, radius 26 | max 240px, 16/10, radius 14 |
| Gift icon tile / glyph | 90px / 44px | 44px / 22px |
| Gift label | 1rem | 0.55rem |
| Creator avatar / name | 48px / 0.95rem | 26px / 0.6rem |
| Form card padding / radius | 2.25rem / 28px | 1.1rem / 16px |
| Eyebrow / title | 0.68rem / 1.25rem | 0.45rem / 0.78rem |
| Event card radius | 16px | 10px |
| Event header strip text | 0.68rem | 0.42rem |
| Date tile | 76×80 | 38×42 |
| Full date / time pill | 0.95rem / 0.78rem | 0.5rem / 0.45rem |
| Step row / bar height | 0.78rem / 8px | 0.45rem / 4px |
| Question | 1.1rem | 0.62rem |
| Input height / font | 56px / 0.95rem | 26px / 0.55rem |
| Button height / font | 58px / 1rem | 26px / 0.55rem |
| What's inside heading / items | 0.68rem / 0.88rem | 0.42rem / 0.52rem, check 10px |
| Footer | 0.68rem | 0.4rem |

Rule: every new value in the split-hero code reads from `SPLIT[mode]`; no new `live ? x : y` ternaries.

## B. Layout behavior in the preview
- Two equal columns (`minmax(0,1fr)` each), `align-items: start`.
- The form column starts about 34px above the left column's badge in the image: the left column has extra top padding, the form card does not.
- Gift card is tilted -3deg and may overflow its box by about 6px; give the left column `overflow: visible` and keep the preview wrapper's `overflow: hidden` only at the outer frame.
- Footer "Made with + Adoll" sits centered about 28px under the lower of the two columns.

## C. Cases that Image 2 does not show (so they don't regress)

1. **No event date set** (the "Date & time to be announced" state seen in the current build): keep the same card: dark header strip with SVG calendar icon + "SAVE THE DATE", and in the body a muted line "Date & time to be announced" (0.8rem live / 0.5rem preview, `rgba(255,255,255,.55)`), padding `1.25rem 1rem`, no tile and no pill.
2. **Long badge text** (for example "LIMITED-TIME INVITATION — FREE DOWNLOAD"): no emoji; the bolt SVG is the only icon; radius stays pill when it fits on one line, otherwise switch to 14px radius and let it wrap to two lines with `max-width: 100%`. Strip emoji characters from `urgencyBadge` when rendering in split-hero.
3. **Benefits present** (decision: stay on the left, under the subtext): rows use the same pink 18px circle check as "What's inside" (not green squares), text 0.88rem / 700 / white (preview 0.52rem), row gap .7rem. Order in the left column: badge, H1, subtext, benefits, counter, visual, creator. If you prefer them inside the right column, move `benefitsNode` into the "What's inside" block instead; nothing else changes.
4. **Uploaded media** instead of the gift card: same box width and radius, no tilt, shadow kept.
5. **Light templates**: glows and dot grid off; form card `rgba(15,23,42,.04)` with 1px `rgba(15,23,42,.1)` border; text tokens switch to the light tone; accent elements unchanged.
6. **Non-step form** (all fields at once): same card header and glass style; each field gets a label (11px / 600 / muted) because only the step mode hides labels.

## D. Concrete code changes (by file)

**components/funnel/landing.tsx**
- Near `SCALE` (~L39): add `SPLIT` token object (live + preview) from Part 1 and Part 2-A.
- `counterNode` (~L1343): render when `showSignupCounter` is on, even when `headStartCount` is 0 (shows "0 already grabbed this"); number bold white, rest muted.
- `whatsInsideNode` (~L1532): read sizes from `SPLIT`; row gap .85rem live.
- `eventCardNode` (~L154): when `layout === "split-hero"`, render the header strip, SVG icons, outlined tile, time pill and the no-date fallback (C1). Other layouts keep the current output.
- `OptInForm` (~L590): add `variant="split"`: eyebrow + title header, no description, glass card, label-less input in step mode, muted `%`, 8px/4px bar, arrow-icon button with glow.
- `case "split-hero"` (~L1594): fixed 2-col grid, gaps from `SPLIT`, left column order from C3, gift card from Part 1 §3.1, creator avatar from the owner profile photo, badge handling from C2.
- Wrapper (~L2140–2212): glow backgrounds, transparent hero band, 1280px container (live), footer padding.

**app/globals.css**: add `.split-hero-root` with the Poppins variable, the three glow gradients and the glass-card utility (`backdrop-filter: blur(18px)`).

**app/layout.tsx or app/f/[slug]/page.tsx**: load Poppins with `next/font/google` (400/500/600/700/800), expose as `--font-poppins`, apply the class only on the split-hero wrapper.

**components/funnel/presets.ts** (L33/51/69): check the three split-hero presets' default headline, subheadline and "What's inside" items against the new spacing.

## E. Build order
1. Poppins + `.split-hero-root` + glows (visual base).
2. `SPLIT` tokens, grid and left column (badge, H1, subtext, counter, gift card, creator).
3. `OptInForm` split variant (header, progress, input, button).
4. `eventCardNode` split styling plus no-date fallback.
5. `whatsInsideNode` and footer.
6. Benefits, long-badge, media and light-template cases (C2–C5).
7. Responsive <900px and preview `stacked` mode.

## F. Acceptance checklist (Image 2)
- Fonts: Poppins everywhere in the split hero; H1 is visibly the largest element and weight 800.
- Background: near-black, pink glow top-left, orange glow bottom-right, dot grid visible, no horizontal band.
- Badge: single-line pill with bolt icon, uppercase, tiny.
- Order on the left: badge, H1, subtext, counter ("0 already grabbed this"), tilted gift card, creator row.
- Right: glass card with pink eyebrow and title; save-the-date strip + tile + date + time pill; muted "Step 1 of 4 / 25%"; thin pink bar; "What's your name?"; translucent input; solid pink Continue with arrow icon and glow.
- Under the card: "WHAT'S INSIDE" with three pink circle checks; "Made with + Adoll" centered below.
- Preview and live look the same at their own scales; other layouts (spotlight, bold, showcase, minimal, cinematic, gradient) are unchanged.
- `npm run lint`, type check and the existing `e2e` funnel tests pass; add a Playwright screenshot test for split-hero (preview and live).
