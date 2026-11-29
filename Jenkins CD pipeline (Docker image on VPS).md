# Jenkins CD pipeline: Docker image on a VPS

**Repo:** `CluvexAI/funnel` · **Branch:** `chore/deps-eslint9-lockfile` · **Target:** one Docker container on a Linux VPS,
behind Caddy · **Trigger:** `main` + manual approval

```
every branch / PR : npm ci → type check · lint · unit tests → npm run build
main              : npm ci → type check · lint · unit tests → docker build → push <repo>:<sha> + <repo>:main
                    → "Deploy <image> to production?" (approval; no executor held while waiting)
                    → scp compose file + run remote-deploy.sh over SSH
                    → pull → snapshot data/ → replace the single container → health check (/login)
                    → automatic rollback to the previous image if unhealthy
```

This document contains the **complete contents of every pipeline file**, copied from the repo, plus the
one-time setup. Files in the repo:

| File | Role |
|---|---|
| `Jenkinsfile` | Pipeline: CI on every branch, CD on `main` |
| `Dockerfile`, `.dockerignore` | Production image: `next start` on port 3000, data on `/app/.data` and `/app/uploads` |
| `deploy/docker/docker-compose.prod.yml` | Copied to the server on every deploy as `/opt/cluvex/docker-compose.yml` |
| `deploy/docker/remote-deploy.sh` | Runs on the server: deploy, health check, automatic rollback, `--rollback` |
| `deploy/jenkins-cd.md` | The setup guide (Sections 2–6 below) |

---

## 1. Design rules

- **Exactly one instance.** The app keeps its stores as whole documents in memory (README, "Hosting notes").
  The compose file has one fixed-name container and no replicas, and each deploy **stops the old container
  before starting the new one**. That means a short gap in service per deploy. Don't use blue/green: two
  containers writing the same `data/` would corrupt it.
- **Jenkins never holds runtime secrets.** They live only in `/opt/cluvex/.env.production` on the server.
  Jenkins holds the build-time env and deploy access.
- **Immutable images.** Deploys always use `<repo>:<git sha>`. `<repo>:main` is only a convenience pointer.
- **`NEXT_PUBLIC_*` is fixed at build time.** The image is built with the real public origin
  (`CLUVEX_PUBLIC_ORIGIN`, default `https://cluvex.in`). The CI build for branches is never shipped.
- **Data is snapshotted** to `backups/data-<UTC>.tgz` before every switch (the last 10 are kept).
- **Concurrency:** milestones cancel older `main` builds that are still waiting for approval. A lock
  (`cluvex-production`) ensures only one deploy runs at a time, and a running deploy is never interrupted.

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
3. **Registry pull access.** As `deploy`, log in once with a read-only token:
   `echo <token> | docker login ghcr.io -u <user> --password-stdin`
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
Binding, SSH Credentials, **Lockable Resources**, **Pipeline: Milestone Step**, JUnit, Timestamper,
AnsiColor, Workspace Cleanup, HTML Publisher.

**Agents:** label `docker`, Linux, Docker Engine with BuildKit (Docker 23+), at least 4 vCPU / 8 GB RAM /
30 GB disk. The image build runs on the agent's own Docker; the CI stages run inside `node:22-bookworm`.

**Job:** Multibranch Pipeline on `https://github.com/CluvexAI/funnel.git`, script path `Jenkinsfile`,
**with no submodule checkout** (`google-maps-scraper-kit` has no `.gitmodules` entry).

**Credentials** (Manage Jenkins → Credentials):

| ID | Kind | Contents |
|---|---|---|
| `cluvex-ci-env` | Secret file | CI build env for branches/PRs: CI-only random values (see the Jenkins CI plan, Section 4) |
| `cluvex-prod-build-env` | Secret file | Env needed **while building** the production image (may be empty, see 5.1). Mounted as a BuildKit secret, never stored in the image |
| `cluvex-registry` | Username + password | Registry user and a token with **push** rights (GHCR: a PAT with `write:packages`) |
| `cluvex-prod-ssh` | SSH username with private key | Username `deploy` + the private key from step 2.2 |
| `cluvex-prod-known-hosts` | Secret file | Output of `ssh-keyscan -t ed25519 <server>` (check the fingerprint against the server). Host key checking stays on |

