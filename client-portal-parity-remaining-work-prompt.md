# Prompt — Finish Client Portal Parity (remaining work)

Copy everything below the line into a new session. **Prompt 1** runs in `E:\Adoll\cluvexfunnel`. **Prompt 2** runs in the Adoll front-end repo, so connect that folder first. Run Prompt 1 first: Prompt 2 depends on the API shape it finalises.

---

## PROMPT 1 — cluvexfunnel: AI catalogue in the magic flow + live route checks + Playwright Before/During/After

You are working in `E:\Adoll\cluvexfunnel` (Next.js 16.4.2, React 19.3, Vitest). Read `AGENTS.md` first. This Next.js version has breaking changes, so check `node_modules/next/dist/docs/` before writing route or page code. Then read these, in order:

1. `client-portal-kaltivater-parity-implementation-plan.md` (the plan; section IDs such as F-07, D-9 and §6.1 refer to it)
2. `lib/client-portals/parity.ts` (`PARITY_MANIFEST`, `provisionAll`, `checkParity`, `diffAgainstReference`, `backfillParity`)
3. `lib/client-portals/magic.ts` (`analyzePrompt`, `portalEntitlement`, `runMagicCreate`, which is **synchronous** today), `categories.ts`, `defaults.ts`, `defaults-shared.ts`, `content-seed.ts`
4. `lib/client-portals/ai-products.ts` (`generateWithClaude`, `generateCatalogFromPrompt`, `validateGeneratedProducts`, `classifyIndustry`)
5. The routes under `app/api/client-portals/` (`magic`, `create-jobs/[jobId]`, `[id]/repair`, `[id]/parity`, `parity/backfill`, `categories`)
6. `lib/client-portals/__tests__/parity.test.ts`

Phases 1–2 are already done and **uncommitted**. Do not revert or reformat them. Do not commit or push unless I ask.

### Task A — Wire the AI product catalogue into the magic create flow (plan §5.3 S5, F-07)

Today, new portals get the category's template catalogue. Change this so that:
- `POST /api/client-portals/magic` runs AI catalogue generation **before** the atomic transaction. Use `generateWithClaude` when a Claude key is configured; otherwise use `generateCatalogFromPrompt`. Pass the agency's prompt, the resolved category and its industry. Keep the transaction itself synchronous, and write only the validated output inside it.
- Hard timeout of **20 s**. On a timeout, an error or an empty/invalid result (`validateGeneratedProducts`), fall back to the category's template catalogue. Record which source was used on the job stage (`catalogue` stage `detail: "ai" | "template-fallback: <reason>"`) and on each product (`source: "ai" | "template"`).
- Products must match the category: `type` comes from the category's industry (no `menu_item` for agency, clinic, property or home), at least 3 products, at least 1 category, prices within `PRICE_MIN..PRICE_MAX`, images via `imageForProduct`. Low-confidence items (`< LOW_CONFIDENCE_THRESHOLD`) are saved as **draft**, not live.
- The create job must show the `catalogue` stage as running while the AI call is in flight, so the progress UI is real. If the route currently runs everything in one request, return `{ jobId }` straight away and run S5 → S3–S10 in the background (or have the job endpoint advance it). Either way, `GET /api/client-portals/create-jobs/{jobId}` must show `catalogue: running` before `catalogue: done`.
- Idempotency stays intact: the same `idempotencyKey` must never trigger a second AI call or a second charge.
- Do the same for the snapshot wizard path (`POST /api/client-portals`) **only if** `includeSampleData` is true and the snapshot has no catalogue. Otherwise leave it alone.
- Add a P-12 consistency check to the parity manifest if it's missing: products and WhatsApp templates match the category (agency → no menu items and no restaurant templates; restaurant → no "strategy call" template).

Tests (Vitest): AI success → `source:"ai"`; timeout → template fallback and the job records why; invalid output → fallback; low-confidence item → draft; replayed key → one AI call; P-12 fails for an agency portal seeded with menu items.

### Task B — Make the "lazy" parity checks prove each page actually works (plan §1.1, F-09, F-12, F-14–F-17, F-22, F-23, F-25, F-26)

Today the lazy checks only confirm their data prerequisites. Add a **live route probe** layer:
- New `lib/client-portals/parity-probe.ts`: `probePortalRoutes(origin, portal, ownerSession?)` → `{ featureId, url, status, ok, ms }[]`. Cover at least:
  - `/shop/{slug}`, `/shop/{slug}/review`, `/shop/{slug}/poster`, `/shop/{slug}/giveaway`, `/shop/{slug}/refer`
  - `/api/shop/{slug}/manifest.webmanifest`, `/api/shop/{slug}/sw.js`, `/api/shop/{slug}/icon.png`
  - `/p/{slug}` (gate page 200)
  - With an owner session: `/api/p/{slug}/workspace`, `/api/p/{slug}/studio`, `/api/p/{slug}/offers`, `/api/p/{slug}/ai-content`, `/api/p/{slug}/ai-products`, `/api/p/{slug}/google-reviews`, `/api/p/{slug}/facebook` and `/api/p/{slug}/google` status, `/api/p/{slug}/domain`, `/api/p/{slug}/invoicing`, `/api/content-studio/{portalId}/brand-profile`
  - Snapshot export via `/api/snapshots/from-portal/{portalId}`

  "Not connected" responses from Facebook/Google count as OK; only 5xx/404 or a thrown error fail.
