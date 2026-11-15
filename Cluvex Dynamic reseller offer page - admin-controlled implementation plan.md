# Dynamic reseller offer page (admin-controlled): implementation plan

Nov 15, 2026 · @Tanmoy Mondal

One offer page for resellers whose free trial has ended, shown to them as the "paid option". An admin creates and edits it in the Control Center: the price, the credits, the bonus access, the start and end dates, who may claim it, and the text. Changing the amount or the dates on a Tuesday changes the page and the checkout on Tuesday, with no code change and no redeploy. The reference design is the "16 OCT batch" page you attached (headline, countdown, price card, founder commitment, income calculator, final pay button).

## What exists today

From reading the code in `E:\Adoll\cluvexfunnel`, not from running it.

| Area | State | What it means for the offer page |
| --- | --- | --- |
| Trial end | `lib/auth/account-state.ts` computes `expired` from `trialEndsAt` / `paidUntil` on every session read. `proxy.ts` then redirects every console page to `/trial-ended`, except `/support` | Expired resellers are already walled in. The offer has to be reachable from that wall, and the wall must not block it |
| `/trial-ended` | `components/auth/trial-ended.tsx` shows a hard-coded "₹50K Premium" pitch from `DEFAULT_COMMISSION_PLAN`, plus `SubscriptionPay` (only if an admin set a membership price) | This is the screen the offer replaces or sits on. Its amount is not admin-editable today |
| Membership price | `lib/payments/platform.ts` keeps one global `membership: { amountInr, termMonths }`, edited in Control > Payments | One price, no dates, no audience, no history. Right for the standard plan, wrong for time-boxed offers |
| Paying | `lib/payments/subscriptions.ts` + `subscription-api.ts`: server quotes the price, picks the platform gateway (Razorpay, Stripe, PayPal, or manual UPI), verifies the payment, activates once. Webhook at `/api/billing/webhook/[gateway]` | Reuse all of it. The browser never sends an amount. The offer should plug in here, not build a second payment path |
| Activation | `markPaid(resellerId, days, ...)` in `lib/admin/workspaces.ts` sets `paid`, `paidUntil`, switches the access preset to `active`, writes the audit log. `activateMembership` extends from the current end when renewing early | "1 year free" is exactly `markPaid(365)` |
| Credits | `lib/credits/store.ts`: per-reseller balance and ledger, `adjust(ws, amount, reason, actorId, "topup")`. `rupeesPerCredit()` defaults to 1 (₹1 = 1 credit) | "₹75,000 credits" is a credits grant. `adjust` has no idempotency key today (the top-up path uses a keyed ledger entry) |
| Existing "offer" | `signupOfferEndsAt` in the Reselling Program doc, used by `lib/signups/offer.ts` for the public signup countdown | A deadline only. No amount, audience or content. Keep it as is; the new offers are a different thing |
| Admin area | `/control/*` pages, `adminRoute` wrapper, `/api/control` is an agency-only prefix, nav in `lib/nav/registry.ts`, audit in `lib/admin/audit.ts` | The right home. Same patterns as Payments and Plans |
| Global docs | `docIO("platform-payments", ...)` stores admin-level settings outside any reseller workspace | Same pattern for the offers document |
| Batch / cohort | I did not find a "batch" field on reseller accounts in the code | "Only for the 16 October batch" has nothing to match against yet. See Phase 1 and decision D3 |
| GST | Orders carry one `amountMinor`; no tax split | Your page says "₹75,000 + GST". See decision D2 |

## The product, in one paragraph

An admin creates an **Offer**: a price, credits, free-access term, a window (starts, ends), an audience, and page content. While it is live and the reseller is eligible, `/offer/<slug>` shows the page with a server-synced countdown and a Pay button. The server quotes the price from the offer, takes payment on the platform account, and on verified payment grants the credits and the access term in one idempotent step. Before it starts the page shows "starts in…" (or nothing); after it ends it shows the "offer ended" state and falls back to the standard membership price. The admin can pause, extend, change the amount for new buyers, duplicate last month's offer, and see who claimed it.

## The data

One global document, `docIO("reseller-offers", "RESELLER_OFFERS_STORE_PATH", "reseller-offers-store.json")`, not inside any reseller workspace. A version field on each offer; edits bump it.

