# Jenkins CI pipeline (Jenkinsfile) implementation plan

**Goal:** add a `Jenkinsfile` to the repo root so Jenkins checks every branch and pull request with
`npm ci`, a type check, lint, unit tests and a production build. The Playwright parity suite runs on demand.
Deploying is out of scope; Stage 9 leaves a gated slot for it.

**Repo:** `CluvexAI/funnel`. This plan builds on branch `chore/deps-eslint9-lockfile`
(commits `f153f31` and `7e00541`), which syncs `package-lock.json` and makes `npm run build` pass.

---

## 1. Facts the pipeline has to respect

| # | Fact (checked in the repo) | What it means for Jenkins |
|---|---|---|
| F1 | Next.js **16.4.6**, React **19.3.0**, TypeScript 5.9, ESLint 9, Vitest 5, Playwright 1.64.1 | Use **Node 22 LTS** (Node 20.9+ also works). Don't use the Node 24 the dev machine has: CI should run an LTS. |
| F2 | `package-lock.json` is lockfile v3 and lists Linux gnu and musl native binaries (Next SWC, lightningcss, Tailwind oxide, sharp, rolldown, esbuild) | `npm ci` works on a Linux agent. Needs **npm 9+** (Node 22 ships npm 10). |
| F3 | `ffmpeg-static` downloads its ffmpeg binary in a postinstall script | `npm ci` needs internet access to GitHub releases. Don't use `--ignore-scripts`. Several Short Reels tests use `node_modules/ffmpeg-static/ffmpeg`. |
| F4 | `google-maps-scraper-kit` is a **submodule pointer (gitlink) with no `.gitmodules` file** | Leave **submodule checkout off**, or the checkout fails ("no submodule mapping found"). The build doesn't need it; only `scripts/engine.mjs` and the Lead Finder engine do, at runtime. |
| F5 | `open-higgsfield/` is not tracked, and tsconfig, ESLint and Vitest all exclude it | Nothing to do. |
| F6 | `next build` runs with `NODE_ENV=production`. `lib/security/secrets.ts` **throws** when `SESSION_SECRET` / `TOKEN_ENC_KEY` / `PORTAL_ENC_KEY` / `FILES_ENC_KEY` / `KYC_ENC_KEY` are missing, but only when that code runs | A local build passed **with `.env.local` loaded**. A build with **no env at all** hasn't been tried yet (see Step 0.2). Jenkins should provide a build env file from a Credential. |
| F7 | `instrumentation.ts` loads InsForge documents when the server **starts** (not during the build) | Build stages don't need InsForge. Leave `INSFORGE_URL` / `INSFORGE_API_KEY` **unset** in CI so tests never touch real data. |
| F8 | `cacheComponents: true`: runtime data outside `<Suspense>` fails the build at prerender | `npm run build` is the real gate. Keep it required. |
| F9 | Unit tests: `vitest run`, with `jsdom` chosen per file. Store tests write JSON under `.data/` | The workspace must be writable. Clean `.data/` before and after a run. |
| F10 | `npm run lint` now works (ESLint 9 flat config), but the codebase **has existing lint errors** | Start lint as **non-blocking** (marks the build UNSTABLE), and make it blocking once it's clean. |
| F11 | Playwright parity: `playwright.config.ts` runs its own production build into `.next-e2e` on port 3100, `workers: 1`, and allows up to 15 min for the web server to start. Visual baselines live in `e2e/__screenshots__/` with **no platform in the file name** and were recorded on **Windows** | On a Linux agent, screenshots will differ (fonts, antialiasing). Keep e2e **off by default** until Linux baselines exist (Step 6). |
| F12 | `.gitignore` ignores `.env*` except `.env.example`; `deploy/production.env.example` lists the production variables | The Jenkins env file follows `deploy/production.env.example`. Never commit it. |

---

## 2. Step 0: prerequisites (before writing the Jenkinsfile)

**0.1 Merge the dependency branch.** Merge `chore/deps-eslint9-lockfile` into `main` so `npm ci` and
`npm run build` both pass.

**0.2 Prove the build works without `.env.local`.** On a dev machine, temporarily rename `.env.local`, then:

```bash
NODE_ENV=production npx next build
```

- **Passes:** CI only needs placeholder secrets (good enough for Step 2).
- **Fails with `Missing secret: …`:** some page reads a secret while prerendering. Either set CI-only
  random values in the Jenkins env file (recommended), or move that read to request time.

**0.3 Pin Node in the repo** so local, CI and production agree:

- `.nvmrc` containing `22`
- in `package.json`: `"engines": { "node": ">=20.9 <23", "npm": ">=9" }`

**0.4 Jenkins controller setup** (done once by a Jenkins admin):

| Item | Value |
|---|---|
| Plugins | Pipeline, Git, **Multibranch Pipeline** (or GitHub Branch Source), **Docker Pipeline**, JUnit, Timestamper, AnsiColor, Workspace Cleanup, HTML Publisher (for the Playwright report) |
| Agent | Linux agent label `docker` with Docker installed, at least 4 vCPU, **8 GB RAM**, 20 GB free disk |
| Job type | Multibranch Pipeline on `https://github.com/CluvexAI/funnel.git`. Discover branches and PRs. Script path `Jenkinsfile` |
| Checkout behaviour | **No** "Advanced sub-modules behaviours" (fact F4). Shallow clone depth 1 is fine |
| Credentials | `github-cluvex` (GitHub App or PAT, read-only) and **`cluvex-ci-env`**: a *Secret file* holding the CI build env (Section 4) |

---

## 3. Step 1: pipeline stages

| # | Stage | Command | Blocking? | Notes |
|---|---|---|---|---|
| 1 | Checkout | `checkout scm` | yes | No submodules |
| 2 | Toolchain | `node -v && npm -v` | yes | Fails fast if the image isn't Node 22 |
| 3 | Install | `npm ci --no-audit --no-fund` | yes | npm cache kept on the agent (`npm_config_cache`) |
| 4 | Type check | `npx tsc --noEmit -p .` | yes | Same check `next build` runs, but fails sooner |
| 5 | Lint | `npm run lint` | **no**, marks UNSTABLE (F10) | Switch to blocking once clean |
| 6 | Unit tests | `npx vitest run --reporter=default --reporter=junit --outputFile.junit=reports/vitest-junit.xml` | yes | Results published with `junit` |
| 7 | Build | `npm run build` | yes | Uses the CI env file (Section 4) |
| 8 | E2E parity | `npm run e2e:parity` | yes when enabled; **off by default** | Parameter `RUN_E2E`, or a nightly schedule |
| 9 | Deploy | (not part of this plan) | | Only on `main`, with a manual `input` approval |

The `Type check`, `Lint` and `Unit tests` stages can run **in parallel** after `Install`. They only read
the workspace, except that Vitest writes `.data/`, which nothing else uses.

---

## 4. Step 2: build-time environment

Jenkins Secret-file credential **`cluvex-ci-env`**, copied to `.env.production.local` for the Build stage
only and deleted in `post`. Next.js loads that file automatically for `next build`. Use **CI-only random
values**, never the production ones:

```dotenv
# CI build env: random CI-only values. Never production secrets.
APP_ORIGIN=http://localhost:3000
NEXT_PUBLIC_APP_ORIGIN=http://localhost:3000
SESSION_SECRET=<random-ci-value>
AUTH_ENC_KEY=<random-ci-value>
TOKEN_ENC_KEY=<random-ci-value>
PORTAL_ENC_KEY=<random-ci-value>
FILES_ENC_KEY=<random-ci-value>
KYC_ENC_KEY=<random-ci-value>
# Deliberately unset in CI: INSFORGE_URL, INSFORGE_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY, SMTP_*, FB_*, GOOGLE_*
```

`NEXT_PUBLIC_*` values are **baked into the client bundle at build time**. A build meant for deployment must
use the real public origin (`https://cluvex.in`), so a future deploy stage needs its own production env
credential and its own build. Don't ship the CI build.

---

## 5. Step 3: the Jenkinsfile (first version)

Save as `Jenkinsfile` in the repo root.

