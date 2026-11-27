# Reseller offer landing page: match the reference design, managed with Lead Magnet design controls

Nov 20, 2026 · @Tanmoy Mondal · follows `Dynamic reseller offer page - admin-controlled implementation plan.md` (Nov 15)

## What you asked for

1. The page at `/offer/<slug>` must look the same as the attached "16 OCT BATCH" landing page (lime on navy, floating batch stamps, ticket, countdown, price card, founder commitment, income calculator, closing card, final pay card).
2. In **Admin Dashboard > Reseller Offers**, an admin manages the offer the way a Lead Magnet is managed: a **Content** tab for the writing, a **Design** tab for colors and template, and a live preview. Offers, colors and writing all change from there, with no code change.

## What exists today (read from `E:\Adoll\cluvexfunnel`, not run)

| Area | State | Gap against the reference |
| --- | --- | --- |
| Engine: `lib/offers/{types,store,status,eligibility}.ts`, `/api/control/offers`, `/api/offers/[slug]`, claims, quote and order via `subscriptions.ts` | Built (Nov 15 to 20). Offer has `pricing` (base, GST, `creditsGrant`, `accessDays`), `audience`, `limits`, `startsAt/endsAt`, `content` | Keep. The grant is credits + access days; the reference sells **2 accounts + personal help** (see D1) |
| Public page `components/offers/offer-page.tsx` (717 lines) | One hand-built page, colors typed in as hex (`#a3e635`, `#050811`, ...) | Not editable. Missing the stamps, the 3 info chips, the scissors divider, the closing card and the final pay card. Sections are not toggleable |
| `OfferContent` | 17 flat fields (badge, headline, ticket, founder, calculator, highlights, CTA) | Headline is one string; no price-card bullets, chips, stamps, closing card, final card, footer or terms |
| Admin `components/control/offers.tsx` (list, claims, modal editor with Basics / Pricing / Audience / Content tabs) | Modal with plain inputs, 55vh scroll | No colors, no template, no preview. Too small for ~60 text fields |
| Lead Magnet design system | `components/funnel/accents.ts` (10 accents + `resolveAccent`, `accentVarsFor`, `onAccent`), `PAGE_TEMPLATES` (~154 backgrounds) and `templateBg`, `Tint` band/card overrides, aurora overlay in `globals.css`, `DesignTab` in `app/(console)/lead-magnets/[id]/editor/page.tsx` (~L1549) | `DesignTab` is a function inside a page file, bound to `PageState` (headline, form, quiz...). `FunnelLanding` (3,000 lines) is an opt-in-form page, so the offer page must **not** reuse it. Reuse the tokens and the tab, not the page |
| Editor shell | Lead Magnet and Store Studio both use editor-left, preview-right with Laptop / Mobile switch | The offers screen has no equivalent |

## Approach

Three decisions drive everything:

1. **One data shape for text and one for design.** `ResellerOffer.content` becomes section-based (one object per section on the page, each with an `enabled` flag). A new `ResellerOffer.design` holds colors and template. The page renders only from these two plus `pricing` and the dates.
2. **The page is rebuilt as section components that read CSS variables.** No hex value inside a section. The Design tab changes variables; sections follow. This is the same trick `accentVars()` already plays for Lead Magnets.
3. **Share the Design tab, not copy it.** Extract `DesignTab` into `components/design/design-panel.tsx` with a small props contract, and use it from both the Lead Magnet editor and the offer editor. One fix to accents or templates then reaches both.

## Data model

Both additions are optional on read and filled by `upgrade()` in `lib/offers/store.ts`, so offers saved before this change keep loading. Bump `version` as today.