```ts
interface ResellerOffer {
  id: string;                 // "off_" + random
  slug: string;               // /offer/<slug>; unique (lib/slugs/registry.ts)
  version: number;            // bumped on every edit; orders freeze the version they bought
  name: string;               // internal label, e.g. "16 Oct batch"
  enabled: boolean;           // manual master switch (pause / resume)
  startsAt: number | null;    // ms since epoch (UTC). null = starts when enabled
  endsAt: number | null;      // ms since epoch (UTC). null = no end
  price: { baseInr: number; gstPercent: number };      // charge = base + GST, both stored on the order
  grant: { credits: number; accessDays: number; accessValueInr: number | null }; // accessValueInr is display only ("worth ₹50,000")
  audience:
    | { mode: "all-expired" }                           // every reseller whose trial/plan has ended
    | { mode: "tags"; tags: string[] }                  // e.g. ["batch-2026-10-16"]
    | { mode: "ids"; resellerIds: string[] };
  limits: { perReseller: number; totalSeats: number | null };  // default 1 and no cap
  content: OfferContent;      // see below: structured text, never raw HTML
  afterEnd: "standard-price" | "message" | "hide";
  createdAt: number; updatedAt: number; updatedBy: string;
}

interface OfferContent {
  badge: string;              // "16 OCT BATCH EXCLUSIVE · 2 DAYS ONLY"
  kicker: string;             // "Reserved only for our 16 October batch"
  headline: string[];         // two lines: ["BUY ₹75,000 CREDITS.", "GET 1 YEAR FREE."]
  sub: string;
  priceCard: { title: string; ctaLabel: string; bullets: string[]; footnote: string };
  founder: { enabled: boolean; name: string; title: string; body: string; cards: { title: string; text: string }[] };
  calculator: { enabled: boolean; perSaleInr: number | null; minSales: number; maxSales: number; defaultSales: number }; // null = use the commission plan's reseller share
  closing: { heading: string; text: string };
  terms: string;
}
```

Placeholders in the text: `{price}`, `{credits}`, `{endsAt}`, `{accessDays}`, `{gst}` are filled from the offer's numbers, so the headline never disagrees with the charge. Typing "₹75,000" by hand is still possible, but the editor warns when a typed amount differs from the real price.

**Effective status is computed, never stored**, the same way `effectiveAccountState` works: `draft` (never enabled), `scheduled` (enabled, before `startsAt`), `live`, `ended` (after `endsAt`, or seats gone), `paused` (enabled off). No cron job flips anything; the clock decides on every read.

Orders keep a frozen copy, so editing a live offer never changes what someone already started paying for:

```ts
// added to SubscriptionOrder in lib/payments/subscriptions.ts
offer?: { offerId: string; version: number; baseMinor: number; gstMinor: number; credits: number; accessDays: number };
applied?: { access: boolean; credits: boolean };   // step tracking, so a retry never double-grants
```

## Rules that keep it correct

1. **The server decides the price.** The page sends the offer slug and nothing else. The amount, GST, credits and gateway come from the stored offer, exactly like the membership today.
2. **The window is checked when the order is created.** An order created at 23:59 on the last day stays payable after midnight (its price is frozen), but no new order can be created after `endsAt`.
3. **Eligibility is checked on the server, twice:** when the page is requested and when the order is created. A reseller outside the audience gets "this offer isn't available for your account", not the price.
4. **One claim per reseller** (`perReseller`), and an optional seat cap. Seats count paid orders and unexpired unpaid orders (30 minutes) so two people can't both take the last seat.
5. **Activation is one idempotent step with two tracked parts.** Access (`markPaid`) and credits (`adjust`) each record themselves in `order.applied`. If credits fail after access succeeded, the order keeps `applyError` and the admin's existing "re-apply" runs only the missing part. `adjust` gets an optional idempotency key (`offer:<orderId>`) so the ledger can never grow twice for one order.
6. **Renewing early adds time.** If the reseller is already paid, access days are added to the remaining time (the same rule as `activateMembership`, capped at the existing 1500-day limit).
7. **Admin edits are audited.** Create, edit, enable, pause, extend, price change and delete all call `recordAudit` with the old and new values.

## The pages

### Reseller side

| Route | What it does |
| --- | --- |
| `/offer/[slug]` | The offer page (layout in the reference screenshot). Signed-out visitors see the page and a "Sign in to claim" button that returns here. Signed-in eligible resellers see the live Pay button. Ineligible: a short notice. Ended: the ended state with the countdown at zeros and a link to the standard price |
| `/trial-ended` | If an eligible live offer exists, it shows an offer banner and a "See the offer" button above the standard pitch. The hard-coded "₹50K Premium" copy is replaced with the real membership price from `getMembershipPricing()` |
| Dashboard (paid-option card) | For trial resellers, optionally a small card "Offer ends in 2 days" linking to the page |

The payment block is the existing `SubscriptionPay` component, given an `offerSlug` prop and a new return path (`RETURN_PATHS` gets `offer`), so Razorpay, Stripe, PayPal and manual UPI all work without new payment code.

The countdown uses server time: the page gets `serverNow` and `endsAt`, computes the offset once, and ticks locally. A reseller with a wrong phone clock still sees the true time left.

