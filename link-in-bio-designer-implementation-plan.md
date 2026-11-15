# Link in Bio: rebuild the editor to match the reference screenshots

## 1. Goal

I read "designed as image" as **"designed like the attached images"**. The 20 screenshots show a Link in Bio designer that the current page is far from. If you meant something else (for example, exporting the page as a picture, or templates built from photo backgrounds), tell me and I'll adjust the plan.

What the screenshots show, and the plan delivers:

- A **TEMPLATES panel with 150 designs** (count badge "150") shown as a two-column scrolling grid of small previews. The selected one is marked with a star.
- **Content / Design tabs.**
  - Content: **Add Link, Add Video, Add Banner, Add Heading, Add Text**, a "No blocks yet" drop area, and drag-to-reorder.
  - Design: **Profile** card (Logo / profile picture with Upload image and a Shown toggle, Brand name with a Shown toggle, Bio, Logo size slider in px), **Accent color** swatches, and the hint "Pick a template from the panel on the left to change your page style."
- A **Live Preview** phone frame with a "Made with …" pill at the bottom.
- A header with a back arrow, "Link in Bio", "Design your page and reorder links by dragging.", and a **Publish** button.
- A **Draft / address bar** (`<host>/<name>`) with **Edit** and **Copy**, and the hint "Hit Publish to make this link live."

## 2. What the code does today (verified by reading)

| Piece | Today | File |
|---|---|---|
| Editor | A 202-line form: page name, address, bio, photo address (a pasted https link), a "Look" dropdown, a published checkbox, a flat list of links with up/down arrows, and a basic preview. One explicit **Save** button | `app/(console)/link-in-bio/page.tsx` |
| Themes | **4** (`midnight`, `light`, `ocean`, `sunset`), each just 5 colors | `lib/link-in-bio/shared.ts` |
| Content | Only links (`BioLink`: title, url, enabled, clicks) | `lib/link-in-bio/shared.ts`, `store.ts` |
| Public page | `/bio/<slug>`, a server component that draws avatar, name, bio and link buttons. Link clicks go through `/api/bio/<slug>/go/<linkId>` (counted, URL re-validated); views through a beacon | `app/bio/[slug]/page.tsx`, `app/api/bio/[slug]/*` |
| Storage / API | Per-workspace document `link-in-bio`; `GET/POST /api/link-in-bio`, `PUT/DELETE /api/link-in-bio/[id]`. Up to 50 pages and 40 links; counts are server-owned | `lib/link-in-bio/store.ts`, `app/api/link-in-bio/*` |
| Uploads | `POST /api/upload` (signed-in reseller or admin) returns `/api/uploads/<name>`; `safeAvatarUrl` already accepts that path | `app/api/upload/route.ts` |
| Drag and drop | No DnD library in `package.json` | `package.json` |

None of the screenshot's templates (Kraft, Lime, Cosmic, Jaipur, …) exist anywhere in the repo. The `public/snapshot-thumbs/*.png` files belong to the Client Portals store templates, not to this feature.

## 3. Design decisions

1. **Templates are data plus one renderer, not 150 image files.** Each template is a small definition (background layers, pattern, text and button colors, button style, avatar shape, font stack). One `BioRenderer` component draws the live preview, the public page **and** the mini thumbnails in the panel, so a thumbnail can never differ from the real page. This keeps the bundle small and lets the accent color and logo size apply everywhere.
2. **Backgrounds are CSS only** (gradients, grid and dot patterns, rays, mandala and weave patterns as inline SVG data URIs written by us). No external image URLs, nothing a user can type into a style.
3. **Blocks replace links.** A page has an ordered list of blocks: `link`, `video`, `banner`, `heading`, `text`. Old pages migrate automatically (links become link blocks).
4. **Autosave drafts; Publish makes it live.** Matches the screenshot (no Save button, a Draft badge, a Publish button).
5. **The user's strings never reach CSS or HTML unescaped.** Only validated hex colors and a clamped number (logo size) go into styles. Video embeds are limited to YouTube and Vimeo by ID.

## 4. Implementation steps

### Step 1: template system (`lib/link-in-bio/templates.ts`, pure, no Node imports)
- Type `BioTemplate`:
  `key, name, family ("dark" | "light" | "gradient" | "pattern" | "indian-craft" | "retro" …), mode ("dark" | "light"), bg (CSS background value built from our own gradients/SVG), overlay? ("dots" | "grid" | "rays" | "mandala" | "weave" | "noise"), palette { text, muted, card, cardText, border, accent }, button { style: "fill" | "outline" | "glass" | "soft", radius }, avatar ("circle" | "squircle"), font ("sans" | "serif" | "mono")`.
