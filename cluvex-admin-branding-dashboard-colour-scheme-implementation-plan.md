# Adoll — Admin Settings ▸ Branding: Dashboard Colour & Background Scheme
### Implementation Plan (plan only — no code) · v1.0

**Scope:** In **Admin Settings ▸ Branding**, let the Admin (a) change the **dashboard accent colour** and (b) pick a **dashboard background colour scheme** from a catalogue of dark and light schemes, with live preview, draft → publish, and white-label inheritance.
**Consistent with:** Master Plan v2.2 §5.3-DS (design tokens, accent system, Aurora), Store Studio Appearance plan (token / derived-palette / contrast approach), Client Portals plan.
**Out of scope:** Changing layout, fonts, or page-builder templates (those stay in Lead Magnets / Store Studio). Per-end-customer theming of public pages.

---

## 1. Purpose & Evidence

The Lead Magnet **Design** tab already proves the interaction model the Admin expects: a **row of accent swatches**, a **template grid of background looks**, and an **Aurora background** toggle, with an instant preview. Branding should reuse that mental model for the *dashboard itself*.

| # | Evidence in screenshots | What it tells us |
|---|---|---|
| E1 | Design tab: 10 accent swatches (purple, pink — selected, red, orange, yellow, green, teal, blue, violet, near-black) | Accent is an independent choice, 10 presets |
| E2 | ~100 template thumbnails in a 4-column grid: dark navy-grid, dark green-grid, maroon/burgundy, charcoal-grid, navy→violet, deep teal, plus light white, cream, peach/blush, mint, lavender; also gradients, sunbursts, textures | Backgrounds fall into families: **dark-solid/grid, dark-gradient, light-solid, light-pastel, decorative** |
| E3 | Same accent (pink bar) rendered on every thumbnail | Accent is **decoupled** from background |
| E4 | Aurora toggle: "Slowly shifting colour glow built from your accent… calms down for visitors who prefer reduced motion" | One shared glow layer, accent-driven, motion-safe |
| E5 | Preview pane: same content shown on lime-green, dark-maroon-glow and pink-blush backgrounds; card and text colours flip with the background | Text/panel colours must be **derived per scheme**, not fixed |
| E6 | Console chrome (Client Portals, Store Studio): near-black `#0A0A0F`, charcoal panels `#111114`/`#111118`, violet→indigo primary buttons, pink→violet gradient "Surprise me", blue "Save & Publish" | Current dashboard = our **default scheme "Midnight"** |
| E7 | Store Studio Appearance: "Template default" chip + 9 coloured dots; "Surprise me" button | Reuse "Default" chip and a "Surprise me" shuffle in Branding |

---

## 2. Product Requirements

**Functional**
- **FR-1** Accent colour: 10 presets + "Default" chip + **custom hex** (picker + hex input) + optional **gradient accent** (accent → secondary).
- **FR-2** Background scheme gallery: 12 launch schemes (7 dark, 5 light), grouped by tabs *All · Dark · Light*; each card shows a **miniature dashboard thumbnail** rendered in that scheme with the currently chosen accent (as the Design tab does).
- **FR-3** Aurora background toggle + intensity (Off / Subtle / Normal); disabled automatically when the user prefers reduced motion.
- **FR-4** **Live preview**: a miniature dashboard (sidebar, income card, buttons, table, form fields, toasts) updating instantly; plus "Preview on real dashboard" which applies the draft to the Admin's own session only.
- **FR-5** **Surprise me**: random *valid* (contrast-passing) accent + scheme pair.
- **FR-6** **Mode behaviour:** Scheme is either *Fixed* (always dark or light) or *Follow system* (a paired dark + light scheme chosen by Admin).
- **FR-7** **Draft → Publish → Rollback**; every publish creates a version; Admin can restore any of the last 20.
- **FR-8** **Scope control:** apply to *Admin console only*, or *Admin + Reseller dashboards*, or *Admin + Reseller + Client Portals*. Resellers may be allowed or forbidden to override (toggle).
- **FR-9** **Reset to Adoll default** (Midnight + Pink `#EC4899`).
- **FR-10** **Per-user preference** (optional, if Admin allows): any user can pick light/dark within Admin's allowed schemes.

**Non-functional**
- **NFR-1** No flash of wrong theme (FOUC) on load.
- **NFR-2** Theme switch < 100 ms, no layout shift, no full reload.
- **NFR-3** WCAG 2.2 AA: text ≥ 4.5:1, UI components ≥ 3:1 — enforced by the system, not left to the Admin.
- **NFR-4** Only **admin-level roles** can publish; all changes audited.