### Admin side: Control > Offers

| Screen | What you do there |
| --- | --- |
| Offers list | Name, status chip (Draft, Scheduled, Live, Ended, Paused), window, price, credits, claimed / seats, revenue. Buttons: New, Duplicate, Pause, End now, Archive |
| Offer editor | Tabs: **Basics** (name, slug, dates with an explicit "India time (IST)" label, enable switch), **Price and grant** (amount, GST %, credits, access days, "worth" label, a live line showing "Reseller pays ₹88,500 incl. 18% GST"), **Audience and limits**, **Page content** (the fields above, with the placeholders), **Preview** (the real page, in Laptop and Mobile like Store Studio) |
| Claims | Who bought, when, amount, gateway, order id, applied or failed, a re-apply button for failures. CSV export |
| Quick actions on a live offer | Extend by 1 / 3 / 7 days, change the amount (new buyers only; shows how many open orders keep the old price), close early |

Add `/control/offers` to `lib/nav/registry.ts` and a tile in the overview's tile list in `components/control/overview.tsx`. The overview's "needs you" list gets "Offer ends in 24 hours" and "Paid order failed to apply".

## API

| Route | Wrapper | Purpose |
| --- | --- | --- |
| `GET/POST /api/control/offers` | `adminRoute` | list, create |
| `GET/PATCH/DELETE /api/control/offers/[id]` | `adminRoute` | read, edit, archive |
| `POST /api/control/offers/[id]/action` | `adminRoute` | pause, resume, extend, end |
| `GET /api/control/offers/[id]/claims` | `adminRoute` | claims and CSV |
| `GET /api/offers/[slug]` | `guard` (signs in itself, like `reseller-subscription`) | the public view of an offer for the caller: content, status, `serverNow`, eligibility, and the price only if eligible and live |
| `POST /api/billing/reseller-subscription` | existing | new actions accept `offerSlug`; quote, order, verify, confirm all route through the offer |

`/api/control` is already in `AGENCY_API_PREFIXES`, so admin routes are admin-only without changes to `proxy.ts`. The reseller route must not use `ownerRoute`, because an expired reseller is exactly who needs it (the existing subscription route does the same and explains why). `lib/__tests__/route-coverage.test.ts` will list the new routes, so each needs the right wrapper.

## Changes to existing code

| File | Change |
| --- | --- |
| `lib/payments/subscriptions.ts` | `quoteSubscription` and `createSubscriptionOrder` accept an optional `offerSlug`. New `activateOffer` next to `activateMembership`. `SubscriptionOrder` gains `offer` and `applied`. `reapplyOrder` runs only the unapplied parts |
| `lib/payments/subscription-api.ts` | Reads `offerSlug` from the body, adds `offer` to `RETURN_PATHS`, passes it through. The quote response includes the GST split |
| `lib/credits/store.ts` | `adjust(...)` gets an optional `key`; a second call with the same key is a no-op |
| `components/billing/subscription-pay.tsx` | `offerSlug` prop; shows base, GST and total when the quote has them |
| `components/auth/trial-ended.tsx` | Offer banner; membership price from the server instead of `DEFAULT_COMMISSION_PLAN.saleAmount` |
| `proxy.ts` | `/offer/` is not a console prefix, so expired resellers are not redirected away from it. Confirm it is also treated as public next to `/pay/`, and that `/api/offers/` signs the caller in itself |
| `lib/slugs/registry.ts` | Register offer slugs so they stay unique across the platform |
| `lib/nav/registry.ts`, `components/control/overview.tsx` | Nav item and tile |

New files: `lib/offers/{types,store,status,eligibility,render}.ts`, `components/offers/{offer-page,countdown,income-calculator}.tsx`, `components/control/offers.tsx`, `app/offer/[slug]/page.tsx`, `app/(console)/control/offers/page.tsx`, the API routes above, `migrations/0xx_reseller_offers.sql` only if you later move the document into its own table (see risks).

## Phases

| Phase | Work | Done when |
| --- | --- | --- |
| 0. Decisions | Settle D1 to D5 below | Answers recorded in this file |
| 1. Engine | Types, store, effective status, eligibility, placeholder rendering, `adjust` idempotency key. Add a `tags` field to reseller accounts and a way to set it (bulk, from the Accounts screen) if D3 is "batch tags". Unit tests | Status and eligibility tests pass for every window edge (before, at start, 1 ms before end, at end) |
| 2. Payments | Offer-aware quote and order, `activateOffer` with the two-part apply, GST split, seat counting, claim limit. Tests next to `subscriptions.test.ts`: duplicate webhook + browser verify grants once; a failed credits step re-applies only credits; an order created in-window pays after the window; amount tampering is refused | A Razorpay test-mode purchase grants access and credits exactly once |
| 3. Admin | Control > Offers (list, editor, claims, quick actions), audit entries, nav and overview tile | An admin creates an offer, schedules it, changes the amount live, and sees it in the audit log |
| 4. Reseller page | `/offer/[slug]`, countdown, calculator, ended and ineligible states, `/trial-ended` banner, proxy check, mobile layout | Expired and trial test accounts see the right state at each stage; the page matches the reference on laptop and phone |
| 5. Rollout | Email to eligible resellers when an offer goes live and 24 hours before it ends (use the existing mail helper and Notifications admin), confirmation email on purchase, CSV export, e2e screenshot test | One real offer run end to end in test mode, then live mode |

