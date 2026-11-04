# Implementation Plan — Drag-and-Drop Landing Page & Funnel Builder (Lead Magnets)

**Product:** Adoll / Cluvex Reselling Platform (Business Suite)
**Module:** Lead Magnets → **Create New Lead Magnet** → **Page Builder** (Elementor / GoHighLevel-style visual editor) + **multi-page funnels** with a Pages panel
**Version:** 1.0
**Last updated:** October 26, 2026
**Builds on / integrates with:** `adoll-implementation-plan-v2.2.md` (§5.3 Lead Magnets guided editor, §5.3-DS design system), `adoll-pipeline-implementation-plan-v2.2-nurturing-crm-ai-agent.md` (consent §8.1, CRM, sequences), `adoll-automation-workflow-builder-pipeline-crm-implementation-plan.md` (triggers/events), `adoll-voice-ai-configuration-implementation-plan.md`

> **IP note:** Elementor and GoHighLevel are used here only as **functional references** for what users expect (drag-and-drop sections, widgets, responsive editing, multi-page funnels). The builder must be an **original implementation**: no copying of their code, icons, templates, names or trade dress. Use open-source libraries with compatible licences (§7.1) and original design assets.

---

## 1. Purpose and outcome

Today a lead magnet is edited in a **guided, tab-based editor** (Content, Media, Layout, Benefits, … Design) that produces a fixed page structure. This plan adds a **full visual page builder** so a user can:

1. Create a new lead magnet, pick a **starter design**, and open a **blank-canvas editor**.
2. **Drag and drop** rows, columns and elements (headline, text, images, buttons, forms, countdown timers, progress bars, social icons, FAQs…) and style everything visually, with **desktop / tablet / mobile** editing.
3. Build a **funnel of several pages** (opt-in, thank-you, content, booking…) and **switch between pages inside the same editor** via a Pages panel and page dropdown.
4. Connect forms to the **Pipeline CRM**, trigger **Automation** workflows, publish to a **custom domain**, and track conversions — all with the platform's existing consent, compliance and design systems.

**Outcome:** a non-technical user can go from "New magnet" to a published multi-page funnel without developer help, with parity on the core capabilities of mainstream page builders, while keeping lead capture, consent and CRM wiring safe by default.

---

## 2. Evidence from the screenshots

| Screen | Observation | Requirement it implies |
|---|---|---|
| **Create New Lead Magnet** modal | Fields: **Lead Magnet Title** (placeholder e.g. "Free 2026 AI Growth Blueprint, Local Business Audit Checklist…"); **Choose Starter Design** with three cards — **Navy → Violet** (selected, check badge, pink outline), **Solid Dark**, **Pink → Blush**; buttons **Cancel** and **Create → Open Editor** (pink gradient). Copy: "Name your campaign and pick a starter design. You can fully customize all copy, styling, and forms in the editor." | Create flow = title + starter design (design tokens + seeded pages) → opens the builder. Starter designs map to global style presets. |
| **Editor top bar** | **Back**, **Autosave off** pill, icon toolbar (**+ add**, layers/navigator, **pages**, code, global styles, typography/text, widgets, forms, assets, history…), **page switcher dropdown ("Testing")**, **desktop/mobile toggle**, keyboard-shortcuts icon, history/clock, **undo/redo**, settings sliders, **preview (eye)**, **save**, **Publish** button | Full builder chrome: add panel, navigator, pages panel, global styles, device toggles, history, preview, manual save, publish. Autosave toggle with visible state. |
| **Quick Add panel** | Left rail categories: **Quick Add, Sections, Rows, Elements, Prebuilt Sections, Saved Assets (New), Widget Marketplace, Store**; sub-lists: **Buttons, Forms and Surveys (New), Social Media Icons, Countdown Timers, Images, Progress Bar**. Quick Add shows **Rows** (1–6 column), **Text** (Headline, Sub-Headline, Paragraph, Bullet list, Rich Text (New)), **Store** (Cart, Searchbar, Collection List, …); search box | Element library with categories, search, drag-to-canvas tiles, "New" badges, saved assets, marketplace and store widgets. |
| **Canvas** | Empty page canvas with a "+" insertion point; device frame; URL line **"https://sites…/preview/… · Connect Domain"** | Drop zones with "+" inserter; preview URL per page; domain connection from the editor. |
| **Pages panel** | Search; page list **Home, Contact Us, Testing** (drag handles ≡, ⋯ menu per page, current page highlighted); section **Store pages**: Products List, Product details, Cart, Checkout, Thank you! | Multi-page funnel management: reorder by drag, per-page menu, system pages (Thank you required; commerce pages optional/later). |

---

## 3. Scope

### 3.1 In scope (v1 = MVP, then phased)
- Create-magnet modal with starter designs and **build-mode choice** (Guided vs Page builder).
- Visual editor: canvas, Quick Add library, navigator (layers), inspector (Content / Style / Advanced), inline text editing, responsive editing, global styles, undo/redo, autosave + manual save, preview, publish.
- Element library (§5), prebuilt sections, saved assets (reusable blocks), templates.
- **Pages panel and multi-page funnels** (add/duplicate/rename/reorder/delete, set start page, per-page settings, page switcher, funnel flow and navigation).
- Forms and surveys wired to **Pipeline CRM**, consent, tracking, Automation events.
- Publishing to CDN, custom domains/SSL, SEO settings, versioning and rollback.
- Analytics per page/step; A/B testing (later phase).

### 3.2 Later phases / optional
- **Widget Marketplace** (third-party widgets), **Store** widgets/pages (cart, checkout, products), real-time multi-user co-editing, heatmaps, AI page generation, dynamic content (CMS collections).

