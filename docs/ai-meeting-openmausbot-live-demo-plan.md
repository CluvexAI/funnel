# AI Meeting live demo on the OpenMausBot browser: implementation plan

Status: built (Phases 1 to 4), 2026-12-16. See "Built" at the end. Date of the plan: 2026-12-15.

## 1. What exists today

**AI Meeting live demo** (`src/lib/ai-meeting/`)
- A *demo* = start URL + scripted steps (`say, goto, click, type, press, scroll, wait, login`) + optional encrypted login (`demos.ts`, `types.ts`, saved via `saveDemo` in `store.ts`).
- `store.ts` ~L749-1078 drives it: `startDemo` -> `runner.open` -> screenshare to the meeting -> `driveDemo` loop (say line, `runner.step`, page checks, re-login, AI recovery with a screenshot, saved record with thumbnails). `stopDemo`/`endDemo` close it.
- **The seam is the `DemoRunner` interface** (`demo-runner.ts` L15-30): `open, step, login, inspect, frame, latest, page, thumb, close, has`. `store.ts` holds `let runner = playwrightRunner` and has `setDemoRunner()` (used by tests).
- The only implementation is `playwrightRunner`: server-side headless Chromium, one context per meeting, SSRF guard (`publicHost`), CDP screencast JPEG frames, `DEMO_MAX_SESSIONS`.
- Viewers see frames through `stage-page.tsx` (`/ai-stage/[id]/[token]`, polls `/api/ai-stage/...`) or the AI room. Recall shares that stage URL into Meet/Zoom.

**OpenMausBot today** (`src/components/control/openmausbot.tsx`, Control Center page)
- Only an iframe of the OpenMausBot chat UI (`NEXT_PUBLIC_OPENMAUSBOT_URL`, default `http://127.0.0.1:5199`) with an "is it running" probe. No code path from AI Meeting to it.
- The OpenMausBot app (`E:\Adoll\OpenMausBot`) has its own per-bot browser: engine + CDP live stream (`server/browser-live.ts`, `browser-engine.ts`, `browser-steps.ts`, `browser-plan.ts`), screenshots, saved-login fill with secret hold (`browser-secret-hold.ts`), dialogs, profiles, cloud/remote browser runner. Server on :8799, UI on :5199.
- Its public **Bot API is text only**: `POST /hooks/api/bots/<id>/messages`, run confined with *no browser or tools* (`docs/bot-api.md`). It cannot be used to drive the browser.

## 2. Goal

In the Demos tab, a demo can choose its browser: **Built-in (Playwright)** or **OpenMausBot browser**. The meeting flow, script, narration, recovery, records and stage viewing stay exactly the same. Only the thing behind `DemoRunner` changes.

## 3. Key decision (verify first, this is the main risk)

OpenMausBot has no supported outside API to drive its browser. Pick one, in order of preference. Spike it (half a day) before building:

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Add a small "demo control" API to OpenMausBot** (recommended) | New key-gated routes on its server, e.g. `POST /api/demo-browser/{open,step,login,inspect,close}` + `GET .../frame` (SSE or poll JPEG), reusing `browser-engine` / `browser-steps` internals and its egress rules. Bearer key like the Bot API, per-session id. | Real separation, exact interface match, reuses its login-secret hold and engine | Change in a second repo (Apache-2.0; follow its `CONTRIBUTING`/`CLA`), must ship both |
| B. Use its CDP/WebSocket live stream (`/api/bots/:id/browser/stream`) as the transport | Cluvex connects as a viewer/controller with the owner session | No new endpoints | Built for its own UI (owner auth, input batches), brittle, version-coupled |
| C. Use its MCP server (`docs/mcp-server.md`, `scripts/mcp-server.ts`) if it exposes browser tools | Cluvex acts as an MCP client | Stable public surface if present | Likely chat/bot oriented, needs checking |

Everything below assumes **A**, behind an adapter so B/C could replace it.

### Spike result (2026-12-15, code reading only; no OpenMausBot process was run)