Phases 1 and 2 are the risky ones and should land first and be tested before any UI exists. Phases 3 and 4 can then be built in parallel.

## Decisions I need from you

My defaults are in bold; the plan above assumes them.

| # | Question | Why it matters |
| --- | --- | --- |
| D1 | Does an offer **sit beside the standard membership price** (standard stays for everyone not eligible, and after the offer ends), or replace it? | Decides the "after end" behavior and the `/trial-ended` copy |
| D2 | GST: **add it on top of the price (₹75,000 + 18% = ₹88,500 charged)**, or treat the amount as GST-inclusive? Do you want an invoice number on the receipt? | The gateway charge, the order record and the page copy all depend on it. Nothing in the code handles tax today |
| D3 | How does "16 October batch only" get decided? **Tag the reseller accounts that belong to the batch and target the tag**, or list reseller ids, or open to all expired trials | I found no batch field on accounts, so a tag has to be added and filled |
| D4 | Are credits **1 credit per ₹1 as a fixed number on the offer** (independent of `CREDIT_PRICE_INR`), or computed from the credit price? | If you change the credit price later, a fixed number keeps old offers honest |
| D5 | Can a reseller who is **already paid** claim it (stacking a year on top), or only expired and trial accounts? | Affects eligibility and the "renewing early" rule |

## Risks and things to watch

- **Earnings claims.** The calculator tells resellers "3 sales a month recovers your investment". That is an income promise. Keep it clearly labeled as an illustration, make the per-sale figure come from the commission plan (not a typed number), and put an editable disclaimer in the terms. Worth a check against Indian consumer-protection and advertising rules before launch.
- **Document store.** All stores sit in one `app_documents` row with a single-writer guard (`lib/insforge/doc-store.ts`). Offers and orders are low volume, so that is fine now. If offers become frequent or concurrent admin edits start losing writes, move offers into their own table with row-level updates.
- **Text fields are plain text.** The page renders the content with React, never as raw HTML, so an admin typo or a pasted script cannot break or attack the reseller page. Limit lengths (headline 80, body 600) so the layout holds.
- **Changing the price of a live offer.** Existing unpaid orders keep the old price by design. The admin screen shows how many there are, so the change is not a surprise.
- **Manual (UPI) payments.** The window is checked when the reference is submitted, and an admin approving later still applies the offer's frozen terms. Say this on the page.
- **Refunds and reversals.** Out of scope here. If an order is refunded, an admin reverses credits and access by hand through the existing Accounts and Credits screens, and the audit log records it. A "revoke offer claim" button is a sensible later addition.
- **A secret file in the project root.** There is a `client_secret_…apps.googleusercontent.com.json` file at the top of `cluvexfunnel`. I did not open it. Check that it is in `.gitignore` and not committed.

## Test list

- Status: scheduled, live, ended and paused at each boundary; `startsAt` null and `endsAt` null.
- Eligibility: each audience mode; paid-already (per D5); suspended account refused.
- Price: base + GST rounding to paise; the order total equals what the gateway charges; the browser cannot change it.
- Window: order created in-window pays after the end; no order created after the end.
- Limits: second claim refused; last seat taken once under two simultaneous orders.
- Activation: duplicate delivery (browser and webhook together) grants once; failed credits step retries only credits; early renewal adds to remaining time.
- Admin: every action writes an audit entry; non-admins get 403 on every `/api/control/offers` route; route-coverage test passes.
- UI: countdown with a skewed device clock; ended, ineligible and signed-out states; laptop and mobile screenshots against the reference.
- Before finishing each phase: `npx tsc --noEmit -p .` and `npx vitest run lib/offers lib/payments`.

## What "done" looks like

An admin opens Control > Offers, creates "Diwali batch" with a price, credits, a start and end in IST and an audience, previews it, and enables it. At the start time eligible resellers see it on `/trial-ended` and at `/offer/diwali-batch`; they pay on the platform account; credits and a year of access arrive once; the admin sees the claim; at the end time the page flips to the ended state by itself. Changing next month's amount or dates is an edit in the same screen.