### 3.3 Out of scope
- Re-implementing a full CMS/WordPress compatibility layer or importing Elementor/GoHighLevel files (can be a future "import HTML" tool).

---

## 4. User flows

### 4.1 Create → open editor
1. **Lead Magnets** list → **+ New magnet** (respects page quota badge e.g. "3 / 3 pages").
2. Modal: enter **Title** (required, 3–80 chars) → choose **Starter design** (Navy → Violet, Solid Dark, Pink → Blush + more via "See all designs") → optional **Build mode** toggle: *Page builder (recommended)* / *Guided (quick form-based)*.
3. **Create → Open Editor** → creates the lead magnet with seeded pages (Opt-in + Thank-you) styled by the chosen design; opens the builder on the Opt-in page. **Cancel** discards nothing (nothing created until confirm).
4. If a pipeline does not exist, the form element shows the blocking **Pipeline required** banner with inline "Create pipeline" (existing behaviour), so publishing is gated until resolved.

### 4.2 Build a page
Drag a **Row** (e.g. 2 columns) from Quick Add → drop on canvas "+" → drag **Headline / Paragraph / Image / Button / Form** into columns → select an element to edit content inline and styles in the inspector → switch to **mobile** and adjust → **Preview** → **Publish**.

### 4.3 Work with multiple pages (funnel)
Open **Pages** panel (toolbar) → see Home / Contact Us / Testing etc. → click a page to switch (unsaved-change prompt if needed) → drag to reorder → ⋯ menu: Rename, Duplicate, Page settings, Set as start page, Hide from navigation, Delete → **+ Add page** (Blank, From template, Duplicate) → use the toolbar **page dropdown** to jump between pages quickly. Button/Form "next step" actions can link to any page of the funnel.

### 4.4 Publish
**Publish** validates (pipeline linked, consent present on forms, required fields, broken links, accessibility lint) → shows a checklist → publishes all changed pages as one **funnel release** (atomic) to the CDN at the preview/custom domain URL.

---

## 5. Builder feature specification

### 5.1 Editor layout
```
┌ ← Back  ◔Autosave ▾ │ ＋ ☰Layers 📄Pages </>Code 🎨Global ⓣ Typography ▢Widgets ▤Forms ▦Assets │  [Page: Testing ▾] 🖥 📱 │ ⌨ 🕑History ↶ ↷ ⚙ │ 👁 💾 [Publish] ┐
├────────────┬────────────────────────────────────────────────────────────┬────────────────────────┤
│ LEFT PANEL │  https://…/preview/…   [Connect Domain]                    │ INSPECTOR              │
│ Quick Add  │  ┌──────────────── CANVAS (iframe, device frame) ────────┐ │ [Content|Style|Advanced]│
│ Sections   │  │  section ▸ row ▸ column ▸ element  (+ inserters)       │ │ Typography · Spacing   │
│ Rows       │  │  selection outline, drag handles, mini toolbar        │ │ Background · Border    │
│ Elements   │  │                                                       │ │ Effects · Animation    │
│ Prebuilt   │  └───────────────────────────────────────────────────────┘ │ Responsive · Visibility│
│ Saved      │  Breadcrumb: Page › Section › Row › Column › Headline       │ Custom CSS / ID / Class│
│ Marketplace│                                                            │                        │
│ Store      │                                                            │                        │
└────────────┴────────────────────────────────────────────────────────────┴────────────────────────┘
```
- Panels dock/undock and collapse; **Navigator** (layers tree) is a drag-and-drop outline of the page; **Pages** panel slides over the left panel (as in the screenshot).
- **Autosave** control: states *Off / Saving… / Saved ✓ / Unsaved ●*; default **On**, with manual **Save** (floppy) and **Revisions** (clock). Closing with unsaved changes prompts.
- **Keyboard shortcuts** (Ctrl/Cmd+Z/Y, D duplicate, Del, Ctrl+C/V, Ctrl+S, arrows nudge, `/` search, Esc deselect, Ctrl+Alt+↑/↓ select parent/child).

### 5.2 Canvas interactions
| Capability | Details |
|---|---|
| **Drag from library** | Tiles drag into drop zones; live **insertion indicator**; auto-wrap element into a new row/column when dropped on a section edge. |
| **Click "+" inserter** | At section/row/column gaps opens the Quick Add popover. |
| **Reorder** | Drag via handle (or navigator) within and across columns/rows/sections; auto-scroll near edges. |
| **Resize** | Drag column dividers (snap to 12-column grid or free %), spacing handles for margin/padding, image/video resize with aspect lock. |
| **Selection UI** | Outline + label chip (e.g. "Row › 2 columns"), mini toolbar: move, duplicate, copy style, save as asset, hide, delete, parent selector. |
| **Inline editing** | Headline/Paragraph/Rich Text editable in place (TipTap); formatting bar (bold, italic, link, colour, size, alignment, list, variable insert). |
| **Multi-select & grouping** | Shift-click; move/duplicate/style together; group into a **container**. |
| **Copy/paste** | Elements, rows, sections, **styles only**, across pages. |
| **Guides & snapping** | Smart guides, spacing overlays; grid toggle. |
| **Context menu** | Right-click: Edit, Duplicate, Copy/Paste, Paste style, Save as asset, Move up/down, Hide on device, Delete. |
| **Zoom / device** | Canvas zoom 25–200 %; desktop / tablet / mobile frames with width presets and custom width; rotate. |