- **C is out.** The MCP server (`scripts/mcp-server.ts`, `docs/mcp-server.md`) is chat/team coordination only (list bots, send work, read transcripts). It has no browser tools and needs a paired session.
- **B is a poor fit.** `BrowserLive` (`server/browser-live.ts`) is a per-person viewer: SSE frames + acks, a "hold" so one person drives at a time, input as raw CDP mouse/key events, owner/session auth. A server-side client would have to fake a person and convert "click Save" into pixel input. Brittle and tied to its version.
- **The in-process browser route is not reachable from outside.** `POST /api/internal/browser/mcp` (`server/index.ts` ~L12920) only accepts a capability issued to a running bot turn (bot, thread, browser session) and checks `bot.browser` and the browser seat. It cannot be called by Cluvex.
- **What OpenMausBot's browser really is:** the pinned `agent-browser` engine (CLI + daemon + MCP, one named session per bot/profile), launched by `agentBrowserIntegration` in `server/browser-engine.ts` behind an **egress gate** (`server/browser/egress/`), with encrypted per-session profiles, a stream WebSocket per daemon, and `inRunningBrowser(binary, env, args)` to run engine commands. Sessions are named by `browserSessionId(botId, partition)`.
- **Therefore A is confirmed, and is the only clean route:** a small new key-gated module in OpenMausBot that owns a dedicated *demo* session per meeting (temporary profile, `persistent: false`, gate on, no bot/thread), calls `agentBrowserIntegration` + `inRunningBrowser`/`browser-steps`, and serves a JPEG frame feed. It reuses the engine, the egress gate and temporary-session cleanup (`isTemporaryBrowserSession`, `browserSweep`), and never touches a bot's own browser.
- **New fallback option D:** Cluvex runs the same `agent-browser` binary itself (child process, `AGENT_BROWSER_SESSION=<meetingId>`, its stream port for frames). No OpenMausBot server and no second repo, but it is "the OpenMausBot engine", not "OpenMausBot's browser": no shared egress gate, sign-in vault or take-over UI. Choose D only if changing OpenMausBot is not acceptable.

### Engine proof (2026-12-15, run on this machine)

Decision: **A**. The engine is installed at `~/.openmausbot/tools/agent-browser/0.36.0-omb.1/agent-browser.exe`. I ran one throwaway headless session (`cx-spike-1`, example.com, no egress gate, closed afterwards) with the CLI:

| Demo step | Engine command | Result |
|---|---|---|
| goto / start page | `open <url> --json` | works, returns title + url; first (cold) call took ~13 s, later calls 0.4-0.8 s |
| viewport 1280x720 | `set viewport 1280 720` | works |
| click by visible text | `find text "<t>" click` (also `role`, `label`, `placeholder`) | works; a missing element returns `success:false` with a plain error |
| type | `type <sel> <text>`, `keyboard type` | exists (not run) |
| press / scroll / wait | `press`, `scroll down 400`, `wait 300` / `wait <sel>` | scroll and wait ran fine |
| title / url (`page()`, `inspect`) | `get title`, `get url`, `eval <js>` | works |
| picture | `screenshot <path> --screenshot-format jpeg --screenshot-quality 60` | works, ~40 KB at 1280x720, ~0.4 s |
| close | `close` | works (~3 s) |

Conclusions: every `DemoStep` action maps to a command, so the Playwright `resolve()` order (button, link, tab, menuitem, label, placeholder, text, css:) can be built from `find role/label/placeholder/text` calls. Polling `screenshot` gives about 2 fps, enough for a first version; the engine also writes a `<session>.stream` WebSocket port file (see `agentBrowserStreamPorts`) for a smoother feed, to try in Phase 1. Not yet tried: `type` with a per-key delay, the red cursor overlay (use `eval` to inject the `CURSOR` script on each page), the egress gate, and two sessions at once.

OpenMausBot repo: on `main`, one unrelated modified file (`src/lib/skins.ts`). Its `AGENTS.md` asks for fixture-based verification (`docs/verification/README.md`) and very few comments. Work on a new branch there and do not push until the owner agrees.

### Phase 1 built (2026-12-15), OpenMausBot branch `demo-browser-api`, uncommitted

Files in `E:\Adoll\OpenMausBot`: `server/demo-browser.ts` (session manager + real engine), `server/demo-browser-http.ts` (HTTP + startup), `server/demo-browser.test.ts` (13 tests, all pass), and 12 lines in `server/index.ts` (start on boot, close on shutdown).