**Global env vars** (Manage Jenkins → System → Environment variables):

| Name | Example | Required |
|---|---|---|
| `CLUVEX_PROD_HOST` | `203.0.113.10` or `app.cluvex.in` | yes |
| `CLUVEX_IMAGE_REPO` | `ghcr.io/cluvexai/funnel` (default) | no |
| `CLUVEX_PUBLIC_ORIGIN` | `https://cluvex.in` (default), baked into the browser bundle | no |
| `CLUVEX_PROD_DIR` | `/opt/cluvex` (default) | no |
| `CLUVEX_DEPLOYERS` | `cluvex-deployers` (default): the Jenkins user(s)/group(s) allowed to approve | no |

---

## 4. Daily use

- **Deploy:** merge to `main`. When CI and the image push pass, the build waits at **Approve deploy**.
  Click **Deploy**. If a newer `main` build reaches the approval step, older ones still waiting are
  cancelled (milestones). A build already deploying is never interrupted (lock).
- **Rollback (automatic):** if `/login` isn't healthy within 5 minutes, `remote-deploy.sh` starts the
  previous image again and the build fails.
- **Rollback (manual):** back to the image before the current one:
  ```bash
  ssh deploy@<server> "bash -s -- --rollback" < deploy/docker/remote-deploy.sh
  ```
  Or deploy any earlier image by its sha:
  `ssh deploy@<server> "bash -s -- ghcr.io/cluvexai/funnel:<sha>" < deploy/docker/remote-deploy.sh`
- **Restore data** (only if a release damaged stores): `docker compose down`, extract the matching
  `backups/data-*.tgz` over `data/`, then start the previous image.
- **History:** `/opt/cluvex/releases.log`, plus `release.current` / `release.previous`.
- **Ops scripts** inside the container (stop writes first where the README says so):
  `docker exec -it cluvex-app npm run bio:hosts`

---

## 5. Pipeline files (exact repo contents)

### 5.1 `Jenkinsfile`