### 5.3 Element (widget) catalog — v1 and later
| Category | Elements | Phase |
|---|---|---|
| **Layout** | Section (full/boxed width), Row, Column, Container (flex/grid), Spacer, Divider, Sticky bar, Popup/modal frame | B2 |
| **Text** | Headline, Sub-headline, Paragraph, Bullet list, Icon list, Rich text, Quote | B2 |
| **Media** | Image, Image gallery/carousel, Video (YouTube/Vimeo/hosted), Audio, Icon, Lottie/animation, Embed (sandboxed) | B2 |
| **Buttons & links** | Button (primary/secondary/outline, icon, hover states), Link, Call/WhatsApp click-to-chat button | B2 |
| **Forms & surveys** | **Form** (fields, multi-step, consent), **Survey/Quiz** (one-question-at-a-time, emoji cards), hidden fields (UTM), file upload (optional) | B5 |
| **Conversion** | **Countdown timer** (real dates only), **Progress bar**, Announcement bar (marquee), Sticky mobile CTA, Exit-intent popup, FAQ/Accordion, Tabs, Testimonials slider, Star rating, "Save the date"/event card, Booking calendar embed, Payment link button | B5–B8 |
| **Social** | Social media icons, Share buttons, Social feed embed (optional) | B2 |
| **Navigation** | Header/menu (pages list), Footer, Breadcrumbs | B4 |
| **Dynamic** | Variables (`{{lead.first_name}}`, `{{page.title}}`, URL params), conditional visibility, personalised thank-you greeting | B5/B9 |
| **Store** (optional) | Cart, Search bar, Collection list, Product grid/details, Checkout, Order summary | later |
| **Advanced** | Custom HTML/CSS/JS (restricted, §10), Tracking snippet, Schema/JSON-LD | B7 |
| **Marketplace widgets** | Third-party widgets (sandboxed) | later |

**Prebuilt sections** (drag a complete block): Hero (image/video/form), Benefits grid, Steps/process, Testimonials, FAQ, About/creator, Pricing/offer, Event/webinar details, Footer, Thank-you confirmation, Countdown banner, Logo strip, CTA band. **Saved assets**: user-saved sections/rows/elements (org-level, tags, search, "New" badge as in screenshot), shareable across the org.

### 5.4 Inspector (right panel)
| Tab | Controls |
|---|---|
| **Content** | Widget-specific fields (text, image source/alt, link target (URL / page / anchor / phone / WhatsApp), form fields, countdown date, etc.) generated from the widget schema. |
| **Style** | Typography (family, size, weight, line-height, spacing, transform), colours (swatches from global palette + custom), background (colour, gradient, image, video, overlay, parallax), border/radius, shadow, spacing (margin/padding with linked sides), dimensions, alignment, hover/active states, opacity, filters. |
| **Advanced** | Responsive overrides (per-device values with inheritance), **visibility per device**, conditional display (URL param, date range, returning visitor), entrance **animations**, z-index/position (relative/sticky/fixed), CSS ID/classes, **custom CSS** (scoped), data attributes, ARIA label. |
Responsive indicator icons (🖥 📱) show where an override exists; "reset to inherited".

### 5.5 Global styles and design tokens
- **Global colours, typography, buttons, forms, spacing scale, radius, shadows**; changes cascade to all pages (with per-element overrides).
- Starter designs (**Navy → Violet**, **Solid Dark**, **Pink → Blush**, plus the existing 9-accent system and 40+ background templates from platform plan §5.3-DS) are implemented as **style presets**; the user can switch preset later and see all pages restyle.
- **Theme variables** exposed as CSS custom properties (`--accent`, `--bg`, `--text`, …), consistent with the existing accent/Aurora-background feature (Aurora becomes a section/page background effect).
- **Typography manager** with Google-font-style library (self-hosted/proxied for privacy and speed), custom font upload (WOFF2), font display swap, subsetting.

### 5.6 Responsive design
- Breakpoints (configurable): **Desktop ≥ 1024**, **Tablet 768–1023**, **Mobile < 768**; defaults inherit downward (desktop-first) with per-device overrides.
- Column stacking rules, **reverse order on mobile**, hide/show per device, mobile-specific font sizes/spacing, touch-target lint (≥ 44 px), sticky mobile CTA widget.
- Live device preview in the editor and **real-device preview** via QR/preview link.

### 5.7 Page and funnel management (Pages panel, as in the screenshot)
| Feature | Specification |
|---|---|
| **List** | Search box; ordered list of funnel pages with drag handles; current page highlighted; badges: *Start*, *Draft/Published*, *Thank-you*. |
| **⋯ menu** | Rename · Duplicate · Page settings · Set as start page · Hide from menu · Copy page URL · Move up/down · Delete (blocked for start page and required Thank-you page unless another is set). |
| **+ Add page** | Blank · From template · Duplicate existing · Page type: *Opt-in, Thank-you, Content, Booking, Survey/Quiz, Sales/Offer, Legal (Privacy/Terms), Custom*. |
| **Page switcher** | Toolbar dropdown (current name + chevron) to jump between pages without opening the panel; keyboard `Ctrl+K` page search. |
| **Per-page settings** | Name, URL slug (unique per funnel), SEO title/description/OG image, noindex, canonical, favicon override, header/footer custom code, tracking overrides, password protection (optional), language, publish scope. |
| **Funnel flow** | Order defines the default path; **Next step** actions on Form/Button/Survey choose "Next page", "Specific page", "URL", or **conditional routing** (e.g. quiz answer A → page 2A, B → page 2B). A **Funnel map** view shows pages as nodes with arrows and step conversion rates. |
| **Shared elements** | **Global header/footer/sections** editable once and reused across pages (with per-page opt-out). |
| **System pages** | **Thank-you!** required (created automatically; supports confetti, chime, greeting by first name, delivery link/file as per existing thank-you settings). **Store pages** (Products list, Product details, Cart, Checkout) appear only when the Store module is enabled. |
| **Drafts & publishing** | Each page has independent draft state; **Publish** releases the funnel atomically; per-page unpublish; scheduled publish (optional). |
| **Unsaved changes** | Switching pages auto-saves (if Autosave on) or prompts Save/Discard. |
| **URL preview** | Shows `https://{domain}/{funnel}/{page}` with copy button and **Connect Domain** shortcut. |

