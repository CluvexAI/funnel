# Reseller payments: landing-page collection only; subscriptions paid to Admin

## 1. Goal

- **Reseller's own gateway** (Settings → Integrations / Payments) collects money from **landing-page payments only**.
- **Reseller membership subscription** and **client-portal subscription** are always paid to the **platform (Admin)** account. A reseller can never route or redirect them to their own gateway.

## 2. What the code does today

| Area | Today | File |
|---|---|---|
| Reseller gateways (Razorpay, Stripe, PayPal, COD) | One `GatewaySettings` doc per workspace, saved under Settings → Integrations | `lib/payments/store.ts`, `lib/payments/shared.ts`, `components/payments/settings.tsx` |
| Pay links | `PayLink.kind` is service, product, webinar, landing, course or other. The public `/api/pay/[slug]` charges with the **reseller's** keys | `app/api/pay/[slug]/route.ts` |
| Landing page Cart "Checkout" | Points at a pay link slug (`payLink` prop) | `components/builder/registry.tsx` (CartWidget) |
| Courses | Use the same reseller gateways (the academy's own Razorpay keys win) | `lib/courses/payments.ts`, `app/api/c/[slug]/[course]/act/route.ts` |
| Store checkout | Store Studio has its own per-store gateway and UPI settings | `lib/client-portals/payment-link.ts`, `app/api/shop/[slug]/…` |
| Build Credits top-up | Already goes to the **platform** Razorpay (`PLATFORM_RAZORPAY_*` env), with a manual UPI/bank fallback via `getPayee()` | `lib/credits/topup.ts`, `app/api/credits/topup`, `app/api/credits/webhook` |
| Client-portal subscription | A paid portal term is charged in **Build Credits** (`payPortal` → `chargeCredits`), so the real money is the credit top-up | `lib/client-portals/billing.ts` |
| Reseller membership | Status, `trialEndsAt` and `expiresAt` live in the Reselling doc. Plan activation looks manual (admin reviews proof and grants access) | `components/reselling/types.ts`, `lib/reselling/*`, `app/api/reselling/*` |

**Gap:** the reseller gateway is generic, so a reseller can use it for courses, webinars, products and so on. Nothing stops a pay link from being used outside landing pages. Membership and portal-renewal payments are not yet a first-class "pay Admin" flow. The credit top-up already is.

## 3. Design decisions

1. **Two payment scopes.**
   - `reseller` scope: the reseller's own keys. Allowed purposes: `landing` only.
   - `platform` scope: Admin's keys. Used for `reseller_subscription`, `portal_subscription` and `credits`.
2. **Platform keys never come from reseller data.** They stay in env or the admin-only store, and nothing under the reseller workspace can name them. This enforces the rule on the server.
3. **The server decides the scope from the purpose.** The browser never sends a "use gateway X / use scope Y" value for subscriptions.
4. **Platform gateways reuse the existing clients** in `lib/payments/gateways.ts` (Razorpay, Stripe, PayPal). Only the settings source differs.
5. **Subscriptions are activated only on a verified payment** (signature or webhook), amount and currency taken from the server-side plan price.

## 4. Implementation steps

### Step 0: confirm before coding (about 30 min)
- Read `components/control/screens.tsx` (PlansScreen), `app/api/reselling/applications/*`, `lib/reselling/provision.ts` and `components/reselling/store.ts`. This confirms where membership plan prices live and how a reseller goes pending → active today.
- Read the portal creation and renewal API routes (`app/api/client-portals/[id]/pay`, `lib/client-portals/creation.ts`). This confirms whether a portal can be bought with money directly or only with credits.

### Step 1: platform payment settings (Admin only)
- New `lib/payments/platform.ts`:
  - `getPlatformGateways(): GatewaySettings`. Reads env first (`PLATFORM_RAZORPAY_*` already exists; add `PLATFORM_STRIPE_SECRET_KEY`, `PLATFORM_PAYPAL_*`). Optionally overlays an admin-saved doc stored encrypted, kept outside any reseller workspace (see `lib/voice-keys` for the pattern).
  - Reuse `pickGateway`, `availableGateways` and `viewOf` from `shared.ts`.
- New admin UI: **Control → Payments** (`app/(console)/control/payments`) with the same connect/test cards as `GatewayConnections`, backed by `app/api/admin/payments` (+ `/test`). Wrap with the admin guard (`guard(request, ["admin"])`). Never return secrets (use `viewOf` masking).
- Keep `platformRazorpay()` as a thin wrapper so the credits routes keep working.

### Step 2: scope landing-page payments only for resellers
- `lib/payments/shared.ts`: add `PaymentPurpose = "landing"` for reseller links. Keep the `PaymentKind` type for old data, but the reseller UI offers only "Landing page".
- `sanitizeLinkPatch` / `createLink`: force `kind = "landing"` for reseller workspaces. Reject anything else with a clear error.
- `/api/pay/[slug]`: refuse links whose `kind !== "landing"` (404 "This payment link isn't available") so old non-landing links stop charging through the reseller keys. Do this before the gateway lookup.
- `components/payments/settings.tsx`:
  - Remove the "For" dropdown (or lock it to Landing page).
  - Change the copy on the Integrations tab to "Your gateways collect payments made on your landing pages. Your membership and client-portal subscriptions are paid to the platform."
  - Show a **Landing page** badge on each link.
- `lib/courses/payments.ts` and the course `act` route: decide per section 6, question 1.
- Cart widget: no change to rendering. In the builder, validate that the `payLink` slug resolves to a landing link and warn if not.

### Step 3: subscription checkout to Admin
- New `lib/payments/subscriptions.ts` (server only):
  - `quoteSubscription(purpose, subjectId)` returns `{ amountMinor, currency, label }` from server data only: the reseller plan price, or the portal pricing from `activePricing(db, now)`.
  - `createSubscriptionOrder(...)` picks a gateway from `getPlatformGateways()` and creates a Razorpay order, Stripe session or PayPal order. It records a `SubscriptionOrder { id, purpose, subjectId (resellerId or portalId), workspace, amountMinor, currency, gateway, status, createdAt }` in a platform-level store (not in the reseller's `payments-store.json`).
  - `completeSubscriptionOrder(orderId, paymentId)` is idempotent on `(gateway, paymentId)`, in the same style as `completeTopup`.
- New routes, all server-priced:
  - `POST /api/billing/reseller-subscription` with `action: order | verify | confirm`. Guard: reseller only, current user only.
  - `POST /api/billing/portal-subscription` with `action: order | verify | confirm` and a `portalId`. It must belong to the caller's workspace.
  - A webhook for each gateway (extend the existing `/api/credits/webhook` pattern to `/api/billing/webhook/[gateway]`) so activation works even if the buyer closes the tab.
- On completion:
  - **Reseller membership:** set `status = "active"`, set `expiresAt` to now + 1 year (or from the current end if renewing early), clear `trialEndsAt`, write an audit entry, notify the admin and reseller. Do this through the Reselling doc's revisioned write (`writeReselling`) to avoid the stale-tab overwrite problem.
  - **Client portal:** call the same state transition as `payPortal` (state → paid, extend term, restore from frozen) but fund it from the verified payment, and write a ledger entry for it (`type: "renewal"`/`"charge"`, idempotency key `sub:<orderId>`). If section 6, question 2 is answered "credits stay", skip the order step and only make sure the credit top-up remains platform-only.
- Keep the existing manual UPI/bank request path (`requestManualTopup` style) as a fallback when no platform gateway is configured, with admin approval.

### Step 4: UI
- **Reselling page** (`app/(console)/reselling/page.tsx`): a "Membership" card showing plan, `expiresAt`, a **Pay / Renew** button and payment history. The button opens platform checkout, and the label says "Paid to Adoll".
- **Client Portals**: on a Due or Frozen portal and in the renewal reminder, the **Pay** button starts platform checkout for the portal.
- **Settings → Integrations**: a note under the gateway cards that these accounts are for landing-page sales only.
- **Control → Payments**: platform gateway cards plus a **Subscription payments** table (reseller or portal, amount, gateway, status, date) with a manual "Mark paid" for offline cases, using the existing audit log.

### Step 5: data and migration
- Existing links: a one-time script (`scripts/`, run via `tsx`) that lists non-landing pay links per workspace and sets them inactive or converts them to landing. Print a dry-run report first.
- No change to old transactions.
- Add the `SubscriptionOrder` store with the same file/InsForge document pattern as `lib/credits/store.ts`.

### Step 6: security checklist
- Route coverage: new routes use `ownerRoute` / the admin guard. `lib/__tests__/route-coverage.test.ts` must still pass. Webhooks are public but HMAC-verified, like the credits webhook.
- Amounts and currency from the server only. Verify the payment amount against the order, and PayPal with `paypalMatches`.
- Never log keys. Mask in every view.
- A reseller cannot read or write platform gateway settings or other workspaces' orders.

## 5. Tests (Vitest)

- `shared`: a reseller link with a non-landing kind is rejected.
- `/api/pay/[slug]`: a non-landing link returns 404 and never reaches a gateway.
- `platform`: env-derived settings are picked up. Reseller settings never leak into the platform scope.
- `subscriptions`: the quote comes from the server price. The order can't be completed by another workspace. A repeated verify doesn't extend the term twice. A wrong amount is rejected. A webhook and a browser verify together activate once.
- Reselling activation: pending/trial/expired → active with the right `expiresAt`. Renewing early extends from the current end.
- Portal: Due or Frozen → paid, with a single ledger entry.
- Run `npx tsc --noEmit -p .` and `npx vitest run lib/payments lib/credits lib/client-portals`.

## 6. Open questions (my default if unanswered)

1. **Courses, webinars, products and the Store Studio checkout:** should the reseller gateway still collect for those? *Default: courses and store checkout keep working as today. Only pay links are restricted to landing pages. Say if you want them blocked too.*
2. **Client-portal subscription:** pay in money directly, or keep Build Credits (the credit top-up already goes to Admin)? *Default: keep credits as the unit, and also let the portal Pay button buy the term directly through platform checkout.*
3. **Reseller plan price and term:** use the plan values already in Admin → Plans (₹50,000 yearly, ₹2K/₹40K tiers are what I saw on the adoll.co analysis; I haven't confirmed the code values). *Default: read from the Plans config, not hardcoded.*
4. **Commission split on a membership sale:** do the sponsor overrides in the Reselling ledger get created automatically when a reseller pays online? *Default: yes, reuse the existing ledger entry creation so online and manual sales produce the same split.*

## 7. Suggested order and effort

1. Step 0 + Step 1 (platform settings): 0.5 day
2. Step 2 (landing-only scope): 0.5 day
3. Step 3 (orders, routes, webhooks, activation): 1.5–2 days
4. Step 4 (UI) + Step 5 (migration): 1 day
5. Tests and manual run-through with Razorpay test keys: 0.5 day