```ts
interface OfferDesign {
  templateKey: string;           // key in PAGE_TEMPLATES; default "offer-midnight" (new, navy #070B16 with faint grid, as in the reference)
  accentColor: string;           // primary: accent key or #hex. Default = lime sampled from the reference (~#C6F432)
  secondAccent: string;          // orange: countdown label, closing-card number, closing CTA. Default ~#FF6B35
  thirdAccent: string;           // cyan: second stamp, gradient end of the headline. Default ~#5EEAD4
  headlineGradient: boolean;     // "PAY ₹59,000." lime-to-cyan gradient on line 1
  aurora: boolean;               // slow glow behind the page (reuses .aurora-overlay, tied to accent via accentVars)
  grid: boolean;                 // the faint grid texture
  stamps: boolean;               // the four floating circular stamps
  marquee: boolean;              // the scrolling ticker under the top bar
  bandBg: Partial<Record<OfferBand, Tint | null>>;   // per-section background override, same Tint type as Lead Magnets
  cardBg: Partial<Record<OfferCard, Tint | null>>;   // priceCard, founderCard, calcCard, closingCard, finalCard
  fontPreset: "bold-condensed" | "modern" | "classic";  // display, heading and mono triplet (default matches the reference)
}
type OfferBand = "hero" | "pricing" | "founder" | "calculator" | "closing" | "final";
type OfferCard = "priceCard" | "founderCard" | "calcCard" | "closingCard" | "finalCard";
```

```ts
interface OfferContent {            // replaces the flat shape; one block per section of the reference
  topBar:   { enabled: boolean; icon: string; text: string };                        // "16 OCT BATCH ONLY OFFER · 4-DAY ONLY | Valid only on ..."
  marquee:  { items: string[] };                                                      // "2 ACCOUNTS · ₹59,000", "16 OCT BATCH ONLY", ...
  stamps:   { enabled: boolean; items: { line1: string; line2: string; color: "accent" | "second" | "third" }[] };  // BATCH / 16 OCT / ONLY
  hero: {
    pill: string;                   // "16 OCT BATCH EXCLUSIVE · 4 DAYS ONLY · 18-21 NOV"
    kicker: string;                 // "Reserved only for our 16 October batch"
    headline: [string, string];     // ["PAY {price}.", "GET 2 ACCOUNTS."]  two lines, line 1 gets the gradient
    sub: string;                    // supports **bold** spans
    ticket: { enabled: boolean; label: string; big: string; validLabel: string; validValue: string; validNote: string; footer: string };
    helpPill: { enabled: boolean; text: string };      // "Mr. Kalki personally helps you make your first sales"
    countdown: { enabled: boolean; label: string };    // "Offer closes 21st Nov at midnight (IST)", unit labels fixed
  };
  priceCard: { badge: string; chip: string; title: string; priceNote: string; bullets: { icon: string; text: string }[]; cta: string; footnote: string };
  chips:     { enabled: boolean; items: { label: string; value: string }[] };         // YOU PAY / YOU GET / BONUS
  divider:   { enabled: boolean; text: string };                                      // scissors line, "16 OCT BATCH MEMBERS ONLY"
  founder:   { enabled: boolean; icon: string; pill: string; title: string; titleHighlights: string[]; body: string; cards: { icon: string; title: string; text: string }[] };
  calculator:{ enabled: boolean; eyebrow: string; heading: string; title: string; sub: string; perSaleInr: number; minSales: number; maxSales: number; defaultSales: number; recoverText: string };
  closing:   { enabled: boolean; stamp: [string, string]; heading: string; body: string; tiles: { value: string; label: string; tone: "second" | "accent" }[]; cta: string };
  final:     { enabled: boolean; eyebrow: string; heading: string; icon: string; title: string; body: string; cta: string; pill: string };
  footer:    { text: string };
  terms:     { text: string };      // shown under the final card, collapsible; carries the earnings disclaimer
}
```

**Placeholders** (typed in any text field, filled from the real numbers so the page cannot disagree with the charge). The existing `renderOfferPlaceholders` is extended; today it only knows `{buyerName}`, `{resellerBatch}`, `{seatsLeft}`.

| Placeholder | Example output |
| --- | --- |
| `{price}` / `{total}` / `{gst}` | ₹59,000 / ₹69,620 / 18% |
| `{accounts}` / `{credits}` / `{accessDays}` | 2 / ₹75,000 / 365 |
| `{startsOn}` / `{endsOn}` / `{dateRange}` | 18th Nov / 21st Nov / 18th, 19th, 20th & 21st November |
| `{days}` / `{endsShort}` | 4 / 21 NOV (day count and short date are computed in IST) |
| `{batch}` | the batch tag if the audience is a tag |
| `{seatsLeft}`, `{buyerName}` | as today |

The editor warns if a typed amount (for example "₹59,000" by hand) differs from the real price. `**bold**` and `{highlight}` markup are parsed by a tiny safe renderer; no raw HTML ever reaches the page.