### 5.8 Forms, surveys and CRM integration (critical path)
- **Form widget** reuses the existing form engine: Name (required), Email, Phone (+ "ask twice"), extra questions (short/long text, dropdown with **qualifying gate**), hidden UTM fields, **prevent duplicates (48 h)**, **one question at a time** mode, spam protection (honeypot + optional captcha), multi-step with progress bar.
- **Pipeline link:** each form posts to a **pipeline** (required). If none is linked, the widget shows the *Pipeline required* state and blocks publish. Inline "Create pipeline" opens the existing create flow.
- **Consent block:** a required **Consent to contact** element/option (per channel) with editable text, privacy link and version — stored in `consent_records`; AI Agent and Automation honour it. Publishing a page with a form lacking consent shows an error (or warning if the org explicitly disables outbound automation).
- **Submission result:** creates the lead (with `form_snapshot` including the page title/step), fires events (`form.submitted`, `lead.created`), then follows the widget's **after-submit action** (next page, thank-you page, message, redirect, download).
- **Survey/Quiz widget:** question cards (emoji/image options), scoring/branching, results mapped to lead fields/tags; answers stored in `form_snapshot` and usable in workflows and conditional routing.

### 5.9 Marketing widgets and the existing "Boosters"
The existing guided-editor boosters become reusable widgets so both modes share logic: **Announcement bar**, **Event date/time card**, **Countdown timer**, **Sticky mobile button**, **FAQ**, **Exit-intent popup**, **Live signup toasts**, **Social proof (stars/counter)**, **Testimonials**.
Integrity rules (carried over): countdown requires a **real** date; signup counter's *head-start* number shows a caution and defaults to 0; live toasts use **real** recent signups only; testimonials ship empty (no fabricated quotes); claims linter flags guaranteed-income/results language.

### 5.10 Popups, sticky elements and triggers
Popup builder (same editor canvas) with triggers: on load delay, on scroll %, on exit intent, on click, on inactivity; frequency caps (once per session/day); targeting (device, URL param, new vs returning); close behaviour; accessibility (focus trap, ESC). Sticky bars/headers with offsets and per-device visibility.

### 5.11 Tracking, analytics and A/B testing
- **Tracking:** Meta/Facebook pixel and other snippets at funnel and page level (base + events: `Lead` on form success, `ViewContent`, custom button events), consent-aware loading for EU visitors (banner element), UTM capture, server-side events (later).
- **Analytics:** views, unique visitors, step-to-step conversion, form starts/completions, button clicks, survey completion, device split, source/UTM breakdown, time on page; per-funnel dashboard and funnel map overlay.
- **A/B testing (phase B10):** variants per page (duplicate draft), traffic split, goal (form submit/click), significance indicator, winner promotion.
- **Heatmaps/session replays** later (privacy review).

### 5.12 SEO, performance and accessibility (published output)
- SEO: meta tags, OG/Twitter cards, canonical, sitemap, robots, structured data (Organization/Event/FAQ), clean semantic HTML, alt-text prompts, 301 redirects on slug change.
- **Performance budget:** LCP < 1.5 s (p75 mobile 4G), CLS < 0.1, JS < 60 KB for a standard opt-in page ("islands" hydrate only forms, timers, popups); responsive images (AVIF/WebP, srcset, lazy loading), critical CSS inline, preconnect for fonts/video, video poster lazy load.
- **Accessibility lint** in publish checklist: contrast ≥ AA, heading order, alt text, link names, form labels, focus states, touch targets; user can fix inline.

### 5.13 Collaboration, history and safety
- **Autosave & revisions:** debounced operation log; named **manual versions**; compare/restore; **publish snapshots** immutable with rollback.
- **Locking (v1):** one active editor per page with "Priya is editing — view only / take over"; **real-time co-editing (later)** via CRDT (e.g. Yjs).
- **Comments** on elements (later), **roles** (see §12).
- **Safe mode:** if a widget crashes the editor, it is isolated (error boundary) and flagged instead of losing the page.

---

## 6. Create-magnet modal specification (from Image 1)

| Element | Behaviour |
|---|---|
| Title field | Required, trimmed, 3–80 chars, uniqueness warning (not blocking); helper placeholder rotating examples ("Free 2026 AI Growth Blueprint…"). |
| Starter design cards | Navy → Violet (default), Solid Dark, Pink → Blush; selected card shows pink outline + ✓ badge; each card previews background gradient and logo; "See all designs" opens full preset gallery (the existing 40+ backgrounds × accent system). |
| Build mode | Segmented control *Page builder* (default) / *Guided*. Guided opens the existing 13-tab editor. |
| Templates | Optional "Start from a template" link (opt-in, webinar, checklist, quiz, ebook delivery, booking). |
| Buttons | **Cancel** (ghost) and **Create → Open Editor** (pink gradient `#EC4899 → #F472B6`, disabled until title valid); loading state; error toast on failure (quota reached → upgrade prompt). |
| Result | Creates lead magnet + two seeded pages (Opt-in, Thank-you) with the starter design applied; opens the editor; records `builder_mode`. |
| Visual spec | Dark modal (`#0F0F14`), radius 20 px, border `rgba(255,255,255,.08)`, selected pink outline `#EC4899`, same typography as the platform. |