```groovy
// Jenkinsfile: CI for Cluvex Funnel (Next.js 16 / React 19). See "Jenkins CI pipeline (Jenkinsfile) implementation plan.md".
pipeline {
  agent {
    docker {
      // Debian bookworm (glibc): matches the *-linux-x64-gnu native binaries in package-lock.json.
      image 'node:22-bookworm'
      label 'docker'
      // Keep the npm cache between builds on this agent.
      args '-v jenkins-npm-cache:/home/node/.npm'
    }
  }

  options {
    timestamps()
    ansiColor('xterm')
    timeout(time: 60, unit: 'MINUTES')
    disableConcurrentBuilds(abortPrevious: true)
    buildDiscarder(logRotator(numToKeepStr: '30', artifactNumToKeepStr: '10'))
    skipDefaultCheckout(true)
  }

  parameters {
    booleanParam(name: 'RUN_E2E', defaultValue: false, description: 'Run the Playwright parity suite (needs Linux baselines; see plan step 6)')
  }

  environment {
    CI = 'true'
    NEXT_TELEMETRY_DISABLED = '1'
    npm_config_cache = '/home/node/.npm'
    // Give Node room for the 311-page build and the type check.
    NODE_OPTIONS = '--max-old-space-size=6144'
  }

  stages {
    stage('Checkout') {
      steps {
        checkout scm   // no submodules: google-maps-scraper-kit has no .gitmodules entry
        sh 'rm -rf .data .next .next-e2e reports && mkdir -p reports'
      }
    }

    stage('Toolchain') {
      steps { sh 'node -v && npm -v' }
    }

    stage('Install') {
      steps { sh 'npm ci --no-audit --no-fund' }
    }

    stage('Checks') {
      parallel {
        stage('Type check') {
          steps { sh 'npx tsc --noEmit -p .' }
        }
        stage('Lint') {
          steps {
            // Non-blocking until the existing lint errors are fixed (plan step 5).
            catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') {
              sh 'npm run lint'
            }
          }
        }
        stage('Unit tests') {
          steps {
            sh 'npx vitest run --reporter=default --reporter=junit --outputFile.junit=reports/vitest-junit.xml'
          }
          post {
            always { junit allowEmptyResults: false, testResults: 'reports/vitest-junit.xml' }
          }
        }
      }
    }

    stage('Build') {
      steps {
        withCredentials([file(credentialsId: 'cluvex-ci-env', variable: 'CI_ENV_FILE')]) {
          sh 'cp "$CI_ENV_FILE" .env.production.local'
          sh 'npm run build'
        }
      }
      post {
        always { sh 'rm -f .env.production.local' }
      }
    }

    stage('E2E parity') {
      when { expression { params.RUN_E2E } }
      agent {
        docker {
          // Must match @playwright/test in package.json (1.64.1). Confirm the tag exists before first use.
          image 'mcr.microsoft.com/playwright:v1.64.1-noble'
          label 'docker'
          reuseNode true
        }
      }
      steps {
        sh 'npm run e2e:parity'
      }
      post {
        always {
          publishHTML(target: [reportDir: 'playwright-report', reportFiles: 'index.html', reportName: 'Playwright parity', keepAll: true, allowMissing: true, alwaysLinkToLastBuild: true])
          archiveArtifacts artifacts: 'test-results/**', allowEmptyArchive: true
        }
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
```

Notes on choices:

- **`node:22-bookworm`, not Alpine.** Alpine would need the musl binaries; they're in the lockfile, but
  sharp and ffmpeg-static are better tested on glibc.
- **`disableConcurrentBuilds(abortPrevious: true)`** cancels an older run on the same branch when a new
  commit arrives.
- **`reuseNode true`** on the E2E stage reuses the installed `node_modules` from the main workspace
  instead of installing again.
- **The Build stage doesn't depend on `Checks`.** Everything here runs in order, so a type error stops
  the pipeline before the 4–5 minute build.

---

## 6. Step 4: first run and tuning

1. Commit the `Jenkinsfile` on a feature branch and open a PR. Multibranch picks it up.
2. Record how long each stage takes in the first green run. Locally, the build compiled in ~3–4.5 min,
   ran TypeScript in ~97 s and generated pages in ~20 s. The whole Vitest suite hasn't been timed on
   Linux yet.
