# Cluvex Tool Library: Icon Library for the Logo Maker (Implementation Plan)

Date: 2026-11-16
Related: `cluvex-logo-maker-implementation-plan.md` (Step 2 "Icon" and Step 3 "Layout")

---

## 1. Decision: what we copy and what we don't

| Source | Decision | Why |
|---|---|---|
| Adobe Express logo-maker icons | 

---

## 2. Goals

- 600-1,000 searchable icons at launch, covering common reseller/SMB industries (restaurant, salon, fitness, retail, tech/SaaS, real estate, healthcare, education, travel, finance, construction, auto, beauty, pets, photography).
- Every icon normalized so it can be recolored, scaled, stroke-adjusted and exported to SVG/PNG from the logo editor.
- Every icon has a tracked licence, so the library can be audited.
- One shared library usable by the Logo Maker, Store Studio, landing-page builder and AI Audit reports.

Non-goals (v1): user-uploaded icons, animated icons, raster/AI-generated art.

---

## 3. Approved sources and licences

| Set | Licence | Style | Notes |
|---|---|---|---|
| Lucide | ISC | Outline | Clean, consistent 24px grid; good "Minimal" |
| Tabler Icons | MIT | Outline (5,000+) | Largest outline set; good coverage |
| Phosphor | MIT | 6 weights (thin → fill, duotone) | Covers Minimal / Bold / Elegant with one family |
| Heroicons | MIT | Outline + solid | Small, high quality |
| Bootstrap Icons | MIT | Mixed | Fills gaps |
| Material Symbols | Apache-2.0 | Weights + fill axes | Wide coverage; keep NOTICE text |
| Font Awesome **Free** | Icons CC BY 4.0 | Solid / regular | Needs attribution; use only if the attribution page ships |

**Rules**
- Allowed: MIT, ISC, Apache-2.0, CC0, OFL (for fonts). CC BY only with attribution in place.
- Forbidden: anything labelled "free for personal use", "non-commercial", or mixed-licence aggregator downloads (e.g. SVG aggregator sites) unless each file's licence is verified individually.
- Don't trace, auto-vectorize or "AI-redraw" Adobe or any other proprietary icons.
- Iconify (`api.iconify.design` / `@iconify/json`) can be used as the **download channel** because it carries each set's licence metadata. Still record the licence per set.

---

## 4. Style mapping (feeds the Step 3 filters)

| Filter | Icon treatment |
|---|---|
| Minimal | Lucide/Tabler outline, 1.5px stroke, large padding |
| Bold | Phosphor "bold"/"fill", Material filled, thick strokes |
| Elegant | Phosphor "thin"/"light", fine strokes, pair with serif wordmark |
| Organic | Rounded joins/caps; Phosphor duotone; Cluvex original rounded set |

Each icon record stores which styles it supports, so the filter is a database query, not a guess.

---

## 5. Data model

```sql
CREATE TABLE icon_sets (
  id          text PRIMARY KEY,         -- 'lucide', 'tabler', 'phosphor', 'cluvex'
  name        text NOT NULL,
  license     text NOT NULL,            -- 'MIT' | 'ISC' | 'Apache-2.0' | 'CC-BY-4.0' | 'Proprietary-Cluvex'
  license_url text NOT NULL,
  attribution_required boolean NOT NULL DEFAULT false,
  version     text NOT NULL,
  source_url  text NOT NULL
);

CREATE TABLE icons (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id      text REFERENCES icon_sets(id),
  slug        text NOT NULL,            -- 'coffee-cup'
  svg         text NOT NULL,            -- normalized, currentColor
  viewbox     text NOT NULL DEFAULT '0 0 24 24',
  weight      text NOT NULL,            -- 'thin'|'light'|'regular'|'bold'|'fill'|'duotone'
  styles      text[] NOT NULL,          -- {minimal,bold,elegant,organic}
  tags        text[] NOT NULL,          -- keywords
  industries  text[] NOT NULL,          -- {restaurant,salon,saas,...}
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz DEFAULT now(),
  UNIQUE (set_id, slug, weight)
);
CREATE INDEX icons_tags_gin ON icons USING gin (tags);
CREATE INDEX icons_ind_gin  ON icons USING gin (industries);
-- search: pg_trgm on slug + tags for typo-tolerant search
```

Storage: SVG text in Postgres (small). Pre-rendered PNG previews are optional and go to S3/R2.

---

## 6. Ingestion pipeline (one-time + repeatable)

```
scripts/icons/
├── sources.json          # set → npm package/version/licence
├── fetch.ts              # pull from npm (lucide-static, @tabler/icons, @phosphor-icons/core) or @iconify/json
├── normalize.ts          # SVGO + rules below
├── tag.ts                # keyword + industry tagging
├── validate.ts           # licence + safety checks
└── load.ts               # upsert into icon_sets / icons
```

**Normalization rules**
1. `viewBox="0 0 24 24"` (rescale Phosphor 256 / Material 960 sets).
2. Remove width/height; set `fill`/`stroke` to `currentColor` so the editor can recolor.
3. Expand strokes to paths only at export time (keeps stroke-width adjustable in the editor).
4. SVGO with `removeScripts`, `removeStyleElement`, `removeUnknownsAndDefaults`; reject files with `<script>`, `on*=` attributes, `<image>`, external `href`s, or `<foreignObject>`.
5. Dedupe near-identical shapes across sets (hash of normalized path data).