---

## 7. Architecture

### 7.1 Build vs adopt (decision)
| Option | Pros | Cons |
|---|---|---|
| **A. Adopt GrapesJS** (BSD) | Fast start; built-in blocks, style manager, device manager, storage | Less control over React/SSR parity; heavier customization to reach Elementor-grade UX; plugin ecosystem quality varies |
| **B. Adopt Craft.js or Puck (MIT) + custom UI** | React-native, component-based, good for typed widgets and SSR parity | Must build much of the editor chrome, style manager, responsive logic |
| **C. Fully custom editor core** (own document model + dnd-kit + TipTap) | Maximum control and parity with published runtime; tailored to CRM/consent/automation | Largest effort and risk |
**Recommendation:** **Option C-lite** — own **JSON document model + widget registry + shared React renderer** (so editor and published page render identically), using proven OSS primitives (dnd-kit for drag, TipTap/ProseMirror for rich text, Radix UI for panels, Zustand/Immer for state, CSS custom properties for styling). Evaluate GrapesJS/Puck in a **2-week spike** before committing; confirm all licences (MIT/BSD/Apache) at adoption time.

### 7.2 System overview
```
Editor SPA (React)                                  Public Runtime (SSR/Edge)
 ├ Canvas (iframe, shared renderer)                  ├ Router: domain → funnel → page
 ├ Document store (Immer patches, undo/redo)         ├ Renderer: JSON → HTML/CSS (islands)
 ├ Widget registry (schemas, inspector forms)        ├ Forms API → Lead Service → Pipeline/CRM
 ├ Asset manager (upload, optimise)                  ├ Events collector → Analytics/Automation
 └ Autosave/Revision client                          └ CDN cache, ISR, image/font proxy
             │                                                 ▲
             ▼                                                 │ publish (atomic release)
Builder Service: pages, versions, assets, templates, saved blocks, domains, publish pipeline, A/B
             │
Integrations: Pipeline CRM · Consent/Suppression · Automation events · Tracking · Billing/quotas · AI (page copy assistant)
```
- **Document model (versioned JSON):** `Page { id, settings, tree }`, tree = `Section → Row → Column → Element`, each node `{id, type, props, style{desktop, tablet, mobile}, visibility, advanced}`; global style references (`{token: "color.accent"}`); schema version with **migrations**.
- **Widget registry:** each widget declares `type`, `schema` (props for inspector), `defaultProps`, `render` (shared React component), `editorBehaviors` (inline editing, toolbar actions), `serverHooks` (e.g. form submit), `permissions`. Marketplace widgets run **sandboxed** (iframe + postMessage) with declared capabilities.
- **Style engine:** compiles node styles into scoped CSS classes + CSS variables; deduplicates; media queries per breakpoint; emits critical CSS per page.
- **Editor/Runtime parity:** same renderer package consumed by editor canvas and SSR; visual regression tests compare them.
- **Publishing pipeline:** validate → render HTML/CSS → optimise assets → upload to object storage → invalidate CDN → record `funnel_release` (immutable). Rollback = repoint release.
- **Domains:** custom domain attach flow (CNAME/A record), verification, automatic TLS (ACME), redirect www/apex, default platform subdomain/preview URL (as with **Connect Domain** in the screenshot).

### 7.3 Performance and scalability targets
Editor: 500 nodes at 60 fps interaction; drag latency < 16 ms; initial load < 2.5 s; autosave round-trip < 400 ms; undo/redo instant. Runtime: p95 TTFB < 200 ms from CDN; 10k concurrent page views/sec per region with caching; forms API p95 < 300 ms.

---

## 8. Data model

```sql
lead_magnets (                                       -- extends existing lead magnet/page entity
  id UUID PK, organization_id, title, slug,
  builder_mode TEXT DEFAULT 'builder',               -- builder|guided
  starter_design TEXT,                               -- navy_violet|solid_dark|pink_blush|…
  global_styles JSONB,                               -- tokens: colors, typography, buttons, forms, aurora
  pipeline_id UUID NULL, domain_id UUID NULL,
  status TEXT,                                       -- draft|published|unpublished|archived
  start_page_id UUID, settings JSONB,                -- tracking, consent defaults, language, SEO defaults
  created_by, created_at, updated_at, published_release_id
);

funnel_pages (
  id UUID PK, lead_magnet_id, name, slug, page_type,   -- optin|thankyou|content|booking|survey|offer|legal|store_*|custom
  position INT, is_start BOOLEAN, is_system BOOLEAN,   -- thank-you & store pages are system pages
  hidden_in_menu BOOLEAN, status TEXT,                 -- draft|published|unpublished
  seo JSONB, custom_code JSONB, access JSONB,          -- password protection, noindex
  draft_version_id, published_version_id, created_at, updated_at,
  UNIQUE (lead_magnet_id, slug)
);

page_versions (
  id, page_id, version INT, kind TEXT,                 -- autosave|manual|publish|template
  document JSONB, document_schema_version INT,
  summary TEXT, created_by, created_at
);

global_sections ( id, lead_magnet_id, type, name, document JSONB, version );   -- shared header/footer/sections
saved_assets ( id, organization_id, kind,                -- section|row|element
               name, tags TEXT[], document JSONB, thumbnail_url, shared BOOLEAN, created_by );
page_templates ( key PK, name, category, thumbnail_url, document JSONB, funnel_pages JSONB, source ); -- includes starter designs
media_assets ( id, organization_id, type, url, width, height, bytes, alt_default, variants JSONB, folder, created_by );
widget_registry ( key PK, name, category, schema JSONB, version, source,   -- builtin|marketplace
                  permissions JSONB, status );
widget_installs ( organization_id, widget_key, version, enabled );

form_definitions ( id, lead_magnet_id, page_id, element_id, pipeline_id,
                   fields JSONB, consent JSONB, after_submit JSONB, settings JSONB );
funnel_routes ( id, lead_magnet_id, from_page_id, trigger, condition JSONB, to_page_id, priority );  -- conditional routing

custom_domains ( id, organization_id, hostname, status, dns_records JSONB, ssl_status, verified_at, default_for_org BOOLEAN );
funnel_releases ( id, lead_magnet_id, version INT, manifest JSONB, published_by, published_at, status );
page_events ( id, lead_magnet_id, page_id, element_id, session_id, type, metadata JSONB, created_at );  -- view|click|form_start|form_submit|survey_answer
ab_tests ( id, lead_magnet_id, page_id, goal JSONB, status, variants JSONB, started_at, ended_at );
editor_locks ( page_id PK, user_id, acquired_at, expires_at );
page_comments ( id, page_id, element_id, user_id, body, resolved BOOLEAN, created_at );
```
**Notes:** `form_snapshot` on leads captures page id/title, element id and question labels; `consent_records.source_page_id` references the page; existing guided-mode data is mapped into `funnel_pages` documents by the **Convert to builder** tool (one-way, with backup version).

