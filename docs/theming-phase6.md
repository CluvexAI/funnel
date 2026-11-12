# Phase 6: theming the console (and Settings → Branding)

**Goal:** Settings → Branding should be able to restyle the console. Today it can't: the console is painted with fixed colours, so there is nothing for Branding to change. This is a staged job, not a switch. Each stage is small enough to verify, and nothing ships to users until a stage is proven to change nothing it shouldn't.

| Stage | What | Status |
|---|---|---|
| **6.0** | Audit: how many colours, where, which are styling and which are data | done |
| **6.1** | Convert every hard-coded console colour to a CSS variable, **with zero visual change**, and lock it in with guardrails | **done** (this change) |
| **6.2** | Give colours meaning: semantic tokens (danger / success / warning / info / surface levels), decide which colours follow the accent, fix the undefined variables | next |
| **6.3** | Convert the other surfaces that share the console look (builder, funnel editor, webinars, courses editor, client-portal workspace) in waves | later |
| **6.4** | Branding hook-up: Settings → Branding saves a theme to InsForge and the console applies it (no flash of the old colours) | later |
| **6.5** | Quality gates for custom themes: contrast checks, presets, reset, per-workspace scope | later |

## 6.0 Audit (what we found)

In the console scope (`app/(console)` plus the pipeline, booking, AI Ads, automation, reselling, payments, nav and content-studio components, and `app/globals.css`):

- ~890 colour literals in 64 files, 216 distinct values (94 distinct hex, 122 distinct rgba across only 21 base colours).
- The dominant ones are **status colours** (reds, greens, ambers, blues) and white/black overlays, not brand colours.
- **Hard-coded accents.** `#ec4899` / `#f472b6` / `#be185d` (the default pink accent) were pasted as literals in places, so those spots would never follow an accent change. `#f43f5e` (rose, 101 uses, mostly the automation editor and pipeline agent screens) looks like an older brand accent painted before theming existed.
- **Colour that is data, not style:** lane / stage / node colours that users pick and that get saved (`pipeline/types.ts`, `automation/catalog.ts`, the stage colour presets). These must stay literal; turning them into variables would break the stored values and the `colour + "22"` tricks that use them.

## 6.1 What was done

**Palette = one file.** [`lib/theme/palette.json`](../lib/theme/palette.json) lists 99 colour primitives (`--rose-500`, `--green-400`, `--white`, `--brand-facebook`, …). Each value is the **exact** colour the console already used. [`scripts/theme/sync-palette.mjs`](../scripts/theme/sync-palette.mjs) writes them into `app/globals.css` (between the `palette:begin/end` markers). Primitives carry no meaning on purpose; meaning is 6.2.

**Codemod.** [`scripts/theme/tokenize.mjs`](../scripts/theme/tokenize.mjs) rewrote **882 colours in 60 files**:

- `#f87171` → `var(--red-400)`
- `rgba(244, 63, 94, 0.4)` → `color-mix(in srgb, var(--rose-500) 40%, transparent)` (resolves to the identical rgba)
- exact matches with tokens that already existed became semantic: `#0a0a0f` → `var(--bg-base)`, `#111114` → `var(--bg-panel)`, `rgba(255,255,255,0.08)` → `var(--border)`, and the hard-coded pinks → `var(--accent)`, `--accent-light`, `--accent-dark`, `--accent-glow`, `--border-accent`, `--border-focus`. **These now follow the accent preset.**
- 15 places built a translucent colour by gluing a hex alpha on (`` `${color}22` ``). That breaks with a variable, so they became `color-mix()`.
- left alone on purpose: the native colour picker default and the saved stage-colour list (2 lines), and every `.ts` data file.

The tool is idempotent (a second run changes nothing) and never guesses: a colour with no token is reported, not converted.

**Proof of "no visual change".** [`scripts/theme/snapshot.mjs`](../scripts/theme/snapshot.mjs) opens 24 console routes (and every tab on them), reads the *resolved* colour of every element, and stores a histogram. [`compare-runs.mjs`](../scripts/theme/compare-runs.mjs) compares several runs before the change with several after: a colour counts as a regression only if it is in every "before" run and no "after" run, or the reverse. Result: **69 views, 0 regressions**; in 56 of 69 views the histograms match exactly, element for element (the rest have live data that varies run to run even with identical code). The snapshot caught two real mistakes during the work (the palette not yet written into the stylesheet, and the `${colour}22` pattern), which is why it exists.

