# Jenkins CI and CD: Docker image on a VPS

Two Jenkins jobs, kept apart on purpose:

**CI Pipeline** (`Jenkinsfile`): continuous integration only. It never deploys and never waits for anyone.

```
every branch / PR : npm ci → type check · lint · unit tests → npm run build
main              : npm ci → type check · lint · unit tests → build image (npm run build inside Docker)
                    → push <repo>:<12-char sha> and <repo>:main
```

On `main` the plain **Build** stage shows as skipped: **Build image** runs the same production build inside
Docker, so building twice would only double the time.

**CD Pipeline** (`deploy/Jenkinsfile.cd`): run by hand when you want to release. Starting it is the approval.

```
IMAGE_TAG (empty = newest commit on main) → check the image is on Docker Hub
  → scp docker-compose.prod.yml + run remote-deploy.sh over SSH
  → pull → snapshot data/ → replace the one container → health check → rollback if unhealthy
```

Files:

| File | Role |
|---|---|
| `Jenkinsfile` | CI Pipeline: checks, build, and on `main` the image push |
| `deploy/Jenkinsfile.cd` | CD Pipeline: deploys an image the CI Pipeline pushed |
| `Dockerfile`, `.dockerignore` | Production image: `next start` on port 3000, data on `/app/.data` and `/app/uploads` |
| `deploy/docker/docker-compose.prod.yml` | Copied to the server on every deploy as `/opt/cluvex/docker-compose.yml` |
| `deploy/docker/remote-deploy.sh` | Runs on the server: deploy, health check, automatic rollback, `--rollback` |

---

## 1. Rules the deploy keeps

- **Exactly one instance.** Stores are whole documents cached in memory (README, "Hosting notes"). The
  compose file uses one fixed-name container and no replicas, and the deploy **stops the old container
  before starting the new one**. Expect a short gap in service on each deploy. Blue/green with two
  containers sharing `data/` would corrupt data, so don't add it.
- **Jenkins never holds runtime secrets.** They live in `/opt/cluvex/.env.production` on the server.
  Jenkins only holds what the *build* needs (`cluvex-prod-build-env`) plus deploy access.
- **Immutable images.** The deploy always uses `<repo>:<git sha>`. `<repo>:main` is just a moving pointer
  for people.
- **Data is snapshotted** to `/opt/cluvex/backups/data-<UTC time>.tgz` before every switch (the last 10
  are kept). Uploads aren't snapshotted (they're large, and new releases don't rewrite them).

---

## 2. One-time server setup (VPS, Ubuntu/Debian)

```bash
# Docker Engine + compose plugin: https://docs.docker.com/engine/install/
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo mkdir -p /opt/cluvex/{data,uploads,backups}
sudo chown -R deploy:deploy /opt/cluvex
# The container runs as uid 1000 (user "node"): it must be able to write data/ and uploads/.
sudo chown -R 1000:1000 /opt/cluvex/data /opt/cluvex/uploads
```

1. **Runtime env.** Copy `deploy/production.env.example` to `/opt/cluvex/.env.production`, fill in real
   values, then `chmod 600`. At minimum: `SESSION_SECRET`, `TOKEN_ENC_KEY`, `PORTAL_ENC_KEY`,
   `FILES_ENC_KEY`, `KYC_ENC_KEY`, `APP_ORIGIN`, `NEXT_PUBLIC_APP_ORIGIN`, `CRON_SECRET`, `INSFORGE_URL`,
   `INSFORGE_API_KEY`, `SMTP_*`.
2. **Deploy SSH key.** Add the public half of the Jenkins key to `/home/deploy/.ssh/authorized_keys`.
3. **Registry pull access** (private Docker Hub repo only). As `deploy`, log in once with a Docker Hub read-only access token:
   `echo <token> | docker login -u <docker-hub-user> --password-stdin`
4. **HTTPS.** Run Caddy on the host and proxy to the container:
   ```
   cluvex.in {
     reverse_proxy 127.0.0.1:3000
   }
   ```
   For reseller custom domains (`DOMAIN_PROVISIONER=caddy`), see `deploy/custom-domains.md`.
5. **Existing data.** If the app already ran on this server, copy its `.data/` into `/opt/cluvex/data/`
   and `uploads/` into `/opt/cluvex/uploads/` before the first deploy.
6. **Cron.** After the first deploy, follow `deploy/cron.md` (`POST /api/cron/tick`, `CRON_SECRET`).

---

## 3. One-time Jenkins setup

**Plugins:** Pipeline, Git, Multibranch Pipeline (or GitHub Branch Source), Docker Pipeline, Credentials
Binding, SSH Credentials, **Lockable Resources**, JUnit, Timestamper, AnsiColor, Workspace Cleanup.