## Layout map: reference to component

All in `components/offers/sections/`, each reading `content.<section>` and CSS variables only.

| Reference section | Component | Notes |
| --- | --- | --- |
| Lime top bar + marquee | `TopBar`, `Marquee` | Marquee is CSS-only; stops under `prefers-reduced-motion` |
| Four floating stamps | `Stamps` | Absolute-positioned SVG circles, hidden below 640 px except two |
| Pill, kicker, 2-line headline, sub | `Hero` | Headline uses `FitLines`-style scaling (copy the idea from `landing.tsx`) so long edits don't overflow |
| Ticket | `Ticket` | Notched edges with CSS mask; dashed divider |
| Countdown | `OfferCountdown` (exists) | Restyle with variables; keep server-time offset; `onExpire` flips the page to the ended state |
| Price card | `PriceCard` | Gradient border using accent + second accent; CTA scrolls to the final card, or opens checkout directly |
| 3 info chips | `InfoChips` | |
| Scissors divider | `CutDivider` | |
| Founder commitment | `FounderCard` | Gradient border (accent to third to second); title words listed in `titleHighlights` get the three colors |
| Income calculator | `IncomeCalculator` (exists) | Uses `perSaleInr`, slider min/max; break-even = `ceil(base price / (sales x perSale))` months |
| "16 OCT BATCH ONLY · 4 DAYS" | `ClosingCard` | Orange CTA |
| Final "Reserve Your Batch Plan" | `FinalPayCard` | Holds the existing `SubscriptionPay` with `offerSlug`; same gateways |
| Footer | `Footer` | |

`offer-page.tsx` becomes a thin shell: loads data, resolves design to CSS variables, maps sections in order, handles loading, error, scheduled, ended and ineligible states (all of which exist today and are kept).

## Design resolution

New `lib/offers/design.ts` (client-safe):

- `offerCssVars(design)` returns `--accent`, `--accent-light`, `--accent-dark`, `--accent-glow`, `--on-accent` (reusing `accentVarsFor`), plus `--accent-2` / `--accent-3` and their `on-` colors, and `--page-bg` from `templateBg`. Applied as inline style on the page root, as Lead Magnets do.
- Contrast guard: text on each accent is computed with the existing `luminance()`. Lime and yellow get dark text automatically, so an admin cannot pick an unreadable combination.
- `resolveOfferTemplate(key)` falls back to the default template if a key is removed later.
- Add 6 offer-specific templates to `PAGE_TEMPLATES` category "Offer" (Midnight with grid = default, Ink, Royal, Maroon, Forest, Light). The remaining ~150 Lead Magnet templates stay selectable.
- The Neutral accent rule from the Design-tab plan carries over unchanged.

## Admin: a real editor instead of the modal

New route `/control/offers/[id]/edit`, linked from each row of the list ("Edit", replacing the modal for content and design). The modal stays only for quick things (duplicate, pause, extend, claims).