```groovy
// Jenkinsfile: CI + CD for Cluvex Funnel (Next.js 16 / React 19).
//
//   every branch / PR : npm ci → type check · lint · unit tests → production build
//   main              : … → Docker image → push → manual approval → deploy to the VPS (docker compose) → health check
//
// Setup (credentials, Jenkins env vars, server): deploy/jenkins-cd.md

pipeline {
  agent none

  options {
    timestamps()
    ansiColor('xterm')
    buildDiscarder(logRotator(numToKeepStr: '30', artifactNumToKeepStr: '10'))
    skipDefaultCheckout(true)
  }

  parameters {
    booleanParam(name: 'RUN_E2E', defaultValue: false, description: 'Run the Playwright parity suite (needs Linux baselines; see the Jenkins CI plan, step 6)')
  }

  stages {
    stage('CI and image') {
      agent { label 'docker' }
      options { timeout(time: 75, unit: 'MINUTES') }
      environment {
        CI = 'true'
        NEXT_TELEMETRY_DISABLED = '1'
        // npm cache inside the workspace: writable by the container user and kept between builds on this agent.
        npm_config_cache = "${WORKSPACE}/.npm-cache"
        NODE_OPTIONS = '--max-old-space-size=6144'
      }
      stages {
        stage('Checkout') {
          steps {
            checkout scm   // no submodules: google-maps-scraper-kit has no .gitmodules entry
            sh 'rm -rf .data .next .next-e2e reports && mkdir -p reports'
            script {
              env.GIT_SHA = sh(returnStdout: true, script: 'git rev-parse --short=12 HEAD').trim()
              env.IMAGE_REPO = env.CLUVEX_IMAGE_REPO ?: 'ghcr.io/cluvexai/funnel'
              env.IMAGE_REF = "${env.IMAGE_REPO}:${env.GIT_SHA}"
            }
          }
        }

        stage('Install') {
          agent { docker { image 'node:22-bookworm'; reuseNode true } }
          steps {
            sh 'node -v && npm -v'
            sh 'npm ci --no-audit --no-fund'
          }
        }

        stage('Checks') {
          parallel {
            stage('Type check') {
              agent { docker { image 'node:22-bookworm'; reuseNode true } }
              steps { sh 'npx tsc --noEmit -p .' }
            }
            stage('Lint') {
              agent { docker { image 'node:22-bookworm'; reuseNode true } }
              steps {
                // Non-blocking until the existing lint errors are fixed.
                catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') { sh 'npm run lint' }
              }
            }
            stage('Unit tests') {
              agent { docker { image 'node:22-bookworm'; reuseNode true } }
              steps {
                sh 'npx vitest run --reporter=default --reporter=junit --outputFile.junit=reports/vitest-junit.xml'
              }
              post { always { junit allowEmptyResults: false, testResults: 'reports/vitest-junit.xml' } }
            }
          }
        }

        // Branches and PRs: plain production build with CI-only values. On main the image build below is the build.
        stage('Build') {
          when { beforeAgent true; not { branch 'main' } }
          agent { docker { image 'node:22-bookworm'; reuseNode true } }
          steps {
            withCredentials([file(credentialsId: 'cluvex-ci-env', variable: 'CI_ENV_FILE')]) {
              sh 'cp "$CI_ENV_FILE" .env.production.local'
              sh 'npm run build'
            }
          }
          post { always { sh 'rm -f .env.production.local' } }
        }

        stage('E2E parity') {
          when { beforeAgent true; expression { params.RUN_E2E } }
          agent { docker { image 'mcr.microsoft.com/playwright:v1.64.1-noble'; reuseNode true } }
          steps { sh 'npm run e2e:parity' }
          post {
            always {
              publishHTML(target: [reportDir: 'playwright-report', reportFiles: 'index.html', reportName: 'Playwright parity', keepAll: true, allowMissing: true, alwaysLinkToLastBuild: true])
              archiveArtifacts artifacts: 'test-results/**', allowEmptyArchive: true
            }
          }
        }

        stage('Docker image') {
          when { branch 'main' }
          steps {
            withCredentials([file(credentialsId: 'cluvex-prod-build-env', variable: 'BUILD_ENV_FILE')]) {
              sh '''
                set -eu
                DOCKER_BUILDKIT=1 docker build \
                  --pull \
                  --build-arg NEXT_PUBLIC_APP_ORIGIN="${CLUVEX_PUBLIC_ORIGIN:-https://cluvex.in}" \
                  --secret id=buildenv,src="$BUILD_ENV_FILE" \
                  --label org.opencontainers.image.revision="$(git rev-parse HEAD)" \
                  --label org.opencontainers.image.source="https://github.com/CluvexAI/funnel" \
                  -t "$IMAGE_REF" \
                  -t "$IMAGE_REPO:main" \
                  .
              '''
            }
          }
        }

        stage('Push image') {
          when { branch 'main' }
          steps {
            withCredentials([usernamePassword(credentialsId: 'cluvex-registry', usernameVariable: 'REG_USER', passwordVariable: 'REG_PASS')]) {
              sh '''
                set -eu
                REGISTRY="${IMAGE_REPO%%/*}"
                echo "$REG_PASS" | docker login "$REGISTRY" -u "$REG_USER" --password-stdin
                docker push "$IMAGE_REF"
                docker push "$IMAGE_REPO:main"
              '''
            }
            // The deploy runs in a later stage (maybe on another agent): carry the same commit's deploy files over.
            stash name: 'deploy-files', includes: 'deploy/docker/**'
            script { currentBuild.description = "image ${env.IMAGE_REF}" }
          }
          post {
            always { sh 'docker logout "${IMAGE_REPO%%/*}" || true' }
          }
        }
      }
      post {
        always {
          sh 'rm -f .env.production.local || true'
          cleanWs(deleteDirs: true, notFailBuild: true, patterns: [[pattern: '.data/**', type: 'INCLUDE'], [pattern: '.env*.local', type: 'INCLUDE']])
        }
      }
    }

    // No agent while waiting: an open approval doesn't hold an executor.
    stage('Approve deploy') {
      when { branch 'main' }
      steps {
        // A newer main build that reaches this point cancels older ones still waiting for approval.
        milestone(ordinal: 10, label: 'awaiting approval')
        script {
          timeout(time: 1, unit: 'DAYS') {
            input message: "Deploy ${env.IMAGE_REF} to production?", ok: 'Deploy', submitter: (env.CLUVEX_DEPLOYERS ?: 'cluvex-deployers')
          }
        }
        // Once approved, older builds can no longer deploy over this one.
        milestone(ordinal: 20, label: 'approved')
      }
    }

    stage('Deploy') {
      when { beforeAgent true; branch 'main' }
      agent { label 'docker' }
      options { timeout(time: 20, unit: 'MINUTES') }
      steps {
        unstash 'deploy-files'
        // One deploy at a time (needs the Lockable Resources plugin). The app must run as exactly one instance.
        lock(resource: 'cluvex-production') {
          withCredentials([
            sshUserPrivateKey(credentialsId: 'cluvex-prod-ssh', keyFileVariable: 'SSH_KEY', usernameVariable: 'SSH_USER'),
            file(credentialsId: 'cluvex-prod-known-hosts', variable: 'KNOWN_HOSTS')
          ]) {
            sh '''
              set -eu
              : "${CLUVEX_PROD_HOST:?set the CLUVEX_PROD_HOST Jenkins env var (see deploy/jenkins-cd.md)}"
              APP_DIR="${CLUVEX_PROD_DIR:-/opt/cluvex}"
              SSH="ssh -i $SSH_KEY -o IdentitiesOnly=yes -o UserKnownHostsFile=$KNOWN_HOSTS -o StrictHostKeyChecking=yes"
              # Ship this commit's compose file, then run the deploy script on the server.
              scp -i "$SSH_KEY" -o IdentitiesOnly=yes -o UserKnownHostsFile="$KNOWN_HOSTS" -o StrictHostKeyChecking=yes \
                deploy/docker/docker-compose.prod.yml "$SSH_USER@$CLUVEX_PROD_HOST:$APP_DIR/docker-compose.yml"
              $SSH "$SSH_USER@$CLUVEX_PROD_HOST" "CLUVEX_APP_DIR='$APP_DIR' bash -s -- '$IMAGE_REF'" < deploy/docker/remote-deploy.sh
            '''
          }
        }
      }
      post {
        success { echo "Deployed ${env.IMAGE_REF} to ${env.CLUVEX_PROD_HOST}" }
        failure { echo "Deploy failed. remote-deploy.sh rolls back to the previous image when the health check fails; check the log above." }
      }
    }
  }
}
```

