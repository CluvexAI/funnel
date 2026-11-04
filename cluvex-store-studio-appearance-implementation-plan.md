# Implementation Plan — Store Studio ▸ Appearance (Design the WhatsApp Store): Scrollable Panel, Theme Templates, Exact Colours

**Product:** Adoll — Reselling Platform (Business Suite)
**Module:** Apps → **Client Portals** → **Open Store Studio** → **Appearance** (design the store customers open from WhatsApp, the shop link and the installable shop app)
**Version:** 1.0
**Last updated:** October 30, 2026
**Related docs:** `adoll-client-portals-implementation-plan.md` (§10 owner workspace, §11 WhatsApp store & PWA), `adoll-implementation-plan-v2.2.md` (§5.3-DS design tokens), `adoll-landing-page-funnel-builder-implementation-plan.md` (shared theme/starter-design components)

---

## 1. Problem and goal

**Problem.** In Store Studio the **Appearance** section opens inside a narrow side panel. The content under **Surprise me** (colour swatches, then **Background — store canvas**, then the **Template** choices) is cut off, and **no scroll bar is visible**, so the user cannot scroll down to pick the theme/template or the exact theme colour. Other section rows above and below the expanded card also look clipped and overlapped.

**Goal.** Make Appearance a reliable, fully scrollable design panel that behaves like the **Design tab in the lead-magnet editor (reference image 2)**: accent colours at the top, a large **template grid** below, background options, an effects toggle, and an **instant preview** — plus precise colour control so the owner can choose the **exact theme colour**.

**Outcome:** a business owner can restyle their store in under a minute — pick a template, pick or type an exact accent colour, set the canvas background, hit **Surprise me** for ideas — and see the store restyle instantly, on any screen size.

---

## 2. Evidence from the screenshots

### Image 1 — Appearance panel (current state)
| Observation | Interpretation |
|---|---|
| Narrow panel (~370 px) listing collapsible rows (account/brand, products, … **Appearance**, then Marketplace/other rows, Checkout, SEO, Domain) | Studio uses a single-column accordion sidebar. |
| **Appearance** expanded: gradient button **"✨ Surprise me — new store look"** (pink → violet) | Randomiser exists. |
| Helper text: *"Pick an accent color, a background and a template below — each template gives your store its own layout and fonts, while the background sets the canvas behind everything. Your store restyles instantly in the preview."* | Three independent choices: **accent**, **background**, **template**. Copy promises "below" content that the user cannot reach. |
| **COLOR — YOUR STORE'S ACCENT:** chip **Template default** + swatches (orange, amber, violet, pink, red, green, teal, blue, purple, near-black) | Preset-only; no custom/exact colour field visible. |
| Label **BACKGROUND — STORE CANVAS** is the last visible line; content ends abruptly; the expanded card's bottom edge cuts through it; following rows (Marketplace…, Checkout, SEO, Domain) are layered under/over it | **Clipping and overlap**: the expanded card has a fixed or capped height with hidden overflow, while the accordion list also scrolls (nested containers). Scroll bar is not visible (styled invisible, hidden, or overlaid). |
| Floating black **"N"** badge bottom-left | Framework dev indicator overlaying the panel (development build); it also covers part of the list. |

### Image 2 — Reference (lead-magnet Design tab)
Left nav with a visible scroll bar; **Design** panel: **ACCENT** row (9 swatches + near-black), **TEMPLATE** grid of ~100 thumbnails (each showing background style and an accent bar), **Aurora background** toggle with helper text, live **preview** on the right with desktop/mobile toggle and Draft/Publish. This is the interaction model to match for Store Studio.

---

## 3. Scope

**In scope:** fixing the layout/scroll behaviour of Studio sidebar + Appearance; redesigning the Appearance information architecture; template gallery; accent colour picker with exact colour entry; background (canvas) controls; typography and shape options; Surprise me with locks and history; live preview including WhatsApp context; persistence, draft/publish and PWA/OG propagation; accessibility; telemetry; tests.

**Out of scope:** the content editors (products, checkout, SEO, domain) except where layout changes affect them; WhatsApp in-chat styling beyond what WhatsApp allows (see §8).

---

## 4. Root cause analysis and immediate fix (Phase S0)