---

## 3. Generated Colour Scheme (derived from the screenshots)

### 3.1 Design principle
Three independent layers, exactly as in §5.3-DS:

1. **Scheme** (background family) → sets surfaces, borders, text.
2. **Accent** → sets primary buttons, links, focus, selected states, charts.
3. **Aurora** → optional glow, built from the accent.

Semantic colours (**success `#22C55E`, warning `#EAB308`, danger `#EF4444`, info `#3B82F6`**) never change with accent — same rule as the Store Studio plan.

### 3.2 Scheme catalogue (launch set)
Each scheme was derived from a template family seen in the grid. All text ratios below were **computed** (WCAG relative-luminance formula), not estimated.

| id | Name | Mode | Source family in screenshots | base (page) | panel | elevated | border | text | text-2 | text/panel | text-2/panel |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `midnight` | **Midnight (default)** | dark | Near-black solid; current console | `#0A0A0F` | `#111114` | `#18181E` | `#26262E` | `#F4F4F8` | `#A1A1AA` | 17.2:1 | 7.4:1 |
| `navy-grid` | Navy Grid | dark | Dark navy grid / navy→violet | `#0A1020` | `#101A30` | `#16223D` | `#223152` | `#F1F5FF` | `#A3B0CC` | 15.9:1 | 8.0:1 |
| `forest-grid` | Forest Grid | dark | Dark green grid | `#08120D` | `#0E1B14` | `#14261C` | `#1F3A2B` | `#EFFAF3` | `#9DB8A8` | 16.6:1 | 8.3:1 |
| `burgundy` | Burgundy | dark | Maroon / burgundy | `#14080C` | `#1E0E14` | `#2A141C` | `#43202D` | `#FFF1F4` | `#C4A3AC` | 17.0:1 | 8.1:1 |
| `charcoal-grid` | Charcoal Grid | dark | Near-black charcoal grid | `#0E0F12` | `#16181C` | `#1E2126` | `#2C3037` | `#F3F4F6` | `#A1A6AF` | 16.2:1 | 7.3:1 |
| `violet-night` | Violet Night | dark | Purple / indigo gradient | `#0D0A1C` | `#151129` | `#1D1838` | `#2E2757` | `#F3F0FF` | `#ABA3CC` | 16.4:1 | 7.7:1 |
| `teal-deep` | Teal Deep | dark | Deep teal / cyan glow | `#06141A` | `#0C1F27` | `#132B35` | `#1E4150` | `#ECFBFF` | `#98B9C4` | 16.0:1 | 8.1:1 |
| `pure-white` | Pure White | light | White solid | `#F7F7FB` | `#FFFFFF` | `#F1F1F7` | `#E3E3EC` | `#14141A` | `#5B5B6B` | 18.3:1 | 6.7:1 |
| `cream` | Cream | light | Cream / sand | `#FBF6EC` | `#FFFDF7` | `#F3EBDB` | `#E6DAC3` | `#241C0F` | `#6B5E48` | 16.5:1 | 6.2:1 |
| `blush-peach` | Blush Peach | light | Peach / pink blush | `#FFF1EC` | `#FFFAF8` | `#FFE4DA` | `#F5CDBF` | `#2A1510` | `#7A5448` | 16.7:1 | 6.4:1 |
| `mint` | Mint Fresh | light | Mint / pale green | `#EEFBF4` | `#FAFFFC` | `#DDF5E8` | `#BFE6D1` | `#0F2218` | `#4A6B5A` | 16.5:1 | 5.9:1 |
| `lavender` | Lavender Mist | light | Lavender / pale violet | `#F4F0FF` | `#FCFAFF` | `#EAE3FF` | `#D5C9F5` | `#1A1233` | `#5E5480` | 17.2:1 | 6.6:1 |

> The exact hex values are **proposed**, sampled by eye from thumbnails. Step 1 of delivery is a design sign-off where a designer picks final values from the live Design tab (colour-picker on the real thumbnails); contrast must then be re-run (§12).

**Not in launch set (by design):** loud/saturated looks seen in the grid (lime, orange, sunburst, textured, rainbow). They are fine for *public landing pages* but poor for a daily-use admin dashboard (eye strain, low contrast for data tables). They may later ship as a "Decorative" tab limited to the sidebar/header area.

### 3.3 Accent presets
Same 10 as the Design tab. Computed results:

| Accent | Hex | Text on accent (button label) | Ratio | Accent vs dark panels (UI, ≥3:1) | Accent vs light panels |
|---|---|---|---|---|---|
| Purple | `#8B5CF6` | near-black `#0A0A0F` | 4.7:1 | 4.0–4.5 ✔ | 4.1–4.2 ✔ |
| **Pink (default)** | `#EC4899` | near-black | 5.6:1 | 4.8–5.3 ✔ | 3.4–3.5 ✔ (borderline) |
| Red | `#EF4444` | near-black | 5.2:1 | 4.5–5.0 ✔ | 3.6–3.8 ✔ |
| Orange | `#F97316` | near-black | 7.0:1 | 6.0–6.7 ✔ | **2.7–2.8 ✘** |
| Yellow | `#EAB308` | near-black | 10.3:1 | 8.8–9.8 ✔ | **1.8–1.9 ✘** |
| Green | `#22C55E` | near-black | 8.7:1 | 7.4–8.3 ✔ | **2.2–2.3 ✘** |
| Teal | `#14B8A6` | near-black | 7.9:1 | 6.8–7.6 ✔ | **2.4–2.5 ✘** |
| Blue | `#3B82F6` | near-black | 5.4:1 | 4.6–5.1 ✔ | 3.5–3.7 ✔ |
| Violet | `#A855F7` | near-black | 5.0:1 | 4.3–4.8 ✔ | 3.8–4.0 ✔ |
| Near-black (neutral) | `#111114` | white | 18.8:1 | **~1.0–1.1 ✘ (invisible on dark)** | 18+ ✔ |

**Findings that drive the design:**
1. **On light schemes** orange, yellow, green, teal fail 3:1 as UI colour → the engine must use an **`accent-strong`** (darkened) variant on light schemes. Computed darkened values reaching ≥ 4.5:1 on white: purple `#8558EC`, pink `#CA3D83`, red `#D73D3D`, orange `#BD5710`, yellow `#916E04`, green `#17853F`, teal `#0E8477`, blue `#3372D8`, violet `#9A4EE3`.
2. **Near-black accent on a dark scheme** is invisible → engine auto-swaps to a light neutral (`#E4E4EA`) on dark schemes.
3. **Button label colour** is chosen by the engine (higher contrast of white vs near-black). For pink/purple/violet/blue this gives *near-black*, which differs from today's white-on-pink look. See **Open Decision D1**.

### 3.4 Token set (CSS custom properties, extends §5.3-DS)
| Group | Tokens |
|---|---|
| Surfaces | `--bg-base`, `--bg-panel`, `--bg-elevated`, `--bg-overlay`, `--bg-input`, `--bg-hover` |
| Lines | `--border`, `--border-strong`, `--ring` (focus) |
| Text | `--text-primary`, `--text-secondary`, `--text-muted`, `--text-disabled`, `--text-on-accent` |
| Accent | `--accent`, `--accent-strong`, `--accent-hover`, `--accent-soft` (12% tint), `--accent-glow`, `--accent-gradient-from/to` |
| Semantic | `--success`, `--warning`, `--danger`, `--info` (+ `-soft`) |
| Effects | `--shadow-card`, `--aurora-opacity`, `--grid-line` (for grid schemes) |
| Charts | `--chart-1…8` derived from accent + fixed hue rotations |

Rules: `--accent-soft` = accent at 12 % over panel; `--accent-hover` = ±8 % lightness; `--grid-line` = border at 40 % (used only by *-grid* schemes as a subtle CSS pattern, no images).

---

## 4. User Experience — Admin Settings ▸ Branding

### 4.1 Layout
Branding gets three collapsible sections (same accordion style as Store Studio, one scroll region — reuse the **single-scroll-region CSS contract** from the Store Studio Appearance plan so the "scrollbar not visible" defect cannot recur):

1. **Identity** *(existing)* — brand name, logo, favicon.
2. **Dashboard colour** — Accent row · custom hex · gradient toggle · "Default" chip · "Surprise me".
3. **Dashboard background** — *All / Dark / Light* tabs · scheme grid (4 columns, thumbnails like E2) · Aurora toggle + intensity · Mode behaviour (Fixed / Follow system).

Right-hand side (or below on narrow screens): **Live preview** (collapsible, same left/right collapse pattern as the builder) with *Desktop / Mobile* switch and "Preview on my dashboard".

Footer bar (sticky): **Draft** badge · **Reset to default** · **Discard** · **Publish**.

