# AI Video Creation: make Open-Higgsfield a built-in part of Cluvex (no connecting, same domain)

Goal: opening **AI Video Creation** in the Tool Library shows the Higgsfield studio inside `http://localhost:3000/ai-video`. Nobody starts anything, nobody pastes an address, nobody connects it. The browser never sees `127.0.0.1:3010`.

## 1. Why it works the way it does today (what I found)

| Today | Where | Effect |
|---|---|---|
| Studio is a separate Next app in `open-higgsfield/` (gitignored, own git), started by hand with `npm run higgsfield` on port 3010 | `scripts/higgsfield.mjs`, `.gitignore` | "The studio is not running" card |
| Cluvex only health-checks `OPEN_HIGGSFIELD_URL` and then links out | `lib/ai-video/studio.ts`, `app/api/ai-video/status/route.ts`, `app/(console)/ai-video/open/route.ts` | Opens a different origin in a new tab |
| The page is a mock "Create Video" form; Generate copies the prompt and opens the studio | `components/ai-video/ai-video-home.tsx` | Not integrated |
| Studio sends `Content-Security-Policy: frame-ancestors 'none'` | `open-higgsfield/src/server/security/workspace-access.ts`, `src/server/media/asset-source.ts` | Cannot be shown in an iframe |
| Studio rejects any write whose `Origin` is not its own origin (or `APP_ORIGIN`) | `workspace-access.ts` `guardWorkspaceRequest` | Calls from `localhost:3000` would get 403 |
| Studio has no login, one shared workspace | its README / `.env.example` | Cluvex must be the gate |
| Studio uses ~33 hard-coded `"/api/..."` paths and `/en/...` locale routes | `open-higgsfield/src/**` | Needs a base path to live under `/ai-video/...` |

`/ai-video` is already a console path in `proxy.ts` (sign-in required; admins and resellers allowed), so the existing gate can protect the studio.

## 2. Chosen approach

**Run the studio as a managed sidecar and serve it through Cluvex under `/ai-video/studio`.**

- Browser -> `localhost:3000/ai-video` (page with the studio in a full-height same-origin iframe) -> `localhost:3000/ai-video/studio/*` -> Cluvex `proxy.ts` checks sign-in/role, adds a private token, rewrites to `127.0.0.1:3010`.
- Cluvex starts the studio itself the first time it is needed.
- Provider keys are saved once and kept; they are not asked for again.

Rejected: iframe straight to `localhost:3010` (not "our domain", needs a second public domain in production, cross-origin cookies/Origin problems). It remains the quick fallback if the base-path work proves too heavy.

Assumption to confirm: the studio should appear **inside** the Cluvex page (sidebar/header kept). If you want it full-page with no Cluvex chrome, the same plan works; step 5 just redirects to `/ai-video/studio/en` instead of rendering an iframe.

## 3. Steps

### Step 1. Studio patch (small, kept in Cluvex so it survives a re-clone)
`open-higgsfield` is gitignored, so store the changes as `patches/open-higgsfield-embed.patch` (plus `scripts/higgsfield.mjs` applies it if not applied yet).

1. `next.config.ts`: `basePath: process.env.STUDIO_BASE_PATH || ""` (set to `/ai-video/studio`).
2. New `src/lib/base-path.ts` with `withBase(path)`; use it for the ~33 hard-coded `/api/...` client fetches and URL builders (`server/media/input-upload.ts`, `storage.ts`, `features/tasks/*`, `features/providers/*`, `lib/download-url.ts`, `features/studio/*`). Asset URLs already stored in the gallery must be prefixed when read, not rewritten in the database.
3. Embedding: replace the two `frame-ancestors 'none'` with `process.env.EMBED_ANCESTORS || "'none'"`; Cluvex sets `'self'`.
4. Private token: in `guardWorkspaceRequest`, when `CLUVEX_STUDIO_TOKEN` is set, reject any request (except `/api/health`) whose `x-cluvex-studio-token` header does not match (reuse the existing `secretEquals`). Anything else on this computer that finds port 3010 gets nothing.
5. `open-higgsfield/.env.local` (written by `scripts/higgsfield.mjs`, never overwriting existing values): `STUDIO_BASE_PATH=/ai-video/studio`, `APP_ORIGIN=http://localhost:3000` (https domain in production), `EMBED_ANCESTORS='self'`, `CLUVEX_STUDIO_TOKEN=<random, generated once>`. `APP_ORIGIN` is what makes the studio accept writes that arrive with Cluvex's origin.
6. Confirm `src/proxy.ts` sees paths without the base path (Next strips it) so the locale and `/api` handling keep working.

### Step 2. Same-domain proxy in Cluvex `proxy.ts`
New branch for `/ai-video/studio/*` (before the generic console gate finishes):
1. Reuse the console session check (signed in; admin or reseller).
2. **Admin-only paths** return 403 for resellers: `/ai-video/studio/*/settings` and the provider write APIs (confirm exact names under `open-higgsfield/src/app/api/providers`). This keeps "Providers are connected by your admin".
3. Call `ensureStudio()` (step 3); if it is still starting, return a small 503 "starting" JSON/HTML the page understands.
4. `NextResponse.rewrite(new URL(pathname + search, studioOrigin), { request: { headers } })` with `x-cluvex-studio-token` added and any incoming `x-cluvex-*` headers stripped.
5. Studio origin comes only from env (`studioOrigin()` in `lib/ai-video/studio.ts`, unchanged); a request cannot choose the target.
The existing `proxyClientMaxBodySize: "220mb"` already covers video/image uploads.