**Agents:** any node (the pipeline uses `agent any`), Linux, Docker Engine with BuildKit (Docker 23+), at least 4 vCPU / 8 GB RAM /
30 GB disk. The image build runs on the agent's own Docker; the CI stages run inside `node:22-bookworm`.

**Jobs** (both on `https://github.com/CluvexAI/funnel.git`, **with no submodule checkout**:
`google-maps-scraper-kit` has no `.gitmodules` entry):

| Job | Type | Script path | Branch |
|---|---|---|---|
| CI Pipeline | Pipeline (or Multibranch Pipeline) | `Jenkinsfile` | `*/main` (and other branches if you like) |
| CD Pipeline | Pipeline | `deploy/Jenkinsfile.cd` | `*/main` |

For the CD Pipeline: **New Item → Pipeline**, name `CD Pipeline`, **Pipeline script from SCM**, Git, the same
repository URL and credentials as the CI Pipeline, branch `*/main`, script path `deploy/Jenkinsfile.cd`. Leave
build triggers off: it runs only when you start it. Only the `docker`, `cluvex-prod-ssh` and
`cluvex-prod-known-hosts` credentials are used by it.

**Credentials** (Manage Jenkins → Credentials):

| ID | Kind | Contents |
|---|---|---|
| `cluvex-ci-env` | Secret file | CI build env for branches/PRs: CI-only random values (see the Jenkins CI plan, Section 4) |
| `cluvex-prod-build-env` | Secret file | Env needed **while building** the production image (may be empty, see 5.1). Mounted as a BuildKit secret, never stored in the image |
| `docker` | Username + password | Docker Hub username and an access token with **Read & Write** rights (Docker Hub → Account settings → Personal access tokens) |
| `cluvex-prod-ssh` | SSH username with private key | Username `deploy` + the private key from step 2.2 |
| `cluvex-prod-known-hosts` | Secret file | Output of `ssh-keyscan -t ed25519 <server>` (check the fingerprint against the server). Host key checking stays on |

**Global env vars** (Manage Jenkins → System → Environment variables):

| Name | Example | Required |
|---|---|---|
| `CLUVEX_PROD_HOST` | `203.0.113.10` or `app.cluvex.in` | yes |
| `CLUVEX_IMAGE_REPO` | `<docker-hub-user>/cluvex-funnel` (default, from the `docker` credential) | no |
| `CLUVEX_PUBLIC_ORIGIN` | `https://cluvex.in` (default), baked into the browser bundle | no |
| `CLUVEX_PROD_DIR` | `/opt/cluvex` (default) | no |

---

## 4. Daily use

- **Release:** merge to `main` and wait for the CI Pipeline to pass **Push image** (its build description
  shows the tag, e.g. `IMAGE_TAG=438668025123`). Then open **CD Pipeline → Build with Parameters**: leave
  `IMAGE_TAG` empty for the newest `main` commit, or type a tag. The job stops with a clear message if that
  image isn't on Docker Hub yet. Only one deploy runs at a time (lock).
- **Rollback (automatic):** if `/login` isn't healthy within 5 minutes, `remote-deploy.sh` starts the
  previous image again and the build fails.
- **Rollback (manual):** back to the image before the current one:
  ```bash
  ssh deploy@<server> "bash -s -- --rollback" < deploy/docker/remote-deploy.sh
  ```
  Or deploy any earlier image by its sha:
  `ssh deploy@<server> "bash -s -- <docker-hub-user>/cluvex-funnel:<sha>" < deploy/docker/remote-deploy.sh`
- **Restore data** (only if a release damaged stores): `docker compose down`, extract the matching
  `backups/data-*.tgz` over `data/`, then start the previous image.
- **History:** `/opt/cluvex/releases.log`, plus `release.current` / `release.previous`.
- **Ops scripts** inside the container (stop writes first where the README says so):
  `docker exec -it cluvex-app npm run bio:hosts`

---

## 5. Not verified yet / to check on the first run

1. **Build without any env file: verified.** A clean checkout of the committed branch ran `npm ci` and
   `npm run build` with no env file (309/309 pages), so `cluvex-prod-build-env` can be an empty file. If a
   later change makes `docker build` fail with `Missing secret: …`, put those names (random build-only
   values are fine) into that credential.
2. **Commit everything the build needs.** Jenkins builds only what's committed. The working copy this
   pipeline was written from has a lot of uncommitted work (for example `lib/outreach/decodo.ts` and
   `patches/open-higgsfield-seedance.patch` are untracked but used by code or tests). A green local build
   doesn't prove the committed tree builds.
3. **Features that need tools the image doesn't have:** Android app builds (Java / Android SDK), Whisper
   transcription (Python), `yt-dlp`, and the Google Maps scraper engine (submodule, Python) aren't in the
   image. Those features fail cleanly or stay off until the tools are added (extra `apt-get`/`pip` lines
   in the runner stage, or separate containers).