### 4.2 Interaction flow
1. Admin opens Branding → sees current published scheme selected (ring around thumbnail + "Live" tag).
2. Clicking an accent or scheme updates the **draft** and live preview instantly.
3. The engine silently corrects unsafe combinations (darkens accent on light, lightens neutral on dark) and shows a small note: *"Adjusted for readability"* with a *Details* tooltip.
4. If the Admin types a custom hex that cannot be made safe even after adjustment (e.g. extremely pale on light), show an inline error with a suggested nearest safe colour — one-click apply.
5. **Publish** → confirmation dialog stating scope ("Applies to Admin + Reseller dashboards") → success toast → all active sessions refresh tokens within 60 s (see §7.4).
6. **Rollback** from *Version history* drawer.

### 4.3 States
Loading skeleton · empty (first visit = Midnight/Pink) · draft-unsaved warning on leave · publish-failed with retry · offline (preview works, publish disabled) · permission-denied (read-only view with explanation).

### 4.4 Accessibility of the picker itself
Swatches are radio buttons with names ("Pink, selected"); keyboard arrows move between them; scheme cards are a radiogroup; preview region is `aria-live="polite"` for the *Adjusted for readability* note; Aurora respects `prefers-reduced-motion` (forced off, toggle shows "Reduced motion is on").

---

## 5. Architecture

### 5.1 Token pipeline
```
Branding draft (scheme id + accent + aurora + mode)
        │
        ▼
Theme Engine (shared package, runs in browser AND server)
   1. load scheme base tokens
   2. derive accent set (strong / hover / soft / glow) in OKLCH
   3. choose text-on-accent
   4. contrast gate (reject / auto-adjust)
   5. emit flat token map  ──►  CSS variables  +  JSON snapshot
```
The same engine runs server-side on **publish** (authoritative result, stored) and client-side for **preview** (identical output → no preview/publish drift). Unit tests pin outputs.

### 5.2 Delivery to the page (no flash)
- Published tokens are stored as a **pre-rendered CSS string** per organisation/version (≈ 1–2 KB).
- Injected as an inline `<style id="brand-tokens">` in the HTML `<head>` by the server (SSR) → correct colours on first paint.
- A tiny inline script sets `data-theme="light|dark"` before paint for *Follow system* mode (reads `prefers-color-scheme` + user override from `localStorage`, wrapped in try/catch).
- Components use **only tokens** (no hard-coded hex). A lint rule (stylelint / ESLint) flags raw colours in app code outside the token file.

### 5.3 Tailwind integration
Map Tailwind colour names to the CSS variables (e.g. `bg-panel`, `text-primary`, `border-subtle`, `accent`) via the theme config so existing utilities keep working; migration is mechanical (see Phase 2).

### 5.4 Aurora
One fixed, `pointer-events:none` layer behind content; two or three blurred radial gradients from `--accent-glow`; animated with `transform`/`opacity` only; paused when tab hidden; disabled under reduced motion. Intensity maps to opacity (`0 / 0.10 / 0.18` — to be tuned visually).

### 5.5 Inheritance (white-label chain)
`Adoll platform default → Admin organisation branding → Reseller branding (if allowed) → Client Portal (if allowed) → User preference (light/dark only)`.
Resolution is "nearest defined wins" per field; locked fields (set by Admin as *Enforced*) cannot be overridden below. Cache the resolved result per (org, scope).

---

## 6. Data Model

| Table | Key columns |
|---|---|
| `branding_schemes` *(catalogue, platform-managed)* | `id` (slug), `name`, `mode` (dark/light), `tokens` (JSON), `family`, `sort`, `is_active`, `min_plan` |
| `org_branding` | `org_id` PK, `published_version_id`, `draft` (JSON), `updated_by`, `updated_at` |
| `org_branding_versions` | `id`, `org_id`, `scheme_id`, `scheme_dark_id` (nullable), `accent`, `accent_gradient_to` (nullable), `aurora` (off/subtle/normal), `mode_behaviour`, `scope` (admin / +reseller / +client), `allow_override` bool, `tokens_css` (text), `tokens_json`, `checksum`, `created_by`, `created_at`, `note` |
| `user_theme_pref` | `user_id`, `mode` (system/light/dark), `scheme_id` (nullable) |
| `audit_log` *(existing)* | action `branding.publish` / `branding.rollback` / `branding.reset`, before/after version ids, IP, actor |

