# Implementation Plan — Landing Page Builder: Reliable Drag & Drop, Collapsible Left/Right Panels, Design & Preview Modes

**Product:** Adoll / Cluvex Reselling Platform (Business Suite)
**Module:** Lead Magnets → Custom Design Landing Page Builder (workspace layer)
**Version:** 1.0
**Last updated:** October 26, 2026
**Builds on:** `adoll-landing-page-funnel-builder-implementation-plan.md` (§5.1 editor layout, §5.2 canvas interactions, §5.6 responsive, §7 architecture)

---

## 1. Purpose

The builder already exists in the product (element library on the left, page canvas in the middle, Content / Style / Advanced inspector on the right). This plan makes it **dependable and roomy to work in**:

1. **Drag and drop that works properly** — every drag from the library, the canvas and the layers tree lands where the user expects, on every device size, zoom level and panel state.
2. **Collapsible left and right panels** (plus the app navigation) so the user can give the canvas the full width to **design**, and switch to a clean **preview** to check the result.
3. A **true-width canvas** with zoom-to-fit, so "Editing Desktop" really shows the desktop layout instead of a squeezed, mobile-looking column.

---

## 2. Evidence from the current screen

| Observation | Meaning / risk | Addressed in |
|---|---|---|
| Left panel: **Search elements**, groups **LAYOUT** (Section (boxed), Row · 1–6 columns), **TEXT** (Headline, Sub-headline, Paragraph, Bullet list), **BUTTONS & LINKS** … | Tiles must be draggable (and clickable) with correct drop rules. | §5, §6 |
| Canvas shows page at a narrow width (headline wraps like a phone) while the label says **"Editing Desktop"** | The canvas width is limited by the available space instead of rendering the device's true width and scaling to fit. | §4.4 |
| Top breadcrumb: `magnet/opt-in` · **Domain** · `subheadline · Editing Desktop`; selected sub-headline has a dashed pink outline | Good selection feedback; breadcrumb should be clickable (select parent). | §6.4 |
| Right panel: tabs **Content / Style / Advanced**, **Text** field, only a **Duplicate element** action | Missing move / delete / save-as-asset actions and no on-canvas toolbar. | §6.4 |
| Right panel footer: **STARTER DESIGN** swatches (Navy → Violet, Solid Dark, Pink → Blush, **Plum Pink**) with "Restyles every page (plan §5.5 global styles)" | Global style presets live at the bottom of the inspector and are partly cut off; move to a dedicated "Global styles" section/tab. | §7.3 |
| Form shows **"Pipeline required — link a pipeline before publishing (lead capture is disabled)"** | Keep; ensure the banner is not draggable/selectable as page content and survives preview mode as a non-blocking notice. | §8 |
| App sidebar (Platform / Engagement / Business, Build Credits 1,240, user "Tanmoy · Owner") occupies the left edge | Third collapsible area (app navigation) to maximise the workspace. | §4.1 |

---

## 3. Goals and non-goals

**Goals**
- **100 % of valid drops succeed** in the test matrix (device × zoom × panel state × scroll × nesting), with visible, accurate drop indicators.
- Panels collapse/expand in **< 200 ms** without losing selection, scroll position or unsaved edits; layout state persists per user.
- **Design mode, Focus mode, Preview mode** (and optional side-by-side preview) available in one click or shortcut.
- Full keyboard, touch and screen-reader alternatives to drag and drop.

**Non-goals (covered elsewhere):** the full element catalog, funnel/page manager, publishing, analytics (see the funnel builder plan).

---

## 4. Workspace layout and collapsible panels

