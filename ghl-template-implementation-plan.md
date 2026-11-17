# Website Template Library: Implementation Plan for Our Website Building Tools

Source: GoHighLevel (GHL) "Template library — Websites" (sub-account `H4wR5banKuzVEzcifbuF`), reviewed 2026-11-16.

---

## 0. Read this first (scope and honesty notes)

| Item | What I actually found |
|---|---|
| Template count | The library lists ~657 category slots, but many templates sit in several categories. I harvested **358 unique templates**, not 500+. Unfiltered "Default" view only renders 22 cards, so every category had to be opened one by one. |
| Categories | 18 filters: Automotive 41, Beauty & Fashion 52, Business/Coaching/Consulting 50, Creative 41, Ecommerce Store 28 (+1 duplicate-named filter with 1), Financial 41, Health & Wellness 46, Holidays 1, Home Services 82, Insurance 22, Legal 31, Marketing Agency 48, Medical 53, Other 17, Real Estate 45, Restaurant & Bar 37, Travel & Hospitality 21. |
| How colors/structure were captured | Every card has a full-page 1920px-wide preview image (`.../templates/<account>/<templateId>/generated/thumbnail.jpg`, ~2×–5× as tall as wide). I analysed 353 of them in-browser (palette, hero/footer color, section-boundary count, photo density). **These are pixel-derived estimates, not CSS values.** |
| Real page code | Live previews render in cross-origin iframes, so I could not read their HTML/CSS. Fonts and layout details below were **visually confirmed on one template only (Roofing)**. Treat font names as "verify per template". |
| Not done | I did not download the actual image files into our workspace (shell cannot reach that host), and I did not open each of the 358 previews. Section order per category is inferred from the thumbnails and the Roofing preview; Phase 1 below verifies it. |
| Licensing | The templates and their images are HighLevel's. Copy **structure, layout patterns, spacing and palette logic**; re-source imagery (own library, licensed stock, or generated) rather than hot-linking `storage.googleapis.com/msgsndr/...` assets. |

---

## 1. Findings that drive the design

### 1.1 Page anatomy (across 353 analysed templates)

- **Length:** median page height ≈ **3.15× width** (p10 2.1×, p90 4.7×). At 1920px wide that is ≈ 6,000px, i.e. long single-page sites, not 4-section landers.
- **Sections:** median **~21 visual bands** (p10 12, p90 28). Ecommerce is shortest (~16), Health & Wellness longest (~23), Automotive heavy (~24 on the sample).
- **Body background:** almost always white/near-white (`#ffffff`, `#fefefe`, `#fcfcfc`). Color lives in the hero, a CTA band, and the footer.
- **Hero/footer pairing (353 templates):**
  - light hero + dark footer: 122 (35%)
  - dark hero + dark footer: 104 (29%)
  - light hero + light footer: 105 (30%)
  - dark hero + light footer: 26 (7%)
  - So **~64% of templates use a dark footer.** Default to dark footer.
- **Photo density:** about 10% of pixels are high-contrast photographic edges on average; Restaurant & Bar is highest (~13%), Marketing Agency lowest (~9%). Everything is image-led (full-bleed hero photo with overlay, image cards, image-backed pricing/CTA bands).
- **Palette size:** each template uses a **near-white + 1 dark neutral + 1 brand/accent (+1 optional secondary)**. Accent colors are *not* shared across templates (each category has many different brand hues), so the palette must be a per-site token set, not a global one.

### 1.2 Observed live structure (Roofing template, desktop preview)

1. Sticky header on light-grey bar: logo left (icon + wordmark), hamburger right.
2. Full-bleed hero photo with dark overlay; two-tier headline (small line "Trustworthy Roofing", large bold line "Simplified Roofing"), subline "Get a FREE Quote now / CALL NOW (214) 555-5555".
3. Solid brand-red band (`~#B9242A`): centered H2 + dark rectangular CTA button "GET A FREE QUOTE".
4. Image-led intro block (photo card with rounded corners) + paragraph copy, left-aligned body text.
5. Pricing/benefit section on a grayscale photographic background with a **white content card** overlay, centered H2 and paragraph.
6. Fonts appeared to be a geometric sans (Poppins-style) for headings/body and Montserrat-style for the band headline. Verify before hard-coding.

### 1.3 Category archetypes (palette + mood)

Accent hexes are example brand colors sampled from real templates in that category; they illustrate the *range*, not a fixed palette.

