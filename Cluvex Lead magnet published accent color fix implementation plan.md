# Lead Magnet — chosen accent color not carrying through to the live landing page: diagnosis + fix plan

Report: "After publishing a color it will affect the landing page" (the color picked in Design does not show up correctly on the published page).

No exact error message or screenshot of the failure was provided, and I did not run the app. Everything below comes from reading the code in `E:\Adoll\cluvexfunnel`, and is marked **verified in code** (read directly) or **runtime unverified** (follows from the code, needs a repro). Section 6 has a 5-minute repro to confirm which cause you are hitting. If your error text differs from these, send it and I will update the plan.

---

## 1. How a color reaches the live page today

1. Design tab stores `designAccentColor` (hex, or `"neutral"`) in the page state (`components/funnel/state.ts`).
2. The editor autosaves the state with `saveFunnel([id, slug], state)` into the `funnels` remote key (`components/funnel/storage.ts` → `lib/sync/remote-key.ts`), pushed to `/api/sync/funnels` about 0.6 s after the last edit.
3. A visitor (not signed in) has no local copy, so `readFunnel` calls `GET /api/public/page/<slug>`, which returns the saved funnel (`lib/sync/store.ts → publicPage`).
4. `FunnelLanding` applies `accentVars(state)` on its root (`landing.tsx` ~L2402 preview, ~L2446 live).
5. The **Publish** button (`editor/page.tsx` `handlePublish`, ~L1793) only sets local React state (`isPublished`) and opens the success modal. It does not send anything to the server and does not wait for the save.

Important: there is **no separate "published snapshot"**. Visitors read the same saved record the editor autosaves, so a color change goes live as soon as it is saved, whether or not the page was "published".

---

## 2. Root causes (most likely first)

### RC1 — Derived colors stay pink on the live page (verified in code)
`app/globals.css` defines, on `:root`:
```
--shadow-glow:   0 0 32px var(--accent-glow);
--shadow-button: 0 4px 20px var(--accent-glow);
--border-accent: rgba(236,72,153,.25);
--border-focus:  rgba(236,72,153,.6);
```
CSS custom properties that reference another variable are resolved **where they are defined** (`:root`), not where they are used. `accentVars()` only overrides `--accent`, `--accent-light`, `--accent-dark`, `--accent-glow` and `--on-accent` on the funnel root, so everything built from the derived variables keeps the pink value:
- the glow behind `.btn-primary` and `.card-glow`,
- card hover borders (`.card:hover`),
- input focus rings (`--border-focus`).

Result: the button fill, badge, etc. change color, but glows, focus rings and hover borders stay pink. That looks like "the color is only partly applied".

### RC2 — Pages outside `FunnelLanding` never receive the accent variables (verified in code)
`accentVars` is called only in `landing.tsx`. The thank-you page (`app/f/[slug]/thank-you/page.tsx` → `ThankYouView`) uses `accentOf(state)` for some inline styles but does not set the variables, so any class-based styling (`.btn-primary`, `var(--accent)`) on the thank-you page is the default pink. Anything rendered in a portal (popups) would also miss variables set on the funnel root (check the exit-intent popup and sticky CTA).

### RC3 — Saving and "Publish" are not tied together (verified in code; runtime unverified)
- `handlePublish` shows "published" without confirming the latest state reached the server.
- The push is debounced (0.6 s) and the server can refuse it with **409** when the revision is stale; the client then silently adopts the server copy (`remote-key.ts`). The editor keeps showing its own `edits` (they override the saved copy), so the editor preview shows the new color while the server (and the live page) still has the old one.
- The public endpoint is cached: `Cache-Control: public, max-age=15, stale-while-revalidate=60`, so a visitor can see the old color for up to about 75 s after a good save.
- `isPublished` is local state (`useState(id === "lm1" || id === "lm2")`), so a reload shows "Draft" for pages that are live.

### RC4 — Two palettes (verified in code, low severity)
`globals.css` `[data-accent="…"]` values differ from the new registry in `components/funnel/accents.ts` (red `#EF4444` vs `#F43F5E`, green `#22C55E` vs `#10B981`, teal `#14B8A6` vs cyan `#06B6D4`). Any part of the page still reading the global palette will not match the picked color.

### Not related
- The `/f/[slug]/thank-you` "uncached data during prerendering" error in `dev.log` is from an older build: the current file already wraps `use(params)` in `<Suspense>`.
- `TypeError: Invalid state: Controller is already closed` in `dev.log` comes from a `.mp4` range request in `/api/uploads/...`, not from colors.

---

## 3. Fixes

### F1 — Make derived colors follow the accent (fixes RC1)
In `components/funnel/accents.ts`, extend `accentVarsFor()` to also set:
```
--shadow-glow:   0 0 32px <glow>
--shadow-button: 0 4px 20px <glow>
--border-accent: rgba(r,g,b,.25)
--border-focus:  rgba(r,g,b,.6)
```
For the neutral accent use white-based borders (`rgba(255,255,255,.08)` / `.2`) on dark pages and dark-based ones on light pages. Keep `.btn-primary:hover` using `var(--accent-glow)` (already per-scope).