### 4.1 Regions
```
┌ App nav ┬ Element panel ┬────────────── Canvas ──────────────┬ Inspector ┐
│ (collapse│ (collapse ◀)  │ toolbar: modes · device · zoom ·   │ (collapse ▶)│
│  to icons│ Add · Layers  │ fit · undo/redo · preview · publish │ Content     │
│  ≪)      │ Pages · Assets│                                     │ Style       │
│          │               │         page frame (true width,     │ Advanced    │
│          │               │         scaled to fit)              │ Global styles│
└──────────┴───────────────┴─────────────────────────────────────┴─────────────┘
```
| Region | Expanded | Collapsed |
|---|---|---|
| **App navigation** (Platform/Engagement/Business) | 240 px (existing) | 64 px icon rail with tooltips; auto-collapses when the builder opens (user can pin open) |
| **Left panel** (Elements · Layers · Pages · Assets) | Resizable 240–420 px (default 300) | 48 px **icon rail** (Add, Layers, Pages, Assets); clicking an icon **peeks** the panel as an overlay |
| **Right panel** (Inspector · Global styles) | Resizable 280–480 px (default 340) | 48 px rail with Inspector/Global styles icons; peeks on click; **auto-opens** when an element is selected if "Auto-open inspector" is on |

### 4.2 Collapse controls (all methods)
| Control | Behaviour |
|---|---|
| **Edge handle** | Chevron button on each panel's inner edge (◀ left, ▶ right); visible on hover and keyboard focus; 24 × 56 px hit area. |
| **Toolbar toggles** | Two icon buttons in the top bar ("Toggle elements panel", "Toggle inspector") with active state. |
| **Keyboard** | `Ctrl/Cmd+[` left panel · `Ctrl/Cmd+]` right panel · `Ctrl/Cmd+\` both (**Focus mode**) · `Ctrl/Cmd+Shift+P` preview · `Esc` exits preview/peek. |
| **Divider** | Drag to resize; double-click toggles collapse; drag past 120 px minimum collapses it. |
| **Responsive** | < 1440 px: right panel defaults to overlay when selecting; < 1280 px: both panels become overlay drawers; < 1024 px: tablet/touch layout with bottom toolbar and drawers. |
| **Pin / unpin** | Peeked panels show a pin icon; pinning returns to docked mode. |
- **Animation:** width transition 180 ms ease-out (disabled with `prefers-reduced-motion`); canvas re-fits after the transition (not during) to avoid jitter.
- **No data loss:** collapsing never unmounts editor state; selection, text editing, scroll, undo stack and drag state are preserved. Collapsing during a drag is ignored until the drop completes.

### 4.3 Modes
| Mode | What the user sees | Entry |
|---|---|---|
| **Design** (default) | Selection outlines, drop zones, mini toolbars, panels as configured | Default |
| **Focus** | Both panels collapsed (app nav rail too), slim top bar, maximum canvas; element toolbar and breadcrumb still available | `Ctrl/Cmd+\`, toolbar button, double-click divider |
| **Preview** | All editing chrome hidden; the page is **interactive** (links, accordions, countdowns, popups, multi-step forms work); device switcher + zoom + "Exit preview" bar; forms run in **sandbox** (validate and show the success path, **no real lead created** unless "Test submission" is chosen) | Eye icon, `Ctrl/Cmd+Shift+P`, `?mode=preview` |
| **Split preview** (optional, phase D5) | Edit canvas on the left, live **mobile/tablet preview** on the right, synced scroll; changes mirror in < 100 ms | Toolbar "Split" |
| **Open in new tab / QR** | Shareable expiring preview link (signed token) for real devices | Preview bar |

### 4.4 Canvas sizing: true device width with zoom-to-fit
- Canvas renders the page in an iframe at the **logical device width** — Desktop 1280 (configurable 1440), Tablet 768, Mobile 390 — and **scales** it with a CSS transform to fit the available width ("Fit" default), so the layout is always the real desktop/tablet/mobile layout, never a squeezed variant.
- **Zoom controls:** Fit · 50 % · 75 % · 100 % · 125 % + `Ctrl/Cmd +/−/0`; pinch-zoom on trackpad; the label shows "Editing Desktop · 72 %".
- A `ResizeObserver` on the canvas viewport recomputes scale whenever panels collapse/expand or the window resizes; scroll position is preserved proportionally.
- Device frame toggle (desktop/tablet/mobile) changes the logical width and **breakpoint overrides being edited** (inspector shows the active device chip, as in "Editing Desktop").
- Optional rulers/guides and a "show page edge/safe area" overlay.
- Canvas background and page backgrounds are separate: page uses the global style/starter design; the surrounding workspace uses a neutral dark pattern.

---

## 5. Drag-and-drop specification ("must work properly")

### 5.1 Drag sources
| Source | Gesture | Fallback (non-drag) |
|---|---|---|
| **Library tile** (Section, Row 1–6 columns, Headline, Sub-headline, Paragraph, Bullet list, Buttons & links, Forms, Images…) | Press-drag onto canvas | **Click** adds after the selected element (or at the end of the page); `Enter` on a focused tile does the same |
| **Canvas element/row/section** | Drag the **move handle** (☰/✥) in the mini toolbar, or press-drag the selection label; for text elements in edit mode, dragging is disabled until `Esc` | Mini-toolbar **Move up/down**, cut/paste, keyboard move |
| **Layers (navigator) item** | Drag rows in the tree; horizontal drag indents/outdents (re-parent) | Context menu "Move to…" |
| **Saved asset / prebuilt section** | Drag from Assets/Prebuilt tab | Click to insert |
| **Files from desktop** | Drop image/video onto canvas or an Image element → upload and insert | Upload button |
| **Multi-selection** | Drag any selected item to move all | Toolbar move |

### 5.2 Drop targets and rules (document schema validation)
| Dragged | Allowed targets | Behaviour |
|---|---|---|
| **Section** | Page root (between sections) | Insert before/after the nearest section |
| **Row (N columns)** | Section (between rows), empty section, column (nested row up to depth 2) | Creates N equal columns; dropping on a section edge inserts a new section automatically if dropped between sections |
| **Element** (text, image, button, form, etc.) | Column (between elements / empty column) | Inserted at the indicated index |
| **Element dropped on a section edge or empty page** | Page root / section | **Auto-wrap**: creates Section → Row(1 column) → Column and inserts the element |
| **Column** | Only reorder within its row (drag column handle) | Swap order; resizing uses divider |
| **Form fields** | Inside Form element only (via form field list) | Not droppable on the page |
| **Invalid** (e.g. section into a column, anything into a non-container) | — | Forbidden cursor + tooltip explaining why; drop cancelled |

### 5.3 Visual feedback
- **Insertion line** (2 px accent `#EC4899`/violet) with a label chip ("Insert after Headline · Column 1"), shown at the exact computed position.
- **Target highlight:** the container under the pointer gets a dashed outline and subtle tint; empty columns show a dashed "Drop here +" placeholder.
- **Drag preview** (ghost) follows the pointer: element icon + name (not the full element) to keep it light; opacity 0.9; shows ➕ (copy) or move icon.
- **Original** element stays in place at 40 % opacity while moving (move), or unchanged (insert from library).
- **Auto-scroll** when within 64 px of the canvas/panel edge (ramped speed, works while panels are collapsed/expanded and when the canvas is scaled).
- **Cancel** with `Esc` or by dropping outside valid areas; **drop animation** 120 ms; toast with **Undo** after drop.

