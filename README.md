This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## AI Agent configuration

The pipeline ships a client-side (localStorage) AI Agent configuration experience:

- **Wizard + tabs** — `/pipeline/{id}?panel=agent&view=list` opens the agent: `Overview`, `Goal & Playbook`, `Knowledge`, `Channels` (§7), `Voice` (§18.1), `Rules & Limits`, `Stage Mapping`, `Autonomy & Approvals`, `Test`, `Activity & Versions`.
- **Readiness R1–R17** (`components/pipeline/readiness.ts`) — launch is blocked until every blocker passes; each check deep-links to the tab that fixes it.
- **Policy gate** (`components/pipeline/agent.ts`) — consent (incl. withdrawn/DNC), quiet hours, calling window, offer allow-list, banned claims, discount ceiling, budget, caps, SMS template approval, voice number verification, connected voice provider and monthly/daily/wallet minute limits. Publishing runs the golden-conversation replay plus a red-team suite.
- **Permissions (CFG-14)** — `components/pipeline/permissions.ts` gates configure/publish/approve/override per role, with two-person approval for risky publishes and an org-level kill switch in Settings → AI Agents.
- **Observability** — health card, first-hour watch (auto-pause on opt-out/error/bounce spikes) and the alerts inbox in Settings → AI Agents.

Only the `agent.publish` role can go live; everything else works from draft changes with a version diff and rollback.

### Voice AI (§18)

- **Provider-agnostic settings** — `components/pipeline/voice-adapters.ts` keeps one canonical `voiceSetup` and maps it to **Vapi**, **Retell** (two-step LLM→agent) and **Bolna** (toolchain pipeline) payloads, with a capability matrix, model/voice/language catalogs, locked prompt blocks and a provider-compatibility report.
- **Voice tab** (`components/pipeline/agent-voice.tsx`) — provider connection (masked keys, numbers, webhook test), publish §6 (two-phase push + drift check), prompt lint, first message with disclosure check, language test gate, STT/LLM/TTS/latency-profile controls, tools, knowledge retrieval, recording consent, minute caps/cost estimator, simulated test calls and call logs.
- **Safety & cost** — validation blocks launches (missing disclosure, unverified number, untested languages, unknown models), the policy gate refuses calls without a connected provider or minutes, and `enforceVoiceMinutes()` pauses the voice channel at the cap with a budget alert.
- Connections, capability scans, webhooks, pushes and call logs are simulated locally; secrets are stored masked (last 4 characters only).

## Facebook Login popup (AI Ads Portal)

Clicking **Launch campaign** ("Launch Ad Campaign") or **Connect Facebook** opens a centered 600×700
popup via `window.open`, pointing to `/api/auth/facebook/start`. That endpoint generates a random
CSRF `state`, stores it in an httpOnly signed session cookie, and redirects to **Facebook's own
OAuth dialog**:

```
https://www.facebook.com/v26.0/dialog/oauth
  ?client_id=FB_APP_ID
  &redirect_uri=FB_REDIRECT_URI
  &response_type=code
  &display=popup
  &state=<state>
  &scope=public_profile,email,ads_management,ads_read,business_management,pages_show_list
```

With `FB_CONFIG_ID` set (**Facebook Login for Business**), `config_id=<FB_CONFIG_ID>` is sent
**instead of** `scope` — permissions and asset access are defined by the business configuration.

No `auth_type=reauthenticate` is ever sent: Facebook shows its normal "Continue as …?" dialog when
the user is logged in, or its own login form inside the same popup when not. **This app never
collects, renders or imitates a Facebook password or consent screen.**

Flow: `callback` validates `state`, exchanges the code for a token **server-side with
`FB_APP_SECRET`**, upgrades it to a long-lived token, fetches `/me` and `/me/adaccounts`, stores the
token **encrypted at rest** (AES-256-GCM), then returns a tiny page that calls
`window.opener.postMessage({type:'fb-auth-success'}, <app origin>)` and closes itself. On denial it
posts `{type:'fb-auth-error'}`. The main window verifies `event.origin`, then shows the connected
account and the ad-account selector and continues launching the campaign.

Edge cases handled explicitly: **popup blocked** (`window.open` returns null), **popup closed
early** (polled via `popup.closed`), **permission denied** (which permission and why), and
**expired token** (Marketing API 190/102 → token cleared, popup reopens, the interrupted launch
resumes automatically).

