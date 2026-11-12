# Client Portal Parity — Audit Result + Verification Prompt

**Audited:** 4 Nov 2026, ~20:15 IST, `E:\Adoll\cluvexfunnel` (uncommitted working tree)
**Method:** read the code, the Playwright results and the saved screenshots. I could **not** run `vitest`, `tsc` or Playwright myself: my shell is Linux, and your `node_modules` holds Windows-only binaries (`rolldown` fails to load). So every "done" below means *the code is there and reads correctly*, not *the tests passed*.

---

## 1. Scorecard — plan vs. code

| Area | Plan ref | Status | Evidence |
|---|---|---|---|
| 26-feature parity manifest, `checkParity`, `provisionAll`, `diffAgainstReference`, `backfillParity` | §1.1, §5.1 | ✅ in code | `lib/client-portals/parity.ts` has F-01…F-26 |
| 11-category map with promise copy, step labels, lock constants | §4 | ✅ in code | `categories.ts`; `GET /api/client-portals/categories` returns `billing.lockTerm / lockThreshold / graceDays` |
| Complete default settings, gateway defaults to `"none"` (not Kaltivater's `stripe`) | §5.2 | ✅ in code | `defaults.ts` L69–70 |
| Invoice settings and Content Studio brand profile seeded at creation | G-3, F-21, F-24 | ✅ in code | `parity.ts` provisioners, `content-seed.ts` |
| Both create paths reach parity (snapshot wizard + magic) | §7.1 | ✅ in code | `creation.ts` calls `provisionAll` + `checkParity` |
| Notifications only after parity and probe pass | S10 | ✅ in code | `magic.ts` L354 |
| `setup_incomplete` status, repair, parity, create-jobs, magic, backfill routes | §7 | ✅ in code | all 6 route files exist |
| AI catalogue with 20 s timeout and template fallback | S5 | ✅ in code | `catalogue.ts`, `catalogue-probe.test.ts` (not run by me) |
| Live route probes for the lazy modules | F-09…F-26 | ⚠️ **bug found** | see §2 failure A |
| Test-only e2e routes are locked down | §6.1 | ✅ | `/api/e2e/reset` needs `E2E_TEST_MODE=1` **and** a path containing `/e2e/`; `/e2e/magic` 404s otherwise |
| Playwright suite: 11 categories × 2 viewports, needs-category, reference | §6.1 | ⚠️ written, **never passed** | see §2 |
| CI workflow, README section, PR template | §6.4 | ✅ files exist | `.github/workflows/parity.yml`, `.github/pull_request_template.md` |
| `scripts/backfill-parity.ts` for a copy of the real store | §7.3 | ❌ missing | only the HTTP route `parity/backfill` exists |
| One wording for "locked" across calculator, modal and emails | B-4 / D-7, acceptance #8 | ⚠️ partial | constant exists and is served by the API, but nothing in this repo consumes it; the portal-frozen email says "service **paused** for non-payment" (`billing.ts` L271) |
| Adoll modal and list page fixes (B-1…B-6, D-1…D-13, A-1…A-6) | Phase 3 | ❌ not started | those files are in the Adoll repo, not connected. The screenshot findings are only reproduced in the **test harness** (`components/client-portals/magic-test.tsx`). Passing the harness does **not** prove the real modal |
| Kaltivater's own category mismatch | §8 Phase 5 | ⏸ left alone, as agreed | still Restaurant niche with agency products |
| Anything committed | — | ❌ nothing committed | ~25 files modified/untracked |

---

## 2. What the last Playwright run actually showed

The run covered only the **clinic / desktop** case and the **reference** test, and **both failed**. The 13 PNGs in `e2e/__screenshots__/desktop/` were written by that failed run, so they are unreviewed baselines, not proof.

**Failure A — clinic: `mt-after` ended as `setup_incomplete` (25 / 26).**
The live probe for **F-14** got `404` on `/api/p/rahul-dental-clinic/studio`. That route doesn't exist; the mobile-app route is `/studio/mobile-app`. `parity-probe.ts` already points at `/studio/mobile-app` and was saved at 14:41, after the run. The fix **is in the file but has never been re-tested**. The same typo class could hide in the other 20 probe targets.

**Failure B — reference: "the reference exposes every Studio panel": expected 10, received 0.**
This is a test bug. `studioSignature()` looks for `getByRole("button", { name: "Storefront", exact: true })`, but the Studio buttons are accordions whose accessible name includes the chevron (`"Storefront ▼"`), so no panel is ever found. As a result the "same panels as Kaltivater" comparison could not run for any category.

**Not run at all:** the other 10 categories, the mobile viewport, the `needs_category` test, the AFTER screenshots for any new portal.

**Possible concurrent work:** `parity-probe.ts` changed and `test-results/.last-run.json` disappeared while I was auditing. Another session may be editing this repo right now. Check before you start (Step 0).

Minor: the working tree uses CRLF, so a plain `git diff` shows whole files as changed (e.g. `creation.ts` "739 lines"). Use `git diff --ignore-cr-at-eol` to review; the real change is small.

---

## 3. PROMPT — finish verification (run this in a session on your Windows machine)

> Run it where `node_modules` was installed (Windows terminal / Claude Code on Windows). Do **not** run `npm ci` or `npm install` from WSL or Linux. That replaces the Windows native binaries.

```
You are working in E:\Adoll\cluvexfunnel (Next.js 16.4.2, React 19.3, Vitest, Playwright 1.64.1).
Read AGENTS.md first: this Next.js has breaking changes, so check node_modules/next/dist/docs/
before touching route or page code.

CONTEXT
Client Portal "parity" work is implemented but uncommitted. Read, in order:
1. client-portal-kaltivater-parity-implementation-plan.md  (plan; IDs like F-14, D-5, §6.1 refer to it)
2. client-portal-parity-audit-and-verification-prompt.md   (§1 scorecard, §2 failures)
3. lib/client-portals/parity.ts, parity-probe.ts, magic.ts, catalogue.ts, categories.ts
4. e2e/client-portals-parity.spec.ts, playwright.config.ts, e2e/global-setup.ts, e2e/serve.mjs
5. components/client-portals/magic-test.tsx (the TEST-ONLY harness), app/e2e/magic, app/api/e2e/reset

Your job: take the work from "written" to "proven". Do not add features.

HARD RULES
- Never weaken a check to make it pass: no test.skip, no larger maxDiffPixelRatio, no removing
  assertions, no loosening regexes. If a check is wrong, fix it and say why. If the product is wrong,
  fix the product.
- Never touch the real store (.data/client-portals-store.json or the real Content Studio store).
  Record its SHA-256 before you start and again at the end; they must match.
- If the same category fails twice for the same cause, STOP and report; don't keep patching.
- Don't revert or reformat existing uncommitted work. Use `git diff --ignore-cr-at-eol` to review.
- Don't commit or push unless I ask.
- Don't run `npm ci` / `npm install`, except to add something I approved.

STEP 0 — Preflight
a. `git status --short` and the modified times of lib/client-portals/parity-probe.ts and e2e/*.
   If another session or process is editing these files or a `next dev` / playwright process is
   running, tell me and wait.
b. `npx tsc --noEmit`, `npm test`, and `npx eslint` on every changed/added .ts/.tsx under
   lib/client-portals, app/api/client-portals, app/api/e2e, app/e2e, components/client-portals, e2e.
   Fix real failures. Report the exact counts (tests passed / failed / skipped).

STEP 1 — Failure A: make probe paths un-typo-able
a. Confirm F-14 now probes /api/p/{slug}/studio/mobile-app and that this route answers a GET.
b. For EVERY entry in PROBE_TARGETS, resolve the path to a real route file under app/. Write a
   Vitest unit test (lib/client-portals/__tests__/probe-targets.test.ts) that maps each target
   (with sample slug/id) to its app/** route.ts or page.tsx, handling dynamic segments like [slug]/[id],
   and fails if any target has no matching file. Print the full table (feature, URL, matching file).
c. Fix any other wrong path you find. Report each one.

STEP 2 — Failure B: fix the Studio panel selector
a. In e2e/client-portals-parity.spec.ts, make studioSignature() and walkStudioPanels() find panel
   buttons by an anchored regex on the accessible name (escape special chars; handle "Sell / Inquiry"
   and the "▼" chevron): getByRole("button", { name: new RegExp("^" + escapeRe(title)) }).first().
b. Confirm the `.studio-panel` container (store-studio.tsx ~L1713) wraps the content you read; if the
   signature still comes back empty, inspect the DOM and fix the locator.
c. The reference test must report exactly 10 panels with non-empty section-title lists, and each new
   portal must produce the SAME panel list and section titles (that comparison is the point).

STEP 3 — Clean baselines, then review them by eye
a. Delete e2e/__screenshots__ and test-results (they come from a failed run).
b. Start from an empty isolated store (the config/global-setup should do this). Run
   `npm run e2e:parity:update` ONCE to create baselines.
c. Open every PNG. For each category/viewport check against the plan: BEFORE (list, modal empty,
   category picker: exactly one selected pill, copy matches the category), DURING (steps all visible,
   due amount 1,500, labels match the category), AFTER (success screen "26 / 26 features ready",
   portal card with Due badge + shop link + owner link + link name + access code + Pause/Archive/Delete,
   8 owner tabs, Studio panels, shop on mobile). Write a short table: image → OK / problem. Fix any
   problem in the product (or harness), then regenerate that baseline. Don't bless a screenshot with
   an error boundary, a "not set up" text, a clipped step list or a wrong category copy.

STEP 4 — Full pass, twice
Run `npm run e2e:parity` from a clean state, twice in a row. Expected tests:
11 categories × (desktop + mobile) = 22, + needs_category × 2 viewports, + reference × desktop.
Both runs must be fully green with zero retries. Report a table: test, viewport, run 1, run 2,
duration. Any flake means something isn't deterministic (animation, timer, ordering): fix the cause.
Also confirm for every category: job stages all `done`, parity.passed === 26, live.failures === [],
portal status `active`, catalogue stage detail is `ai` or `template-fallback: <reason>`, and the
products match the category (no menu items for agency/clinic/property/home/pest/coaching/education).

STEP 5 — Sample screenshots for me
Show me these from the dental-clinic run (use the real files, not mockups):
1. clinic-before-modal-category (desktop)
2. clinic-during-60 (desktop)
3. clinic-after-success (desktop)
4. clinic-after-success (mobile 390×844)
5. one Kaltivater reference owner tab (e.g. reference-after-owner-store)
Add one line per image saying what it proves and which plan IDs it covers.

STEP 6 — Backfill check on a COPY of the real store
a. Create scripts/backfill-parity.ts (run with `npx tsx`, add a package.json script
   "parity:backfill": "tsx scripts/backfill-parity.ts") with flags: --store <path> (required),
   --content-store <path>, --dry-run. It must refuse any path that is not under .data/e2e/ unless
   I pass --i-know-this-is-the-real-store.
b. Copy .data/client-portals-store.json (and the Content Studio store if it exists) to
   .data/e2e/real-copy/. Record SHA-256 of the real files first.
c. Run the backfill against the copy only. Produce a before/after report:
   - per collection: record count before → after
   - for Kaltivater Groups (slug kaltivater-groups): a deep comparison of every field that existed
     before. Expected: ZERO changed or removed values. List any difference.
   - added: expected only the new Offers record (never opened before) and anything else the manifest
     fills. List each addition.
   - parity: 26 / 26 for Kaltivater (data checks), and the live probe result against a dev server
     started with the copy (E2E_TEST_MODE=1, stores pointed at the copy; use the e2e serve setup).
d. Run the backfill a second time on the copy: it must make ZERO writes (idempotent).
e. Re-hash the real files: SHA-256 must be identical to step (b).
f. Also run `diffAgainstReference` for one new portal per category against the copy's Kaltivater:
   no missing record types or settings keys.

STEP 7 — Small wording fix (only this)
The frozen-portal email (lib/client-portals/billing.ts ~L271) says "service paused for non-payment",
while the UI says the portal "freezes" and the account is "locked" at -50,000. Change the email copy to
use "frozen" for the portal, and take the lock wording from ACCOUNT_LOCK_TERM / DUE_LOCK_THRESHOLD
anywhere an account-lock sentence is generated in this repo. Add a unit test that no string in
lib/client-portals/** (excluding tests) uses "pauses" for the lock. Keep Pause/Paused for the manual
Pause lifecycle action; that's a different thing.

STEP 8 — Report
Reply with:
1. Preflight counts (Step 0).
2. Bugs found and fixed (each with file + one line).
3. The Step 4 table and the Step 5 images.
4. The Step 6 report, including the SHA-256 match.
5. What is still NOT proven. At minimum: the real Adoll modal and list page (separate repo), plus
   anything you could not run.
6. Suggested commit grouping (don't commit): (1) parity engine, (2) magic flow + catalogue + probes,
   (3) e2e suite + CI, (4) docs/templates. Also list the duplicate plan/prompt .md files in the repo
   root (Cluvex-client-portal-kaltivater-…, client-portal-kaltivater-…, client-portal-parity-remaining-work*.md)
   and say which to keep. Don't delete any.

DONE WHEN: tsc, lint and all unit tests are green; both e2e runs are fully green; every baseline
PNG has been reviewed; the backfill copy report shows zero changed owner values, zero writes on the
second run and an unchanged real-store hash.
```

---

## 4. Still open after that prompt

1. **Adoll repo, Phase 3.** The real modal and list page (duplicate "Digital / SaaS Agency" pill, copy per category, fixed 1,500 due amount, real progress, banner at 0 clients, lock wording, the 1/1 trial limit) are untouched until that folder is connected. Use Prompt 2 from `client-portal-parity-remaining-work-prompt.md`.
2. **Real AI catalogue.** The AI path and the fallback are covered by unit tests I couldn't run; run one create with a real Claude key set and check the job shows `ai`, not `template-fallback`.
3. **Kaltivater's data mismatch** (restaurant niche, agency products and WhatsApp templates). It is still your decision: re-categorise as Digital / SaaS Agency, or regenerate a restaurant catalogue.