3. If `Unit tests` is slow, try `--pool=threads` or `--no-isolate` on a branch first. Some suites set
   `process.env` and rely on file isolation, so check that the results don't change.
4. If memory runs out during `Build`, lower Vitest parallelism (`--maxWorkers=2`) or move `Unit tests`
   so it runs after the build instead of in parallel with the type check.
5. Optional: keep `.next/cache` between runs (for example `stash`/`unstash`, or a cache volume) to speed
   up later builds.

---

## 7. Step 5: make lint blocking

1. Run `npm run lint` locally and fix the errors (warnings can stay).
2. Remove the `catchError` wrapper from the `Lint` stage.

---

## 8. Step 6: enable E2E parity on Linux

The baselines in `e2e/__screenshots__/` were recorded on Windows (F11), so Linux runs will fail on pixel
differences. Pick one:

- **A (recommended):** record the baselines in the same Playwright container CI uses:
  ```bash
  docker run --rm -v "$PWD":/work -w /work mcr.microsoft.com/playwright:v1.64.1-noble \
    bash -lc "npm ci && npm run e2e:parity:update"
  ```
  Commit the new `e2e/__screenshots__/`, then turn on a **nightly** E2E run
  (`triggers { cron('H 2 * * *') }` with `RUN_E2E` defaulting to true on `main`).
- **B:** add `{platform}` to `snapshotPathTemplate` in `playwright.config.ts` so Windows and Linux
  baselines live side by side. Then record the Linux set as in A.

---

## 9. Step 7: deploy slot (later, separate plan)

Only once the hosting target is decided. Requirements already known:

- A second Secret-file credential with the **production** env (`deploy/production.env.example`), used for
  a **separate** build (F6, and `NEXT_PUBLIC_*` gets baked in at build time).
- Runs only on `main`: `when { branch 'main' }`, plus `input message: 'Deploy to production?'`.
- After deploy: the cron schedule from `deploy/cron.md` (`POST /api/cron/tick`, `CRON_SECRET`).

---

## 10. Risks and how to handle them

| Risk | Sign | Fix |
|---|---|---|
| Build needs secrets at prerender (F6) | `Missing secret: set SESSION_SECRET …` in the Build log | Put CI-only values in `cluvex-ci-env` (Section 4) |
| `ffmpeg-static` download blocked (F3) | `npm ci` fails in `ffmpeg-static` install | Allow outbound HTTPS to `github.com` / `objects.githubusercontent.com`, or mirror the binary and set `FFMPEG_BINARIES_URL` |
| Submodule checkout turned on (F4) | `fatal: no submodule mapping found in .gitmodules for path 'google-maps-scraper-kit'` | Turn submodules off, or add a proper `.gitmodules` entry |
| Lockfile out of sync after a dependency change | `npm ci` says package.json and package-lock.json are not in sync | Always commit both files together. Run `npm install` locally and commit the result |
| Out of memory in Build or Type check | `JavaScript heap out of memory` | Raise `NODE_OPTIONS` / agent RAM. Run tests after the build instead of alongside the type check |
| E2E pixel differences (F11) | Failing `toHaveScreenshot` on Linux | Step 6 |
| Tests touch real data | Unexpected writes to InsForge | Keep `INSFORGE_*` unset in CI (F7). Stores fall back to local `.data/` |
| Playwright image tag doesn't exist | `docker pull` error | Use the tag that matches `@playwright/test` exactly; check before the first E2E run |

---

## 11. Done when

- [ ] `chore/deps-eslint9-lockfile` merged into `main`
- [ ] Step 0.2 build-without-`.env.local` result recorded (and `cluvex-ci-env` contents adjusted)
- [ ] `.nvmrc` + `engines` added
- [ ] Multibranch job created with no submodule checkout and the `cluvex-ci-env` credential
- [ ] `Jenkinsfile` committed; a PR run is green (lint may be UNSTABLE)
- [ ] Vitest JUnit results show up in Jenkins
- [ ] Lint made blocking (Step 5)
- [ ] Linux Playwright baselines recorded, nightly E2E on (Step 6)