### 5.2 `Dockerfile`

```dockerfile
# syntax=docker/dockerfile:1.7
# Cluvex Funnel production image (Next.js 16, `next start`). Built by the Jenkinsfile on `main`.
# See deploy/jenkins-cd.md. Runtime data lives on volumes: /app/.data and /app/uploads.
#
# Build locally:
#   DOCKER_BUILDKIT=1 docker build \
#     --build-arg NEXT_PUBLIC_APP_ORIGIN=https://cluvex.in \
#     --secret id=buildenv,src=./build.env \
#     -t cluvex-funnel:local .

# ── 1. Dependencies (cached while package*.json don't change) ───────────────
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Lifecycle scripts stay on: ffmpeg-static downloads its ffmpeg binary in postinstall.
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# ── 2. Production build ─────────────────────────────────────────────────────
FROM deps AS build
COPY . .
# NEXT_PUBLIC_* is inlined into the browser bundle at build time, so the real public origin goes in here.
ARG NEXT_PUBLIC_APP_ORIGIN
RUN test -n "$NEXT_PUBLIC_APP_ORIGIN" || (echo "NEXT_PUBLIC_APP_ORIGIN build arg is required" >&2; exit 1)
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_ORIGIN=$NEXT_PUBLIC_APP_ORIGIN \
    NODE_OPTIONS=--max-old-space-size=6144
# Build-time env (optional): mounted only for this step as .env.production.local, never stored in a layer.
RUN --mount=type=secret,id=buildenv,target=/app/.env.production.local,required=false \
    npm run build \
 && rm -rf .next/cache

# ── 3. Runtime ──────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
# tini: proper signal handling (clean shutdown flushes the in-memory stores); curl: health check.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
# The whole built app, including all node_modules: next.config.ts, the ffmpeg-static binary and the
# tsx ops scripts (npm run secrets:rotate / bio:hosts) all need them at runtime.
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/.data /app/uploads && chown node:node /app/.data /app/uploads
USER node
EXPOSE 3000
VOLUME ["/app/.data", "/app/uploads"]
# /login answers 200 without a session. Long start period: instrumentation.ts loads InsForge docs on boot.
HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 \
  CMD curl -fsS -o /dev/null http://127.0.0.1:3000/login || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
```