### 4.1 Likely causes (verify during diagnosis)
| # | Cause | How it produces the symptom |
|---|---|---|
| 1 | **Nested scroll containers / fixed heights** — sidebar `height: 100vh`, expanded section `max-height` or `height` set, ancestors with `overflow: hidden` | Content beyond the box is clipped, and the browser has nothing to scroll |
| 2 | **Flex/grid children missing `min-height: 0`** | The scrolling child grows to its content height, so the scrollbar never appears on the right element |
| 3 | **Accordion animation using `max-height`/`height` in px** | Expanded height computed before content (swatches/templates) loads → clipped |
| 4 | **Scrollbar styled invisible** (`scrollbar-width: none`, transparent webkit thumb, or overlay scrollbars on dark theme) | Scrolling exists but no affordance; users think it is not scrollable |
| 5 | **Sticky/absolute headers with z-index conflicts** | Other rows overlap the expanded card |
| 6 | **100vh on mobile browsers / zoom** | Viewport smaller than assumed; bottom hidden behind browser UI |
| 7 | **Dev indicator overlay** ("N") | Covers part of the panel; only in dev builds |
| 8 | **Wheel/touch handlers** (custom DnD/scroll code) calling `preventDefault` | Wheel events do not scroll the panel |

### 4.2 Hotfix (ship within days, before the redesign)
1. Make the Studio sidebar one flex column: **header (flex: none)** + **scroll region (`flex: 1; min-height: 0; overflow-y: auto`)**; remove inner fixed heights/`overflow: hidden` from accordion items.
2. Expanded Appearance content renders at **natural height** inside the single scroll region (no second scrollbar). Accordion animation via `grid-template-rows: 0fr → 1fr` (or no animation) instead of `max-height` px.
3. **Visible scrollbar:** thin, contrasted thumb on dark theme (`scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.35) transparent`, WebKit equivalents), `scrollbar-gutter: stable`, `overscroll-behavior: contain`. Add top/bottom **scroll shadows** (fade) so users see more content exists.
4. Add **"Jump to"** chips at the top of Appearance (Color · Background · Template · Fonts) that call `scrollIntoView`.
5. Use `100dvh` and safe-area padding; ensure the last item has bottom padding ≥ 96 px so it can clear sticky footers.
6. Hide or relocate the framework dev indicator in development (configuration) so it never overlaps the UI; verify it is absent in production.
7. Add a regression test (Playwright) that opens Appearance at 1366×768 and 360×640, scrolls to the last control and asserts it is fully visible.

**Hotfix acceptance:** at 1366×768, 1440×900 and 360×640 the user can reach the **Template** list and the last control in Appearance by mouse wheel, trackpad, touch, keyboard (`Tab`, `PageDown`, `End`) and by dragging a visible scrollbar.

---

## 5. Target design: Appearance as a dedicated design panel

### 5.1 Layout
```
Open Store Studio
┌ Sections (accordion/menu) ┬ Appearance (full-height panel) ───────────────┬ Live preview ──────────────┐
│ Brand · Products · …      │ ◀ Appearance                      ⟲ Reset      │ [📱 Mobile][🖥 Desktop][💬 WhatsApp]│
│ ▸ Appearance (active)     │ [✨ Surprise me — new store look]  🔒 🔒 🔒     │  Store restyles instantly   │
│ Checkout · SEO · Domain   │ Jump: Template · Color · Background · Fonts ·… │                            │
│                           │ ─ scrolling content (visible scrollbar) ─      │                            │
│                           │ TEMPLATE (grid)                                │                            │
│                           │ COLOR — YOUR STORE'S ACCENT                    │                            │
│                           │ BACKGROUND — STORE CANVAS                      │                            │
│                           │ TYPOGRAPHY · SHAPE & BUTTONS · EFFECTS         │                            │
│                           │ ─ sticky footer: Undo · Redo · Save · Publish ─│                            │
└───────────────────────────┴───────────────────────────────────────────────┴────────────────────────────┘
```
- **Clicking Appearance opens it as a full-height panel** (slides over the sections list with a ◀ back arrow, as the Pages panel does in the page builder) instead of expanding inside a short accordion. On wide screens the panel is **resizable (320–480 px) and collapsible**; on narrow screens it becomes a **bottom sheet/full-screen page** with the preview above.
- The panel has **one scroll region**, sticky header (title, Surprise me, locks, reset, jump chips) and sticky footer (undo/redo, save state, publish).
- Section order: **Template → Color → Background → Typography → Shape & buttons → Product cards → Effects (Aurora) → Advanced**. (Template first because it determines layout/fonts and default colours; colours/background then refine it.)