### 5.4 Interaction state machine
```
idle ──pointerdown(source)──► pending ──move > 4px or hold 250ms(touch)──► dragging
pending ──pointerup──► click (select / add-by-click)
dragging ──pointer over target──► hovering(target, index)  ⇄  hovering(other target)
dragging/hovering ──Esc / drop invalid / blur──► cancelled ──► idle
hovering ──pointerup──► committing (validate → command → persist) ──► idle
text-editing (contenteditable) disables source-drag until Esc/blur
```
- A **4 px threshold** separates click from drag; touch uses **250 ms long-press** (haptic feedback where available).
- Only one drag at a time; drag state lives in a dedicated store slice and is **immune to React re-renders** (stable keys, no unmount of the dragged node).
- Window blur, tab switch, pointer cancel or right-click aborts safely.

### 5.5 Architecture for reliability (why this will work)
Typical failures are caused by **iframe coordinate offsets, CSS-scaled canvases, scrolling containers, nested droppables, contenteditable conflicts, and re-render churn**. The design removes those classes of bugs:
1. **Layout map:** the page renderer (inside the canvas iframe) reports a **map of node rectangles** (`{id, parentId, rect, scale-corrected, isContainer}`) via `postMessage`, batched in `requestAnimationFrame` and updated on `ResizeObserver`/`MutationObserver`/scroll/zoom changes. The editor holds this map in a store.
2. **Interaction overlay in the parent window:** a transparent layer above the iframe receives **pointer events** (using `setPointerCapture`), so dragging never loses events when the cursor crosses the iframe boundary or a panel.
3. **Hit-testing in one coordinate space:** the pointer position is converted once to **canvas logical coordinates** (`(clientX − canvasLeft + scrollLeft) / scale`), then the layout map yields the **deepest container** under the pointer and the **nearest insertion gap** (vertical in columns, horizontal in rows) with hysteresis (8 px) to prevent flicker.
4. **Drag library:** use **dnd-kit** (sensors for pointer/touch/keyboard, `DragOverlay`, auto-scroll) for sources and overlay management, with a **custom collision strategy** driven by the layout map (not DOM `elementFromPoint` inside the iframe).
5. **Pure command layer:** drops call `executeCommand(insertNode | moveNode | duplicateNode)` on the **document store** (Immer patches). The command validates schema rules, applies the change, pushes one undo step, and emits a patch for autosave. No direct DOM mutation.
6. **Single source of truth:** the canvas re-renders from the document; the layout map is recomputed after render; the drop indicator uses the *previous* stable map during drag to avoid layout feedback loops.
7. **Edge cases handled centrally:** sticky headers, `overflow: hidden/auto` containers, transformed ancestors, RTL, very tall pages (virtualized measuring of off-screen nodes), position fixed popups (editable via "popup canvas" overlay).