Notes: keep the existing `organizations.primary_color` as a **read-through default** (migrate to `accent` on first publish; do not drop until Phase 5). Versions are immutable; `published_version_id` is the only pointer that changes. Keep last 20 versions per org, prune older.

---

## 7. API (REST, versioned)

| Method & path | Purpose | Permission |
|---|---|---|
| `GET /v1/branding/schemes` | Catalogue (cacheable, ETag) | any admin |
| `GET /v1/branding` | Draft + published + resolved tokens | admin |
| `PUT /v1/branding/draft` | Save draft (validates & returns derived tokens + contrast report) | `branding.write` |
| `POST /v1/branding/preview-token` | Short-lived token to preview draft on own session | `branding.write` |
| `POST /v1/branding/publish` | Publish draft (idempotency key required) | `branding.publish` |
| `GET /v1/branding/versions` · `POST /v1/branding/rollback/{id}` | History / restore | `branding.publish` |
| `POST /v1/branding/reset` | Back to Adoll default | `branding.publish` |
| `GET /v1/theme/resolved?scope=` | Resolved CSS for a runtime (used by SSR & client refresh) | session |
| `PUT /v1/me/theme` | User light/dark preference | any user |

Validation (server-side, authoritative): scheme id exists and is active; accent matches `#RRGGBB`; contrast gate passes after adjustment; scope allowed for the plan; payload size cap.
Errors use the platform's standard envelope; contrast failures return `422` with `suggested_accent`.

### 7.4 Propagation
After publish: bump `branding_epoch` in Redis for the org → clients poll `GET /v1/theme/resolved` with `If-None-Match` every 60 s and on tab focus; also push via the existing realtime channel if available. SSR picks up the new CSS immediately on next navigation. CDN caches keyed by `checksum`.

---

## 8. Frontend Work

- **Shared package `@adoll/theme`:** scheme definitions, OKLCH helpers, contrast calculator, engine, snapshot tests.
- **Branding screen:** accent row, hex input (with debounce + validation), scheme grid (virtualised not needed at 12–20 items), tabs, Aurora controls, Mode behaviour, preview component, version drawer.
- **Mini-dashboard preview component** (pure presentational, driven by token map via inline CSS variables on its root → isolated from the real page).
- **Global:** `ThemeProvider` (reads resolved tokens, user pref), SSR `<style>` injection, pre-paint script.
- **Token migration:** replace hard-coded colours in shell (sidebar, header, cards, tables, forms, modals, toasts, charts). Do **shell + 10 most-used components first**, then the long tail behind a lint warning (not error) until Phase 5.
- **Images/logos:** brand logo needs a *light* and *dark* variant, or an automatic fallback (CSS filter / tinted container) — add an optional second logo upload to Identity.
- **Charts:** colour from `--chart-n`; verify legibility on both modes.
- **Third-party widgets** (date pickers, rich text, embeds): list them in Phase 1 and decide per widget: theme via variables, wrap in an always-light container, or restyle.

---

## 9. Security, Permissions & Governance

- New permissions `branding.read / write / publish`; default: **Owner/Admin = all**, Manager = read.
- Publish requires re-authentication if the last auth > 15 min (optional, off by default).
- **Content safety:** accent is validated as hex only; no free CSS or image URLs accepted (prevents CSS injection / tracking pixels).
- Audit every publish/rollback/reset; show "Last changed by … on …" in the UI.
- Rate limit publish (e.g. 10 / hour / org).
- Reseller branding may only use the **catalogue**, never custom CSS.
- Logs avoid storing PII; only ids and hex values.

---

## 10. Telemetry

Events: `branding_opened`, `accent_changed` (preset/custom), `scheme_selected` (id), `aurora_toggled`, `surprise_me_used`, `preview_on_dashboard`, `contrast_adjusted` (accent, scheme), `publish_success/fail`, `rollback`. Dashboards: adoption of each scheme, % of orgs on defaults, publish failure rate, theme-related support tickets.

---

## 11. Phased Delivery