### 5.2 Surprise me
- Gradient button (pink → violet, per current UI) generates a **harmonious new look**: picks a template, an accent compatible with it, a background from the template's allowed set, and a font pair; never changes products, text or settings.
- **Lock toggles** (🔒 Template, 🔒 Color, 🔒 Background) let the owner keep what they like and randomise the rest.
- Generation rules: contrast ≥ WCAG AA for text/buttons; avoid duplicate of the last 5 looks; weighted by niche (restaurant, boutique, grocery, services) and the logo's colours when available.
- **History strip** of the last 10 looks with Back/Forward and "Pin this look"; a toast offers **Undo**. One click applies; nothing is saved until the owner saves (or autosave draft).

### 5.3 Template gallery
| Aspect | Specification |
|---|---|
| **What a template is** | A complete store look: **layout** (header/hero style, product grid/list/story cards, category navigation), **fonts** (heading/body), default **accent**, default **background**, shapes (radius, shadows), component styles. Matches the helper text: "each template gives your store its own layout and fonts". |
| **Thumbnails** | Real mini-previews rendered with sample products from the store (or niche samples), not abstract swatches; show template name, category and light/dark badge; accent bar at the bottom like the lead-magnet grid. |
| **Grid** | 2 columns in the narrow panel (3–4 in wide mode), virtualised, lazy-loaded WebP/AVIF thumbnails (pre-rendered), selected item with accent outline + ✓, "Current" label. |
| **Browse** | Search; filters by category (Restaurant, Café, Bakery, Boutique, Grocery, Electronics, Salon, Services…), style (Minimal, Bold, Elegant, Playful), tone (Light/Dark), layout (Grid, List, Story); **Favourites**; "Recently used"; "Recommended for {niche}". |
| **Interaction** | Hover/focus (desktop) **temporarily previews** in the live preview (debounced 150 ms, reverts on leave); click/Enter commits; keyboard arrow navigation; roving tabindex; `role="radiogroup"` semantics. |
| **Template switch rules** | Keeps content and settings; keeps a **custom accent** if the owner set one (otherwise adopts the template default); background resets to the template default unless "Keep my background" is on; undo available. |
| **Count/targets** | ≥ 40 templates at launch (restaurant-first), growing; versioned with migration notes; premium/locked templates indicated if plan-based. |

### 5.4 Colour — your store's accent (exact colour)
- **Template default** chip (current) — uses the template's own accent; selected state shows a ✓.
- **Preset swatches** (current set: orange, amber, violet, pink, red, green, teal, blue, purple, near-black) with accessible names and hex tooltips ("Orange #F97316").
- **Exact colour:** a **"+ Custom"** swatch opens a popover with **hex input**, RGB/HSL fields, hue/saturation/lightness picker, **eyedropper** (where supported), and **recent colours**; paste-friendly (`#F97316`, `f97316`, `rgb()`).
- **Brand colours from logo:** "Pick from logo" extracts a 5-colour palette (k-means in OKLCH) from the uploaded logo for one-click selection.
- **Derived palette:** from one accent the system derives hover/active, soft tint, border, focus ring and **on-accent text colour** (black/white chosen by contrast) using OKLCH so tints remain harmonious.
- **Contrast guardrails:** a badge shows contrast for button text and accent-on-background (e.g. "AA ✓ 5.2:1"); failing combinations show a warning and a **"Fix automatically"** option (adjust lightness minimally) — never blocks, but warns before publish.
- **Applies to:** buttons, links, price highlights, badges, selected states, icons, progress bars, PWA theme colour, QR poster and share image.