### 5.6 Touch, pen, keyboard and screen-reader DnD
- **Keyboard:** focus a library tile or selected element → `Space` to lift → `↑/↓/←/→` move between valid drop positions (announced: "Insert after Headline in Column 1, position 3 of 5") → `Enter` drops, `Esc` cancels.
- **Touch/pen:** pointer events; long-press to drag; two-finger pan/zoom of canvas; tap tile to add; bottom sheet with "Move up / Move down / Into previous / Out" buttons.
- **Screen reader:** `aria-live` region announcements for pick up, target changes, drop and cancel; elements have `role="treeitem"` in Layers with level/position.
- **Reduced motion:** disables animations but keeps indicators.

### 5.7 Related behaviours
- **Resize columns** by dragging dividers (snap to 5 % steps / 12-col grid), double-click resets equal widths; **spacing handles** for padding/margin.
- **Image drop-in:** dropping a file on an Image element replaces `src`; on empty column creates Image element.
- **Duplicate-while-dragging:** hold `Alt/Option` to copy instead of move.
- **Cross-page drag:** drag an element onto a page in the Pages panel to move it (optional, later).

---

## 6. Element controls, selection and navigation

### 6.1 Hover and selection
- Hover outline (1 px, accent at 50 %) with small type chip; click selects (2 px outline + label chip, e.g. "Sub-headline").
- **Mini toolbar** above the selection: **Move handle**, Select parent (↑), Move up/down, **Duplicate**, **Save as asset**, **Hide on device**, **Delete**, "⋯" more. Toolbar flips below when near the top and stays visible when scaling/zooming (rendered in parent overlay).
- **Context menu** (right-click): Cut/Copy/Paste/Paste style, Duplicate, Delete, Move, Select parent, Save as asset.
- **Keyboard:** `Delete`, `Ctrl/Cmd+D` duplicate, `Ctrl/Cmd+C/V/X`, `Ctrl/Cmd+Z/Y`, `Ctrl+Alt+↑/↓` select parent/child, arrow keys nudge between siblings.