```
┌ Offer name · status chip · [Save] [Publish/Update live] [Open page] ─────────┐
│ Left panel (tabs)                │ Live preview (right)                        │
│  Basics  Price  Audience         │  [Laptop | Mobile]   real OfferPage         │
│  Content ▸ sections accordion    │  scrolls to the section being edited        │
│  Design                          │  "Preview as: eligible / not eligible /     │
│                                  │   ended / scheduled" switch                 │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Basics / Price / Audience**: move the existing modal tabs here unchanged (slug, dates with an explicit IST label, enable, base price, GST, credits or accounts, access days, audience, seats). A line under price shows "Reseller pays ₹69,620 incl. 18% GST".
- **Content** tab: an accordion with one panel per section of the table above, each with its Show switch. Fields are short inputs, textareas with a character counter, and icon pickers (reuse the icon library plan: `cluvex-icon-library-implementation-plan.md`). Lists (bullets, chips, stamps, tiles, founder cards) get add, remove and drag-to-reorder. A "Placeholders" chip row inserts `{price}`, `{endsOn}` and the others at the cursor. A **"Reset section to default"** button per panel.
- **Design** tab: the extracted `DesignPanel`, with the offer settings added: Primary, Second and Third accent (swatches plus hex), Template gallery with category tabs (adds "Offer"), Aurora, Grid, Stamps, Marquee, Headline gradient switches, Font preset, and the per-section background overrides (same Tint control as Lead Magnets). A "Match reference" button restores the default look.
- **Preview**: render `<ResellerOfferPage preview data={draft} />` directly from the unsaved draft, no iframe round trip, as Store Studio does. A `preview` prop disables payment calls and uses a fixed `serverNow`, so a draft countdown is stable. Add the status-state switch so the ended, ineligible and scheduled states can be checked before going live.
- **Autosave draft, explicit publish.** Edits save to a `draft` copy on the offer (`offer.draft`: `{ content, design, savedAt }`). The public page keeps serving the published copy until the admin presses "Update live", which copies draft to live, bumps `version` and writes an audit entry with old and new values. This stops a half-edited headline from going out on a live offer. Orders already started keep the frozen price (unchanged rule).
- Unsaved-changes guard, Ctrl+S, and the same Laptop / Mobile toggle styling as the other editors.

## Reuse: extracting `DesignPanel`

1. Move `DesignTab` and its helpers out of `app/(console)/lead-magnets/[id]/editor/page.tsx` into `components/design/design-panel.tsx`.
2. Replace its `PageState` dependency with a narrow contract:
   ```ts
   interface DesignValue { templateKey: string; accentColor: string; aurora: boolean; bandBg: Record<string, Tint|null>; cardBg: Record<string, Tint|null> }
   interface DesignPanelProps { value: DesignValue; onChange(v: DesignValue): void; bands: {key:string;label:string}[]; cards: {key:string;label:string}[]; extraAccents?: {key:string;label:string}[]; extraToggles?: {key:string;label:string;hint?:string}[]; templateCategories?: string[] }
   ```
3. Lead Magnet editor passes its own bands (hero, testimonials, faq) and cards; the offer editor passes its six bands, five cards, the two extra accents and four extra toggles.
4. Snapshot the Lead Magnet Design tab before and after (the e2e parity harness already exists: `npm run e2e:parity`) so the refactor is proven not to change it.

## Files

| New | Changed |
| --- | --- |
| `lib/offers/design.ts`, `lib/offers/content.ts` (defaults, placeholder renderer, validators), `lib/offers/__tests__/{design,content}.test.ts` | `lib/offers/types.ts` (OfferContent, OfferDesign, draft), `lib/offers/store.ts` (`upgrade()` for old content, `defaultContent`, draft publish), `components/funnel/state.ts` (6 Offer templates) |
| `components/design/design-panel.tsx` | `app/(console)/lead-magnets/[id]/editor/page.tsx` (use the panel) |
| `components/offers/sections/*` (13 files above) | `components/offers/offer-page.tsx` (shell), `countdown.tsx`, `income-calculator.tsx` (variables, new fields) |
| `components/control/offer-editor/{editor,content-panels,preview}.tsx` | `components/control/offers.tsx` (list links to the editor; modal trimmed) |
| `app/(console)/control/offers/[id]/edit/page.tsx` | `app/api/control/offers/[id]/route.ts` (PATCH accepts `draft`, new `action: "publish-draft"`), `app/api/offers/[slug]/route.ts` (returns design and content; strip draft) |
| `app/globals.css` additions: `.offer-marquee`, `.offer-grid`, stamp float animation | `app/offer/[slug]/page.tsx` (metadata uses `hero.headline`) |

`lib/__tests__/route-coverage.test.ts` must list any new route with the right wrapper; the publish action reuses the existing `adminRoute`.

## Phases

| Phase | Work | Done when |
| --- | --- | --- |
| 0. Decisions | Answer D1 to D4 | Recorded in this file |
| 1. Model | New `OfferContent` / `OfferDesign`, defaults that reproduce the reference text, `upgrade()` for stored offers, placeholder renderer, draft and publish in the store. Tests | An old stored offer loads with the new default content; every placeholder renders; draft never leaks to the public API |
| 2. Page | Section components and design variables; rebuild `offer-page.tsx`; states (loading, error, scheduled, live, ended, ineligible, signed-out); mobile layout | With default content and design the page matches the screenshot at 1440 and 390 px (compare with a Playwright screenshot against `Landing_page_-offer.png`) |
| 3. Shared design panel | Extract `DesignPanel`; Lead Magnet editor on top of it; parity snapshot | Lead Magnet Design tab is pixel-identical before and after |
| 4. Admin editor | Route, Content accordion, Design tab with offer extras, preview, autosave draft, publish with audit | An admin changes the price, the headline, the accent and the template in one session and sees each in the preview; "Update live" changes `/offer/<slug>`; audit log shows old and new |
| 5. Hardening | Length limits, safe markup renderer, reduced motion, keyboard and contrast checks, e2e: create offer, edit, publish, buy in test mode | Full run passes; `npx tsc --noEmit -p .` and `npx vitest run lib/offers lib/payments` clean |

Phases 1 and 3 can run in parallel. Phase 2 needs 1; Phase 4 needs 1 to 3.

## Decisions I need from you (my default in bold)

| # | Question | Why it matters |
| --- | --- | --- |
| D1 | The reference sells **"2 accounts + personal help"**, not credits + a year free. What is "an account" in the system: **a second reseller workspace created on payment (one for the buyer, one for a partner)**, a seat inside the buyer's workspace, or a voucher the buyer hands out? | Decides the grant: today it is `creditsGrant` + `accessDays`. A new `grant.accounts` needs its own activation step (create workspace or voucher) that is idempotent like credits and access |
| D2 | "Mr. Kalki personally helps you until your first 3 sales": is this a **text promise only**, or should the offer create a support task / WhatsApp reminder for you when someone buys? | A task needs a small hook into the existing notifications or pipeline code |
| D3 | The 16 Oct batch audience: tag the reseller accounts (**add a `batch` tag field on accounts and target it**), list ids, or all expired accounts? Today the `tags` audience matches name, sponsor or email domain, not a real batch field | Without a real field, "16 October batch only" cannot be enforced, only worded |
| D4 | Income calculator: keep the **₹30,000 per sale figure as an editable number with a visible "illustration only" line and a terms disclaimer**, or drop the recovery sentence? | "Recover your ₹59,000 by Month 1" reads as an earnings promise. Worth a check against Indian consumer-protection and advertising rules before launch |

## Risks

- **Rebuilding the page from the old one.** The old `offer-page.tsx` has hard-coded colors and a content shape that live offers already use. `upgrade()` must map old content into the new sections (old `headline` to `hero.headline[0]`, `highlights` to `priceCard.bullets`, `founderCommitment` to `founder`) rather than discard it. Test with the stored offer file.
- **Shared panel regression.** The Lead Magnet Design tab is in daily use. Extract it behind the parity snapshot, and ship Phase 3 separately.
- **Fonts.** The reference uses a condensed display face, a geometric heading face and a mono label face. `app/layout.tsx` loads only Inter and Playfair today. Add the three through `next/font` for this route only, so the other pages don't get heavier.
- **Live edits.** Draft and publish prevents typos going live; changing the amount of a live offer affects new buyers only, and the editor shows the count of open orders that keep the old price.
- **Text is plain.** The renderer supports only `**bold**` and `{placeholders}`. Length limits: headline lines 40, sub 220, body 600, so the layout holds.
- **A credentials file** (`client_secret_…apps.googleusercontent.com.json`) sits at the project root. I did not open it. Confirm it is in `.gitignore`.

## Test list

- Content: every placeholder, IST date formatting at month edges ("1st", "2nd", "3rd", "11th"), old-shape `upgrade()`, length limits, markup renderer cannot emit HTML.
- Design: contrast guard (lime, yellow, neutral), missing template key falls back, variables set on the root, `prefers-reduced-motion` stops marquee, aurora and stamps.
- Draft: PATCH draft does not change `/api/offers/<slug>`; publish does, bumps version, writes the audit entry; non-admin gets 403.
- Page: all states; countdown with a skewed device clock; calculator at 1, 3 and 15 sales; mobile at 390 px; screenshot against the reference.
- Shared panel: Lead Magnet Design tab snapshot unchanged; offer editor shows extra accents and toggles.

## What "done" looks like

An admin opens Admin > Reseller offers > Edit, changes the price and the headline, picks a different accent and template in Design, watches the Laptop and Mobile preview update, presses "Update live", and `/offer/<slug>` shows it, with the same look as the reference by default and the countdown and checkout driven by the offer's real dates and price.