| Category | Typical look | Hero / footer tendency | Example accents sampled |
|---|---|---|---|
| Automotive | Dark, industrial, red/orange accent | 55% dark hero, 95% dark footer | `#E91B2E` `#E70207` `#FE3300` |
| Beauty & Fashion | Warm neutrals/black/gold, editorial | mixed; 58% light body | `#D3B373` `#D8A887` `#144600` |
| Business / Coaching / Consulting | Navy/teal or warm blush for coaches | 63% dark footer | `#152D76` `#0A8769` `#570C21` |
| Creative | Dark navy/black with a pop color | 64% dark footer | `#32BDDD` `#F6526A` `#B11D1D` |
| Ecommerce Store | Bright product-led, shortest pages (~16 bands) | 46% dark footer | `#F7AD56` `#183857` `#019874` |
| Financial | Navy + gold or royal blue, trust cues | 74% dark footer | `#C7A34B` `#0B71C5` `#163305`/`#9EE86E` |
| Health & Wellness | Teal/green/earth, airy, longest pages | 67% dark footer | `#055346` `#96C249` `#28ABA3` |
| Home Services | White body, dark hero photo, red/blue/green CTA band | 64% light body, 67% dark footer | `#B9242A` `#1D5C85` `#374619` `#F9D808` |
| Insurance | Light, navy + sky blue, few dark heroes (7%) | 71% light body | `#16243D` `#0791BF` `#014BA0` |
| Legal | Navy/charcoal with gold | 72% dark footer | `#E1A521` `#B1986E` `#9A844D` |
| Marketing Agency | Near-white + navy/charcoal, one bright accent; some very long pages (up to ~39 bands) | 70% dark footer | `#F95518` `#157EFB` `#2667FD` |
| Medical | Lightest category (83% light body), soft blue/pink/purple | 54% dark footer | `#017CFC` `#EB6069` `#6D3795` |
| Other (church, trucking, child care, pet) | Playful or utilitarian | mixed | `#FE5C58` `#FDCA6D` `#493F73` |
| Real Estate | Navy/black + warm accent, photo-heavy | 48% dark hero | `#EF8354` `#F8C315` `#937C6A` |
| Restaurant & Bar | Most photo-dense, gold/amber/purple | 65% dark footer | `#A16B09` `#FCC503` `#780B96` |
| Travel & Hospitality | Deep teal/navy, sand/gold accents; some 37-band pages | 60% dark hero | `#032267` `#A98345` `#788A72` |

Representative reference templates per category (use their previews as visual ground truth):

| Category | Reference templates (name in the library) |
|---|---|
| Automotive | Auto Detailing, Muffler Shop, Auto Body Shop |
| Beauty & Fashion | Hair Stylist, Barber Stylist, Skin Care Store, Model Portfolio |
| Business/Coaching | Life Coach, IT Advisor, Business Courses |
| Creative | Tattoo Artist, Photography, Architectural Studio |
| Ecommerce | Store Blueprint, Luggage Store, Marketing Merchandise Store |
| Financial | Investment Advisor, Banking, Lender |
| Health & Wellness | Holistic Health, Yoga Meta, Specialized Gym |
| Home Services | Roofing, Landscaping, Plumber, Cleaning Company |
| Insurance | Life Insurance, Life Coverage, Travel Protection Plan |
| Legal | Personal Injury Lawyer, Mediation Service, Real Estate Attorney |
| Marketing Agency | SaaS, Automation Software, Marketing Agency Theme Template |
| Medical | Dentist, Med Spa, Health Care |
| Other | Child Care, Pet Grooming, Church, Logistics & Trucking |
| Real Estate | Real Estate Broker, Property Agent, Rental Management |
| Restaurant & Bar | Restaurant, Banquet Hall, Donut Bakery |
| Travel & Hospitality | Travel Bureau, Trip Consultant, Short-Term Rental Management |

---

## 2. Target architecture in our Website Building Tools

> I do not know the internals of the Website Building Tools, so the plan is expressed as data + components that any renderer can consume. Adjust names to match our code.

### 2.1 Data model