### 6.2 Breadcrumb (top of canvas)
`magnet/opt-in › Section › Row › Column › Sub-headline · Editing Desktop` — each crumb is clickable (select that container) and draggable-aware (hover highlights the node on canvas). The page/path part opens the page switcher; "Domain" opens the Connect Domain dialog.

### 6.3 Layers (navigator)
Tree of Section → Row → Column → Element with eye (hide), lock, rename, drag to reorder/re-parent, search, expand/collapse all; selection syncs both ways.

### 6.4 Inspector improvements (from screenshot)
- Header shows the selected element chip and device ("Sub-headline · Editing Desktop").
- **Content / Style / Advanced** tabs persist the last tab per element type.
- Footer action bar (sticky): **Duplicate**, **Delete**, **Save as asset**, **Reset style**.
- Text content editable inline on canvas and in the inspector field (two-way sync, with rich-text popover).

---

## 7. Persistence, state and settings

### 7.1 UI layout state (per user, per builder)
```json
{
  "appNavCollapsed": true,
  "leftPanel":  { "collapsed": false, "width": 300, "tab": "elements", "pinned": true },
  "rightPanel": { "collapsed": false, "width": 340, "tab": "inspector", "autoOpenOnSelect": true },
  "mode": "design",
  "device": "desktop",
  "zoom": "fit",
  "showGuides": true,
  "reducedChrome": false
}
```
- Stored in `localStorage` immediately and synced to the server (`user_ui_preferences`, keyed by `builder`), restored on next open; URL query overrides (`?mode=preview&device=mobile`) for shareable states; defaults differ for small screens.
- Right panel remembers the last tab (Content/Style/Advanced); left panel remembers scroll and search text.

### 7.2 Editor session state
Selection, hover, active drag, text-editing state, undo history and layout map are **not** reset on panel collapse, mode switch or zoom change. Preview mode snapshots the current document (unsaved edits are included) without saving it.

### 7.3 Global styles area
Move **Starter design** swatches (Navy → Violet, Solid Dark, Pink → Blush, Plum Pink) out of the Content tab footer into a **Global styles** tab in the right panel (or collapsible section), with: starter designs, colours, typography, button/form styles, spacing, and an explicit note "Restyles every page of this magnet." Changing a preset shows an **undo toast** and a before/after hover preview on the canvas.

---

## 8. Preview mode details

- **Faithful render:** uses the same renderer as the published page, with real responsive behaviour (resize device frames, rotate), popups/sticky bars/countdowns active, scroll-triggered animations running.
- **Safe forms:** Pipeline-required banner shown as a dismissible notice in preview (never part of page layout); submitting the form in preview runs validation and shows the after-submit action (thank-you page or message) in **sandbox**; optional **"Send test lead"** creates a lead tagged `test` in the linked pipeline (excluded from analytics/automations by default).
- **Multi-page:** navigation and "next step" buttons work between funnel pages inside preview; a page switcher stays available.
- **Variables:** "Preview as lead" dropdown fills `{{lead.first_name}}` etc. with a sample or selected real lead; UTM/URL parameter simulator.
- **Checks:** a collapsible panel in preview lists publish-readiness warnings (pipeline, consent, broken links, accessibility issues) with "Fix in editor" jump links.
- **Share:** expiring preview link and QR for real-device testing; optional password.
- **Exit:** `Esc` or "Back to editing" returns to the exact previous selection, scroll and panel layout.

---

## 9. Data model and API