---

## 9. API design

```http
# Lead magnet & create flow
POST   /lead-magnets                       { title, starter_design, builder_mode, template_key? }  → creates magnet + seeded pages
GET    /lead-magnets/{id}                  PATCH /lead-magnets/{id}   (title, global_styles, settings)
GET    /starter-designs                    GET /templates?category=

# Pages (funnel)
GET    /lead-magnets/{id}/pages            POST /lead-magnets/{id}/pages { name, type, template_key?|duplicate_of? }
PATCH  /pages/{pageId}                     { name, slug, seo, settings, hidden_in_menu }
PUT    /lead-magnets/{id}/pages/order      { page_ids[] }
POST   /pages/{pageId}/duplicate | /set-start | DELETE /pages/{pageId}

# Documents & versions
GET    /pages/{pageId}/document            PUT /pages/{pageId}/document  { patch|document, base_version }   (autosave; 409 on conflict)
GET    /pages/{pageId}/versions            POST /pages/{pageId}/versions { summary }   POST …/restore {version}
POST   /pages/{pageId}/lock | DELETE …/lock

# Library
GET/POST/PATCH/DELETE /saved-assets        GET /widgets                 GET /prebuilt-sections
POST   /media/upload (signed URL)          GET /media?folder=&q=

# Forms & routing
GET/PUT /forms/{id}                        GET/PUT /lead-magnets/{id}/routes

# Publish & domains
POST   /lead-magnets/{id}/validate         → checklist (pipeline, consent, links, a11y, SEO, performance)
POST   /lead-magnets/{id}/publish          POST …/unpublish   POST …/rollback { release }
POST   /domains                            POST /domains/{id}/verify  GET /domains

# Public runtime
GET    /{domain}/{funnel}/{page}           POST /public/forms/{formId}/submit      POST /public/events
# Analytics
GET    /lead-magnets/{id}/analytics?range=        GET …/funnel-map
```
All write endpoints enforce org scoping, permissions, quotas and idempotency keys; `document` PUT supports JSON-patch with optimistic version checks.

---

## 10. Security, compliance and trust

- **Custom code:** HTML/CSS/JS blocks restricted to roles with `builder.custom_code`; scripts allowed only from an approved list or inside **sandboxed iframes**; strict **CSP** on published pages; inline event handlers stripped; no access to platform cookies (published domains are separate origins from the console).
- **Rich text/XSS:** server-side sanitization (allow-list) of all HTML from the editor; URL scheme allow-list (`https`, `mailto`, `tel`, anchors); embed fetchers block internal IPs (SSRF).
- **Uploads:** type/size limits, antivirus scan, image re-encoding (strip EXIF/GPS), per-org storage quotas.
- **Forms:** CSRF/session-independent tokens, rate limiting, honeypot/captcha, input validation and phone/email normalization, duplicate checks, PII encrypted at rest, consent stored with page version and text shown.
- **Consent & marketing integrity:** publish checks warn/block on: missing consent for outbound contact; fake countdowns; fabricated testimonials/counters; income-guarantee claims; hidden pre-ticked consent boxes. EU visitors: cookie/tracking consent before loading pixels (banner widget).
- **Tenant isolation:** assets, documents, domains and events scoped per org; signed asset URLs for private media; audit log of publish, domain, custom-code and permission changes.
- **Domains:** verification before serving; TLS automation; takeover protection (reclaim checks on removed CNAMEs).
- **Marketplace widgets (later):** permission manifests, sandbox, code review, versioning, kill switch.
- **Accessibility and legal pages:** privacy/terms page types with templates; footer links prompted at publish.

---

## 11. Integrations with existing modules