4. **Image size.** The runtime keeps the full `node_modules` (including dev tools such as tsx and
   TypeScript) so `next.config.ts`, ffmpeg-static and the ops scripts work. Expect roughly 1.5–2 GB.
   Slimming it (`output: "standalone"`) is a separate change and needs a check that ffmpeg-static and the
   files read from computed paths are still included.
5. **Playwright image tag** `mcr.microsoft.com/playwright:v1.64.1-noble`: confirm it exists before
   enabling `RUN_E2E`.

---

## 6. What the app needs after a deploy (settings added since the first version)

**In `/opt/cluvex/.env.production`** (the full list, with comments, is `deploy/production.env.example`):

| Needed for | Variables |
|---|---|
| Billing jobs (portals block themselves on non-payment, reminders) | `CRON_SECRET`, and the schedule in `deploy/cron.md` |
| Reseller membership, "Renew your reseller account", client-portal subscriptions, Build Credits | `PLATFORM_RAZORPAY_KEY_ID`, `PLATFORM_RAZORPAY_KEY_SECRET`, `PLATFORM_RAZORPAY_WEBHOOK_SECRET` (Razorpay webhook `https://<domain>/api/billing/webhook/razorpay`, event `order.paid`). Stripe / PayPal are optional. Keys can instead be saved by an admin in Control → Payments |
| Email replies in the Inbox, verification codes, white-label welcome emails | `SMTP_*`, `MAIL_FROM`, `MAIL_FROM_NAME` |
| LinkedIn Outreach prospect search | one of `DECODO_API_KEY`, `BRIGHTDATA_API_KEY` (+ `BRIGHTDATA_SERP_ZONE`, `BRIGHTDATA_SERP_COUNTRY`), `GOOGLE_CSE_KEY` + `GOOGLE_CSE_CX`, `DATAFORSEO_LOGIN` + `DATAFORSEO_PASSWORD` |
| AI backup route for every agent | `OMNIROUTE_BASE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_DEFAULT_MODEL` |
| AI Meeting (the AI joins Zoom, Meet and Teams; live replies, slides, demos, animated-face camera) | `RECALL_API_KEY`, `RECALL_REGION`, `MEETING_WEBHOOK_BASE_URL` and `APP_BASE_URL` (both the public https address, e.g. https://cluvex.in), optional `AI_MEETING_SECRET`, `DEMO_MAX_SESSIONS` |
| Kie AI images and video (Client Portal pictures, AI Video studio models) | `KIE_API_KEY` (optional `KIE_IMAGE_MODEL`, `KIE_VIDEO_MODEL`) |
| Voices and pictures from other AI providers | `ELEVENLABS_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` (or save them in Control → AI Agents → Connectors) |

**In the app, once, as the admin** (these are data, not environment):
1. Control → Payments: the reseller membership price and the UPI / bank details.
2. Control → Reseller offers: on the offer whose price "Renew Now" should charge, press **Use for renewals** (and give it a far-off end date). With none marked, the membership price is used.
3. Control → White Label and Control → Client Portals: where unpaid clients and portals are unblocked, given more days, blocked or marked paid.

**Tools that start local processes are off in the container.** `docker-compose.prod.yml` sets `DOGRAH_AUTOSTART=0` and `AI_VIDEO_AUTOSTART=0`: the image has no Docker engine, Python or studio folder. Run the AI Voice Assistant (Dograh) and the AI Video studio elsewhere and set `DOGRAH_API_URL`, `DOGRAH_UI_URL` and `OPEN_HIGGSFIELD_URL`; until then their pages say they are not available.

**Live demos need Chromium.** The Dockerfile installs it (about 400 MB more image) and the compose file gives the container `shm_size: 1gb`. To leave it out, set the Jenkins env var `CLUVEX_INSTALL_CHROMIUM=0`; live demos then say a browser is missing. Each demo is a full browser, so keep `DEMO_MAX_SESSIONS` low on a small server.

**Public pages.** `/privacy`, `/terms`, `/disclaimer` and `/refund` need no setup. The contact address on `/privacy` defaults to info@cluvex.in; to change it put `NEXT_PUBLIC_PRIVACY_EMAIL` in the `cluvex-prod-build-env` file, because it is read at build time.

**Platform Demo video.** Admins upload it in Control → Platform Demo. It is stored in `data/` and `uploads/`, which are already volumes, so nothing else is needed.

**How long the pipeline takes** (so a timeout is not mistaken for a hang): the type check about 3 minutes, the production build about 8 on a slow disk. A type error fails the image build, so run `npx tsc --noEmit -p .` to the end (no `timeout` shorter than 4 minutes) before pushing to `main`.