- Author the **150 entries** from the names visible in the screenshots, grouped by family (see the appendix). Use a small helper so each entry is one line, and a few shared overlay builders so the pattern families (Jaipur, Marigold, Peacock, Rangoli, Bagru, Khadi, Jute, Udaipur, Jodhpur, Bandhani, Kalamkari, Ikat, …) share code.
- Helpers: `templateByKey(key)`, `DEFAULT_TEMPLATE = "kraft"` (the screenshots default to Kraft, with the star), `readableOn(bg)` (picks black or white for button text from the luminance, so any accent stays readable).
- Legacy map: `midnight → midnight`, `light → clean`, `ocean → sky`, `sunset → sunset`.

### Step 2: one renderer (`components/link-in-bio/bio-renderer.tsx`)
- Server-component-safe (no hooks). Props: `page` (name, bio, avatar, blocks, template, accent, logoSize, showLogo, showName) and `mode: "live" | "preview" | "thumb"`.
- Draws background, optional overlay, avatar (logo size 64–160 px, default 112 as in the screenshot), brand name, bio, blocks, and the footer pill.
- Block drawing: link button (template button style), video (16:9 iframe), banner (image, optionally linked), heading, text.
- `thumb` mode draws the miniature seen in the panel (avatar plus two bars) from the same tokens.
- Links in live mode go through `/api/bio/<slug>/go/<blockId>`; in preview mode they are inert.
- Respect `prefers-reduced-motion` (no animated backgrounds; all templates are static).

### Step 3: data model and API
- `lib/link-in-bio/shared.ts`: add to `BioPage` `template: string`, `accent: string` (hex), `logoSize: number`, `showLogo: boolean`, `showName: boolean`, `blocks: BioBlock[]`. `BioBlock` is a union:
  - `link { id, title, url, enabled, clicks }`
  - `banner { id, imageUrl, alt, url?, enabled, clicks }`
  - `video { id, provider: "youtube" | "vimeo", videoId, title?, enabled }`
  - `heading { id, text, enabled }`
  - `text { id, text (≤ 600), enabled }`
  - Keep `theme` readable for old data; stop writing it.
- Validators in `shared.ts` (tested): `parseVideoUrl()` (youtube.com/watch, youtu.be, shorts, vimeo.com → `{provider, videoId}` by strict regex, else null), `safeAccent()` (`#rrggbb` only), `clampLogoSize()`, extend `safeImageUrl()` for banners (https or `/api/uploads/<name>`, same rule as avatars).
- `lib/link-in-bio/store.ts`:
  - `applyInput`: accept `template` (must exist in the template table), `accent`, `logoSize`, `showLogo`, `showName`, `blocks` (max 40; each block sanitised by type; clicks stay server-owned and carry over by id).
  - `load()` migration: a page with `links` and no `blocks` gets `blocks` built from `links`, `template` from the legacy `theme`, defaults for the rest. Written on the next save.
  - `recordClick(slug, blockId)` works for `link` and `banner` blocks.
- Routes: no new routes. `PUT /api/link-in-bio/[id]` takes the new fields. `ownerRoute` wrapping stays, so `route-coverage` keeps passing.

### Step 4: public page (`app/bio/[slug]/page.tsx`)
- Replace the inline markup with `BioRenderer mode="live"`.
- Set `generateMetadata` description and `og:image` from the logo when present.
- Video iframes: `https://www.youtube-nocookie.com/embed/<id>` and `https://player.vimeo.com/video/<id>`, with `loading="lazy"`, `referrerPolicy`, and a restrictive `sandbox`/`allow`. Check `next.config.ts` / `proxy.ts` for a CSP or frame rules before shipping (I did not find a `frame-src` entry, but confirm).

### Step 5: the designer UI (`app/(console)/link-in-bio/page.tsx`, split into components)
Three columns on wide screens (templates, editor, live preview); stacked with a sticky preview toggle on narrow ones.
- **Header:** back arrow, title and subtitle, **Publish** (becomes **Unpublish / Published** once live).
- **Address bar:** Draft or Live badge, `host/<slug>`, **Edit** (inline slug edit using the existing uniqueness rules), **Copy**, and the "Hit Publish…" hint while in draft.
- **Templates panel** (`template-panel.tsx`): "TEMPLATES" with the count, a two-column grid of `BioRenderer mode="thumb"`, the name under each card, a star on the selected one, scroll the selected card into view, keyboard focus and `aria-pressed`. Render in chunks of about 30 with an IntersectionObserver (or `content-visibility: auto`) so 150 cards stay light.
- **Content tab:** the five **Add …** buttons, a "No blocks yet" empty state, block cards with drag handle, enable toggle, delete, and the up/down buttons kept for keyboard users. Native HTML5 drag and drop for reordering (no new dependency).
- **Design tab:** Profile card (upload through `/api/upload` with `kind` image; the "Shown" toggles; brand name; bio with the 280 limit; logo size slider 64–160 showing the px value), Accent color row (the 10 swatches in the screenshot plus a custom color input), and the hint line.
- **Autosave:** debounce about 800 ms, `PUT`, a small "Saving… / Saved" indicator, an error toast on failure. Publish sends `published: true`.
- **Multiple pages:** keep the page switcher and "+ New page", shown only when there is more than one page or the user asks, so the single-page layout in the screenshot stays clean.
- Use the existing CSS variables (`--accent`, `--bg-panel`, …) for the editor chrome, per project conventions. Gate any browser-only value behind a mounted flag to avoid hydration errors.