| Module | Integration |
|---|---|
| **Pipeline CRM** | Form widget → pipeline intake stage; lead `form_snapshot`; page/step info saved in lead source; pipeline-required publish gate. |
| **Consent & AI Agent** | Consent element populates `consent_records`; Agent readiness check R2 ("consent capture present") reads builder forms. |
| **Automation** | New triggers: `page.viewed`, `form.submitted`, `button.clicked`, `survey.answered`, `funnel.step_completed`, `popup.converted`; actions: "Redirect page", "Show next page" (optional). |
| **Nurturing/Workflows** | Thank-you page can show personalised content from workflow variables; links in messages deep-link to funnel pages with tracking params. |
| **Voice/AI** | Click-to-call/WhatsApp buttons, "Request a call" form variant; AI page-copy assistant (optional) with claims linter. |
| **Tracking** | Existing pixel settings become funnel-level defaults; event mapping per widget. |
| **Design system** | Starter designs/accent/aurora map to global styles; existing guided lead magnets remain editable in Guided mode or can be **converted**. |
| **Billing/quotas** | Page/funnel limits (e.g. "3 / 3 pages" badge), pages per funnel, storage, custom domains, A/B tests, marketplace entitlement. |
| **Analytics** | Funnel dashboards joined with CRM outcomes (lead → won) for revenue attribution. |

---

## 12. Permissions and roles

`builder.view`, `builder.edit`, `builder.publish`, `builder.custom_code`, `builder.manage_domains`, `assets.manage`, `templates.manage`, `widgets.install`, `funnel.delete`. Reps/viewers can preview; only editors can change; publishing and domain changes need elevated roles; optional approval workflow before publish (agency/client mode: agency edits, client approves).

---

## 13. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **B0 — Spike & foundations** | Editor framework decision (GrapesJS/Puck/custom), document schema v1, widget registry design, style engine prototype, licence review | 2 weeks |
| **B1 — Core editor** | Canvas (iframe), drag-and-drop (library → canvas, reorder), selection overlays, navigator, undo/redo, keyboard shortcuts, autosave/save states, page document persistence | 5 weeks |
| **B2 — Elements & inspector** | Layout, text, media, button, icon, social, divider/spacer; inline editing (TipTap); inspector Content/Style/Advanced; global colours/typography | 5 weeks |
| **B3 — Responsive & global styles** | Breakpoints, per-device overrides, visibility, reverse stacking, global styles manager, starter designs as presets, device preview | 3 weeks |
| **B4 — Pages & funnel manager** | Pages panel (search, drag reorder, ⋯ menu), page switcher dropdown, add/duplicate/delete, system Thank-you page, per-page settings/SEO, navigation widgets, global header/footer, URL preview | 3 weeks |
| **B5 — Forms, surveys & CRM** | Form/Survey widgets, consent block, pipeline link/gate, duplicate prevention, hidden UTM, after-submit routing, events to Automation, lead snapshot | 4 weeks |
| **B6 — Create flow & library** | Create New Lead Magnet modal, starter designs, templates, prebuilt sections, saved assets, media library, "Convert guided → builder" | 3 weeks |
| **B7 — Publish & domains** | Validate checklist, atomic releases/rollback, SSR/edge renderer, image/font optimisation, custom domains + TLS, SEO outputs, a11y lint | 4 weeks |
| **B8 — Conversion widgets** | Countdown, progress bar, sticky bar/CTA, popups/exit-intent, FAQ/accordion, testimonials, event card, toasts (real data) with integrity rules | 3 weeks |
| **B9 — Versioning & collaboration** | Revisions UI, compare/restore, locking, comments, roles/approvals | 2.5 weeks |
| **B10 — Analytics & A/B** | Funnel analytics, funnel map overlay, A/B testing, conversion goals | 3 weeks |
| **B11 — Extensibility (optional)** | Widget Marketplace (sandbox, review), Store widgets/pages, real-time co-editing, AI page assistant, heatmaps | 8+ weeks |
| **MVP (B0–B7)** | Create flow, full editor, responsive, multi-page funnel, forms→CRM, publish with domains | **≈ 29 engineer-weeks; ≈ 4–5 calendar months with 5–6 engineers + 2 designers** |
| **Full core (B0–B10)** | | **≈ 38 engineer-weeks; ≈ 6–7 calendar months with 5–6 engineers** |

Recommended order: B0 → B1 → B2 → B3 → B4 → B5 → B6 → B7 (launch MVP to pilot users) → B8 → B9 → B10 → B11.

---

## 14. Testing plan

- **Unit:** document operations (insert/move/duplicate/delete/patch), style engine output, responsive inheritance, migrations of document schema, slug/route validation, conditional routing.
- **Component/visual regression:** each widget in editor vs published render (pixel diff across breakpoints), theme/preset switching, RTL and long-text cases.
- **E2E (Playwright):** create magnet from modal (each starter design) → editor opens → drag 2-column row → add headline/paragraph/image/button/form → edit inline → mobile override → add page via Pages panel → reorder pages → switch pages via dropdown → connect pipeline → publish → submit lead on live URL → thank-you page → lead appears in pipeline with consent and `form_snapshot`.
- **Cross-browser/device:** Chrome, Safari, Firefox, Edge; iOS/Android browsers for published pages.
- **Performance:** editor stress (500+ nodes), autosave under load, published page Lighthouse (LCP/CLS budgets), CDN cache hit ratio, form API load test.
- **Security:** XSS payloads in rich text/custom code/embeds, SSRF on embeds, upload malware, CSP validation, form abuse (bots, rate limits), tenant isolation tests, domain takeover scenarios.
- **Accessibility:** keyboard-only editor operation for core actions, screen-reader labels, published-page WCAG AA checks.
- **Data integrity:** concurrent edits (lock/409), autosave conflicts, publish atomicity and rollback, version restore.
- **Usability testing:** task-based tests with non-technical users (build and publish a 2-page funnel < 30 minutes).

---

## 15. Acceptance criteria