| Phase | Deliverable | Est. |
|---|---|---|
| **0 — Design sign-off** | Final scheme hex values sampled from real thumbnails; light-mode design review of 8 key screens; logo variant decision | 3–4 d |
| **1 — Theme engine & tokens** | `@adoll/theme` package, token set, contrast gate, snapshot tests, Tailwind mapping | 5–6 d |
| **2 — Shell migration** | Sidebar, header, cards, buttons, inputs, tables, modals, toasts on tokens; no visual change at Midnight/Pink (visual-regression baseline) | 6–8 d |
| **3 — Backend** | Tables, APIs, versioning, audit, SSR CSS injection, propagation | 5–6 d |
| **4 — Branding UI** | Accent, scheme gallery, Aurora, preview, drafts, publish, history | 6–8 d |
| **5 — Inheritance & long tail** | Reseller/Client scope, override rules, user pref, remaining components, lint to error | 5–7 d |
| **6 — QA & rollout** | Accessibility audit, cross-browser, performance, staged rollout behind a flag | 4–5 d |
| **Total** | | **≈ 5–6 weeks, 1 FE + 1 BE + part-time designer/QA** |

Estimates are planning figures, not commitments.

---

## 12. Testing & Acceptance Criteria

**Automated**
- Engine snapshot tests for all 12 schemes × 10 accents (120 combos): every combo outputs text ≥ 4.5:1, UI ≥ 3:1 (after adjustment).
- Visual-regression screenshots of 8 key screens × 4 representative schemes.
- API tests: validation, permissions, idempotent publish, rollback, version pruning.
- E2E: change accent → publish → second browser session updates within 60 s.

**Acceptance criteria**
- **AC-1** Admin can change accent and background scheme and see the preview change in < 100 ms.
- **AC-2** Publishing applies to the chosen scope; unpublished drafts never leak to other users.
- **AC-3** No flash of the wrong theme on hard refresh (verified with throttled network).
- **AC-4** Every scheme/accent combo passes AA after engine adjustment; the UI tells the Admin when a colour was adjusted.
- **AC-5** Reset restores Midnight + Pink exactly (pixel-identical to the pre-migration baseline).
- **AC-6** Rollback to any of the last 20 versions works and is audited.
- **AC-7** With *reduced motion* the Aurora is off and animations are absent.
- **AC-8** Reseller cannot override fields the Admin marked *Enforced*.
- **AC-9** Keyboard-only and screen-reader users can complete the whole flow.
- **AC-10** Lighthouse performance score unchanged (±2) vs baseline.

---

## 13. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Hard-coded colours scattered in legacy components → patchy light mode | Broken screens | Lint rule, phased migration, light mode flagged "Beta" until Phase 5 |
| Light schemes expose low-contrast icons/logos | Poor UX | Dual logo, icon tokens, visual-regression on light |
| Brand colours clash with semantic colours (e.g. red accent vs danger red) | Confusion | Danger stays `#EF4444`; red accent shows a hint to use another; destructive buttons keep an icon + label |
| Preview and real UI drift | Trust | Same engine on both sides, snapshot tests |
| Too many options overwhelm Admin | Low adoption | 12 curated schemes only; "Surprise me"; sensible default |
| Third-party widgets ignore variables | Ugly islands | Inventory in Phase 0/1, wrap or restyle |
| Cached CSS after rollback | Stale colours | Checksum-keyed CDN URLs + epoch bump |

---

## 14. Open Decisions

| # | Question | Recommended default |
|---|---|---|
| D1 | Button label colour: strictly highest-contrast (near-black on pink) vs. today's white-on-pink with "large/bold text" 3:1 rule | Keep **white on pink/purple/violet/blue for bold ≥ 14 px labels** only if design approves; otherwise engine's near-black. Needs a designer call |
| D2 | Allow resellers to override Admin branding? | Off by default; per-org toggle |
| D3 | Include decorative/loud schemes (lime, sunburst) as a restricted tab? | Not at launch |
| D4 | Custom accent *gradient* at launch or later? | Later (Phase 5) if time-boxed |
| D5 | Does the scope include Client Portals' owner dashboards (the Store Studio shell)? | Yes, opt-in via scope selector |
| D6 | Per-user light/dark override allowed by default? | Yes, within Admin's chosen scheme pair |
| D7 | Plan gating (e.g. some schemes only on higher plans)? | No gating at launch; column `min_plan` reserved |

---

## 15. Evidence Note

Colours in §3.2 are **visually estimated** from the template-grid thumbnails and console screenshots (the hex values for pink `#EC4899`, near-black `#0A0A0F` and the 9 accent presets match values recorded in earlier plans). All contrast ratios and the darkened light-mode accent shades were **calculated** with the WCAG 2.x relative-luminance formula. Final hex values must be confirmed in Phase 0 against the real UI. No source code was inspected; stack assumptions (React/Next.js, Tailwind with CSS variables, NestJS, PostgreSQL, Redis) follow the earlier plans.