`POST /api/facebook/launch` creates the campaign structure on the **Marketing API**
(campaign → ad set → creative → ad, all **Paused** — activated only after the approve step). It
re-checks the token server-side, validates every field of the untrusted payload, and only targets
ad accounts inside the stored grant (`FB_MAX_DAILY_BUDGET` caps spend).

### Environment variables (`.env.local`)

`.env.local` is git-ignored (`.env*`) — fill in the real values yourself and never paste the
secret into a chat or commit.

| Variable | Purpose |
|---|---|
| `FB_APP_ID` | Facebook App ID (developers.facebook.com) |
| `FB_APP_SECRET` | App secret — **server-side only**, never exposed to the browser or logs |
| `FB_REDIRECT_URI` | Must exactly match a Valid OAuth Redirect URI of the app (e.g. `https://mydomain.com/api/auth/facebook/callback`) |
| `FB_CONFIG_ID` | Optional — Facebook Login for Business configuration ID; when set the dialog sends `config_id` instead of `scope` (permissions + asset access come from the business configuration) |
| `FB_API_VERSION` | Graph/Ads API version for **every** Facebook URL — dialog, token exchange, `/me`, `/me/adaccounts`, Marketing API (default `v26.0`) |
| `APP_ORIGIN` | Exact origin used as the `postMessage` target (default `http://localhost:3000`) |
| `TOKEN_ENC_KEY` | Key for AES-256-GCM token encryption at rest (required in production) |
| `SESSION_SECRET` | HMAC key for the signed OAuth session cookie (falls back to `TOKEN_ENC_KEY`) |
| `FB_REAUTH_WINDOW_MINUTES` | Sign-in freshness window for the launch gate (default 15) |

Without `FB_APP_ID`/`FB_APP_SECRET` no fake screens are shown: every Facebook entry point reports a
clear configuration notice instead. **There are no mockups** — configured, clicking Connect Facebook
or Launch always opens Facebook's own hosted dialog in a popup (the "Continue as …" Login screen).