- **Off by default.** It starts only when `OMB_DEMO_BROWSER_KEY` (24+ chars) is set. Also `OMB_DEMO_BROWSER_PORT` (default 8812, already on the egress gate's own-ports list so a page can never reach it), `OMB_DEMO_BROWSER_HOST` (default 127.0.0.1), `OMB_DEMO_BROWSER_MAX` (default 2, max 6).
- **Wire contract** (all `Authorization: Bearer <key>`; wrong or missing key gets the same 401 "Not found."; 600 calls/min):
  - `GET /demo-browser/v1/status` -> `{ok, sessions, max}`
  - `POST /demo-browser/v1/sessions` `{id, url}` -> `{ok}` or `{ok:false,error}` (502)
  - `POST .../sessions/:id/step` `{action: goto|click|type|press|scroll|wait, target?, value?}` -> `{ok}` (422 on failure)
  - `POST .../sessions/:id/login` `{username, password}` -> `{ok}` (password goes to the engine through stdin only, is never in a command line, and is scrubbed from errors)
  - `GET .../sessions/:id/state` -> `{ok, state:{url,title,loginForm,blocker,signedOutHint}}` (same shape as `PageState` in `demo-runner.ts`)
  - `GET .../sessions/:id/frame?since=N&wait=ms` -> `200 image/jpeg` with `x-frame-seq`, `x-page-url`, `x-page-title`, or `204` when nothing is newer
  - `DELETE .../sessions/:id`
- **Safety.** Each demo is a temporary session (no saved sign-ins), headless 1280x720, closed after 45 minutes, behind OpenMausBot's egress gate (own ports, local network, metadata and rebinding names are refused). Start and `goto` addresses must be https, not an IP literal, not localhost/.local/.internal.
- **Live check with the real engine** (example.com): open 26 s cold (first run, while other work was running), then click "Learn more" found it and went to iana.org, a missing element gave "Could not find ...", scroll worked, `https://localtest.me/` (resolves to 127.0.0.1) was refused by the gate, state and JPEG frames worked. Click takes 0.4-4 s because it tries role, label, placeholder, text in turn.
- **Not done yet:** the red cursor overlay; typing with a per-key delay (uses `keyboard type`); streaming frames (polling is about 2 fps); a live test of `login` against a real sign-in form; a `maxSessions` check across two simultaneous real sessions; no commit or push.

**Decision (2026-12-15): option A.** The question below is answered.

**Decision needed from the owner:** A (recommended; edits `E:\Adoll\OpenMausBot`, Apache-2.0, has a CLA) or D (self-contained in this repo). Not yet verified: that the engine's command set covers every demo step (`type` with delay, `scroll` by pixels, `wait for text`, cursor overlay) and that its frame stream gives about 5+ fps; check both with a 1-hour proof against `agent-browser` on this machine before Phase 1. The binary was not found on PATH, so run `pnpm dev:doctor` in OpenMausBot first.

## 4. Design

```
Demos tab (browser: playwright | openmausbot)
   -> Demo.browser field (types.ts, demos.ts cleanDemo)
store.runnerFor(demo) -> playwrightRunner | openMausBotRunner
   openMausBotRunner implements DemoRunner  (src/lib/ai-meeting/demo-runner-omb.ts)
        HTTP + frame stream  ->  OpenMausBot :8799 (demo-browser routes)
```

Principles
- **Same safety rules as today.** Keep `publicHost` / `httpsUrl` checks on the Cluvex side for every `goto`/start URL (do not rely only on OpenMausBot). The saved password is still decrypted only at the moment of `login` and sent only to the browser adapter, never to the model, chat or logs (`savedLogin` in `store.ts`).
- **Server to server only.** The key lives in env (`OPENMAUSBOT_API_URL`, `OPENMAUSBOT_API_KEY`), never in the client, never in responses. `NEXT_PUBLIC_OPENMAUSBOT_URL` stays only for the admin iframe.
- **Fail clearly.** If OpenMausBot is down or the key is wrong, `open` returns `{ ok:false, error }` with plain words ("OpenMausBot is not running on this server") and the existing `startDemo` failure path shows it. Optionally fall back to Playwright only if the owner enabled "fall back" on the demo.
- **Process location.** The app runs on the Cluvex server; OpenMausBot must be reachable from it (same host or private network). The browser iframe on the admin page works only on the same computer, so do not depend on it. Production use means deploying OpenMausBot (see `deploy/` there) next to the app, or using its cloud browser runner.

## 5. Work breakdown

### Phase 0: spike and contract (OpenMausBot repo + Cluvex)
1. Read `server/browser-engine.ts`, `browser-steps.ts`, `browser-live.ts`, `docs/mcp-server.md`; confirm which of A/B/C is feasible and how a browser session is created without a chat thread.
2. Write the wire contract (in this repo `docs/` and in OpenMausBot `docs/`): session id = meeting id; `open(startUrl)`, `step({action,target,value})`, `login({username,password})` (OpenMausBot types it, returns only ok/err), `inspect` -> `PageState {url,title,loginForm,blocker,signedOutHint}`, `frame(since,waitMs)` -> JPEG + seq, `thumb`, `close`, idle TTL 45 min.
3. Decide how steps map: Cluvex `click "text"` / `type` / `press` / `scroll` / `wait` -> OpenMausBot's ref/selector tools. Keep the "text, label, placeholder or css:" resolution rules identical (port `resolve()` semantics) so existing demo scripts behave the same.

### Phase 1: OpenMausBot side (option A)
4. Add key-gated, rate-limited demo-browser routes (new `server/demo-browser-api.ts`), per-session isolation, no saved logins carried over, downloads off, pop-ups/dialogs dismissed, public-https-only egress through its existing `browser/egress`.
5. Frame feed: reuse the live stream's JPEG frames; expose `GET frame?since=` long-poll (matches `DemoRunner.frame`).
6. Tests (vitest) in OpenMausBot: auth, isolation, idle close, blocked private hosts, login never echoed.

### Phase 2: Cluvex adapter
7. `src/lib/ai-meeting/demo-runner-omb.ts`: `openMausBotRunner: DemoRunner`; fetch with timeouts, a per-session frame cache (`seq`, waiters) so `frame/latest/page/thumb` stay synchronous-cheap like the Playwright one; `maxSessions` shared with `DEMO_MAX_SESSIONS`; map HTTP errors to plain messages (reuse `navError`-style wording).
8. `types.ts`: `Demo.browser?: "playwright" | "openmausbot"` (default playwright; old demos unchanged). `demos.ts` `cleanDemo` validates it; `store.ts` `saveDemo`/`publicDemo` carry it.
9. `store.ts`: replace the single module `runner` with `runnerFor(meetingId)` chosen from the demo at `startDemo` and remembered per meeting (so `endDemo`, `demoFrame`, `checkDemoStart` use the right one). Keep `setDemoRunner` for tests.
10. `GET /api/ai-meeting/status` (and `demos/check`): report whether the OpenMausBot browser is configured/reachable so the UI can enable the option; `checkDemoStart` works for both.

### Phase 3: UI
11. `demos-tab.tsx`: a "Browser" selector (Built-in / OpenMausBot) with a status chip (reachable, session count) and the existing "Check the start page" button using the chosen browser. Keep to existing CSS variables.
12. Live tab in `ai-meeting-app.tsx`: show which browser a running demo uses; recorded steps/thumbnails unchanged.
13. Control Center `openmausbot.tsx`: add a "Demo browser" status card (URL, key set, last check) next to the iframe.

### Phase 4: config, ops, docs
14. `.env.example` + `deploy/production.env.example` + `Dockerfile`/compose: `OPENMAUSBOT_API_URL`, `OPENMAUSBOT_API_KEY`, optional `DEMO_BROWSER_DEFAULT`. Never commit keys (project rule).
15. Document the two-process setup (bot server :8799) and the Windows dev command already shown in `openmausbot.tsx`.

## 6. Tests

- `src/lib/ai-meeting/__tests__/demo-omb.test.ts`: adapter against a fake OpenMausBot HTTP server (open ok/refused, step errors, login result never contains the password, frame seq/waiters, close idempotent, key missing/401/timeout messages).
- Extend `demo.test.ts` / `demo-recover.test.ts`: `cleanDemo` accepts/rejects `browser`; `driveDemo` runs identically with a mocked non-Playwright runner (per-meeting runner selection).
- Opt-in live test like `demo-live.test.ts`, gated `DEMO_OMB_LIVE_TEST=1`.
- Route coverage: any new Cluvex route must be `ownerRoute`/`publicRoute` (`route-coverage.test.ts`).
- Before finishing: `npx tsc --noEmit -p .`, `npx vitest run src/lib/ai-meeting`, then open the Demos tab in the dev server and run a demo end to end with a stage page view.

## 7. Risks and open questions

1. **No stable outside API in OpenMausBot** (biggest risk). Needs the spike; may mean contributing upstream or pinning a fork. Confirm licence/CLA expectations first.
2. **Latency and frame rate** over HTTP polling vs. the in-process CDP screencast; may need SSE/WebSocket and JPEG quality tuning.
3. **Where it runs in production.** The user browser cannot reach `127.0.0.1:5199`; server-to-server reachability is required.
4. **Security.** A second SSRF boundary: OpenMausBot egress rules must match `publicHost`. Key rotation and per-call rate limits. No credentials in logs on either side.
5. **Concurrency.** OpenMausBot bots may be busy with chats; demo sessions need their own isolated browser profile, not a bot's shared one.
6. **Why use it at all?** Concrete gain to confirm with the owner: its sign-in vault, cloud browser sandbox, human take-over of the browser, or a visible cursor. If the main goal is "a person can take over the demo browser mid-meeting", add a Phase 5 (take-over link to its live view) after this works.

## 8. Suggested order and size

Spike (0.5 d) -> OpenMausBot routes (2 d) -> adapter + per-meeting runner selection (1.5 d) -> UI + status (1 d) -> tests, env, docs (1 d). About 6 days, with the spike deciding whether the OpenMausBot side is smaller (option C) or larger (B).


## 9. Built (2026-12-16)

- **OpenMausBot side (branch `demo-browser-api`, uncommitted):** `server/demo-browser.ts`, `server/demo-browser-http.ts`, `server/demo-browser.test.ts`, started from `server/index.ts`. Off unless `OMB_DEMO_BROWSER_KEY` is set.
- **Cluvex adapter:** `src/lib/ai-meeting/demo-runner-omb.ts` (`openMausBotRunner`, `ombStatus`), per-meeting browser choice in `store.ts` (`chosen`, `browserFor`), `Demo.browser` in `types.ts`, validated in `demos.ts`.
- **UI:** Demos tab has a Browser selector with a status line; the Live tab card shows which browser the demo uses; the Control Center OpenMausBot page has a "Demo browser for AI Meeting" status card (reads `/api/ai-meeting/status`).
- **Config:** Cluvex `.env.local`: `OPENMAUSBOT_DEMO_URL` (default `http://127.0.0.1:8812`) and `OPENMAUSBOT_DEMO_KEY`. OpenMausBot server env: `OMB_DEMO_BROWSER_KEY` (the same value), optional `OMB_DEMO_BROWSER_PORT`, `OMB_DEMO_BROWSER_HOST`, `OMB_DEMO_BROWSER_MAX`. Examples are in `.env.example` and `deploy/production.env.example`.
- **Run it on Windows (two programs, from `E:\Adoll\OpenMausBot`):** set `OMB_DEMO_BROWSER_KEY` to the same value as `OPENMAUSBOT_DEMO_KEY`, then `node --experimental-strip-types server/dev-server.ts`, and for the chat screen `node node_modules/vite/bin/vite.js`.
- **Tests:** `__tests__/demo-omb.test.ts` (fake server) and opt-in `__tests__/demo-omb-live.test.ts` (`DEMO_OMB_LIVE_TEST=1` plus `OPENMAUSBOT_DEMO_KEY` in the environment, OpenMausBot server running). The live test passed on 2026-12-16: opened example.com, got a picture, clicked, refused a missing button and `https://localhost/`, closed.
- **Still open:** red cursor overlay, typing with a per-key delay, streaming frames (about 2 fps by polling), a live `login` test against a real sign-in form, two real sessions at once, commit and push of the OpenMausBot branch (the owner has not agreed yet), Phase 5 (a link to take over the demo browser).