### 5.5 Background — store canvas
- **Sets the canvas behind everything** (page background, behind cards).
- **Types:** Solid colour (with the same exact-colour picker), **Gradient** (2–3 stops, angle, presets), **Pattern/texture** (dots, grid, paper, none), **Image** (upload/crop with overlay and blur controls), **Template default**.
- **Light/dark awareness:** background luminance automatically switches surfaces/text tokens to maintain contrast ("auto text colour"), with manual override.
- **Aurora background** toggle (same behaviour as the lead-magnet editor): slow-moving glow built from the accent, disabled for `prefers-reduced-motion`.
- **Preview** thumbnails of backgrounds rendered with the current template.

### 5.6 Typography, shape and components
- **Font pairs** (heading/body) from the template plus alternatives; languages (Latin, Devanagari, Bengali, Tamil, etc.) are filtered by coverage; fonts self-hosted/subset for speed and privacy; font size scale (S/M/L).
- **Shape:** corner radius (sharp → pill), shadow depth, border style, spacing density (compact/comfortable).
- **Buttons:** style (solid, outline, soft), size, icon usage ("Add to cart", "Order on WhatsApp"), **WhatsApp CTA button** colour option (brand green or accent).
- **Product cards:** image ratio (1:1, 4:5, 16:9), price/label placement, badge styles (Veg/Non-veg, New, Bestseller), quick-add button.
- **Header/hero:** logo size, banner image/video, announcement bar text (e.g. delivery notice), sticky header toggle.

### 5.7 Live preview
- **Instant restyle** without reload: preview iframe receives **design tokens** via `postMessage` and updates CSS variables (target < 100 ms); template layout switches re-render within 300 ms.
- **Device tabs:** Mobile (default 390 px), Tablet, Desktop; zoom-to-fit; "Open in new tab" and **QR to preview on a phone**.
- **WhatsApp tab:** simulated chat showing how the catalogue, product cards, order buttons and confirmation message appear to the customer, with a note that WhatsApp controls chat visuals (§8) while your store's branding appears on the linked web store, product images, business profile and QR poster.
- **PWA tab:** icon, splash and install banner using the theme colour.
- **Sample data:** uses real products; falls back to niche samples when the catalogue is empty.

### 5.8 Save, publish and propagation
- **Autosave draft** (debounced 1 s) with status "Saving… / Saved / Unsaved changes"; **Publish** applies to the live shop; **Reset to template** and **Revert to published**.
- **Versioning:** keep last 20 appearance versions with restore.
- **Propagation on publish:** shop pages (SSR with CSS variables to prevent flash), PWA manifest `theme_color`/`background_color` and service-worker cache bump, share/OG image regeneration, QR poster colours, email/WhatsApp notification templates' header colour (where used).

---

## 6. Functional requirements

| ID | Requirement |
|---|---|
| AP-1 | The Studio sidebar and Appearance panel have **one scroll region**; every control is reachable by wheel, trackpad, touch, keyboard and a **visible** scrollbar at viewport heights from 480 to 1440 px and browser zoom 80–200 %. |
| AP-2 | No content is clipped or overlapped; sticky header/footer never hide controls; the last control has bottom padding to clear the footer. |
| AP-3 | Appearance sections: Template, Color, Background, Typography, Shape & buttons, Product cards, Effects, Advanced, each linkable via jump chips and anchor URLs (`?section=color`). |
| AP-4 | **Surprise me** randomises template/accent/background/fonts with lock toggles, history, undo and contrast-safe rules. |
| AP-5 | **Template gallery** shows real mini-previews, search/filters, hover preview, keyboard navigation and persistent selection. |
| AP-6 | **Accent colour:** presets + Template default + **custom exact colour** (hex/RGB/HSL, eyedropper, recent colours, logo palette) with contrast feedback and auto-fix. |
| AP-7 | **Background (canvas):** solid, gradient, pattern, image, template default, Aurora toggle; auto light/dark surface switching. |
| AP-8 | **Live preview** restyles in < 100 ms for colour/background changes and < 300 ms for template changes; device and WhatsApp/PWA preview tabs. |
| AP-9 | Appearance state is **draft until published**; version history and restore; revert to published; reset to template. |
| AP-10 | Published appearance propagates to shop, PWA manifest/theme colour, share image and QR poster; caches are invalidated correctly. |
| AP-11 | Accessibility: all controls keyboard operable, labelled, AA contrast, `prefers-reduced-motion` honoured, swatches have names, focus visible. |
| AP-12 | Responsive: desktop side panel, tablet collapsible panel, mobile bottom sheet/full-screen with sticky preview. |
| AP-13 | Telemetry for scroll depth, section usage, template selections, surprise-me usage, contrast warnings, and layout errors (clipping detection). |
| AP-14 | Permissions: only portal owners/agency users with `store.design` can edit; viewers see read-only preview. |
| AP-15 | Frozen/paused portals keep appearance data but cannot publish changes. |