```sql
user_ui_preferences ( user_id, scope TEXT,           -- 'landing_builder'
                      state JSONB, updated_at, PRIMARY KEY (user_id, scope) );

preview_links ( id, lead_magnet_id, page_id (nullable), token_hash, expires_at,
                password_hash NULL, created_by, created_at, revoked_at );

builder_telemetry ( id, user_id, session_id, event, payload JSONB, created_at );   -- dnd + layout events (sampled)
```
```http
GET/PUT  /me/ui-preferences/landing_builder
POST     /lead-magnets/{id}/preview-links      { page_id?, ttl_hours, password? } → url, qr
DELETE   /preview-links/{id}
GET      /public/preview/{token}                (rendered snapshot of current draft)
POST     /builder/telemetry                      { events[] }                      (batched, sampled)
```
Document and page endpoints are unchanged (see funnel builder plan §9).

---

## 10. Telemetry and quality instrumentation

- Events: `dnd.start`, `dnd.hover_target`, `dnd.drop`, `dnd.cancel`, `dnd.invalid(reason)`, `dnd.error(stack, layout_map_digest)`, `panel.collapse/expand`, `mode.change`, `zoom.change`.
- KPIs: **drop success rate** (target ≥ 99.5 % of drags result in the expected insertion), **invalid-drop rate by reason**, median drag-to-drop time, hover-flicker count, autosave failures after drops, frame time during drag (p95 < 16 ms for 300 nodes).
- Error reporting attaches a **layout-map snapshot** and document patch for reproducing bugs; opt-in session replay (with privacy masking) for QA cohorts.
- **Feature flag** (`builder.dnd_v2`) with gradual rollout and instant rollback to the old behaviour.

---

## 11. Accessibility

- Panels are landmarks (`aside`, labelled), toggle buttons have `aria-expanded`/`aria-controls`; collapsed rails are keyboard reachable.
- Focus management: collapsing a panel moves focus to its rail button; peeked panels trap focus only when modal (touch drawers).
- Contrast AA for outlines and indicators in both light and dark canvas backgrounds; indicators are not colour-only (line + label).
- DnD alternatives (§5.6) provide full functionality without a pointer.
- Respect `prefers-reduced-motion`; announce mode changes ("Preview mode on").

---

## 12. Edge cases

| Case | Behaviour |
|---|---|
| Drag starts while text is being edited | Ignored; exit edit mode first (`Esc`) or use move handle. |
| Panel collapsed/expanded during drag | Deferred until drop/cancel; indicator stays stable. |
| Zoom changed during drag (wheel) | Allowed; coordinates re-computed from the live scale. |
| Very long page / deep nesting | Layout map virtualised; auto-scroll continues; nested depth limit (2) with clear message. |
| Dropping onto locked or hidden layer | Treated as invalid with reason; layer lock icon shown. |
| Mobile view with reversed columns | Drop indicators follow the **visual** order for the active device; document order updated accordingly. |
| Iframe reload/HMR during editing | Layout map rebuilds; selection restored by node id. |
| Large asset drop (video) | Upload progress placeholder node; drop completes immediately, replaced when upload finishes; failure keeps an error placeholder with retry. |
| Two users editing (lock) | View-only users see panels/preview but DnD disabled with tooltip. |
| Browser zoom ≠ 100 % | Pointer coordinates normalised via `devicePixelRatio`; tests include 80/125/150 %. |
| Autosave conflict after a drop | 409 → merge or prompt; dropped change stays in local undo stack. |
| Touch scroll vs drag | Long-press needed for drag; otherwise scrolls. |

---

## 13. Testing plan

