# Online Store: a WhatsApp shop, not a Client Portal

## 1. Goal

An **Online Store** (Apps → Online Store) is only the shop part of a Client Portal: a shop link, products, and orders that reach the owner as a WhatsApp message on the owner's own number. It must **not** be created the way a Client Portal is, and it must not carry the rest of a portal.

What the two screenshots show, and the plan delivers:

- **Your Store** page (image 1): header `← All stores`, "Online Store · Shop link with orders", a business badge on the right. Three cards: **Your customer shop link** (Copy link, Open), **Printable shop QR poster** (Download poster, Print now), **Edit Store** ("Customise your storefront, products & checkout").
- **Store Studio** (image 2) opened by Edit Store: sections Storefront, Products, Sell / Inquiry, Appearance, Marketing, Google Reviews, Checkout, SEO, with the live preview beside them. The shop in the preview is empty ("Menu coming soon") until the owner adds products.

## 2. What the code does today (verified by reading)

| Piece | Today | File |
|---|---|---|
| The three Your Store cards, the poster, Edit Store | Already built as the **Store tab** of the portal owner workspace | `components/client-portals/owner-workspace.tsx` (`StoreTabContent`) |
| Store Studio (all 8 sections) | Built, ~4,800 lines, takes a portal `workspace` | `components/client-portals/store-studio.tsx` |
| The public shop and WhatsApp ordering | `/shop/<slug>` builds the order text and opens `wa.me/<contact.phone>`; nothing is sent by our server | `app/shop/[slug]/page.tsx`, `lib/client-portals/shop.ts` |
| Printable poster | Drawn on a canvas into an A4 PNG | `lib/client-portals/poster.ts`, `app/shop/[slug]/poster/page.tsx` |
| How a portal is created | `launch` → 360° analysis → AI catalogue → one transaction → a **26-feature parity gate** → live route probes → notifications. It also initialises billing and credits, an access code, owner emails and a CRM "portal won" record | `magic.ts`, `creation.ts`, `parity.ts`, `parity-probe.ts` |
| How the owner gets in | A code gate at `/p/<slug>`; every `/api/p/<slug>/*` call is checked by `guardOwner` against an owner session | `lib/client-portals/guard.ts` |

## 3. What is wrong with what was built so far

The current Online Store reuses the **Client Portal wizard and launch pipeline**, then flags the result `storeOnly`. So creating a store still runs the whole portal build (analysis, parity for the owner dashboard, ads, invoicing and mobile app, billing "Due", access code, owner emails), which is slow and, as seen, fails on checks that have nothing to do with a shop. The seller reaches Store Studio through a workaround (reveal the code, sign in as owner). None of this matches image 1.

## 4. Design decisions

1. **Keep one shop engine, give stores their own creation.** The shop page, Store Studio, catalogue, poster and ordering all read portal data. Rebuilding them separately would duplicate ~10,000 lines. A store stays a portal record flagged `storeOnly` (already in the types), but it is made by a new lean function, `createOnlineStore()`, not by `launch`.
2. **Creation does only what a shop needs:** validate the name and the WhatsApp number; unique link name; apply the chosen template (appearance and branding); store the contact (`phone` = the WhatsApp number, `storefront.whatsapp`, ordering = instant with one-tap message); finish. **It skips:** credits and billing, access code and owner emails, notifications, CRM "portal won", mobile app and PWA, the 26-feature parity gate and the live probe. It ends with three shop checks only: the shop catalogue builds, `/shop/<slug>` answers, the poster route answers.
3. **Start with an empty shop, as in image 2.** "What does it sell" is saved as the business type. Products are added in Store Studio, where **AI Products** already exists. This also keeps the project rule that a catalogue is grounded in the 360° business profile and never seeded with things the business does not offer. Creation becomes instant instead of a minutes-long build.
4. **The seller owns the store, so no code gate.** `guardOwner` also accepts a signed-in reseller or admin whose workspace owns a `storeOnly` portal. Ordinary portals stay code-gated. This removes the reveal-code workaround.
5. **WhatsApp ordering stays click-to-chat** (customer's phone opens a pre-filled message to the owner's number). No API keys, no per-message cost. The number is required, entered with a country code and stored as digits only; a store without a valid number cannot be created, and the shop disables ordering if it ever loses it.
6. **Its own admin limit.** A new tool key `online-store` (total quota per plan, editable on the Control dashboard, same pattern as Link in Bio). Stores no longer count toward the Client Portals limit.
7. **Stores are invisible to Client Portals** and the reverse: lists, counts, bin and billing views filter on `storeOnly` (list and bin already do).

