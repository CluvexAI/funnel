# Digital Products: sell eBooks and downloads from a Lead Magnet landing page

## 1. Goal

- Under **Digital Products** a seller (reseller) fills in a **Create Product** form that describes a digital product (an eBook, template pack, checklist, software licence), sets a price and uploads the file(s) the buyer receives.
- That product can be dropped into a fully customised landing page in the **Lead Magnet Page Builder** (Quick Add → a new *Digital Products* group), only for sellers who sell digital products.
- A visitor clicks **Buy**, pays at checkout, and the product becomes available to the buyer at once (download page plus an email link).
- The seller sees orders and buyers under Digital Products and the buyer also lands in the pipeline as a lead.

Reference screenshots (the Create Product form you sent): Product Information (online-store toggle, title, rich description, label, collection, tax code, tax inclusive), Product Media, Prices (type, amount, currency, compare-at price, add another price), Variants, Search Engine Listing (SEO title 70, SEO description 155, handle `/product/`). The builder screenshot shows Quick Add → Store with the "Pipeline required" banner.

## 2. What the code does today (verified by reading it)

| Area | Today | File |
|---|---|---|
| Digital Products page | Read-only grid of the digital products in **client stores** (just narrowed to type `digital`). No create form. | `app/(console)/digital-products/page.tsx`, `app/api/digital-products/route.ts` |
| Builder Store elements | `featuredProduct`, `featuredProducts`, `cart`, `collectionList`, `searchBar`, `upsell`, `orderForm`. Products are **static text** in the page (`image | name | price | link`). The Cart's Checkout button just opens a pay link slug. | `components/builder/registry.tsx` (about line 2088, 2222, 3493 to 3700, Quick Add groups at 3864) |
| Store pages | `pageType: "store"` installs Products List, Product details, Cart, Checkout, Thank you with fixed demo catalogue | `components/builder/store.ts` |
| Order Form | Collects name, email, phone, address, notes and sends a **lead** to the pipeline. No payment. | `OrderFormWidget` in `registry.tsx` |
| Payment gateways | Razorpay, Stripe, PayPal, COD clients with server-side order create and signature/session verify. | `lib/payments/gateways.ts` |
| Reseller gateway settings | One `GatewaySettings` per workspace. Rule: a reseller's own gateway collects **landing-page payments only**. | `lib/payments/store.ts`, `lib/payments/shared.ts`, "Reseller payments" plan |
| Pay link route | `/api/pay/[slug]`: server-priced, actions order / verify / checkout / confirm / paypal / cod, records a `Transaction`. | `app/api/pay/[slug]/route.ts` |
| Public page data | Published pages are read **publicly** by slug from `/api/public/page/[key]` (the whole page JSON is public). | `app/api/public/page/[key]/route.ts` |
| File uploads | Public uploads (`kind=file`: pdf, doc, xls, ppt, txt, csv, zip, max 50 MB) served from public `/api/uploads` URLs. | `lib/uploads/rules.ts`, `lib/uploads/storage.ts` |
| Private files | Encrypted store for KYC documents: fixed file kinds, 5 MB, signed-in session required, auto-purge. | `lib/files/private-store.ts` |
| Email | `sendEmail({to, subject, text})` (text only) with retry. | `lib/mail/send.ts` |
| Client-portal products | `type: "digital"` exists on a store product but there is **no file or delivery** attached. | `lib/client-portals/types.ts` line 379 |

## 3. Findings that shape the plan

1. **The page JSON is public, so the price cannot live in the page.** The builder element must hold only a `productId`. Title, price, currency and cover are read from the server at render time, and the charge amount is always taken from the server record at order time. (The Cart widget today shows prices typed into the page: fine for display, never for charging.)
2. **Digital files must not be public.** `lib/uploads` URLs are public and cacheable, so anyone with the URL could get the eBook free. `lib/files/private-store.ts` is the right idea (private bucket, short-lived single-use link) but is built for KYC (fixed kinds, 5 MB, signed-in user, retention purge). We add a separate deliverables store that reuses its patterns, not the KYC store itself.
3. **Payments are allowed here.** The "landing pages only" rule for reseller gateways (see the Reseller payments plan) covers this: the product is sold on a landing page, paid to the reseller's own keys. Client-store gateways (`payment-link.ts`) are not used.
4. **Public routes need a workspace.** Buyers are anonymous, so routes use `publicRoute(probe)` and the product slug must be registered in `lib/slugs/registry.ts` so the probe can find the owning workspace (same as `/f/[slug]`, `/pay/[slug]`).
5. **A buyer is also a lead.** The builder already submits leads to the pipeline (`submitLead` with `ctx.pipelineId`). A paid order should create or update that lead with source "Digital product purchase".