### Step 3. Auto-start ("don't connect every time")
New `lib/ai-video/supervisor.ts`:
- `ensureStudio()`: health check -> if down and local and `AI_VIDEO_AUTOSTART !== "0"`, start the studio once (single-flight, pid + lock file in `open-higgsfield/.studio.pid`), log to `open-higgsfield/.studio.log`, poll `/api/health` up to ~90 s on first run (installs packages if missing, as the script does today).
- Refactor `scripts/higgsfield.mjs` into an exported `startStudio({ detached })` so `npm run higgsfield` and the supervisor share one code path (webpack mode, port 3010, key generation unchanged). Windows: spawn detached with `windowsHide: true`.
- Trigger: `POST /api/ai-video/status` (start + status) when `/ai-video` opens. Optional: also call it from `instrumentation.ts` when `next dev` boots so it is already warm.
- Optional zero-click providers: if `MAGNIFIC_API_KEY`, `GEMINI_API_KEY`, `RUNWARE_API_KEY`, etc. exist in Cluvex `.env.local`, pass them to the studio process env. Otherwise the admin connects once in the studio's Settings; they are stored encrypted under `PROVIDER_CONFIG_ENCRYPTION_KEY` (already created once and kept). To verify: that the studio's provider store lives on disk and survives restarts in local mode.

### Step 4. Page `/ai-video`
Replace `AiVideoHome` with `AiVideoShell`:
- Thin header: Back to Tool Library, "Providers" (admins only, links to `/ai-video/studio/en/settings`), "Full screen" (`/ai-video/studio/en` in a new tab, same domain).
- State "Starting AI Video Studio..." while `ensureStudio()` runs; then the iframe `src="/ai-video/studio/en"`, height `calc(100dvh - header)`, `allow="clipboard-write; fullscreen"`.
- Failure state (admin only): reason + last lines of `.studio.log` + Retry. The "run `npm run higgsfield`" card is removed from the normal path.
- Remove the mock prompt/duration/quality form (it only existed because the studio could not be embedded).

### Step 5. Tool Library entry and links
- `app/(console)/ai-video/open/route.ts`: always redirect to `/ai-video` (no more redirect to 3010).
- `studioLinks()` returns same-domain paths (`/ai-video/studio/en`, `/ai-video/studio/en/settings`).
- Tool Library card text: drop "connect"/"not running" wording.

### Step 6. Production
- Studio deployed as its own service (its `Dockerfile` exists) with `STUDIO_BASE_PATH`, `APP_ORIGIN=https://<your domain>`, `EMBED_ANCESTORS='self'`, `CLUVEX_STUDIO_TOKEN`, durable storage (not `local` on serverless), `GENERATION_ENABLED` decided deliberately.
- Cluvex: `OPEN_HIGGSFIELD_URL=<internal studio URL>`, `AI_VIDEO_AUTOSTART=0`. The same-domain proxy and gate stay identical, so the URL is still `/ai-video`.
- Hosts that cannot run a child process (Vercel) must use this separate-service mode.

## 4. Files touched

Cluvex: `proxy.ts`, `lib/ai-video/studio.ts`, new `lib/ai-video/supervisor.ts`, `app/api/ai-video/status/route.ts`, `app/(console)/ai-video/page.tsx`, `app/(console)/ai-video/open/route.ts`, `components/ai-video/ai-video-home.tsx` (-> shell), `scripts/higgsfield.mjs`, `instrumentation.ts` (optional), `.env.local` (`OPEN_HIGGSFIELD_URL`, `AI_VIDEO_AUTOSTART`), tests in `lib/ai-video/__tests__/studio.test.ts` and `lib/tool-library/__tests__/catalogue.test.ts`, new `patches/open-higgsfield-embed.patch`.
Studio (via patch): `next.config.ts`, `src/lib/base-path.ts`, `src/server/security/workspace-access.ts`, `src/server/media/asset-source.ts`, the ~33 `/api/` call sites, `.env.local`.

## 5. Risks and things to verify early (do these first, in this order)

1. **Base path coverage**: the biggest effort. After the patch, load `/ai-video/studio/en` and check the Network tab for any request that still goes to a bare `/api/...` or `/_next/...`.
2. **Live updates**: the studio streams task progress (`/api/events`); confirm Cluvex's rewrite does not buffer it. If it does, handle `/ai-video/studio/api/events` with a streaming route handler instead of a rewrite.
3. **Dev hot-reload websocket** (`/_next/webpack-hmr`) does not pass through a rewrite; expect harmless console noise in dev only.
4. **Upstream updates**: keeping the change as one small patch makes `git pull` in `open-higgsfield` re-appliable; expect small conflicts on upgrades.
5. **Shared workspace**: all Cluvex users see the same studio gallery (the studio has no per-user data). If resellers must not see each other's videos, that needs per-workspace storage later and should be decided before opening it to resellers.
6. **Costs**: generation spends the admin's provider credits for every allowed user; consider admin-only access first.

## 6. Acceptance checks

- Fresh start of only `npm run dev`; sign in; open Tool Library -> AI Video Creation: URL stays `localhost:3000/ai-video`, studio appears (first run up to ~1 min), no manual command, no "not running" card.
- Close and reopen: appears immediately, providers still connected.
- Signed out: `/ai-video/studio/*` redirects to login; `curl 127.0.0.1:3010/en` without the token is refused.
- Reseller: studio usable, Settings/provider writes return 403, "Providers" link hidden. Admin: both work.
- Generate an image and a video end to end; download works; gallery items still load after a restart.
- Studio failure (kill the process): page shows the failure state; Retry restarts it.
- `npm test` passes with updated tests; new tests for proxy gating (anon, reseller, admin), `ensureStudio` single-flight, and `studioLinks`.

## 7. Order and effort

Step 1 -> verify risks 1-2 -> Step 2 -> Step 3 -> Steps 4-5 -> tests -> Step 6 when deploying. About 1.5 to 2 days; Step 1 is roughly half of it.