### 5.3 `.dockerignore`

```gitignore
# Keep the build context small and free of secrets and local data.

# Secrets and local config: never in an image
.env*
!.env.example
client_secret*.json
.insforge/
.claude/
*.pem
*.key

# Dependencies and build output (rebuilt inside the image)
node_modules/
.next/
.next-e2e*/
.npm-cache/
*.tsbuildinfo

# Runtime data (mounted as volumes in production)
.data/
uploads/

# Separate projects / submodules not used by the web app build
open-higgsfield/
google-maps-scraper-kit/

# Test and tooling output
reports/
playwright-report/
test-results/
coverage/
scratch/
Claude outputs/
dev.log
*.log

# VCS and editor
.git/
.gitignore
.vscode/
.idea/

# Root-level planning docs and screenshots (not used by the app)
/*.md
!README.md
/*.jpg
/*.png
/code.html
```

### 5.4 `deploy/docker/docker-compose.prod.yml`

```yaml
# Production compose file for the VPS. The Jenkins Deploy stage copies it to $CLUVEX_PROD_DIR/docker-compose.yml
# (default /opt/cluvex) and remote-deploy.sh starts it with CLUVEX_IMAGE set to the exact image to run.
#
# Exactly ONE instance: stores are whole documents cached in memory (README "Hosting notes"). There's no
# replicas/scale setting, and the fixed container_name stops a second copy from starting next to it.
services:
  app:
    image: ${CLUVEX_IMAGE:?CLUVEX_IMAGE must be set (remote-deploy.sh sets it)}
    container_name: cluvex-app
    restart: unless-stopped
    # Runtime secrets live only on the server (see deploy/production.env.example). Jenkins never sees them.
    env_file:
      - .env.production
    environment:
      NODE_ENV: production
      PORT: "3000"
    # Only reachable from the host: Caddy (or nginx) on the host terminates HTTPS and proxies to it.
    ports:
      - "127.0.0.1:3000:3000"
    volumes:
      - ./data:/app/.data
      - ./uploads:/app/uploads
    # Give the app time to flush in-memory stores on shutdown.
    stop_grace_period: 30s
    logging:
      driver: json-file
      options:
        max-size: "20m"
        max-file: "5"
```

### 5.5 `deploy/docker/remote-deploy.sh`