## 5. Implementation steps

**Phase 1: backend**
1. `lib/client-portals/online-store.ts`: `createOnlineStore(input)` (decision 2), plus `listOnlineStores`, `deleteOnlineStore`. Idempotent on a key.
2. Routes `app/api/online-store/route.ts` (GET list, POST create) and `[id]/route.ts` (DELETE), wrapped for the signed-in account, quota-checked with `checkTotalCount(ws, "online-store", owned)`.
3. `proxy.ts`: allow `/api/online-store` for resellers (own stores only).
4. `guard.ts`: the agency-owner path from decision 4, limited to `storeOnly` portals the account owns.

**Phase 2: screens**
5. **All stores** (`/online-store`, exists): cards with shop link, WhatsApp number, **Manage**, open, delete, and **＋ New store**.
6. **Create a new store** popup (exists): store name, what it sells, city.
7. **Choose a template**: the existing Select Snapshot step, extracted from `create-wizard.tsx` as its own component. Then **Business details**: store name, WhatsApp number (country code + number), address (Find Address, optional), your name and email prefilled. No analysis or progress screen: the store is created in one request and the seller lands on Your Store.
8. **Your Store** page (`/online-store/<id>`): header as in image 1 and the three cards. Extract the cards from `StoreTabContent` into a shared component so the portal workspace and this page use the same code.
9. **Edit Store** opens Store Studio with its 8 sections. For stores, hide only what belongs to the full portal: the Install App button and the mobile-app panels.

**Phase 3: limits and admin**
10. `lib/admin/access.ts`: add the `online-store` tool, map `/online-store` and `/api/online-store` to it, add a trial quota row (see open questions). The Apps card and the sidebar already come from the registry.
11. Exclude `storeOnly` from the Client Portals quota counts in `launch` and `POST /api/client-portals`.

**Phase 4: clean-up of the first attempt**
12. Delete `app/api/client-portals/[id]/store-mode/route.ts`, `markOnlineStore` in `components/client-portals/api.ts`, and the reveal-code `StoreManager`. Stop using `CreateWizard` and its `start` prop for stores (it keeps working for portals).
13. **Keep** these, they are real fixes for the Client Portals wizard: the reseller allowlist for `lookup`, `analyze` and `launch` in `proxy.ts`, and the F-26 probe fix in `parity-probe.ts`.
14. Delete the two leftover "setup incomplete" portals the failed attempts created.

## 6. Tests

- `online-store.test.ts`: creating a store makes a `storeOnly` portal with the WhatsApp number set and ordering one-tap; **no** billing record, no credit charge, no access-code email or notification queued, no CRM record; a missing or short number is refused; the link name is unique; the same idempotency key does not create a second store; the quota refuses the (n+1)th store.
- `guard` test: a reseller who owns a store passes; another reseller does not; an ordinary portal still needs the code.
- `reseller-gate` and `route-coverage`: the new routes are wrapped and reachable only for the owner.
- Lists: a store never appears under Client Portals and a portal never appears under Online Store.
- Manual run on the dev server: create → template → details → Your Store → copy link → open the shop → add a product → place an order → the WhatsApp message opens to the right number → download the poster.
- Before a store is launched by hand for the first time, run the `business-analyst-360` agent, per `.claude/rules/client-portals-launch.md` (it applies when AI products seed a catalogue).

## 7. Risks

- Shop and Store Studio are shared with portals, so a change to them affects both. Extract, do not fork, and keep the portal tests green.
- Studio expects a portal-shaped `workspace`. A store passes the same shape (billing and app fields stay as inert defaults), so nothing in Studio needs to branch except the two hidden panels.
- The owner-guard change is a privilege path. It is limited to `storeOnly` portals owned by the caller's workspace and covered by the guard test above.
- Click-to-chat means the owner only sees an order if the customer presses Send. That is how the shop works today and is accepted for this phase.

## 8. Not in this plan

A server-side order log or an automatic WhatsApp Business API push to the owner; a custom domain for the shop; separate payment gateway keys per store. Each can follow once this is in.

## 9. Questions for you

1. **Empty shop first?** Image 2 shows "Menu coming soon". Is an empty shop at creation right, with products added in Store Studio (and AI Products on request)? Or should creation seed sample products from "what does it sell"?
2. **How many stores?** Suggested: Trial 1 store, paid unlimited, both editable on the Control dashboard.
3. **Light theme for Your Store?** Image 1 is cream and light while the console is dark. Match image 1 for this page, or keep the console's dark theme?