**Guardrails** ([`lib/theme/__tests__/theme.test.ts`](../lib/theme/__tests__/theme.test.ts), runs with `npm test`):

1. palette.json is well formed and `globals.css` matches it exactly;
2. no raw hex / rgb(a) in console code (two documented exceptions);
3. every `var(--x)` a component uses is defined (typos fail);
4. nobody glues a hex alpha onto a variable;
5. the codemod finds nothing left to convert.

Commands: `npm run theme:palette`, `theme:tokenize`, `theme:snapshot -- out.json`, `theme:compare -- --before a.json b.json --after c.json d.json`. Snapshots need the dev server running.

## Findings for 6.2 (decisions, not mechanics)

1. **Two variables are used but never defined.** `var(--bg-card)` (5 uses: the renewal modal in `layout.tsx`, lead-magnets cards, the editor) and `var(--bg-surface)` (2 uses: layout, booking table header) have no fallback and no definition, so the property is currently ignored (transparent). Defining them changes how those panels look, so it needs a design call (probably `--bg-card: var(--bg-panel)` and `--bg-surface: var(--bg-elevated)`). The test lists them as known so fixing them is a deliberate edit.
2. **Which colours follow the accent?** The accent literals already do. `--rose-500` (101 uses) and `--indigo-500` (35) look like accents too. If Branding sets a new accent and these stay rose/indigo, screens will look half-rebranded. Decide: re-point to `--accent`, or keep them as fixed "hot / info" status colours.
3. **Status vocabulary.** Today there are several reds (`red-300/400/500/600`, `rose-400/500`), greens (`green-300/400/500`, `emerald-400/500/600`), ambers/yellows. Collapse to `--danger`, `--success`, `--warning`, `--info` (+ soft / strong / on-colour variants) and migrate by token, not by hand.
4. **Surfaces.** About 25 one-off dark backgrounds (`--c-0d0d14`, `--c-171722`, …). Map to 3–4 elevation steps (`--bg-base`, `--bg-panel`, `--bg-elevated`, `--bg-hover`) or give each a real role.
5. **Text.** White (106 uses) and grays should become `--text-primary / --text-secondary / --text-muted` and `--on-accent` (so a light accent can have dark text).
6. **Third-party brand colours** (`--brand-facebook`, Google, LinkedIn, TikTok, Instagram) must never follow Branding: keep them as constants.
7. Add the missing optional hooks as real tokens: `--bg-input`, `--accent-text`.

## Not yet in scope (6.3)

Remaining literals outside the converted scope: client-portal workspace/store studio ~1,930, builder ~240, funnel ~160, courses ~135, webinars ~75, public pages (signup 116, shop 107). Public pages carry their own look (and per-page themes chosen by users), so they follow the customer's brand, not the console's: decide per surface whether they join the system. The `.ts` data files (pipeline types, automation catalog) stay literal.

## 6.4 Branding hook-up (design, so 6.1 is not wasted)

- **Storage:** a `branding` document in InsForge via the existing synced-key layer (`lib/sync`), admin-only, with a public read of the *resolved* tokens.
- **Applying:** server-render the variables into `<html style>` from that document so there is no flash of the default theme; the current `data-accent` presets keep working as the fallback.
- **What Branding may set:** accent (and derive `--accent-light/-dark/-glow/border` from it with `color-mix`), accent text colour, optionally surface tint and radius. **Not** status colours or third-party brand colours.
- **Today's Settings → Branding screen** saves the logo, but its colour fields (`#primary-color-input`, `#primary-color-hex`) are static: they are not connected to anything.

## 6.5 Quality gates

Contrast check (WCAG AA 4.5:1 for text, 3:1 for UI) between the chosen accent and its text colour and against the surfaces, with a live preview and a "reset to default" button; a bad choice is refused or auto-corrected rather than saved.