```bash
#!/usr/bin/env bash
# Runs ON THE VPS (piped over SSH by the Jenkins Deploy stage, or run by hand):
#
#   ssh deploy@host "bash -s -- ghcr.io/cluvexai/funnel:<sha>" < deploy/docker/remote-deploy.sh   # deploy an image
#   ssh deploy@host "bash -s -- --rollback"                         < deploy/docker/remote-deploy.sh   # back to the previous image
#
# Steps: pull the image → snapshot ./data → replace the single container → wait for the health check →
# record the release. If the new container doesn't become healthy, the previous image is started again.
set -euo pipefail

APP_DIR="${CLUVEX_APP_DIR:-/opt/cluvex}"
HEALTH_URL="${CLUVEX_HEALTH_URL:-http://127.0.0.1:3000/login}"
HEALTH_TRIES="${CLUVEX_HEALTH_TRIES:-60}"   # × 5 s = 5 minutes (the app loads InsForge docs on boot)
KEEP_BACKUPS="${CLUVEX_KEEP_BACKUPS:-10}"

log() { printf '[remote-deploy %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

cd "$APP_DIR" || die "app dir $APP_DIR not found"
[ -f docker-compose.yml ] || die "$APP_DIR/docker-compose.yml missing"
[ -f .env.production ] || die "$APP_DIR/.env.production missing (copy deploy/production.env.example and fill it in)"
mkdir -p data uploads backups

PREV="$(cat release.current 2>/dev/null || true)"

if [ "${1:-}" = "--rollback" ]; then
  IMAGE="$(cat release.previous 2>/dev/null || true)"
  [ -n "$IMAGE" ] || die "no previous release recorded in $APP_DIR/release.previous"
  log "rolling back to $IMAGE"
else
  IMAGE="${1:?usage: remote-deploy.sh <image:tag> | --rollback}"
fi

compose() { CLUVEX_IMAGE="$1" docker compose -f docker-compose.yml "${@:2}"; }

healthy() {
  local i
  for ((i = 1; i <= HEALTH_TRIES; i++)); do
    if curl -fsS -o /dev/null --max-time 10 "$HEALTH_URL"; then return 0; fi
    sleep 5
  done
  return 1
}

start() {
  # --force-recreate on the one fixed-name container: the old one stops before the new one starts,
  # so two instances never share ./data (a short gap in service is the price of that).
  compose "$1" up -d --no-deps --force-recreate --remove-orphans app
}

log "pulling $IMAGE"
docker pull "$IMAGE"

# Snapshot the data volume before switching, so a bad release that rewrites stores can be undone by hand.
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
log "snapshotting data/ → backups/data-$STAMP.tgz"
tar -czf "backups/data-$STAMP.tgz" data
ls -1t backups/data-*.tgz 2>/dev/null | tail -n +"$((KEEP_BACKUPS + 1))" | xargs -r rm -f

log "starting $IMAGE"
start "$IMAGE"

if healthy; then
  if [ "$IMAGE" != "$PREV" ]; then
    [ -n "$PREV" ] && printf '%s\n' "$PREV" > release.previous
    printf '%s\n' "$IMAGE" > release.current
  fi
  printf '%s %s\n' "$STAMP" "$IMAGE" >> releases.log
  docker image prune -f >/dev/null || true   # dangling layers only; tagged previous images stay for rollback
  log "OK: $IMAGE is healthy at $HEALTH_URL"
  exit 0
fi

log "health check failed for $IMAGE; last log lines:"
docker logs --tail 80 cluvex-app 2>&1 || true

if [ -n "$PREV" ] && [ "$PREV" != "$IMAGE" ]; then
  log "rolling back to $PREV"
  start "$PREV"
  if healthy; then
    log "rolled back: $PREV is healthy again. Data snapshot from before the attempt: backups/data-$STAMP.tgz"
  else
    log "ROLLBACK ALSO UNHEALTHY. Check 'docker logs cluvex-app' on the server now."
  fi
else
  log "no previous release to roll back to"
fi
exit 1
```

---

## 6. Validation status

