# Cluvex Logo Maker: Evaluation & Implementation Plan

Reference studied: Adobe Express Logo Maker (`express.adobe.com/tools/logo-maker`, brand input prefilled "Cluvex").
Date: 2026-11-16

---

## 0. Scope note (read first)

What I could verify on the live page vs. what I could not:

| Verified (read from the page) | Not captured |
|---|---|
| 4-step wizard: **Name → Icon → Layout → Edit** (BETA badge) | The generated logo candidates for "Cluvex" (the results grid stayed at 0 px width in the narrow Chrome side panel, so no icon/wordmark previews rendered) |
| "Filter by style": Minimal, Bold, Elegant, Organic | Exact hex values of the 10 color swatches (colors below are visual estimates) |
| "Preferred color" swatches (10) | Editor (step 4) UI |
| Fonts, UI colors, radii, button styles (computed styles) | Icon artwork and per-template wordmark fonts |

So the **icon and wordmark style section below is a design brief for Cluvex, not a copy of Adobe's output**. To finish the analysis, open the page in a full-width window, reach step 3, and capture a few candidates. Update §2 once you have them.

Adobe's icons, templates and the `adobe-clean` font are Adobe's licensed IP. This plan replicates the **workflow pattern** only. Use original icons and open-licensed fonts.

---

## 1. Analysis of the reference

### 1.1 Flow (steps shown in header stepper)
1. **Name**: brand name input (query param `acom-input=Cluvex` pre-fills it)
2. **Icon**: pick an icon concept for the brand
3. **Layout**: "Choose a logo to start from", a grid of candidates, with left-hand filters
4. **Edit**: refine the chosen logo, then download (sign-up gate: "Sign up for free to download your file")

### 1.2 Layout step UI
- Two columns: filter sidebar (left), candidate grid (right) under the heading "Choose a logo to start from".
- Filters: checkbox list (**Minimal, Bold, Elegant, Organic**) plus **Preferred color** swatch grid (3 rows: red, orange, yellow, purple / magenta, blue, green, brown / white, near-black).
- Persistent footer bar with a **Back** pill button; progress line under the header fills as steps complete.

### 1.3 Visual style tokens (measured from computed styles)

| Token | Value | Use |
|---|---|---|
| Page background | `rgb(248,248,248)` / `#F8F8F8` | Wizard canvas |
| Surface | `#FFFFFF` | Header, cards |
| Divider / track | `#E1E1E1`, `#E9E9E9` | Progress track, rules |
| Text primary | `#131313` / `#292929` | Headings, labels |
| Text secondary | `#505050` | Helper text |
| Accent | `#3B63FB` | Active step dot, progress bar, links |
| Accent tint | `#CBE2FE` | BETA badge background |
| Overlay | `rgba(0,0,0,0.4)` | Modals (sign-up / download) |
| Button (primary, marketing) | `#5C5CE0`, radius 16px, weight 700, 15px | CTAs |
| Back button | light grey pill, fully rounded | Secondary action |
| Radius | 16px (buttons), ~4px (checkboxes), ~6px (swatches) | |

### 1.4 Typography
- UI font: `adobe-clean, "Source Sans Pro", system-ui, sans-serif` (a humanist sans).
- Page heading "Logo maker": large, **bold/800**, tight leading, wraps over two lines at narrow widths.
- Header wordmark "Adobe Express": **800 weight, 20 px**, color `#131313`, `letter-spacing: normal`, no text transform. This is a heavy rounded-geometric sans wordmark beside a square app icon.
- Body/labels: 14-15 px, weights 400 and 700.
- **Open-source substitute for Cluvex:** Inter or Source Sans 3 for UI; Poppins / Manrope / Plus Jakarta Sans (700-800) for wordmarks.

### 1.5 Icon & wordmark style (brief, derived from the header lockup and filter names)
- Lockup = **icon (rounded square) + heavy sans wordmark**, horizontal layout.
- Style families to support: **Minimal** (thin geometry, lots of space), **Bold** (heavy weights, filled shapes), **Elegant** (serif or high-contrast type, thin strokes), **Organic** (rounded, hand-drawn feel).

---

## 2. Cluvex brand fit

Existing Cluvex design system (from the live site and previous work):
- Brand orange `#F36D2E`, tint `#FFF4EF`
- Next.js App Router + Tailwind; class-based dark mode
- Cards `rounded-2xl border bg-white shadow-md`
- Copy voice: "architectural" (curation, blueprint, ecosystem)

**Recommended Cluvex logo direction**

