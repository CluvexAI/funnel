# Adoll — Tool Library Dashboard: "Tools" tab (7 locked, Coming soon tools)
### Implementation Plan (plan only — no code) · v1.0

**Scope:** Add a **Tool Library** entry in the sidebar directly **below Apps**. The Tool Library becomes a dashboard with two tabs: **Tools** (new, default) and **My Clients** (existing white-label feature, unchanged). The Tools tab lists seven tools, each with a correct name and a correct one-line sub-heading. **Every tool is locked and says "Coming soon".** Nothing opens, nothing is purchasable, no backend is built yet.
**Consistent with:** `Dynamic reseller offer page`, `cluvex-tool-library-white-label-clients-implementation-plan.md` (My Clients), Admin Branding colour plan (use CSS variables only).
**Grounded in the code:** `components/apps/apps-dashboard.tsx` (card look, `LockIcon`, "Coming soon" pill), `components/apps/tool-visuals.tsx` (`ToolIcon`, `VISUALS`), `lib/nav/registry.ts` (`NAV`), `components/white-label/tool-library.tsx` + `app/(console)/tool-library/page.tsx` (current "My Clients" page), `lib/white-label/tools.ts` (`CLIENT_DENIED_PAGES`), `proxy.ts` (console prefixes + per-account-kind allow lists).

---

## 1. What is wrong today (from the screenshot)

The Apps cards were relabelled by hand with new tool names but still carry the **old descriptions** (e.g. "Logo Maker" shows *"Visual drag-and-drop boards for deals, tasks…"*, "Thumbnail" shows *"Sync Google, Outlook, and Office 365…"*) and the badge still says **GROWTH**. The new tools must have their own catalogue with matching sub-headings, not be hand-edited copies of the Apps entries.

---

## 2. Decisions (confirm any you want changed)

| # | Decision | Default |
|---|---|---|
| D1 | The Tools tab lives **inside Tool Library**, not on the Apps page. Sidebar gets one item, **Tool Library**, right under **Apps** (group "Platform"). | Yes |
| D2 | Tool Library page becomes a two-tab dashboard: **Tools** (default) · **My Clients**. Tab is kept in the URL: `/tool-library` = Tools, `/tool-library?tab=clients` = My Clients. | Yes |
| D3 | The Tools tab is visible to **every reseller and admin**, even if the White-Label add-on is off. Only the **My Clients** tab keeps its existing "Tool Library is locked" state. | Yes |
| D4 | The seven tools live in a **new catalogue file**, not in `APPS` (`lib/nav/registry.ts`). `APPS` drives sequential unlock, the sidebar and white-label client app keys; "Coming soon" tools there would leak into those. | Separate catalogue |
| D5 | Tools are **not sellable to white-label clients yet**. `/tool-library` is already in `CLIENT_DENIED_PAGES`, so clients never see the tab. Granting them later is a separate plan. | Reseller/admin only |
| D6 | All seven are `status: "soon"`, no `href`, no click action, no per-tool pages, no APIs. | Pure front-end |
| D7 | No "Notify me" / waitlist yet (would need storage + a route). Listed as a follow-up in §11. | Out of scope |

---

## 3. The seven tools — names and sub-headings

Short sub-heading = the one line shown on the card. Subtitle must describe **what the user gets**, not how it works.

| # | Key | Name (card title) | Sub-heading (card text) | Group tab | Tint |
|---|---|---|---|---|---|
| 1 | `website-builder` | Website Builder | Describe your business and get a complete, ready-to-publish website. | Build & Brand | `#F43F5E` |
| 2 | `logo-maker` | Logo Maker | Generate a logo, colours and fonts for your brand from a few words. | Build & Brand | `#60A5FA` |
| 3 | `seo-aeo-geo` | SEO, AEO & GEO Optimizer | Turn any website into one that ranks on Google and gets cited by ChatGPT, Gemini and Perplexity. | Visibility | `#A78BFA` |
| 4 | `ai-video` | AI Video Creation | Turn an idea or script into a finished video with AI visuals and voice-over. | Video & Design | `#38BDF8` |
| 5 | `short-video-reels` | Short Video Reels | Cut long videos into captioned vertical clips for Reels, Shorts and TikTok. | Video & Design | `#FBBF24` |
| 6 | `thumbnail-generator` | Thumbnail Generator | Create click-worthy thumbnails for YouTube videos and social posts. | Video & Design | `#34D399` |
| 7 | `ai-voice-assistant` | AI Voice Assistant | A voice agent that answers calls for your business around the clock. | Voice | `#FB923C` |