---

## 7. Data model and tokens

```sql
store_templates (
  key TEXT PK, name, category, tags TEXT[], tone TEXT,                 -- light|dark
  thumbnail_url, preview_config JSONB,
  layout JSONB,                                                         -- header/hero, grid, nav styles
  fonts JSONB,                                                          -- {heading, body, scale}
  default_tokens JSONB,                                                 -- accent, background, radius, shadow…
  allowed_backgrounds JSONB, version INT, status, plan_required, sort_order, created_at
);

store_appearance (
  portal_id UUID PK,
  template_key, template_version,
  accent_mode TEXT,                                                     -- template_default|preset|custom
  accent_hex TEXT NULL, accent_name TEXT NULL,
  background JSONB,                                                     -- {type, color, gradient, pattern, image_url, overlay, blur, mode}
  typography JSONB, shape JSONB, buttons JSONB, cards JSONB, header JSONB,
  effects JSONB,                                                        -- {aurora:boolean}
  locks JSONB,                                                          -- surprise-me locks
  derived_tokens JSONB,                                                 -- computed palette cache
  draft BOOLEAN, version INT, updated_by, updated_at, published_version_id
);
store_appearance_versions ( id, portal_id, version, snapshot JSONB, kind, created_by, created_at, restored_from NULL );
store_appearance_favorites ( user_id, template_key );
user_recent_colors ( user_id, colors JSONB, updated_at );
portal_brand_assets ( portal_id, logo_url, extracted_palette JSONB, updated_at );
appearance_telemetry ( id, portal_id, user_id, event, payload JSONB, created_at );
```
**Design tokens (CSS variables)** emitted by the renderer: `--accent`, `--accent-hover`, `--accent-soft`, `--on-accent`, `--bg`, `--surface`, `--text`, `--text-muted`, `--border`, `--radius`, `--shadow`, `--font-heading`, `--font-body`, `--space-density`, plus template-specific tokens. Tokens are pure data → the same tokens style the shop, PWA, share image and QR poster.

---

## 8. WhatsApp store: what Appearance can and cannot style

| Surface | Can Appearance control it? |
|---|---|
| **Web storefront opened from WhatsApp links**, shop link, QR, PWA | **Yes** — full theme (template, colours, background, fonts, components). |
| **WhatsApp business profile** (logo, description, cover) and **catalogue product images** | Partially — Studio guides image sizes/crops and uses brand colours in generated images; the profile itself is managed in WhatsApp. |
| **In-chat message look** (bubbles, catalogue cards, interactive buttons) | **No** — WhatsApp controls rendering; Studio controls text, emoji, button labels and template content (WhatsApp tab explains this). |
| **Order confirmation/receipt images and PDFs** | Yes — generated with the store theme. |
The WhatsApp preview tab must clearly label what is store-themed vs WhatsApp-native to avoid false expectations.

---

## 9. API design

```http
GET   /p/{slug}/studio/appearance                     → draft + published + derived tokens
PUT   /p/{slug}/studio/appearance/draft               → partial updates (validated); returns derived tokens + contrast report
POST  /p/{slug}/studio/appearance/publish             POST …/revert | …/reset-to-template
GET   /p/{slug}/studio/appearance/versions            POST …/versions/{v}/restore
GET   /studio/templates?category=&tone=&q=&layout=    GET /studio/templates/{key}
POST  /p/{slug}/studio/appearance/surprise            { locks } → proposed look (not saved until applied)
POST  /p/{slug}/studio/brand/palette                  { logo_url } → extracted colours
POST  /p/{slug}/studio/appearance/contrast-check      { tokens } → ratios, suggestions
GET/POST /me/recent-colors                             GET/POST /me/template-favorites
GET   /shop/{slug}/theme.css                           (published tokens; cacheable, versioned URL)
```
All writes enforce portal ownership, permission (`store.design`), idempotency (`Idempotency-Key`) and optimistic version checks (409 on conflict).