- **Unit:** hit-testing math (scale, scroll, pixel ratio), insertion-gap selection with hysteresis, schema drop rules, command/undo for insert/move/duplicate, layout-state persistence reducers.
- **Property/fuzz:** random sequences of drags/drops/undo/redo must always leave a **valid document tree** (no orphan nodes, schema rules intact, ids unique).
- **Component tests:** drop indicators for every target type (section edge, between rows, empty column, between elements, nested row); invalid drops show reasons.
- **E2E (Playwright with real pointer events):** matrix — device (desktop/tablet/mobile) × zoom (fit/50/100/125) × panels (both open / left collapsed / right collapsed / focus) × nesting (0/1/2) × scroll offset × source (library, canvas, layers, asset, file). Cases: drag Row · 2 columns into empty page; drag Headline into column 1; drag Paragraph between two elements; move Button across columns; drag from layers to re-parent; Alt-drag duplicate; keyboard DnD; touch long-press drag (emulated); cancel with Esc; undo after drop.
- **Panel tests:** collapse/expand via handle, toolbar, shortcuts, divider drag; canvas re-fit; selection/scroll preserved; state restored after reload.
- **Preview tests:** enter/exit preserves selection; interactive widgets work; form sandbox creates no lead; test lead tagged; preview link expiry.
- **Performance:** 500-node page — drag at ≥ 55 fps; layout map update < 8 ms per frame; panel animation without layout thrash; memory leak check across 200 drags.
- **Cross-browser/device:** Chrome, Safari (incl. iPadOS), Firefox, Edge; high-DPI and 80–150 % browser zoom; trackpad, mouse, touch, pen.
- **Accessibility:** axe checks, keyboard-only walkthrough, screen-reader announcements.
- **Regression harness:** recorded drag fixtures (JSON of pointer events + expected document diff) run in CI on every PR touching the builder.

---

## 14. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **D0 — Diagnose & instrument** | Reproduce current DnD failures, add telemetry and debug overlay (layout map, hit-test visualiser), list root causes (iframe offsets, scaling, nested droppables, re-render churn), define test matrix | 3–4 days |
| **D1 — Workspace shell & collapsing** | Resizable/collapsible left & right panels, icon rails, peek/pin, app-nav collapse, toolbar toggles, shortcuts, persistence, responsive drawers | 1.5 weeks |
| **D2 — True-width canvas** | Device frames at logical widths, zoom-to-fit with ResizeObserver, zoom controls, device/breakpoint sync, scroll preservation, breadcrumb | 1.5 weeks |
| **D3 — DnD core (v2)** | Layout map, parent overlay with pointer capture, state machine, dnd-kit sensors + custom collision, drop rules, indicators, auto-scroll, commands/undo, feature flag | 3 weeks |
| **D4 — Controls & alternatives** | Mini toolbar, context menu, layers drag/re-parent, click-to-add, keyboard & touch DnD, multi-select, Alt-duplicate, column resize handles | 2 weeks |
| **D5 — Preview modes** | Preview/Focus/Split modes, device frames, sandbox forms, test lead, readiness panel, preview links/QR | 1.5 weeks |
| **D6 — Hardening & rollout** | Test matrix automation, fuzz tests, performance tuning, a11y pass, gradual rollout, deprecate old DnD | 1.5 weeks |
| **Total** | | **≈ 11–12 engineer-weeks; ≈ 6 calendar weeks with 2 engineers + designer part-time** |

Recommended order: **D0 → D3 (behind flag) in parallel with D1/D2 → D4 → D5 → D6**.

---

## 15. Acceptance criteria