```jsonc
// template.json
{
  "id": "home-services-roofing",
  "category": "home-services",
  "tags": ["lead-gen", "local", "call-now"],
  "theme": {
    "colors": {
      "bg": "#FFFFFF", "surface": "#F7F7F7",
      "text": "#111111", "muted": "#6B6B6B",
      "brand": "#B9242A", "brandContrast": "#FFFFFF",
      "dark": "#0B0B0B", "darkContrast": "#FFFFFF"
    },
    "fonts": { "heading": "Poppins", "body": "Poppins", "accent": "Montserrat" },
    "radius": 12, "buttonStyle": "solid-square", "sectionPaddingY": 96
  },
  "header": { "variant": "sticky-light", "logo": "left", "nav": "hamburger" },
  "sections": [
    { "type": "hero-image-overlay", "props": { "eyebrow": "...", "headline": "...", "sub": "...", "cta": {...}, "image": "slot:hero", "overlay": 0.55 } },
    { "type": "cta-band", "props": { "tone": "brand", "headline": "...", "button": {...} } },
    { "type": "image-text", "props": { "imageSide": "left", "image": "slot:about" } }
  ],
  "footer": { "variant": "dark-4col" },
  "imageSlots": [{ "key": "hero", "ratio": "16:9", "brief": "close-up of roofer hands on shingles" }]
}
```

Rules: colors are **tokens only** (no hard-coded hex inside sections); images are **named slots** with an art-direction brief, so we can swap stock/generated assets; copy is placeholder with `{{business_name}}`, `{{phone}}`, `{{city}}` variables.

### 2.2 Section component library (build once, reuse in all ~350 templates)

Priority order, based on what repeats most in the previews:

1. `header-sticky` (logo left, nav/hamburger right, optional phone button)
2. `hero-image-overlay` (full-bleed photo + dark overlay, eyebrow + large headline + sub + CTA)
3. `hero-split` (text left, image right), `hero-dark-solid` (no photo, used by Creative / Financial)
4. `cta-band` (solid brand color, centered H2 + button)
5. `image-text` (alternating left/right, rounded image card)
6. `feature-grid` (3–4 cards with icon, title, text)
7. `services-grid` / `product-grid` (image cards; ecommerce adds price + button)
8. `stats-row` (numbers)
9. `process-steps` (numbered)
10. `pricing-on-image` (white card on grayscale/photo background, seen in Roofing)
11. `testimonials` (cards or carousel; seen in Skin Care Store with dark-green cards)
12. `gallery` / `portfolio-masonry` (Creative, Beauty, Restaurant)
13. `team` (Legal, Medical, Real Estate)
14. `faq-accordion`
15. `map-hours-contact` (Home Services, Restaurant, Medical)
16. `lead-form-section` (form + side copy)
17. `footer-dark-columns` (default), `footer-light-simple`

Each section must offer: `tone` (light | surface | dark | brand), `padding`, `align`, and responsive rules (desktop 1920 / tablet / mobile; GHL previews include desktop + mobile toggles, so mobile must be designed, not just stacked).

### 2.3 Theme presets

Create 16 theme presets (one per category archetype in §1.3) and let users pick a brand color. Generate the rest of the palette from `brand` (hover, tint, on-color) with a contrast check (WCAG AA) so a user-chosen accent never breaks readability on the dark footer / brand band.

### 2.4 Image pipeline

1. Each template ships with `imageSlots` (ratio + art-direction brief).
2. Default fills: our licensed/generated library per category (e.g. roofing, salon, dental).
3. Never reference GHL-hosted image URLs.
4. Auto-crop to slot ratio, add overlay for text-on-image sections, WebP + responsive srcset.

---

## 3. Phased implementation

### Phase 1: Verify and capture ground truth (1–2 days)
- [ ] Re-run the harvest script (Appendix A) to get the full list with IDs.
- [ ] For each of the 16 reference templates, open Preview and record: section order, heading/body fonts, font sizes, button shape, spacing, header/footer variant. (Use desktop + mobile toggle.)
- [ ] Screenshot each reference template full-page (desktop + mobile) into `/reference/<category>/<template>.png` for side-by-side QA.
- [ ] Confirm the 18th/duplicate "Ecommerce Store" filter (1 template) and "Holidays" (1 template); likely drop or merge.

### Phase 2: Design tokens + section library (3–5 days)
- [ ] Implement token system (§2.1) and 16 theme presets (§1.3).
- [ ] Build the 17 section components (§2.2) with light/surface/dark/brand tones.
- [ ] Storybook (or equivalent) page showing each section in every tone and viewport.

### Phase 3: Template registry + first 16 templates (1 week)
- [ ] One flagship template per category (reference list in §1.2 table), built from sections only, no one-off HTML.
- [ ] Match against reference screenshots: layout order, spacing rhythm, palette, hero treatment.
- [ ] Per-category image slot briefs and default image sets.