### Step 6: branding footer
- The screenshot shows a "Made with Adoll" pill. Use the platform brand constant and render it in `BioRenderer`. Whether resellers can hide it is an open question (section 6).

### Step 7: tests (Vitest)
- `lib/link-in-bio/__tests__/templates.test.ts`: exactly 150 entries; unique keys and names; every background string contains only our own gradient/SVG (no `url(http`); every palette has a button/text contrast ratio of at least 4.5; `readableOn` is correct for light and dark accents; every legacy theme maps to an existing template.
- Update `link-in-bio.test.ts`: block sanitising (video allowlist, rejects `javascript:` and foreign hosts, banner image rule, max 40 blocks, text length), `safeAccent`, `clampLogoSize`, legacy `links → blocks` migration, clicks survive a reorder and cannot be set by the client, `recordClick` on a banner block.
- `bio-renderer` render test: output has no raw user HTML; thumbnail mode renders without a page.
- Then `npx tsc --noEmit -p .`, `npx vitest run lib/link-in-bio`, and open `/link-in-bio` and a published `/bio/<slug>` in the dev server: switch several templates, add one block of each type, reorder by drag, upload a logo, publish, open the public page on a phone-width window.

## 5. Phasing (so something ships early)

- **Phase A (about 3 days):** Steps 2–5 with about 40 templates covering every family and every overlay type, blocks, autosave and Publish.
- **Phase B (about 2 days):** the remaining templates, the pattern families, polish, tests and QA.

Total: about 5–6 days. Writing 150 good-looking template definitions is the largest single task.

## 6. Open questions (my default if unanswered)

1. **Did you mean "like the images"?** (see section 1). *Default: yes.*
2. **Public address:** the screenshot shows `<short host>/tanmoy`, but today pages live at `/bio/<slug>`. *Default: keep `/bio/<slug>` and show that in the address bar; a short-domain rewrite in `proxy.ts` can be a later step.*
3. **"Made with …" pill:** can resellers remove it? *Default: always shown.*
4. **Click tracking for banners and the existing analytics:** counted like links. *Default: yes.*
5. **Per-user templates count:** all 150 for every reseller, or some locked by plan? *Default: all unlocked.*

## Appendix: template names read from the screenshots

Grouped for authoring; verify the total is 150 and fill any gaps from the live reference.

- **Classic / default set:** Electric, Clean, Forest, Candy, Paper, Rainbow, Kraft, Aurora, Midnight, Onyx, Carbon, Emerald, Sunset, Peach, Linen, Snow, Sky, Mint, Bubblegum, Grape, Neon, Retro
- **Color and mood:** Lime, Mono, Cosmic, Festive, Rainy Night, Black Gold, Pastel Sky, Warm Cream, Y2K, Tropical Sunset, Cyber Street, Botanical, Emerald Ink, Sunrise, Tangerine, Matcha, Lavender, Crimson, Honey, Glacier, Wine, Citrus
- **Dark and glow:** Abyss, Graphite, Sapphire, Plum, Espresso, Cobalt, Magenta, Lagoon, Obsidian, Nebula, Ember, Arctic, Jade, Ruby, Velvet, Noir, Moss, Cocoa, Magma, Starlight, Pulse, Royal, Steel, Indigo
- **Light and soft:** Blush, Sage, Cloud, Butter, Platinum, Chrome, Horizon, Tide, Dusk, Dawn, Quartz, Ivory, Marble, Terra, Blossom, Lilac, Aqua, Sunbeam, Neon Pink, Mint Cream, Peachy
- **Tech and futuristic:** Flux, Circuit, Hologram, Vaporwave, Prism, Obsidian Flux, Iridescent, Laser, Solarpunk, Arctic Aurora, Starfield
- **Indian craft and pattern:** Jaipur, Marigold, Peacock, Rangoli, Bagru, Terracotta, Henna, Khadi, Jute, Indigo Loom, Sepia, Heirloom, Postcard, Udaipur, Jodhpur, Bandhani, Saffron, Kalamkari, Ikat, Pashmina
- **Vintage and paper:** Brass, Parchment, Typewriter, Gramophone, Botanical Print, Denim, Oat, Clay
- **Nature and fresh:** Fern, Flamingo, Seafoam, Amethyst, Topaz, Turquoise, Mono Soft, Inkwell, Champagne, Velvet Noir, Coral Reef, Meadow, Twilight, Marmalade, Mocha, Porcelain