1. **Create New Lead Magnet** modal supports title + starter design selection (Navy → Violet, Solid Dark, Pink → Blush), Cancel, and **Create → Open Editor**, which opens the builder with seeded Opt-in and Thank-you pages in the chosen design.
2. The editor provides: Quick Add library with categories (Sections, Rows, Elements, Prebuilt Sections, Saved Assets, Widget Marketplace placeholder, Store placeholder), search, 1–6 column rows, text elements (Headline, Sub-headline, Paragraph, Bullet list, Rich text), buttons, forms and surveys, social icons, countdown timers, images, progress bar.
3. Elements can be **dragged from the library, reordered, resized and edited inline**; the inspector offers Content/Style/Advanced with per-device overrides; changes appear instantly on the canvas.
4. **Desktop/tablet/mobile** editing works with independent overrides, visibility per device and accurate preview; published pages match the editor render.
5. **Undo/redo**, autosave (toggle with visible state), manual save, revision history and restore function without data loss, including after reload.
6. The **Pages panel** lists funnel pages with search, drag-to-reorder, ⋯ menu (rename, duplicate, settings, set start page, delete) and add page; the **toolbar page dropdown** switches pages in the same editor session; the Thank-you page cannot be deleted without a replacement.
7. Page settings (slug, SEO, custom code) and a **preview URL** with **Connect Domain** work; slug conflicts are prevented; changes to slugs create redirects.
8. Form widgets post to a linked **pipeline**; publishing is blocked until a pipeline and required consent are configured; leads appear in CRM with the page/step in their source and a complete `form_snapshot`.
9. Conditional routing (e.g. survey answer → specific page) and "next step" actions work and are visible on the funnel map.
10. **Publish** runs a validation checklist, releases all changed pages atomically to the CDN/custom domain, and **rollback** restores the previous release.
11. Published standard opt-in pages meet the performance budget (LCP < 1.5 s on mobile 4G p75, CLS < 0.1) and pass automated WCAG AA checks on contrast, labels, alt text and headings (or surface fixable warnings).
12. Security tests show no stored XSS via rich text/custom code, no SSRF via embeds, sandboxed marketplace/custom scripts, and strict tenant isolation.
13. Integrity checks flag fake countdowns, fabricated testimonials/counters and income-guarantee claims before publish.
14. Analytics show per-page views, form conversion, step-to-step conversion and device/source split within 5 minutes; Automation receives `form.submitted` and `page.viewed` events.
15. Existing guided lead magnets remain functional; **Convert to builder** produces an equivalent page set with a restorable backup.

---

## 16. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Scope explosion ("exactly like Elementor/GoHighLevel") | Delays, quality issues | Define parity matrix (§5.3), ship MVP B0–B7, prioritise lead-capture workflows; marketplace/store later |
| Editor/runtime rendering mismatch | Broken published pages | Shared renderer package, visual regression CI, preview-from-release |
| Performance regressions on large pages | Poor UX/SEO | Performance budgets in CI, islands architecture, asset optimisation, node limits with warnings |
| Security via custom code/embeds | Account takeover, data leaks | Role gating, sandboxing, CSP, allow-lists, separate origin for published pages |
| Legal/IP exposure from mimicking competitors | Claims | Original design/code/templates, licence audit of dependencies, no use of third-party trademarks/assets |
| Compliance failures (consent, trackers) | Fines, bans | Consent element mandatory with agent/automation, EU tracking consent, publish checks |
| Data loss/conflicts in autosave | Lost work | Operation log, version checks, local buffer, revisions, locking |
| Complexity for non-technical users | Low adoption | Guided mode, templates, prebuilt sections, onboarding tour, AI assistant (later) |
| Domain/SSL issues | Downtime | Verified onboarding flow, monitoring, automatic renewal, fallback platform URL |

---

## 17. Open decisions

1. **Framework:** custom core vs GrapesJS/Puck/Craft.js — decide after the B0 spike (licence, SSR parity, extensibility).
2. **Store/commerce scope:** include cart/checkout/product pages in the first year, or keep as placeholders (the screenshot shows Store pages and Store widgets)?
3. **Widget Marketplace:** timeline, revenue share, review process, sandbox technology.
4. **Custom code policy:** who may add JS, which domains are allow-listed, whether to offer "agency mode" with approvals.
5. **Domain infrastructure:** managed provider (e.g. SaaS-domain proxy) vs self-managed ACME; apex domain support; DNS verification UX.
6. **Breakpoints:** fixed three or custom breakpoints per funnel; tablet editing default.
7. **Collaboration:** lock-based in v1 vs real-time CRDT co-editing sooner.
8. **Templates:** who creates/curates the template library; licensing of fonts/images/icons (stock integration?).
9. **Pricing/quotas:** pages per funnel, funnels per plan, storage/bandwidth limits, A/B tests, domains.
10. **Guided vs builder:** keep both modes long-term or migrate everyone to builder with a "simple mode" skin?
11. **AI assistance:** page/copy generation in v1 or later; claims-linter enforcement for AI-generated text.
12. **Analytics privacy:** heatmaps/session replay scope and consent requirements by region.
13. **Dynamic content:** CMS collections/personalisation beyond lead variables.
14. **Importers:** HTML/ZIP import, competitor funnel import (legal review), export of published static site.

---

*Evidence note: derived from the three screenshots provided (Create New Lead Magnet modal with starter designs; page-builder editor with toolbar, Quick Add panel categories, page dropdown and device toggles; Pages panel with Home/Contact Us/Testing and Store pages) and the product owner's request for an Elementor/GoHighLevel-style builder. Competitor products are referenced only for functional expectations. Library choices, licences, schemas and endpoints are proposals to validate with engineering, legal counsel and a technical spike before implementation.*