### Phase 4: Scale to ~350 templates (2–3 weeks, parallelisable)
- [ ] Use the palette/structure dataset (Appendix A output) as a starting spec per template; a person (or agent) refines each into a `template.json`.
- [ ] Batch by category, largest first: Home Services (82), Medical (53), Beauty & Fashion (52), Business/Coaching (50), Marketing Agency (48).
- [ ] Automated checks per template: every color from tokens, AA contrast, no missing image slots, mobile layout renders.

### Phase 5: Browse/preview UX in our tool (1 week)
- [ ] Template picker matching the library's UX: category sidebar with counts, search box, "Trending"/"Suggestions" chips, grid/list view, Sort (Default / Most popular), Preview (desktop/mobile) and Choose template.
- [ ] Card thumbnail = rendered full-page screenshot, cropped to a 360px-high window (top-left aligned), as GHL does.

### Phase 6: QA and launch
- [ ] Visual regression against reference screenshots (tolerance on photos).
- [ ] Lighthouse (performance, accessibility, SEO) per template; fix lazy-loading of large hero images.
- [ ] SEO/AEO defaults per template: unique H1, schema.org type by category (LocalBusiness, Dentist, LegalService, RealEstateAgent, Restaurant, etc.), FAQ markup.

---

## 4. Acceptance criteria

1. A new site from any template renders with **only token colors** and can be rebranded by changing one brand color + two fonts.
2. Each category's flagship template matches its reference screenshot in section order, hero treatment, and palette character (side-by-side review signed off).
3. All templates pass AA contrast, have mobile layouts, and use no third-party-hosted images.
4. Template picker supports filtering by all categories, search, preview (desktop/mobile) and apply.

---

## Appendix A: Harvest + analysis scripts (run in the logged-in GHL tab console)

Open **Websites → Create → Template library**. Category filters are `[role=checkbox]` elements; the grid is `.tl-templates-grid-container` and lazy-loads on scroll; cards are `img.grid-card-thumbnail` (alt = template name).

```js
// 1) Harvest every category (run in batches of ~6 categories to avoid timeouts)
const sleep = ms => new Promise(r => setTimeout(r, ms));
const grid = () => document.querySelector('.tl-templates-grid-container');
const count = () => grid().querySelectorAll('img.grid-card-thumbnail').length;
const boxes = [...document.querySelectorAll('[role=checkbox]')].filter(b => /\d+$/.test(b.innerText.trim()));
window.__db = window.__db || {};
for (const b of boxes.slice(0, 6)) {               // change the slice per batch
  const label = b.innerText.trim().replace(/\n+/g, '|');
  b.click(); await sleep(2000);
  let last = -1, same = 0;
  for (let i = 0; i < 30 && same < 3; i++) {
    grid().scrollTop = grid().scrollHeight; await sleep(600);
    const n = count(); n === last ? same++ : (same = 0, last = n);
  }
  window.__db[label] = [...grid().querySelectorAll('img.grid-card-thumbnail')]
    .map(i => ({ n: i.alt.trim(), s: i.src.split('/templates/')[1]?.split('/generated')[0] }));
  b.click();
  for (let i = 0; i < 15 && count() > 30; i++) await sleep(400);  // wait for filter reset
  await sleep(1200);
}
```

```js
// 2) Analyse a template thumbnail: palette, hero/footer color, section count, photo density
// (thumbnails are cross-origin for canvas, so fetch -> blob -> bitmap first)
async function analyze(t) {
  const [acct, id] = t.s.split('/');
  const url = `https://storage.googleapis.com/leadgen-template-library-production/templates/${acct}/${id}/generated/thumbnail.jpg`;
  const bm = await createImageBitmap(await (await fetch(url, { mode: 'cors' })).blob());
  const W = 96, H = Math.round(bm.height * W / bm.width);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data;
  // quantise to 4 bits/channel, take top distinct clusters = palette;
  // row-average colour jumps (>45) = section boundaries; horizontal edge density = photo %.
  // (full implementation used: 16-level histogram, 90-point colour-distance de-dupe, 6 swatches)
}
```

Run `analyze` with concurrency ≤ 6 as a fire-and-forget loop and poll `window.__res`, because long awaited calls time out in the extension.

---

## Appendix B: Open questions for you

1. Where do the Website Building Tools live (repo/app) and what renders pages (React components, HTML templates, a page-builder JSON)? That decides whether §2.1 maps to JSON or code.
2. Do you want **all ~350 templates**, or a curated set (e.g. top 5 per category = ~80) first? I recommend the curated set; most of the value is in the section library.
3. Which image source should fill the slots (licensed stock, AI-generated, or the client's own)?