### F2 — One scope component for every public surface (fixes RC2)
- New `AccentScope` (`components/funnel/accent-scope.tsx`): `<div style={{display:'contents', ...accentVars(state)}}>`.
- Wrap `ThankYouView` content and the builder `DocRenderer` public output where the funnel accent should apply.
- For portals/popups (exit popup, sticky CTA, toast): render them inside the scope, or apply the same variables to the portal container.

### F3 — Make Publish truthful (fixes RC3)
1. Add `flush(): Promise<{ ok: boolean; rev: number | null }>` to `RemoteKey` (`lib/sync/remote-key.ts`): cancels the debounce timer and pushes immediately.
2. `handlePublish` becomes: save state → `await flush()` → verify with `GET /api/public/page/<slug>?v=<Date.now()>` (the route ignores the param but it bypasses caches) → check the returned `designAccentColor` equals the editor value → only then set published and open the success modal. On mismatch or error: toast "Could not publish — your latest changes did not reach the server" with a Retry button.
3. 409 handling: if the pushed copy was refused and the adopted server copy differs from the editor's `edits`, re-apply the local edits once (the editor is the owner of this page) or show "This page was changed on another device — Keep mine / Use theirs".
4. Persist the published flag in the lead-magnet record (the `status` field already used in `app/(console)/lead-magnets/page.tsx`) and read it in the editor instead of local `useState`.
5. Topbar status: "Saving…", "Saved", "Live" (only after step 2 confirms).

### F4 — Cache and freshness
- `app/api/public/page/[key]/route.ts`: change to `Cache-Control: public, max-age=0, s-maxage=5, stale-while-revalidate=30` (visitors see changes within about 5–30 s, not 75 s).
- Optional: in `public-cache.ts`, re-request the page when the tab regains focus.

### F5 — Decide: keep "edits go live on save", or add draft vs. published
Today every save is live. If you want colors to change only when someone presses Publish, add `publishedState` (snapshot written on Publish) next to the working copy, make `publicPage()` return the snapshot, and show "Unpublished changes — Republish" in the topbar. This is larger; F1–F4 do not depend on it. Default in this plan: keep the current model and make the feedback honest.

### F6 — One palette (RC4)
Replace the `[data-accent="…"]` block in `globals.css` with values generated from the registry (or import the same hex list), so console accent and funnel accent cannot drift.

---

## 4. Files touched

| File | Change |
|---|---|
| `components/funnel/accents.ts` | Add derived variables (F1) |
| `components/funnel/accent-scope.tsx` (new) | Scope wrapper (F2) |
| `app/f/[slug]/thank-you/page.tsx`, `components/funnel/thank-you-view.tsx` | Wrap in `AccentScope` (F2) |
| `components/funnel/landing.tsx` | Render popups/toasts inside the scope; keep root vars (F2) |
| `lib/sync/remote-key.ts` | `flush()` returning ack (F3) |
| `components/funnel/storage.ts` | `saveFunnelNow()` using `flush()` (F3) |
| `app/(console)/lead-magnets/[id]/editor/page.tsx` | `handlePublish` flow, 409 re-apply, status chip, persisted published flag (F3) |
| `app/(console)/lead-magnets/page.tsx` | Share the published status (F3) |
| `app/api/public/page/[key]/route.ts` | Cache headers (F4) |
| `app/globals.css` | Palette alignment (F6) |

---

## 5. Build order
1. F1 (derived variables), the smallest change with the most visible effect.
2. F2 (scope on thank-you page and portals).
3. F3 (flush + verified publish + status chip), then F4 (cache).
4. F6 (palette), then decide F5.

---

## 6. Reproduce first (5 minutes)
1. Open a page in the editor, pick **Green**, wait for "Saved".
2. Open `/f/<slug>` in a private window (visitor). Open DevTools → Elements → select the page root and the Continue button.
3. Check, in this order:
   - Computed `--accent` on the root = `#10B981`? If not, the save did not reach the server (RC3).
   - Computed `--shadow-button` / `--border-focus` still pink? Then RC1.
   - Complete the form and open the thank-you page; button/glow colors pink? Then RC2.
4. Reload the editor: badge shows "Draft" for a live page? Then RC3 (local `isPublished`).
Send the exact error text/screenshot if something else appears.

## 7. Acceptance
- With each of the ten accents, the visitor view (private window) shows the picked color on: button, badge, glow, hover border, input focus ring, announcement bar, check circles; no pink remains (except the neutral accent's rules).
- Thank-you page and popups use the same accent.
- Publish succeeds only after the server returns the new `designAccentColor`; failure shows a retry message; a simulated 409 does not lose the edit.
- Reloading the editor keeps the "Live" status.
- A color change appears for a visitor within 30 s.

## 8. Tests
- Unit: `accentVarsFor` returns all nine variables for every registry accent plus a legacy value and a custom hex; neutral on light and dark templates.
- Unit: `remoteKey.flush()` resolves after the PUT; handles 409 and 401/403.
- Playwright: set accent → publish → fresh browser context loads `/f/<slug>` → assert computed `--accent`, button `box-shadow` color and focus ring color; repeat for the thank-you page.
- Playwright: mock `PUT /api/sync/funnels` → 409 and check the retry/re-apply behavior; mock a failing verify call and check the error toast.
- Regression: existing `e2e` funnel tests, lint and type check.