| Attribute | Recommendation |
|---|---|
| Wordmark | "Cluvex", Title-case or lowercase, Manrope/Poppins 700-800, tracking `-0.01em` |
| Icon | Rounded-square container (radius ≈ 22%) with a monogram **C** built from a "cluster/node" motif (3-5 connected dots or stacked blocks, echoing marketplace + blueprint) |
| Primary color | `#F36D2E` on white; reversed (white on `#F36D2E`); mono black |
| Secondary | `#131313` text, `#FFF4EF` tint backgrounds |
| Lockups | Horizontal, stacked, icon-only (favicon/app icon), wordmark-only |
| Clear space | Icon height / 2 on all sides; min size 24 px icon, 80 px full lockup |

Contrast check to do: white text on `#F36D2E` is about 3:1, so it is fine for large text and icons but fails AA for small text. Use `#131313` or a darker orange (`#C2410C`) for small text.

---

## 3. Product definition

A **Logo Maker** module inside the Cluvex platform (suggested home: the reseller/branding area, e.g. alongside the platform Branding record, or Store Studio > Appearance). Resellers or store owners enter a business name and get downloadable logos in the same four-step wizard.

**Goals**
- Generate 12-24 logo candidates from name + industry + style + color in under 10 seconds.
- Edit text, font, color, icon, layout in-browser.
- Export SVG, PNG (transparent), favicon set, and a mini brand kit.
- Save the chosen logo to the store/reseller Branding record.

**Non-goals (v1):** raster image generation, trademark search, print-ready CMYK PDF.

---

## 4. UX specification

### Step 1: Name
- Inputs: brand name (required, 1-30 chars), optional tagline, industry (select + free text).
- Prefill from URL param (`?name=Cluvex`) and from the store's existing name.

### Step 2: Icon
- Show 12-16 icon concepts relevant to industry/keywords: AI-suggested keywords + searchable library.
- Multi-select up to 3 (selection weights candidate generation).

### Step 3: Layout
- Left sidebar: **Style** checkboxes (Minimal, Bold, Elegant, Organic) + **Preferred color** swatches (10: red, orange, yellow, purple, magenta, blue, green, brown, white, black) + optional custom hex.
- Right: responsive grid (2 cols mobile, 3 tablet, 4 desktop) of candidate cards. Card = white, `rounded-2xl`, hover ring in accent, click to select.
- Empty/loading state: skeleton cards (avoid the zero-width collapse seen on the reference at narrow widths: set `min-w-0` and explicit grid columns).
- Footer: sticky **Back** (secondary pill) and **Continue** (primary).

### Step 4: Edit
- Canvas with the selected logo; right panel tabs: Text, Font, Color, Icon, Layout.
- Actions: Undo/redo, reset, download (SVG/PNG/Favicon pack), Save to Branding.

### Visual tokens for the wizard (match Cluvex, not Adobe)

```css
:root {
  --lm-bg: #fff4ef;            /* Cluvex tint; or #F8F8F8 neutral */
  --lm-surface: #ffffff;
  --lm-text: #131313;
  --lm-text-2: #505050;
  --lm-border: #e1e1e1;
  --lm-accent: #f36d2e;        /* Cluvex orange (Adobe uses #3B63FB) */
  --lm-accent-ink: #c2410c;    /* AA-safe small text */
  --lm-radius-card: 16px;
  --lm-radius-pill: 999px;
}
.dark { --lm-bg:#0f0f10; --lm-surface:#18181b; --lm-text:#f5f5f5; --lm-border:#2a2a2e; }
```

Stepper: 4 dots with check marks when complete, thin progress line under the header, "BETA" badge in `--lm-accent` tint.

---

## 5. Technical architecture

```
Next.js (App Router)
├── app/(tools)/logo-maker/page.tsx            # wizard shell + stepper
├── components/logo-maker/
│   ├── Stepper.tsx, StepName.tsx, StepIcon.tsx, StepLayout.tsx, StepEdit.tsx
│   ├── FilterSidebar.tsx, ColorSwatches.tsx, CandidateGrid.tsx, LogoCard.tsx
│   └── editor/ Canvas.tsx, TextPanel.tsx, FontPanel.tsx, ColorPanel.tsx, IconPanel.tsx
├── lib/logo/
│   ├── templates/      # layout templates (JSON → SVG)
│   ├── icons/          # curated original SVG icons + metadata
│   ├── fonts.ts        # open-license font registry
│   ├── generate.ts     # candidate generation
│   ├── render.ts       # template + params → SVG string
│   └── export.ts       # SVG→PNG, favicon pack
└── app/api/logo/
    ├── suggest/route.ts    # AI: keywords, icon concepts, palette
    ├── generate/route.ts   # candidates (server-side, seeded)
    └── save/route.ts       # persist to Branding record
```