| Check | Result |
|---|---|
| `remote-deploy.sh` syntax (`bash -n`) | ✅ passes |
| `remote-deploy.sh` behaviour, run against stand-in `docker`/`curl` | ✅ deploy v1 → deploy v2 (previous = v1) → bad v3 fails its health check, **rolls back to v2** and exits 1 → `--rollback` returns to v1. A data snapshot is taken on every run |
| `docker compose config` on the compose file | ✅ valid: image comes from `CLUVEX_IMAGE`, port bound to `127.0.0.1:3000` only, both volumes mounted, and it **refuses to start without `CLUVEX_IMAGE`** |
| Committed branch, clean checkout, `tsc --noEmit` | ✅ 0 errors (no uncommitted work mixed in) |
| Committed branch, clean checkout, `npm ci` | ✅ 503 packages in 3 min, straight from `package-lock.json` (ffmpeg-static postinstall included) |
| Committed branch, clean checkout, `npm run build` with **no env file at all** | ✅ compiled in 70 s, TypeScript in 2.1 min, **309/309 pages**. So the build needs no secrets, and `cluvex-prod-build-env` can be an empty file. (The working copy builds 311 pages; the 2 extra are the untracked `omniroute` routes, which Jenkins won't see until they're committed.) |
| `Jenkinsfile` | ⚠️ checked by hand only. No Jenkins controller was available to run its declarative linter. Run it before the first build: `curl -X POST -F "jenkinsfile=<Jenkinsfile" $JENKINS_URL/pipeline-model-converter/validate` |
| `docker build` of the `Dockerfile` | ⚠️ not run: the local Docker engine wasn't running. The first `main` build is the first real image build |

---

## 7. Risks and what to check on the first run

| Risk | Sign | Fix |
|---|---|---|
| Build needs secrets while prerendering (unlikely: the clean build passed with no env) | `Missing secret: set SESSION_SECRET …` in `docker build` | Put those names (random build-only values) into the `cluvex-prod-build-env` credential |
| Uncommitted work missing | Build or tests fail in Jenkins but pass locally | Jenkins builds only committed files. Commit what the app needs (the working copy has untracked files such as `lib/outreach/decodo.ts` and `patches/open-higgsfield-seedance.patch`, the latter read by a test) |
| Volume permissions | `EACCES` writing `/app/.data` in container logs | `sudo chown -R 1000:1000 /opt/cluvex/data /opt/cluvex/uploads` |
| Registry pull denied on the server | `remote-deploy.sh` fails at `docker pull` | `docker login` once on the server as `deploy` with a read-only token |
| Host key mismatch | `Host key verification failed` | Refresh the `cluvex-prod-known-hosts` credential after checking the new fingerprint |
| `ffmpeg-static` download blocked | `npm ci` / `docker build` fails in the ffmpeg-static postinstall | Allow outbound HTTPS to GitHub releases, or mirror the binary (`FFMPEG_BINARIES_URL`) |
| Submodule checkout turned on | `no submodule mapping found … google-maps-scraper-kit` | Turn submodule checkout off in the job |
| Features needing tools that aren't in the image | Android builds, Whisper, `yt-dlp`, Maps scraper engine fail or stay off | Add them to the runner stage (`apt-get`/`pip`) or run them as separate containers |
| Image size (~1.5–2 GB, full `node_modules`) | Slow pushes and pulls | A later change: `output: "standalone"`, after checking that ffmpeg-static and computed-path files are still included |
| Playwright image tag missing | `docker pull` error in E2E | Use the tag that matches `@playwright/test` exactly before enabling `RUN_E2E` |

---

## 8. Done when

- [ ] Branch `chore/deps-eslint9-lockfile` (with the pipeline files) merged into `main`
- [ ] Server set up (Section 2) and `.env.production` filled in
- [ ] Jenkins plugins, agents, credentials and global env vars set up (Section 3)
- [ ] `Jenkinsfile` passes the declarative linter
- [ ] First `main` build: image pushed, approval shown, deploy healthy
- [ ] Automatic rollback tested once on purpose (for example, deploy an image whose `/login` fails)
- [ ] Cron schedule pointed at production (`deploy/cron.md`)