## 4. Design

### 4.1 Data model (per reseller workspace, `ambientDoc`)

`lib/digital-products/shared.ts` (types and validators, no Node imports) and `lib/digital-products/store.ts`:

```ts
DigitalProduct {
  id, slug (unique across workspaces), title, description (sanitised HTML),
  kind: "ebook" | "template" | "software" | "course" | "other",
  coverUrl, gallery: string[], badge: string,
  price: number, compareAtPrice?: number, currency: Currency,
  files: DeliverableFile[],              // what the buyer receives
  delivery: { maxDownloads: number (default 5), validDays: number (default 7) },
  successMessage, status: "draft" | "live", includeInStore: boolean,
  seo: { title (<=70), description (<=155), handle },
  createdAt, updatedAt
}
DeliverableFile { id, name, size, mime, storageKey }   // key is private, never sent to the browser
DigitalOrder {
  id, productId, titleSnapshot, amount, currency, gateway, status: "pending"|"paid"|"failed"|"refunded",
  buyerName, buyerEmail, buyerPhone?, providerPaymentId, pageKey (landing page it came from),
  accessTokenHash, downloads: number, expiresAt, paidAt, createdAt
}
```

### 4.2 Seller side: Digital Products page

The page gets two tabs:

- **My products** (new): list, **Create Product** and edit, using the left-nav form from your screenshots.
- **Client store products** (today's read-only grid, now digital only).
- **Orders**: buyer, product, amount, status, date, *Resend link*, *Mark refunded*.

Create Product form (left nav: Product Information, Pricing, Delivery, Search Engine Listing):

| Screenshot section | Phase 1 | Notes |
|---|---|---|
| Include in Online store | yes | Draft/live switch |
| Title, Description (rich text) | yes | Reuse the sanitiser in `components/builder/sanitize.ts` |
| Product Media | yes | Cover image plus gallery, existing image uploader |
| Prices: Type One-time, Amount, Currency, Compare-at | yes | Currencies from `CURRENCIES` |
| Add another price | Phase 2 | Second price tier |
| Track Inventory | **dropped** | Not meaningful for downloads. Optional "limit total sales" in Phase 3 |
| Product label | yes | Maps to `badge` |
| Collection, Tax code, Include tax | Phase 2 | GST handling with invoices |
| Variants | **replaced** | A digital product has several **files** instead (PDF + EPUB + bonus). New **Delivery** section |
| Search Engine Listing | yes | SEO title, description, handle `/product/<handle>` |
| **Delivery (new)** | yes | Upload files, max downloads, link validity, success message |

### 4.3 Builder side: new elements

New Quick Add group **Digital Products** (category `store`, in `registry.tsx` next to Store at line 3864):

- `digitalProduct`: one product card or sales block (cover, title, price, compare-at, Buy button). Props: `productId`, layout, button text. Price and title are fetched from `GET /api/dp/catalogue?ids=...`.
- `digitalProducts`: grid of chosen product ids.
- `buyButton`: any button style that opens checkout for a `productId` (so a seller can put **Buy now** in a hero, a pricing table or a sticky bar of their own design).
- Inspector (`inspector.tsx`): a product picker (live products of this workspace) with a "Create product" shortcut.
- A **prebuilt "eBook sales page" section** (`prebuilt.ts`): hero, benefits, what's inside, testimonials, FAQ, Buy button.

Checkout opens as a modal (use `popup-runtime.tsx`): name, email, optional phone, consent checkbox, gateway choice, price summary, **Pay**. In `editor` and `preview` mode it renders but never charges (same sandbox rule as the Order Form).

Publish check (builder `publish`, `page.tsx` around line 1067): warn, like the existing "Pipeline required" banner, when the page has a product element whose product is missing or draft, or when no payment gateway is connected in Settings, Payments.

### 4.4 Checkout and payment (server)

`app/api/dp/[slug]/route.ts`, wrapped in `publicRoute(owning, ...)`. It mirrors `/api/pay/[slug]` so the same Razorpay, Stripe and PayPal helpers are reused:

1. `order`: create a `pending` `DigitalOrder` with `amount` copied from the **server** product, then create the gateway order (`createRazorpayOrder`, `createStripeSession`, `createPaypalOrder`). Metadata carries `orderId` only.
2. `verify` / `confirm`: verify the signature or retrieve the session, check amount and currency against the order, then mark `paid`. Idempotent on `(gateway, providerPaymentId)`.
3. A **webhook** per gateway marks the order paid if the buyer closes the tab before returning (extend `app/api/webhooks`). Same completion function, so it stays idempotent.
4. On `paid`: create the access token, write a `Transaction` (kind `product`) so it appears in Settings, Payments, upsert the lead in the pipeline, send the email.

COD is not offered for digital products (nothing to release until paid).

### 4.5 Delivery

- Files are stored in a **private** object path (not `/api/uploads`) by `lib/digital-products/files.ts`: allowed types pdf, epub, mobi, zip, docx, xlsx, pptx, csv, txt, mp3, mp4 (no html, svg, js, exe), checked by extension **and** leading bytes, max **100 MB** per file, 5 files per product.
- The buyer gets `/d/<token>`: a download page listing the files. Each click calls `/api/dp/download` which checks the token hash, `expiresAt`, `maxDownloads`, then mints a **short-lived signed URL** (`signedUploadUrl`) and counts the download. Tokens are random, stored only as a hash.
- The same link is shown on the checkout success screen and emailed with `sendEmail` (subject, product name, link, expiry). If email is not configured the success screen still shows the link and a **Resend link** form (rate-limited, only to the purchase email).
- Refund or `Mark refunded` sets status `refunded` and revokes the token immediately.

### 4.6 Security rules

- Never trust the browser for price, currency, product, or order status.
- `storageKey` and the files' real URLs are never returned by any public route.
- Public routes are rate-limited (order creation, resend link, download) and validate every field with the same style of `str()` and clamp helpers the other stores use.
- Owner routes use `ownerRoute`, public ones `publicRoute`, and both are added to the lists in `lib/__tests__/route-coverage.test.ts` and `lib/admin/access.ts` (app key `digital-products` already exists).
- Product slugs go through `lib/slugs/registry.ts`.

## 5. Implementation steps

### Step 0: confirm before coding (about 1 hour)
- Read `lib/payments/store.ts` (how `recordTransaction` and `getGatewaySettings` are scoped to a workspace) and `lib/slugs/registry.ts` (how to register a new slug kind).
- Read `lib/uploads/storage.ts` to confirm a **private** bucket path is possible (the file `signedUploadUrl` suggests so). If only the public bucket exists, add a second private bucket or encrypt files like `private-store.ts` does.
- Find the existing rate-limit helper (`lib/client-portals/rate-limit.ts`) and decide whether to move it to a shared place.
- Read `app/api/webhooks/*` and `lib/credits/topup.ts` for the existing webhook completion pattern.
- Confirm where the Digital Products nav and access gating live (`lib/nav/registry.ts`, `lib/admin/access.ts`): no change expected.

### Step 1: data layer
- `lib/digital-products/shared.ts`, `store.ts` (CRUD, orders, `completeOrder`, token create/check), `files.ts` (validate, save, sign).
- Tests first (section 6).

### Step 2: seller APIs
- `app/api/digital-products/products` (GET, POST), `[id]` (PUT, DELETE), `[id]/files` (upload, delete), `orders` (GET), `orders/[id]` (resend, refund). All `ownerRoute`.
- Keep the existing `GET /api/digital-products` for the "Client store products" tab.

### Step 3: seller UI
- Split `app/(console)/digital-products/page.tsx` into tabs. New `components/digital-products/product-form.tsx` (left-nav form), `orders-table.tsx`.
- Use existing CSS variables only (`--accent`, `--bg-panel`) so themes keep working. Gate browser-only data behind a mounted flag.

### Step 4: public checkout and delivery
- `app/api/dp/catalogue`, `app/api/dp/[slug]` (order, verify, confirm, paypal), `app/api/dp/download`, `app/d/[token]/page.tsx`, gateway webhooks.
- Reuse `components/payments` public pay UI pieces where they fit (Razorpay `checkout.js` loader).

### Step 5: builder elements
- Register `digitalProduct`, `digitalProducts`, `buyButton` in `registry.tsx` and `model.ts` (`ElementType` union near line 64 and the list near 159), add a Quick Add group, inspector product picker, checkout modal, prebuilt "eBook sales page", publish-check warnings.

### Step 6: pipeline and email
- Upsert lead on `paid` with source "Digital product purchase" and the product name. Purchase email via `sendEmail`.

### Step 7: end-to-end check
- Run `npx tsc --noEmit -p .`, `npx vitest run lib/digital-products components/builder`, and a manual test: create a product, add it to a page, publish, buy with Razorpay or Stripe **test keys**, download the file, try the link after expiry and after the download limit.

## 6. Tests (Vitest)

- `lib/digital-products/__tests__/store.test.ts`: validation (title, price, currency, SEO limits), slug uniqueness, files limits and bad types.
- `.../orders.test.ts`: amount always from the server product, `completeOrder` idempotent, refund revokes access.
- `.../delivery.test.ts`: token hash, expiry, download limit, wrong token, signed URL never contains the raw storage key.
- `.../pay-route.test.ts`: order, verify with a wrong signature, amount mismatch, draft product refused.
- `components/builder/__tests__`: the new elements render with only a `productId`, and nothing in the page JSON carries a price that is used for charging.
- `lib/__tests__/route-coverage.test.ts`: new routes wrapped in `ownerRoute` or `publicRoute`.

## 7. Phasing and effort

| Phase | Scope | Effort |
|---|---|---|
| 1 (MVP) | Data layer, create/edit form, file upload, builder element `digitalProduct` + `buyButton`, Razorpay and Stripe checkout, download page, success screen, orders table | 6 to 8 days |
| 2 | Email polish and resend, gateway webhooks hardening, PayPal, lead upsert polish, "eBook sales page" template, multiple prices, GST and tax invoices, collections, `digitalProducts` grid | 4 to 5 days |
| 3 | Coupons, order bump / upsell, bundles, sales limit, affiliate link, license keys, watermarking PDFs per buyer | later |

## 8. Open questions (my default if unanswered)

1. **What happens to today's client-store digital products view?** Default: keep it as a second tab, so nothing is lost.
2. **Whose gateway takes the payment?** Default: the reseller's own keys from Settings, Payments (landing-page scope), never the platform's.
3. **File size and type limits?** Default: 100 MB per file, 5 files, the type list in 4.5.
4. **Download rules?** Default: 5 downloads, valid 7 days, resend available.
5. **One product per checkout or a cart?** Default: one product per checkout in Phase 1; the existing Cart widget can use it in Phase 2.
6. **Refunds?** Default: the seller refunds in the gateway dashboard and clicks *Mark refunded* to revoke access (no automatic refund API in Phase 1).
7. **Tax / GST invoice?** Default: Phase 2.
8. **Who can use it?** Default: any reseller with the `digital-products` app enabled, "for sellers who sell digital products" is then a simple per-workspace switch the admin controls in Control, Access.

## 9. Implementation status (Phase 1 built)

Built:
- `lib/digital-products/` (`shared.ts`, `store.ts`, `files.ts`, `delivery-email.ts`) with tests in `lib/digital-products/__tests__/`.
- Seller APIs under `app/api/digital-products/products`, `…/[id]`, `…/[id]/files`, `orders`, `orders/[id]` (all `ownerRoute`). The old `GET /api/digital-products` (client-store view) is unchanged.
- Public APIs `app/api/dp/[id]` (Razorpay, Stripe and PayPal checkout, server-priced), `app/api/dp/access`, `app/api/dp/download`, and pages `/d/[token]` (downloads) and `/d/return` (Stripe / PayPal return).
- `/api/uploads/[file]` refuses `dp-` names, so a paid file can only be fetched through `/api/dp/download`.
- Digital Products page with tabs **My products** (Create Product form), **Orders** (resend link, mark refunded) and **Client store products**.
- Page Builder: `digitalProduct` and `buyButton` elements, a Quick Add group "Digital Products", and a product picker in the inspector.

Differences from the plan above:
- Max file size is **50 MB** (the upload route reads the file into memory), not 100 MB.
- The description is **plain text** (line breaks kept), not rich text.
- No gateway **webhooks** yet: a payment is confirmed when the buyer returns. If a buyer closes the tab after paying, the seller sees a `pending` order and can ask the buyer to retry. Webhooks are the first Phase 2 item.
- A buyer cannot request a new link themselves yet (the seller uses *Resend link*).
- Stripe and PayPal buyers leave the page, so the pipeline lead is only created for Razorpay buyers in Phase 1. The order, email and download work for all three.
- Not built yet: the "eBook sales page" template, the `digitalProducts` grid, the publish-time warning in the builder, multiple prices, tax, coupons.

Not verified here: the dev server, `tsc` and Vitest could not be run in the session that built this (the project folder is mounted slowly and `node_modules` has Windows binaries). Run `npx tsc --noEmit -p .` and `npx vitest run lib/digital-products components/builder lib/__tests__/route-coverage.test.ts`, then do the manual test in section 5, Step 7.