- Create a short-lived **internal probe session** for the owner-only routes (server-side, never exposed, audit-logged as `parity.probe`). Do not reveal or rotate the access code.
- `GET /api/client-portals/{id}/parity?live=1` runs the data checks **plus** the probes and returns both. Plain `GET` stays fast (data only).
- In the magic flow, S9 runs the data checks (blocking, as today). A live probe then runs right after activation; failures set the portal to `setup_incomplete` with the named failures, and `POST /{id}/repair` re-runs both.
- Never mutate owner data during probes (use GET only; if an endpoint only supports POST, check reachability with a dry-run flag or skip it, and say so in the report).

Tests: probe against a portal created in the test store (mock `fetch` or use the route handlers directly). A 404 on `/shop/{slug}/poster` fails F-12; a Facebook "not connected" passes F-23.

### Task C — Playwright Before / During / After suite (plan §6.1–6.4)

Playwright and Chromium are already installed globally on the dev machine? **Check first**: `npx playwright --version`. If it's missing, add `@playwright/test` as a devDependency (pin the exact version). Do not reinstall browsers if they already exist.
- `playwright.config.ts`: `webServer` = `npm run dev` on port 3000 using an isolated data file (env var pointing the portals store at `.data/e2e/client-portals-store.json`, reset before each run). Never touch the real `.data/client-portals-store.json`.
- Disable animations in test mode (`prefers-reduced-motion` + a `data-test-mode` flag that turns off rotating sub-text and counters).
- `e2e/client-portals-parity.spec.ts`. For each of the **11 categories** (use the modal chip prompts plus one prompt per new category, e.g. "Rahul Dental Clinic in Pune, phone 98765 43210"), with viewports 1366×768 and 390×844:
  - **BEFORE:** screenshots of the Client Portals list (0 portals) and the create screen with the category picker. Assert: exactly one `[data-selected-category]`; header, footer and button copy equal the category's promise copy from `/api/client-portals/categories`; the lock wording equals `ACCOUNT_LOCK_TERM` wherever it appears.
  - **DURING:** start the magic create, poll the job, and take screenshots on stage events (not timers) at ~20 %, ~60 % and ~99 %. Assert: step labels equal the category's labels; every step is visible without scrolling; the due amount shown equals the pricing credits (1,500); the percentage never decreases; "Continue in background" is visible.
  - **AFTER:** screenshots of the success state, the portal card, all 8 owner tabs (log in with the access code from the test store), every Store Studio panel, and the shop on mobile. Assert: parity 26/26 (data + live); no error boundary; no "not set up" / "not configured" text; card anatomy (due badge, shop link, owner link, link name, access code, Pause/Archive/Delete).
  - **Reference run:** seed a copy of Kaltivater Groups into the e2e store, screenshot its owner tabs and Studio panels, and assert that each new portal has the same panel list and section titles.
- Visual baselines per category under `e2e/__screenshots__/`. Fail on a diff above 2 %. Attach images on failure.
- Note: the create modal in cluvexfunnel is `components/client-portals/create-wizard.tsx` (the snapshot wizard). If it has no magic-prompt UI, add a minimal **test-only** page or component that drives `/magic`, so the During stage can be exercised here. The real Adoll modal is covered by Prompt 2.
- `package.json` scripts: `"e2e:parity": "playwright test e2e/client-portals-parity.spec.ts"`, `"e2e:parity:update": "... --update-snapshots"`.
- Add a GitHub Actions workflow `.github/workflows/parity.yml` running `npm test` + `npm run e2e:parity` on PRs that touch `lib/client-portals/**`, `components/client-portals/**`, `app/**/client-portals/**`, `app/p/**` or `app/shop/**`. Add a post-deploy step (or document a manual command) that calls `POST /api/client-portals/parity/backfill`.
- Update the README parity section and `.github/pull_request_template.md` to point at `npm run e2e:parity` and the screenshot folders.

### Verification before you report back
1. `npm test` is green and `npx tsc --noEmit` is clean. Run `npm run lint` on the files you touched.
2. `npm run e2e:parity` passes for all 11 categories. Send me 3 sample screenshots (one each for Before, During and After) from the dental-clinic run.
3. Run the backfill on a **copy** of the real store. Kaltivater must still be 26/26 with live probes passing, with no owner edits changed. List any writes.
4. Report: what was done, anything not done and why, and the files changed. Don't commit or push.

---

## PROMPT 2 — Adoll front end: Create Client Portal modal + Client Portals list page (plan Phase 3)

