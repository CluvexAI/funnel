# Funnel Section Library: Implementation Plan

**Goal:** give the funnel page builder (`/lead-magnets/[id]/builder`, opened from the funnel edit page) a visual section library like the one in Connector AI: pick a category, see real previews, click or drag to insert.

**Based on:** the Connector AI editor (site `cluvex`, page `index`) and `CluvexAI/funnel` at commit `d0feb4b`.

## 1. What Connector AI does

- A **Sections** list with 16 categories, each labelled 35 designs (560 in total): Hero, About, Features, Services, Pricing, Testimonials, Team, Call to Action, Stats, Logos, FAQ, Gallery, Steps, Contact, Newsletter, Footer.
- Clicking a category opens a flyout of thumbnails. Each thumbnail inserts that design.
- **Added Sections** lists what is on the page, with locate and remove.
- Section toolbar: make global (synced across pages), align, layout, color, spacing and size, move, duplicate, delete.
- Global Styles: brand, text, background and border colors, color schemes, fonts.

Layouts seen in the previews (only these four categories were opened):

| Category | Layouts seen |
|---|---|
| Hero | Oversized editorial headline; headline with side index; centered; dark gradient |
| Features | Alternating image and text; intro beside numbered list |
| Pricing | Comparison table; pitch beside single price card |
| Contact | Details beside form; one question at a time; large email statement; channel list |

## 2. What you already have

| Piece | Where (`src/components/builder/`) | Status |
|---|---|---|
| Section → Row → Column → Element model | `model.ts` | Reuse as is |
| 16 categories, 2 templates each (32) | `prebuilt.ts` | Expand |
| Click and drag insert (`prebuilt:<key>`) | `editor-shell.tsx`, `dnd.ts` | Reuse |
| Template list | `editor-shell.tsx` | Text-only buttons, **no previews** |
| "+" inserter between sections | `renderer.tsx`, `editor-shell.tsx` | Offers blank widths only |
| Move, duplicate, delete on sections | `renderer.tsx` | Done |
| "Save as asset" | `editor-shell.tsx` | Placeholder toast |
| Widgets: form, faq, pricingTable, testimonials, logoShowcase, photoGallery, numberCounter, subscribe | `registry.tsx` | Reuse |

The work is mainly **a preview gallery and more designs**. No new document format or database migration is needed. The website builder uses the same `BuilderContent`, so it gets the library too.

## 3. Scope

### Categories

Keep your existing keys so saved code and starters keep working.

| Connector AI | Yours | Action |
|---|---|---|
| Hero | Welcome (`Welcome`) | Rename label to "Hero" |
| About, Testimonials, Team, FAQ, Footer, Call to Action | Same | Add designs |
| Pricing | Plan Selection | Rename label to "Pricing" |
| Logos | Partners | Rename label to "Logos" |
| Features, Services, Stats, Gallery, Steps, Contact, Newsletter | Missing | **Create** |

Your other categories (For Who, Guarantee & Awards, Image Slider, List, Mega Menu Headers, Product, Store Sections) stay. Total: 23 categories.

### Design count (proposed)

- **Release 1:** 6 designs in each of the 16 Connector-equivalent categories (96).
- **Release 2:** 12 each (192).
- **Beyond:** add where insert data shows demand. 35 each is not a sensible first target, since each design needs QA on three screen widths.

Write your own layouts and copy. Use Connector AI as a pattern reference, and do not copy its markup, text or artwork.

## 4. Architecture

### 4.1 Template files

Split `prebuilt.ts` into one file per category and keep its current exports (`PREBUILT_SECTIONS`, `buildPrebuilt`, `templateElement`, `templateSection`), which `starters.ts` and tests rely on.

```
builder/sections/
  helpers.ts      el, section, cols, tones
  hero.ts  about.ts  features.ts  ...
  index.ts        assembles PREBUILT_SECTIONS
```

Extend the template type:

```ts
export interface PrebuiltTemplate {
  key: string;            // stable, e.g. "features-zigzag"
  name: string;
  tags?: string[];        // "centered", "split", "image", "form"
  build: () => AnyNode;
}
```

### 4.2 Multi-row, multi-column helpers

The current `sectionWith` creates one row with one column. Most new layouts need a heading row plus a column row. Columns cannot contain rows, so design each card as a styled column.

```ts
function cols(items: AnyNode[][], card?: NodeStyle): ContainerNode {
  const row = createRow(items.length);
  row.children.forEach((c, i) => {
    const col = c as ContainerNode;
    col.children = items[i];
    if (card) col.styles = { desktop: card };
    if (items.length >= 3)
      col.styles.tablet = { flexBasis: "calc(50% - 16px)", maxWidth: "calc(50% - 16px)" };
  });
  return row;
}
```

Phones already stack columns to 100% (`mobileBaseFor` in `styles.ts`).

### 4.3 Theming

Some current bands hardcode colors (`DARK_BAND`, `LIGHT_BAND`). New designs should use `var(--accent)`, `var(--text)`, `var(--muted)`, `var(--radius)` and `color-mix()`, so they follow the funnel's theme. Offer **Theme / Light / Dark** as a switch in the gallery, not as separate designs.

### 4.4 Preview gallery

New component `section-gallery.tsx`:

- Left column: categories with counts and a search box. Right flyout: thumbnails.
- Render each thumbnail with your own `DocRenderer` in `mode="preview"`, at 1200 px wide and scaled down. Previews then show the user's colors and fonts, and need no screenshot files.
- Pass a unique `scopeId` per thumbnail. Without it, theme variables are written to `:root`.
- Build each template once (memoize) and render only visible thumbnails (`IntersectionObserver`).
- Make thumbnails `inert` with `pointer-events: none`.
- Click calls `addQuick("prebuilt:<key>", sectionPickerTarget)`. Drag calls the existing `startDrag`.
- The "+" inserter opens this gallery, with **Blank section** (the current width tiles) as the first entry.

**Fix this first, or drag and drop will break.** `shellOf` in `editor-shell.tsx` finds the canvas with `document.querySelector("[data-canvas-root]")`. Every `DocRenderer` emits that attribute, so a thumbnail earlier in the page would be picked instead of the canvas. Scope the lookup to a canvas ref, or add a `thumbnail` mode that omits `data-canvas-root` and `data-bid`.

### 4.5 Added Sections panel

A list of page-level sections above the categories: name, locate (select and scroll), remove (with undo). Set `section.name` to the template name so entries are readable.

## 5. Designs for release 1

Proposed layouts, six per category.

| Category | Designs | Main widgets |
|---|---|---|
| Hero | Centered; split image; side form; editorial; dark gradient; video | headline, form, image, video |
| About | Image story; story and stats; timeline; mission; founder note; values grid | imageFeature, numberCounter |
| Features | 3 cards; 2×2; zigzag; numbered list; image beside bullets; highlight card | paragraph, image, bulletList |
| Services | Cards; priced list; image cards; split intro; process cards; dark grid | services, image, button |
| Pricing | 3 tiers; single offer; 2 tiers; comparison; offer stack; price with guarantee | pricingTable, bulletList |
| Testimonials | Grid; single large quote; video and quote; rating bar; wall; logo and quote | testimonials, reviews |
| Team | Grid; cards; founder spotlight; compact row; dark; with hiring CTA | image, paragraph |
| Call to Action | Band; split; with form; with countdown; guarantee; minimal | button, form, countdown |
| Stats | 3 up; 4 up; dark band; beside text; cards; with headline | numberCounter |
| Logos | Strip; grid; with heading; dark; with stat; with quote | logoShowcase |
| FAQ | Accordion; intro; two column; side heading; with CTA; dark | faq |
| Gallery | 3 grid; 4 grid; feature image; slider; captions; with CTA | photoGallery, imageSlider |
| Steps | 3 numbered; 4 numbered; vertical; with images; alternating; with CTA | headline, paragraph, image |
| Contact | Details and form; centered form; large email; channel list; with map; booking | form, map, calendar |
| Newsletter | Centered; split; band; card; with benefits; footer strip | subscribe |
| Footer | Links; social; columns; minimal; with newsletter; dark | navMenu, socialIcons |

### Widget gaps

| Need | Gap | Proposal |
|---|---|---|
| Contact form with a message | `form` offers name, email and phone, no message box | Add an optional message field, and carry it through lead capture into the pipeline |
| Feature comparison table | `pricingTable` takes plan, price and a feature list | Add a table option, or ship that design in release 2 |
| One question at a time | Not a `form` layout | Test the existing `survey` widget first |

## 6. Phases

| Phase | Work | Done when |
|---|---|---|
| 0. Safety | Scope the canvas lookup; split template files; keep keys | Existing tests and drag and drop pass unchanged |
| 1. Gallery | `section-gallery.tsx`, previews for the current 32, "+" opens it, Added Sections | Any template can be inserted by click, drag or "+" |
| 2. New categories | Helpers, then Features, Services, Stats, Steps, Gallery, Contact, Newsletter; label renames | 6 designs each, checked at all three widths |
| 3. Fill out | Bring the other 9 categories to 6; message field; tone switch | 96 designs in the 16 categories |
| 4. Extras | "My sections" (replaces the Save as asset toast); global sections synced across pages | Saved sections reusable in the workspace |

Global sections change the document model (a shared reference plus a migration), so plan them separately.

## 7. Testing

- Update `__tests__/prebuilt.test.ts`: it expects the exact list of 16 category names.
- For every template: unique ids, known widgets, only allowed parent and child types, unique keys.
- Gallery: click inserts after the chosen section; undo removes it; drag still lands correctly with the gallery open.
- Check each design at desktop, tablet and mobile, on a dark and a light theme.
- Publish a test funnel and confirm each form and subscribe design records a lead.
- Before finishing: `npx tsc --noEmit -p .`, the builder Vitest files, and a check in the dev server (per `CLAUDE.md`).

## 8. Risks

| Risk | Detail | Mitigation |
|---|---|---|
| Document size | All builder pages in a workspace are saved as one string capped at 8,000,000 bytes, and a page can be stored under both its id and slug | Keep templates lean, never embed base64 images, measure a 20-section page; consider one record per page |
| Gallery speed | Many live previews | Lazy render, one category at a time |
| Widget side effects | Timers, counters and store widgets run inside previews | Use static output for thumbnails where needed |
| Placeholder content going live | Sample quotes, logos and numbers can be published as if real | Label them clearly as samples and warn at publish |

## 9. Decisions to confirm

1. This plan targets the drag-and-drop builder, not the tabbed form editor at `/lead-magnets/[id]/editor`.
2. Release 1 is 6 designs per category, not 35.
3. Global synced sections wait until phase 4.