---

## 10. Frontend implementation

### 10.1 Layout contract (fixes the clipping)
```css
.studio-shell        { display:flex; height:100dvh; min-height:0; }
.studio-sidebar      { display:flex; flex-direction:column; width:var(--sidebar-w); min-height:0; }
.studio-sidebar__hdr { flex:none; }
.studio-scroll       { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain;
                       scrollbar-gutter:stable; scrollbar-width:thin; scrollbar-color:rgba(255,255,255,.35) transparent; }
.studio-scroll::-webkit-scrollbar       { width:10px; }
.studio-scroll::-webkit-scrollbar-thumb { background:rgba(255,255,255,.35); border-radius:8px; border:2px solid transparent; background-clip:padding-box; }
.studio-footer       { flex:none; position:sticky; bottom:0; }
/* accordion: no px max-height, no overflow:hidden on ancestors */
.acc-content         { display:grid; grid-template-rows:0fr; transition:grid-template-rows .2s; }
.acc-open .acc-content { grid-template-rows:1fr; }
.acc-inner           { overflow:hidden; min-height:0; } /* only the inner wrapper clips during animation */
```
Rules: exactly **one** scrolling ancestor per panel; never set `overflow:hidden` on the scroll region's ancestors; use `100dvh`; test with browser zoom and OS "overlay scrollbars".

### 10.2 Components
| Component | Responsibility |
|---|---|
| `StudioSidebar` | Section list, full-height panel navigation, scroll region, sticky header/footer |
| `AppearancePanel` | Section anchors/jump chips, scroll-spy, state wiring |
| `SurpriseMeButton` + `LookHistory` | Generation, locks, history, undo |
| `TemplateGallery` + `TemplateCard` | Virtualised grid, filters, hover preview, keyboard nav |
| `AccentPicker` + `ColorPopover` | Presets, template default, custom hex/HSL, eyedropper, recent, logo palette, contrast badge |
| `BackgroundPicker` | Solid/gradient/pattern/image/template default/Aurora with previews |
| `TypographyPicker`, `ShapeControls`, `ButtonStyleControls`, `ProductCardControls`, `HeaderControls` | Component-level styling |
| `PreviewFrame` | iframe with token `postMessage`, device frames, WhatsApp/PWA tabs, QR |
| `SaveBar` | Autosave state, undo/redo, publish, revert/reset |
| `ContrastReport` | Warnings and "Fix automatically" |

### 10.3 State and performance
- Appearance store (Zustand/Redux) with immutable snapshots for undo/redo; **optimistic** updates; debounced autosave; `postMessage` tokens to preview (no full reload); template thumbnails pre-rendered and CDN-cached; gallery virtualised (render ≤ 24 DOM cards); fonts preloaded for hovered template; avoid re-render of the whole panel on every colour drag (colour drag updates CSS variables directly with `requestAnimationFrame`).
- **Mobile:** panel becomes bottom sheet with drag handle (snap points 40/70/100 %), preview pinned on top; safe-area insets; sheet content has its own visible scroll.

### 10.4 Accessibility
Landmarks and headings per section; swatches are a labelled `radiogroup` with accessible colour names + hex; template cards are radio items with names and states; colour popover traps focus and supports keyboard hue/sat control with numeric inputs; announcements for "Template applied", "Contrast fixed", "Look shuffled"; reduced-motion disables Aurora and animations; scrollable regions have `tabindex="0"` and labelled names so keyboard users can scroll.

---

## 11. Edge cases