You are working in the **Adoll front-end repo** (the app with the sidebar Dashboard, Tools, Reselling Program, Apps, Training, Support, Notifications, Settings). Its **Apps → Client Portals** page and **Create Client Portal** modal are shown in the screenshots attached to the plan. The backend lives in `cluvexfunnel` and is complete. **Do not reimplement creation logic here.** Call the API only.

First:
1. Find the Client Portals page, the Create Client Portal modal, the build-progress screen and the Portal Due Calculator. Search for the strings "Create Store & Magic Link", "We couldn't tell the category", "Portal Due Calculator", "Credits used", "Don't renew?".
2. Read `E:\Adoll\cluvexfunnel\client-portal-kaltivater-parity-implementation-plan.md` §2 (finding IDs B-1…B-6, D-1…D-13, A-1…A-6) and §4 (category map).
3. Find out how this app talks to the Cluvex API today (base URL, auth). If any creation logic is duplicated here (category guessing, product seeding, fake progress timers), list it before you change anything.

API contract (from cluvexfunnel):
- `GET /api/client-portals/categories` → the 11 categories with `id`, label, icon, promise copy (header, footer, button), build-step labels, plus `ACCOUNT_LOCK_TERM`, `DUE_LOCK_THRESHOLD`, `DUE_GRACE_DAYS`, pricing credits. **Read the actual response shape from the route file before coding.**
- `POST /api/client-portals/magic { prompt, category?, idempotencyKey }` → `{ jobId }` or `409 needs_category { suggestions[] }`
- `GET /api/client-portals/create-jobs/{jobId}` → stages (`id`, label, status, detail) + final `{ portalCard, parity }`
- `POST /api/client-portals/{id}/repair`, `GET /api/client-portals/{id}/parity?live=1`

Implement these (each maps to a finding ID):
- **D-5 Duplicate category pill:** keep exactly one selected state. After a pick, collapse the grid to a single pill "Category: <label> · Change". Add `data-selected-category` on that one element.
- **D-1 / D-8 Copy:** header subtitle, footer note and button text come from the selected or detected category's promise copy. No hard-coded "online store", "booking page" or "Create Store & Magic Link".
- **D-2:** label the header credit pill "Wallet N" with a tooltip, and show "+1,500 due" (the value comes from the pricing API).
- **D-3:** add one agency example chip; chips fill the textarea and trigger classification.
- **D-4:** call `/magic` without a category first; on `409`, show the picker with `suggestions` highlighted first.
- **D-6:** "All tools & client panel" opens a popover listing the parity features (from the parity endpoint or a shared list).
- **B-4 / D-7 Lock wording:** every "pauses" or "locked" text (calculator red box, modal green notice, scale label) uses `ACCOUNT_LOCK_TERM` and `DUE_LOCK_THRESHOLD` from the API. No literals.
- **D-9…D-12 Progress screen:** drive it only from the job endpoint (poll every 700 ms, stop when done). Step labels come from the job/category. Every step is visible without scrolling (compact rows; auto-scroll the active step into view on small screens). Replace "Credits used −N" counting with a fixed "Adds to due balance: 1,500" (or "Charged 1,500 from wallet" when paid), using the server value. Keep a slim header with the business name and a **Continue in background** link; closing it leaves the job running, and the card shows "Setting up…". Remove every fake timer and rotating random sub-text; sub-text may come from the stage `detail`.
- **A-1 / A-2 Success:** show the shop link, owner link and access-code notice with Copy / WhatsApp / Open, plus a parity report "26 / 26 features ready" (expandable). On failure, show the amber state with named failures and a **Retry failed steps** button that calls `/repair`.
- **A-3…A-5:** refresh the portal list, Due Calculator and banner after creation without a full reload. Show `setup_incomplete` portals on the card in amber with **Retry setup**.
- **B-1:** hide the "Don't renew? 0 clients … ₹0" banner when clients = 0.
- **B-2:** at the plan limit, disable New Portal / Create First Portal with an upgrade CTA (the server also enforces it).
- **B-3:** generate the "How Client Portals Work" step 3 text from the parity feature list.
- **B-5:** align the calculator's "How it works" column to the top.

Constraints: match the existing dark UI (colours, radius, fonts already in the modal). Phone width 390 px must work with no horizontal scroll. Use one idempotency key per modal session. Don't commit or push unless I ask.

### Verification
1. Typecheck and lint pass; existing tests pass.
2. Run the app against a local cluvexfunnel (`npm run dev` on :3000). Create portals for "FitZone gym in Bangalore, owned by Aman" (auto-detected), "Bloom boutique in Jaipur selling sarees & kurtas", and a prompt that triggers the category picker (pick Digital / SaaS Agency). For each, take Before / During / After screenshots at 1366×768 and 390×844, and check every finding ID above. Include a screenshot proving there is only one "Digital / SaaS Agency" pill.
3. Report each finding ID as done or not done, list the files changed and anything you couldn't do. Send me the screenshots.