Notes:
- Names follow the request: *building website → Website Builder*, *create logo → Logo Maker*, *turn website into SEO/AEO/GEO optimized → SEO, AEO & GEO Optimizer*, *Short Video Reels*, *Thumbnail Generator*, *AI Voice Assistant*. Wording can be edited in one place (§4.1).
- The existing Voice AI plan (`cluvex-voice-ai-configuration-implementation-plan.md`) and the AEO/SEO audit work are the natural foundations for tools 7 and 3 when they are unlocked; that does not change anything here.
- Card top-right badge shows the **group** (e.g. "Video & Design"), replacing the hard-coded Growth/Agency badge so no card ever shows the wrong category again.

---

## 4. Build steps

### 4.1 Catalogue (data only) — new `lib/tool-library/catalogue.ts`
- `TOOL_GROUPS`: `build` "Build & Brand", `visibility` "Visibility", `media` "Video & Design", `voice` "Voice".
- `LIBRARY_TOOLS: readonly LibraryTool[]` with `{ key, name, tagline, group, accent, status: "soon" | "active", href?: string }`.
- All seven entries from §3, `status: "soon"`, **no `href`**.
- Helper `isLibraryToolOpen(t) = t.status === "active" && !!t.href` — the single rule for "can open". Today it is false for all seven; unlocking a tool later is flipping `status` and adding `href` (§9).
- Tints live here (like `WL_TOOLS.accent`), because these keys are not in `tool-visuals.tsx` `VISUALS`.

### 4.2 Icons — `components/apps/tool-visuals.tsx`
- Add seven `VISUALS` entries (same line-icon path style: 24×24, stroke 1.8): globe/browser, pen-nib or shapes, search-with-sparkle, clapperboard, vertical phone/scissors, image, microphone.
- `ToolIcon` and `toolTint` already fall back safely, but the fallback is a sparkle, so the seven should have their own.

### 4.3 Shared card — extract from `components/apps/apps-dashboard.tsx`
- The Apps `ToolCard` and `LockIcon` are file-private. Extract to `components/apps/tool-card.tsx` (props unchanged, plus an optional `badge` string already supported) so Apps and Tool Library render **the identical card** (`tool-card locked`, gradient from `toolTint`, `LOCKED` chip, lock icon, "Coming soon" pill).
- Behaviour for a locked, no-`href` tool: `cursor: not-allowed`, no `onClick`, no link, `aria-disabled="true"`, the footer pill reads **Coming soon**. Do **not** show an unlock reason line (that is for agency steps) — show the pill only.
- Keep the Apps page output pixel-identical (verify with `npm run e2e:parity`).

### 4.4 Tools tab — new `components/tool-library/tools-tab.tsx`
- Header strip: title "Tools", subtitle "AI tools for your brand, website and content. New tools are on the way." and a right-aligned note `0 of 7 available`.
- Category tabs reusing `.cat-tabs`/`.cat-tab`: **All Tools (7) · Build & Brand (2) · Visibility (1) · Video & Design (3) · Voice (1)**. Same `role="tablist"` pattern and ids (`tab-…`) as the Apps page.
- Grid: `repeat(auto-fill, minmax(280px, 1fr))`, same as Apps, ids `tool-<key>` / `open-<key>`.
- Pure static render (no `localStorage`, no fetch) → no hydration risk (CLAUDE.md rule satisfied by construction).

### 4.5 Dashboard shell — `app/(console)/tool-library/page.tsx` + `components/tool-library/tool-library-dashboard.tsx`
- Page title metadata: `"Tool Library"` (currently "My Clients").
- Shell renders the page heading "Tool Library", a two-button tablist **Tools | My Clients**, and the active panel.
- **My Clients** panel renders the existing `components/white-label/tool-library.tsx` **unchanged**. That component currently owns its own `<h1>My Clients</h1>`; keep it, but when embedded drop the duplicate page-level heading (one small prop, e.g. `embedded`), so the screen has one title.
- Tab from `useSearchParams()` (`?tab=clients`); default Tools; switching uses `router.replace` without scroll. Wrap in `<Suspense>` as Next requires for `useSearchParams` in this App Router version — **read the matching guide in `node_modules/next/dist/docs/` first** (AGENTS.md warns about breaking changes).

### 4.6 Sidebar — `lib/nav/registry.ts` + `app/(console)/layout.tsx`
- Add to `NAV` immediately after the Apps line: `{ group: "Platform", label: "Tool Library", icon: "<new>", href: "/tool-library" }`.
- Add the icon name to the sidebar icon map in `layout.tsx` (wrench/toolbox glyph) — check how `box`, `magnet`, `portal` are registered and follow it.
- White-label clients: the layout already filters sidebar items to an allow-list, so the new item is hidden for them automatically (D5).

### 4.7 Apps page link
- `apps-dashboard.tsx` ~line 471 already shows a **Tool Library** card (locked when the add-on is off, `href: "/tool-library"` when on). Keep it, but make it always open `/tool-library` (Tools tab is public), and point its deep link at `?tab=clients` only for the "My Clients" call-to-action if one exists. Update its description to cover both: "AI tools coming soon, plus white-label accounts for your clients."