| Case | Behaviour |
|---|---|
| Very short viewports (≤ 500 px height) or 200 % zoom | Sticky footer collapses to icon bar; header compresses; content remains fully scrollable |
| OS overlay scrollbars hidden by default | Custom thin scrollbar remains visible on hover **and** subtle scroll shadows/jump chips show more content |
| Template changes while custom accent set | Accent preserved (unless "Template default"); contrast re-checked; warning if failing |
| Custom colour fails contrast on both light/dark surfaces | Show warning + auto-fix suggestion; allow override with confirmation; block publish only for unreadable button text (< 3:1) |
| Background image makes text unreadable | Auto overlay suggestion; contrast preview over image; warning |
| Logo missing/invalid for palette extraction | Fallback to template palette with message |
| Empty catalogue | Preview uses niche sample products labelled "Sample" |
| Two users editing | Optimistic version check; "Updated by …" prompt to reload/merge |
| Published theme vs PWA cache | Service worker version bump; users see update prompt; stale CSS avoided via versioned `theme.css` URL |
| Non-Latin names/fonts | Font fallback stack with language coverage check; warn if template font lacks glyphs |
| RTL languages | Mirror layouts via logical CSS properties; template flag `rtl_supported` |
| Surprise me suggests unsuitable look for niche | Weighted by niche; "Don't show again" for a template; locks available |
| Plan-limited templates | Locked badge with upgrade; preview allowed, publish blocked |
| Network failure during autosave | Local draft preserved, retry with backoff, banner "Offline — changes saved on this device" |
| Frozen/paused portal | Read-only appearance with explanation and Pay/Resume action |

---

## 12. Testing plan

- **Layout/scroll regression (highest priority):** Playwright tests at 1920×1080, 1366×768, 1280×720, 1024×768, 768×1024, 390×844, 360×640 and zoom 80/100/150/200 %; assert the scroll region exists, the **last control in Appearance is reachable and fully visible**, no overlapping rows (bounding-box checks), scrollbar visible (computed style + screenshot diff), wheel/touch/keyboard scrolling work, sticky footer doesn't cover the last item. Run in Chromium, Firefox, WebKit and on real iOS/Android devices.
- **Visual regression:** every template × 3 accents × light/dark backgrounds × mobile/desktop (sampled nightly, full weekly); preview vs published parity.
- **Functional:** exact hex entry (valid/invalid/short forms), eyedropper fallback, recent colours, logo palette extraction, contrast badge accuracy, auto-fix behaviour, template hover preview and revert, Surprise me with locks/history/undo, background types, Aurora toggle, autosave/publish/revert/restore, PWA/OG propagation.
- **Accessibility:** axe checks, keyboard-only walkthrough, screen-reader announcements, contrast of the panel itself, reduced motion.
- **Performance:** colour drag at 60 fps, preview update < 100 ms (colour) / < 300 ms (template), gallery scroll with 100+ templates, memory leaks across 200 template hovers.
- **Compatibility:** Safari `dvh`/scrollbar quirks, Firefox scrollbar colours, Android Chrome address-bar resizing, high-DPI.
- **Security:** sanitise uploaded images (re-encode, strip metadata), validate tokens server-side (no CSS injection through colour/gradient/font fields), restrict external font URLs.

---

## 13. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **S0 — Diagnose & hotfix** | Reproduce, identify root cause, single scroll region, visible scrollbar, jump chips, dev-indicator fix, regression tests | 2–3 days |
| **S1 — Appearance IA & panel** | Full-height panel navigation, sticky header/footer, sections order, bottom-sheet on mobile, anchors/scroll-spy | 1 week |
| **S2 — Colour & background** | Accent picker with exact colour (hex/HSL, eyedropper, recent), derived palette + contrast tools, background types, Aurora toggle | 1.5 weeks |
| **S3 — Template engine & gallery** | Template schema/tokens, renderer, 40+ templates, gallery with real previews, filters, hover preview, keyboard nav | 2.5 weeks |
| **S4 — Surprise me** | Generator rules, locks, history/undo, niche weighting, logo-aware palettes | 1 week |
| **S5 — Live preview** | Token `postMessage`, device frames, WhatsApp and PWA tabs, QR preview | 1 week |
| **S6 — Persistence & propagation** | Draft/publish/versions, SSR theme CSS, PWA/OG/QR propagation, cache invalidation, permissions | 1 week |
| **S7 — Typography/shape/components** | Font pairs & language coverage, shape controls, buttons, product cards, header/hero options | 1.5 weeks |
| **S8 — QA & hardening** | Cross-browser/device matrix, a11y, performance, telemetry, docs, rollout behind feature flag | 1.5 weeks |
| **Total** | | **≈ 11–12 engineer-weeks; ≈ 6–7 calendar weeks with 2 engineers + designer part-time (hotfix S0 ships first)** |