All Facebook URLs (dialog, token exchange, `/me`, `/me/adaccounts`, Marketing API) are built from
`FB_API_VERSION` (default `v26.0`) in one place — `graphBase()` in `lib/facebook/graph.ts`. When Meta
retires a version, change one line and check the
[Graph API changelog](https://developers.facebook.com/docs/graph-api/changelog) for field or
parameter changes between the old and new version (some campaign-creation parameters are renamed or
removed between majors).

The **"Get started with Ad Manager"** onboarding (first open of the AI Ads Portal, reopen via
"Connect accounts") offers Google / Facebook / LinkedIn / TikTok connect buttons — LinkedIn and TikTok
arrive in a later phase. **Connect Facebook** opens the same Facebook Login dialog and connects the
Ad Manager ad accounts returned by `/me/adaccounts`.

### Facebook app setup

1. Create an app at **developers.facebook.com** and add the **Facebook Login** product.
2. **Facebook Login → Valid OAuth Redirect URIs**: add exactly
   `https://mydomain.com/api/auth/facebook/callback` (strict exact matching — no prefix match).
3. **Local testing**: also add `http://localhost:3000/api/auth/facebook/callback` and use that value
   in `.env.local`.
4. **App Domains**: add `mydomain.com`; use HTTPS everywhere — cookies are `httpOnly`+`secure`+`SameSite=Lax`.
5. **Permissions**: the dialog requests `public_profile`, `email`, `ads_management`, `ads_read`,
   `business_management`, `pages_show_list`. In **development mode** only you and people with a role
   on the app can log in; `ads_management` for everyone else requires **App Review** (Advanced
   Access) and **Business Verification** — start this early (weeks of lead time).
6. The dialog shows **your own app name and logo**, and the user's name and profile picture on the
   first screen — exactly like the reference "Continue as …" screen.
7. Tokens are long-lived (~60 days) and stored encrypted; `reauthenticated_at` drives the 15-minute
   launch-gate freshness window. "Disconnect Facebook" deletes the stored token and calls
   `DELETE /me/permissions`.
8. DB migration for real persistence: `migrations/001_facebook_auth.sql` (the file-backed store in
   `lib/facebook/store.ts` uses the same record shape).

## Google sign-in (AI Ads Portal)

Clicking **Connect Google** ("Get started with Ad Manager" onboarding or the Google card in the
portal hub) opens a centered 600×700 popup via `window.open`, pointing to `/api/auth/google/start`.
That endpoint generates a random CSRF `state`, stores it in an httpOnly signed session cookie, and
redirects to **Google's own sign-in**:

```
https://accounts.google.com/o/oauth2/v2/auth
  ?client_id=GOOGLE_CLIENT_ID
  &redirect_uri=GOOGLE_REDIRECT_URI
  &response_type=code
  &scope=openid email profile https://www.googleapis.com/auth/adwords
  &state=<state>
  &access_type=offline
  &include_granted_scopes=true
  &prompt=select_account
```

`prompt=select_account` always shows Google's standard **"Choose an account"** screen
(`accounts.google.com/…/v3/signin/accountchooser`) listing the visitor's Gmail accounts;
`access_type=offline` returns a **refresh token** so the portal can call the Google Ads API later
without asking the user to sign in again. **This app never collects, renders or imitates a Google
password or consent screen** — every screen is hosted on accounts.google.com.

Flow: `callback` validates `state`, exchanges the code for tokens **server-side with
`GOOGLE_CLIENT_SECRET`**, fetches the Gmail identity (openid `userinfo`) and the accessible Google
Ads customers (`ListAccessibleCustomers`, plus `customers/{id}` for names/currency), stores the
tokens **encrypted at rest** (AES-256-GCM), then returns a tiny page that calls
`window.opener.postMessage({type:'google-auth-success'}, <app origin>)` and closes itself. On denial
it posts `{type:'google-auth-error'}`. The main window verifies `event.origin`, then shows the
**"Connect account"** panel with the signed-in Gmail address and the discovered Google Ads
accounts — only the accounts picked there are committed (nothing is connected implicitly).

Edge cases handled explicitly: **popup blocked** (`window.open` returns null), **popup closed
early** (polled via `popup.closed`), **permission denied** (which scope and why — see `SCOPE_WHY`
in `components/ai-ads/google-auth.ts`), **expired grant** (`invalid_grant` → stored token cleared),
and an empty/failed account list (reported honestly — e.g. when the Google Ads API access is not
ready yet).

### Environment variables (`.env.local`)

| Variable | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID` | OAuth client ID (Google Cloud Console → APIs & Services → Credentials) |
| `GOOGLE_CLIENT_SECRET` | Client secret — **server-side only**, never exposed to the browser or logs |
| `GOOGLE_REDIRECT_URI` | Must exactly match an Authorized redirect URI of the OAuth client (e.g. `https://mydomain.com/api/auth/google/callback`) |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Optional — Google Ads API developer token, sent as the `developer-token` header when set (newer access levels attach to the Cloud project, so it may be unnecessary) |
| `GOOGLE_ADS_API_VERSION` | Google Ads API version for every Ads call (default `v26`; sunset versions 404) |
| `GOOGLE_STORE_PATH` | Optional override for the file-backed token vault (default `.data/google-store.json`) |
| `APP_ORIGIN` | Exact origin used as the `postMessage` target (default `http://localhost:3000`) |
| `TOKEN_ENC_KEY` | Key for AES-256-GCM token encryption at rest (required in production) |
| `SESSION_SECRET` | HMAC key for the signed OAuth session cookie (falls back to `TOKEN_ENC_KEY`) |

Without `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` no fake screens are shown: every Google entry
point reports a clear configuration notice instead. **There are no mockups** — configured, clicking
Connect Google always opens Google's own hosted "Choose an account" dialog in a popup.

### Google Cloud setup

1. Create a project at **console.cloud.google.com** and enable the **Google Ads API** for it.
2. **APIs & Services → OAuth consent screen**: External (or Internal for Workspace). While the app
   stays in **Testing**, add your Gmail address under **Test users** — otherwise sign-in is blocked.
   Publishing it to production requires Google's **OAuth app verification** because
   `https://www.googleapis.com/auth/adwords` is a sensitive scope (start this early).
3. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**:
   add exactly `http://localhost:3000/api/auth/google/callback` under **Authorized redirect URIs**
   (and your production URL, e.g. `https://mydomain.com/api/auth/google/callback`).
4. Copy the **Client ID** and **Client secret** into `.env.local` and set `GOOGLE_REDIRECT_URI` to
   the exact same callback URL you registered.
5. **Google Ads API access**: the Ads API needs access granted to the Cloud project — a developer
   token (`GOOGLE_ADS_DEVELOPER_TOKEN`) and/or the project access level (Test → Explorer → Basic →
   Standard). Basic requires brand verification; Standard is a manual compliance audit (plan §4.3 —
   the long pole). Until the access is granted, `ListAccessibleCustomers` fails and the connect
   screen reports exactly that instead of pretending accounts exist.
6. DB migration for real persistence: `migrations/002_google_auth.sql` (the file-backed store in
   `lib/google/store.ts` uses the same record shape).

## Client Portals (Apps → Client Portals)

An agency creates a branded **Client Portal** for a local business in three steps
(`/client-portals` → **+ New Client Portal**): pick a **Snapshot** (the **Snapshot
Templates** gallery — 123 business templates with per-category chips and artwork in
`/public/snapshot-thumbs`, My Snapshots, imported files, or Blank), find the business
address (Places autocomplete with a built-in directory fallback, or manual entry), fill
the company details and submit. Template configs (shop theme, pages, WhatsApp flow,
sample catalog) are generated per vertical family from `lib/client-portals/templates.ts`. The
platform charges **1,500 Build Credits · 1 year** (or creates the portal **Due** with a
30-day grace when the balance is short), clones the snapshot, generates the **shop link**,
the **private owner link** and the **access code**, and emails/WhatsApp's them to the
client — the code always in a **separate message**.

- **Portal card** (`components/client-portals/portal-card.tsx`) — Due banner with
  **Pay 1,500 · 1 year**, shop/owner links with copy+open, **custom link name** (renames keep
  a 90-day redirect), **access code** with reveal (auto-hides after 30 s, permissioned,
  audit-logged) / change / reset, **Pause → Archive → Delete** lifecycle rules (Archive only
  after Pause; Delete is soft with 30-day recovery and typed-name confirmation), QR code,
  Resend links and delivery-status chips.
- **Public shop** — `/shop/{slug}`: menu, cart, checkout (delivery/pickup/dine-in, COD/UPI/
  payment link) and the installable **PWA** (`/shop/{slug}/manifest.webmanifest`,
  `/shop/{slug}/sw.js`, generated icon, install QR + printable poster at
  `/shop/{slug}/poster`). The shop exposes **catalog + checkout only** — never orders,
  customers, owner data or codes (locked by `lib/client-portals/__tests__/shop-isolation.test.ts`).
- **Owner workspace** — `/p/{slug}` behind the code gate (signed HTTP-only session, 5
  failures → 15-minute lock, CAPTCHA after 3, sessions revoked on code change): profile,
  menu/catalog, order board, customers, WhatsApp store (connect/sync/templates + a
  conversation simulator that captures real portal orders), business app publishing and
  settings.
- **Billing** — credit ledger with idempotency keys (`credit_ledger`), Due → Frozen
  lifecycle, reminders at 30/7/1 days, freeze on grace expiry, opt-in auto-renew, admin-only
  credit adjustments and a **Run billing jobs** button (jobs also run lazily on listing).
- **Snapshots** (§12) — versioned JSON schema with `{{variables}}`; imports are size-,
  schema- and version-validated and scanned for unsafe content (script tags, `javascript:`
  URLs, executables…); exports and "Save portal as snapshot" never contain customer data or
  secrets.
- **WhatsApp store** — Cloud API adapter with simulated credentials (`lib/client-portals/whatsapp.ts`),
  per-item catalog sync results, message templates and order capture. Swap the adapter for
  the real Graph endpoints without touching the routes; the inbound webhook stub lives at
  `POST /api/webhooks/whatsapp`.
- **Custom domains** — schema + simulated add/verify flow (`portal_domains`, plan §14);
  real DNS verification + ACME is the later phase.
- **Audit** — every lifecycle, billing, code, reveal and link event is recorded
  (`portal_audit`) and visible in the console's Audit tab.

Persistence is the same pattern as the Facebook/Google modules: a file-backed store at
`.data/client-portals-store.json` (`lib/client-portals/store.ts`) with the exact record
shape of `migrations/003_client_portals.sql`, so it can be swapped for a DB repository
without touching the route handlers. Delete the JSON file to reset all portals, credits and
logs; the store reseeds at **1,240 Build Credits** — less than the 1,500 price, so a fresh
portal is created **Due** exactly like the plan screenshot.

Environment variables (`PORTAL_ENC_KEY` for access-code/provider-secret encryption,
`SESSION_SECRET` for the signed owner-session cookie, `APP_ORIGIN` for link generation)
default to dev values; set them in production as with the other modules. External providers
(Places, WhatsApp, email delivery) run behind adapters with graceful "not configured"
states and simulated delivery in `notification_log`. Google Places autocomplete in the
create wizard runs server-side through `/api/places` with `GOOGLE_MAPS_API_KEY` (enable
**"Places API (New)"** for the key's project); without the key the wizard falls back to
its built-in sample directory.

## Tests

```bash
npm run lint      # eslint, 0 errors
npm test          # vitest: permissions, policy gate, playbook validation, readiness, voice adapters
npx tsc --noEmit  # typecheck
```

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
# funnel

## Client Portal parity (Kaltivater Groups is the reference)

Every client portal — from the "describe the business" flow or the snapshot wizard — must come out
with the same 26 modules the reference portal has (`PARITY_MANIFEST` in
`lib/client-portals/parity.ts`). A portal is only `active` (and its links only sent) when
`checkParity` passes; otherwise it is `setup_incomplete` and **Retry setup**
(`POST /api/client-portals/:id/repair`) finishes it.

Rules for any change to Client Portals:

- A new owner/studio feature needs a **manifest row, a provisioner (if eager) and a check**.
  Provisioners are idempotent and **fill only what is missing** — never overwrite owner edits.
- Keep `lib/client-portals/__tests__/parity.test.ts` and `catalogue-probe.test.ts` green (`npm test`).
- Run `npm run e2e:parity` — Before / During / After for all 11 categories at 1366×768 and 390×844, against a production build with **isolated data** (`.data/e2e`, port 3100; it never touches a running `next dev` or the real store). Baselines live in `e2e/__screenshots__/`; a diff above 2 % fails. After an intentional UI change run `npm run e2e:parity:update` and review the new images. First run builds the app (≈4 min); `E2E_SKIP_BUILD=1` reuses `.next-e2e`.
- `GET /api/client-portals/:id/parity?live=1` adds live route probes (GET-only, internal short-lived owner session, audit-logged `parity.probe`); `POST …/repair` re-runs data + live checks.
- Category decisions (classifier, snapshot, sell mode, copy, step labels) live only in
  `lib/client-portals/categories.ts`.
- After a deploy, run `POST /api/client-portals/parity/backfill` so existing portals gain new modules.
  It only fills missing records; the reference portal should report 26/26.

## Hosting notes: secrets, uploads, instances

**Secrets (required in production).** Set `TOKEN_ENC_KEY`, `PORTAL_ENC_KEY` and `SESSION_SECRET` (random, e.g. `openssl rand -base64 32`).
In production the app refuses to start encrypting/signing without them. Data written before real keys existed is re-encrypted with
`npm run secrets:rotate` (dry run) then `npm run secrets:rotate -- --apply` — stop the app first.

**Uploads.** With `INSFORGE_URL` + `INSFORGE_API_KEY` set, uploaded files live in a private InsForge Storage bucket (`UPLOADS_BUCKET`,
default `uploads`, created on first use). The browser uploads straight to storage via `/api/upload/sign` → storage → `/api/upload/confirm`;
`/api/uploads/<name>` URLs are unchanged (served from disk if present, otherwise redirected to a signed storage URL). Set
`UPLOADS_BACKEND=local` to keep files in `./uploads`. Move existing files with `npm run uploads:migrate` (dry run) / `-- --apply`.
Android build outputs (`.data/app-builds`, keys, SDK) still need local disk.

**One instance.** Stores are whole documents cached in memory. `migrations/008_app_documents_version.sql` adds a version column so a second
instance's stale write is refused (and logged) instead of overwriting data — but run exactly one instance until the stores move to row-level tables.