### 4.8 Access / routing
- `proxy.ts`: `/tool-library` is already in the console prefixes and the reseller allow-list. No change expected; **verify** the admin kind can open it too (admins use the Control Center, but allow-list currently includes the route at line 39).
- `lib/admin/access.ts` switch `tool-library` currently means "white-label add-on". Do **not** reuse it to hide the Tools tab (D3). Only the My Clients panel keeps reading it.
- No per-tool routes. If someone types `/tool-library/website-builder` it should 404 naturally; no redirect needed.

---

## 5. Locked behaviour — acceptance list
1. Seven cards, in the §3 order, each with the exact name and sub-heading.
2. Every card shows the lock icon, a **LOCKED** chip and a **Coming soon** pill.
3. No card is focusable as a link/button; clicking does nothing; no navigation, no network call.
4. Header says `0 of 7 available`.
5. No card ever shows "Growth" or "Agency".
6. Works in light/dark and with every accent (only CSS variables and `color-mix` on the tint, as the Apps cards do).
7. Mobile ≤ 400px: single column, no clipped titles (longest name is "SEO, AEO & GEO Optimizer" — must wrap, not truncate).

---

## 6. Tests

| Test | File | Asserts |
|---|---|---|
| Catalogue | `lib/tool-library/__tests__/catalogue.test.ts` | exactly 7 tools; unique keys; every tool has name, tagline, group in `TOOL_GROUPS`; **every tool is `soon` with no `href`**; `isLibraryToolOpen` false for all |
| Nav | extend `lib/nav/__tests__/registry.test.ts` | "Tool Library" appears right after "Apps" in group Platform |
| Route coverage | `lib/__tests__/route-coverage.test.ts` | no new API → nothing to add; confirm test still passes with the unchanged `/tool-library` |
| Dashboard | Vitest + RTL | default tab shows 7 cards; `?tab=clients` shows My Clients; locked card has `aria-disabled` and no link |
| Visual | `npm run e2e:parity` | Apps page unchanged after the card extraction; add one screenshot for the Tools tab |

Before finishing (per CLAUDE.md): `npx tsc --noEmit -p .`, relevant Vitest files, then open `/tool-library` in the dev server and check desktop + mobile.

---

## 7. Files touched

| New | Changed |
|---|---|
| `lib/tool-library/catalogue.ts` | `components/apps/tool-visuals.tsx` (7 icons) |
| `lib/tool-library/__tests__/catalogue.test.ts` | `components/apps/apps-dashboard.tsx` (use shared card, Tool Library card text/href) |
| `components/apps/tool-card.tsx` | `components/white-label/tool-library.tsx` (`embedded` prop) |
| `components/tool-library/tools-tab.tsx` | `app/(console)/tool-library/page.tsx` (dashboard + title) |
| `components/tool-library/tool-library-dashboard.tsx` | `lib/nav/registry.ts`, `app/(console)/layout.tsx` (nav item + icon) |
| | `lib/nav/__tests__/registry.test.ts` |

---

## 8. Rollout
1. Catalogue + icons + shared card extraction (Apps page must stay identical).
2. Tools tab and dashboard shell.
3. Sidebar item + Apps-page link.
4. Tests, type-check, visual check, mobile check.
Estimated effort: about one working day. No database migration, no environment variables, no deploy ordering.

## 9. Unlocking a tool later (definition of done per tool)
Flip `status` to `"active"`, add `href`, build the page under `app/(console)/…`, add an access switch in `lib/admin/access.ts` and a credits price if it uses credits, add the key to `lib/white-label/tools.ts` only if it should be sellable to clients, update the catalogue test (the "all locked" assertion becomes "locked unless listed"), and add its card to `e2e:parity`.

## 10. Risks
- **Existing deep links:** `/tool-library` used to open My Clients. After this change it opens Tools. Searched code shows only the Apps card links to it; any bookmarked/shared reseller link needs `?tab=clients`. Also check the welcome/WhatsApp messages in `lib/white-label/service.ts` — they link to the *client login*, not this page, but verify.
- **Duplicate heading** if the `embedded` prop is missed (§4.5).
- **Card extraction regression** on the Apps page — covered by the parity screenshots.
- **Naming clash:** the sidebar label "Tool Library" now exists for everyone while the Apps-page "Tool Library" card says LOCKED when the add-on is off. Fixed by §4.7 (card always opens the page; only the My Clients tab is gated).

## 11. Follow-ups (not in this plan)
"Notify me when it's live" per tool (needs a small store + owner route wrapped in `ownerRoute`), admin switch to unlock a tool per reseller from the Control Center, white-label grant of these tools to clients, per-tool detail/preview pages.

## 12. Open questions
1. OK to make **Tool Library** a sidebar item (below Apps) with Tools as the default tab and My Clients as the second tab?
2. Final wording of the seven sub-headings in §3 (they are the only user-facing copy).
3. Should white-label clients ever see the Tools tab, or reseller/admin only (D5)?