Recommended order: **S0 → S1 → S2 → S3 → S5 → S4 → S6 → S7 → S8**.

---

## 14. Acceptance criteria

1. **Scrolling works:** in Store Studio ▸ Appearance the user can scroll from **Surprise me** down to the **Template** list and the last control, using mouse wheel, trackpad, touch, keyboard (`Tab`, `PageDown`, `End`) and a **visible** scrollbar, at 1366×768, 1440×900 and 360×640, and at 80–200 % zoom; nothing is clipped or overlapped.
2. Jump chips (Template · Color · Background · Typography…) scroll to the correct section and highlight the active one.
3. The **template gallery** shows real mini-previews with name/category/tone, supports search/filters, hover preview and keyboard selection, and the selected template restyles the preview instantly (< 300 ms).
4. The **accent colour** can be chosen from presets, **Template default**, or an **exact custom colour** (hex/RGB/HSL, eyedropper where supported, recent colours); contrast ratio is shown and low-contrast choices warn with an auto-fix option.
5. **Background — Store canvas** supports solid, gradient, pattern, image and template default, plus the **Aurora** toggle; text/surface tokens adapt automatically.
6. **Surprise me** produces a harmonious look, respects locks, supports Undo and a history strip, and never changes products/content.
7. Changes autosave as drafts; **Publish** updates the live shop, PWA theme colour, share image and QR poster; **Revert/Reset/Restore version** work.
8. The WhatsApp preview tab clearly distinguishes store-themed surfaces from WhatsApp-native rendering.
9. Accessibility checks pass (keyboard-only completion of "choose template → set exact colour → set background → publish"; screen-reader labels; AA contrast; reduced motion).
10. Telemetry shows zero "clipped content" layout errors and ≥ 95 % of sessions reaching the Template section within one scroll gesture set during pilot.

---

## 15. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Nested scroll/overflow regressions return | Users blocked again | Layout contract, CI scroll tests across viewports, lint rule against `overflow:hidden` on scroll ancestors |
| Template count/maintenance | Design debt | Token-based templates, shared components, versioning, automated visual regression |
| Poor colour choices harming readability/conversion | Lower sales | Contrast guardrails, auto-fix, niche-aware Surprise me, warnings before publish |
| Performance of thumbnails/previews | Slow panel | Pre-rendered thumbnails, virtualisation, CSS-variable updates, CDN caching |
| Expectation mismatch about WhatsApp chat styling | Support tickets | Clear labelling in preview and docs (§8) |
| Font licensing/privacy | Legal/UX | Self-host open-licence fonts, subset, no third-party requests by default |
| Caching issues after publish | Stale looks | Versioned theme URLs, service-worker bump, cache purge on publish |

---

## 16. Open decisions

1. **Panel pattern:** full-height sliding panel (proposed) vs keeping the accordion with an internal scroll area.
2. **Template count and ownership:** launch with how many templates; who designs them; niche-specific vs generic.
3. **Custom CSS/advanced theming** for agencies: allowed or token-only.
4. **Image backgrounds:** allowed in v1 (with overlay/contrast checks) or later.
5. **Premium templates/plan gating** and whether Surprise me may select premium looks for preview.
6. **Logo palette extraction** in v1 vs later; fallback behaviour.
7. **Font sources:** curated self-hosted set only, or Google Fonts proxy; Indic language coverage requirements.
8. **WhatsApp-native styling:** whether to generate branded product images/banners for the catalogue automatically.
9. **Per-page appearance** (e.g. different checkout look) vs a single store theme.
10. **Dark mode for customers** (follow device setting) in addition to the owner-chosen canvas.
11. **Shared theme engine** with the lead-magnet Design tab (single component library) vs separate implementations.

---

*Evidence note: derived from the two screenshots provided (Store Studio sidebar with the Appearance section clipped at "Background — Store Canvas", the Surprise me button, accent swatches and helper text; and the lead-magnet Design tab used as the reference for scrolling, accent selection and template grid) and the product owner's request to make the Appearance panel scrollable so users can choose the theme and exact theme colour. Root causes in §4 are hypotheses to confirm by inspecting the live DOM/CSS; schemas, endpoints and estimates are proposals to validate with engineering.*