### Rendering approach
- **Templates as data**: each layout is JSON (`iconPosition`, `textAnchor`, `gap`, `scale`, `styleTags`, `fontStyleHints`).
- A candidate = `{ templateId, iconId, fontId, palette, text, tagline, seed }`, rendered to **SVG** (inline), so the grid is cheap and the editor stays vector.
- Text-to-path conversion at export (opentype.js) so downloaded SVGs don't depend on installed fonts.

### Candidate generation
1. Server filters templates by selected style tags; scores icons by keyword similarity.
2. Palette: if preferred color chosen, derive primary + 1 neutral + 1 accent (HSL rotation); default to Cluvex orange.
3. Font pairing by style: Minimal → Inter/Manrope 500-600; Bold → Poppins/Plus Jakarta 800; Elegant → Playfair/Cormorant; Organic → Nunito/Quicksand.
4. **AI assist (Claude API)**: given name + industry, return icon keywords, tone, 3 palette suggestions, and tagline options as strict JSON. The API key stays server-side only.
5. Return 12-24 candidates; allow "Shuffle" via a new seed.

### Data model

```ts
type LogoProject = {
  id: string; ownerId: string; scope: 'platform' | 'reseller' | 'store';
  name: string; tagline?: string; industry?: string;
  styleTags: ('minimal'|'bold'|'elegant'|'organic')[];
  preferredColor?: string;
  selected: { templateId: string; iconId: string; fontId: string; palette: string[]; seed: number };
  svg: string;               // final rendered SVG
  assets: { png?: string; favicon?: string; mono?: string };
  createdAt: string; updatedAt: string;
};
```
Storage: PostgreSQL row + S3/R2 for exported assets (matches the existing infrastructure).

### Security / limits
- Require sign-in (reseller/admin) before generate and download; rate-limit `/api/logo/generate` per user.
- Sanitize all SVG output (no scripts, no external refs); validate name length and charset.
- Idle-session rules already used by the dashboards apply.

---

## 6. Implementation phases

| Phase | Deliverable | Est. |
|---|---|---|
| **0. Finish reference capture** | Full-width screenshots of steps 2-4, 6-8 candidate samples, swatch hex values | 0.5 d |
| **1. Design tokens & shell** | Wizard layout, stepper, theme tokens, dark mode | 1.5 d |
| **2. Assets** | 40+ original icons, 12-20 templates, font registry (open-license) | 4 d |
| **3. Generation engine** | `render.ts`, `generate.ts`, filters, color logic, shuffle | 3 d |
| **4. Steps 1-3 UI** | Name, Icon, Layout grid with filters and swatches | 3 d |
| **5. Editor (step 4)** | Text/font/color/icon/layout panels, undo/redo | 4 d |
| **6. Export** | SVG, transparent PNG, favicon pack, mono/reversed variants | 2 d |
| **7. AI assist** | `/api/logo/suggest` + prompt, JSON validation, fallbacks | 1.5 d |
| **8. Persistence & integration** | Save to Branding, reuse in Store Studio and landing pages | 2 d |
| **9. QA & hardening** | A11y, responsive, rate limits, SVG sanitization, tests | 2.5 d |

Total: about 24 working days for one developer, or about 3 weeks with two. The MVP (phases 1-4 and 6) is about 10 days.

---

## 7. Acceptance criteria

- Four-step wizard works on 375 px, 768 px and 1440 px widths; the candidate grid never collapses to zero width.
- Style and color filters change the candidate set within 1 s of selection.
- Candidates render for any name (including long names, non-Latin characters, 1-letter names).
- Exports: SVG is self-contained (text outlined), PNG has a transparent background, favicon pack includes 16/32/180/512.
- Color contrast: all UI text meets WCAG AA; orange is used for large text/graphics only unless darkened.
- Keyboard navigable; swatches and checkboxes have labels and visible focus.
- No third-party trademarked icons or fonts are bundled.

---

## 8. Risks & open questions

1. **IP**: don't copy Adobe's icons/templates; build originals. (Mitigated by §5.)
2. **Quality of generated logos**: template-based logos can look generic. Mitigate with a curated template set and a human review pass.
3. **Font licensing**: use only OFL/Apache fonts.
4. **Where does the module live?** Reseller Branding, Store Studio, or a standalone tool? This decides auth and storage scope.
5. **Do you want AI-generated icon art (image model) in a later phase?** It would require different moderation and licensing.

---

## 9. Next actions

1. Capture the missing reference screens at full width (Phase 0), then I can update §1.5 with real icon/wordmark observations.
2. Confirm the module location (§8.4).
3. Approve the Cluvex logo direction (§2), or provide the existing logo for me to build around.