1. **Drag from the library** (Section, Rows 1–6 columns, Headline, Sub-headline, Paragraph, Bullet list, Buttons/Links and other tiles) onto the canvas inserts the element at the indicated position in **100 %** of the automated matrix runs (device × zoom × panel state × scroll × nesting).
2. **Elements can be reordered and moved** across columns, rows and sections via the move handle and the Layers tree; invalid drops are refused with an explanatory message; every drop is a single undo step and persists after reload.
3. Drop indicators are visible, accurate and stable (no flicker) while panels are open, collapsed or in Focus mode, and while the canvas is scaled.
4. **Click-to-add**, keyboard DnD and touch long-press DnD provide complete alternatives to mouse dragging.
5. The **left (elements) and right (inspector) panels collapse and expand** via edge handle, toolbar buttons, shortcuts and divider double-click in < 200 ms; collapsed panels show icon rails with peek; the canvas **re-fits automatically**; selection, scroll and unsaved edits are preserved.
6. Panel widths, collapsed state, active tabs, mode, device and zoom **persist per user** and restore on reopen; small screens use drawers.
7. The canvas renders **Desktop (1280+), Tablet (768) and Mobile (390) at true width** with Fit/zoom; "Editing Desktop" never shows a squeezed mobile-like layout.
8. **Focus mode** hides both panels (and collapses the app nav) in one action; **Preview mode** hides editing chrome, makes the page interactive, supports device switching, sandboxed form submission and returns to the same editing state on exit.
9. Mini toolbar and inspector footer offer **Duplicate, Delete, Move, Select parent, Save as asset**; breadcrumb crumbs select the corresponding container.
10. The **Pipeline required** banner is never draggable/selectable as page content and does not shift layout in Preview.
11. Performance: dragging on a 300-node page stays ≥ 55 fps; panel collapse/expand animation has no dropped frames > 3.
12. Telemetry shows ≥ 99.5 % drop success and < 0.5 % unexplained invalid drops in the pilot; critical DnD bugs can be rolled back instantly via the feature flag.
13. Accessibility checks pass: keyboard-only completion of "add row → add headline → move it → delete it", screen-reader announcements, AA contrast, reduced-motion support.

---

## 16. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Coordinate errors with scaled iframe | Wrong drop positions | Layout map in logical coordinates, parent overlay with pointer capture, fixture-based tests at multiple scales |
| Re-render churn interrupts drag | Flicker/lost drag | Drag state in isolated store, stable keys, frozen layout map during drag |
| Complex nested layouts (rows in columns) | Ambiguous targets | Depth limit, deepest-container rule with edge tolerance, indicator labels |
| Performance on large pages | Jank | rAF batching, virtualised measuring, flame-graph budgets in CI |
| Touch device quirks (iPadOS, Android Chrome) | Unreliable drags | Pointer events, long-press, explicit alternatives, device lab testing |
| Panel state confusion (users lose tools) | Support tickets | Visible rails, tooltips, "Reset layout" in the toolbar menu, onboarding hint |
| Rolling out DnD v2 breaks existing pages | Data issues | Feature flag, document schema unchanged, command-layer validation, restore from revisions |
| Preview forms creating junk leads | Dirty CRM | Sandbox by default, `test` tag, excluded from automation and analytics unless opted in |

---

## 17. Open decisions

1. **Default panel state:** both open (current) vs left open/right on-select; whether the app nav auto-collapses when entering the builder.
2. **Move handle vs whole-element drag:** handle-only (safer, proposed) or drag from anywhere on non-text elements.
3. **Split preview** in v1 or later; supported device presets (iPhone/Android widths, tablet orientations).
4. **Nested row depth** (proposed 2) and column count limits per row (6).
5. **Test leads** from preview: allowed by default or only on explicit "Send test lead".
6. **Zoom defaults:** Fit vs 100 % for desktop; whether to cap scale at 100 % when the viewport is wider than the page.
7. **Telemetry/session replay consent and retention** for builder diagnostics.
8. **Cross-page drag** (move element to another page) in this release or later.
9. **Layout presets** ("Design", "Focus", "Preview", custom saved layouts) and whether users can save custom workspace layouts.

---

*Evidence note: derived from the builder screenshot provided (element panel with Layout/Text/Buttons groups, canvas showing the opt-in page with selected sub-headline, Content/Style/Advanced inspector with Starter design swatches, app navigation sidebar) and the product owner's request for working drag and drop with collapsible left/right panels for design and preview. Library choices, thresholds, schemas and endpoints are proposals to validate with engineering and usability testing before implementation.*