**Tagging**
- Start from each set's own tags/categories (Tabler and Lucide ship them).
- Map to ~15 industries with a curated keyword table, then use Claude (server-side, JSON output, reviewed by a human) to fill gaps: "which industries would use this icon, and which 5 search keywords?"
- Human review of a 10% sample before load.

**Dry run first**: `load.ts --dry-run` prints counts per set/industry and any rejected files.

---

## 7. Original Cluvex icon set (differentiator)

- 60-100 original glyphs: monogram letters (A-Z in 3 styles), node/cluster motifs, shields, leaves, blocks, waves, abstract shapes.
- Draw in Figma on the 24px grid with rounded caps; export with the same normalization rules.
- Licence: `Proprietary-Cluvex`, owned outright. These are the default recommendations in the Logo Maker, so the "signature" candidates can't be reproduced elsewhere.
- Optional: commission a freelance illustrator rather than using AI generation, to keep clear ownership.

---

## 8. API

| Endpoint | Purpose |
|---|---|
| `GET /api/icons?q=&industry=&style=&weight=&limit=&cursor=` | Search/filter (trigram + tag match, ranked) |
| `GET /api/icons/:id` | Single icon with licence info |
| `POST /api/icons/suggest` | Body `{ name, industry, keywords[] }` → ranked icon ids (embedding or keyword score; AI step optional) |
| `GET /api/icons/licenses` | Attribution manifest (feeds the public Credits page) |
| Admin: `POST /api/admin/icons/reindex`, `PATCH /api/admin/icons/:id` | Enable/disable, edit tags |

Rate-limit the public endpoints; cache with `Cache-Control` and CDN since the data is nearly static.

---

## 9. UI integration

**Logo Maker Step 2 (Icon)**
- Grid of 12-16 suggested icons from `/suggest`, plus a search box and industry chips.
- Select up to 3 (weights candidate generation).
- Icons render inline with `currentColor`; hover ring in `#F36D2E`.

**Step 3 (Layout)**
- Candidate generator takes the icon + style filter + preferred color → renders SVG lockups.

**Editor (Step 4)**
- Icon panel: swap icon, change weight (if the set supports it), stroke width slider, color, container shape (circle / rounded square / none).

**Shared picker component**: `<IconPicker onSelect />` reused in Store Studio, landing pages and AI Audit branding.

---

## 10. Legal & compliance

- Keep `THIRD_PARTY_NOTICES.md` generated from `icon_sets` (name, licence, copyright line, URL). Bundle with the app.
- Public `/credits` page listing sets requiring attribution (Font Awesome Free if used; Apache NOTICE for Material).
- Licence column is NOT NULL; CI fails if an icon is loaded without a set that has an approved licence.
- Logo output given to customers: our own icons (Cluvex set) are fully owned; open-licensed icons permit commercial use, but **tell users trademark protection of a logo built from stock icons may be limited** (include a short note in the download dialog).
- Add a takedown contact and a `active=false` kill switch per icon.

---

## 11. Phases and estimates

| Phase | Work | Est. |
|---|---|---|
| 1 | Pick sets, write `sources.json`, licence review, schema + migration | 1 d |
| 2 | `fetch` + `normalize` + `validate` scripts, dry run | 2 d |
| 3 | Tagging (keywords + industries), human review sample | 2 d |
| 4 | Load, search index, `/api/icons` + `/licenses` | 1.5 d |
| 5 | `<IconPicker>` + Step 2 UI integration | 2 d |
| 6 | Editor icon panel (weight, stroke, container shape) | 2 d |
| 7 | Original Cluvex glyph set (design) | 4-5 d (parallel) |
| 8 | `/suggest` with AI/keyword ranking | 1.5 d |
| 9 | Credits page, notices generation, CI licence check, QA | 1.5 d |

Total about 14-16 working days; the MVP (phases 1-5) is about 8.5 days.

---

## 12. Acceptance criteria

- At least 600 active icons, each tied to an approved-licence set; zero icons from Adobe or unverified sources.
- All SVGs pass the safety validator (no scripts, external refs, event handlers).
- Search returns relevant results in under 200 ms for the p95 query; typo-tolerant ("restarant" finds restaurant).
- Selecting any icon in the logo maker recolors correctly in light/dark and exports to SVG/PNG without clipping.
- Credits page and `THIRD_PARTY_NOTICES.md` generated and accurate; CI blocks unlicensed icons.
- 15 industries each have at least 25 relevant icons.

---

## 13. Risks / open questions

1. **Look and feel gap**: open sets are utilitarian; the Cluvex original set and good lockup templates are what make logos feel branded.
2. **Tag quality**: auto-tagging needs human sampling.
3. **Attribution burden** if CC BY sets are used; simplest path is to skip Font Awesome Free.
4. **Where does the library live?** Shared Postgres table in the cluvexfunnel project vs. a separate package. Recommendation: shared table + a small internal npm package for the picker.
5. **If you have a licence agreement with Adobe** that explicitly allows reuse of their icons, share it and I'll revise Section 1; otherwise treat them as off-limits.

---

## 14. Next actions

1. Approve the source list (Section 3), and whether to include Font Awesome Free.
2. Confirm the library's home (shared table vs. package).
3. Decide who designs the original Cluvex glyph set (you, a freelancer, or a Figma pass I can spec in detail).
