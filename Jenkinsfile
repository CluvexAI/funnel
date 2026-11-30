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
      agent any   // any node with Docker, git and ssh installed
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
            script {
              def scmVars = checkout scm   // no submodules: google-maps-scraper-kit has no .gitmodules entry
              // `when { branch 'main' }` only works in multibranch jobs (BRANCH_NAME). A plain Pipeline job only has GIT_BRANCH
              // (origin/main), so work out "is this main?" once here and use it in every `when` below.
              def branchName = (env.BRANCH_NAME ?: scmVars.GIT_BRANCH ?: '').replaceFirst(/^origin\//, '')
              env.ON_MAIN = (branchName == 'main').toString()
              echo "Branch: ${branchName ?: '(unknown)'} (main: ${env.ON_MAIN})"
            }
            sh 'rm -rf .data .next .next-e2e reports && mkdir -p reports'
            script {
              env.GIT_SHA = sh(returnStdout: true, script: 'git rev-parse --short=12 HEAD').trim()
              // Docker Hub by default: <docker-hub-user>/cluvex-funnel, taken from the 'docker' credential's username.
              if (env.CLUVEX_IMAGE_REPO) {
                env.IMAGE_REPO = env.CLUVEX_IMAGE_REPO
              } else {
                withCredentials([usernamePassword(credentialsId: 'docker', usernameVariable: 'DH_USER', passwordVariable: 'DH_PASS')]) {
                  env.IMAGE_REPO = "${env.DH_USER.toLowerCase()}/cluvex-funnel"
                }
              }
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

        // One check at a time: run in parallel, tsc + ESLint + Vitest ran the agent out of memory (tsc was killed, exit 137).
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
          environment { NODE_OPTIONS = '--max-old-space-size=2048' }   // per Vitest worker; the worker count is capped below
          steps {
            sh 'npx vitest run --maxWorkers=2 --reporter=default --reporter=junit --outputFile.junit=reports/vitest-junit.xml'
          }
          post { always { junit allowEmptyResults: false, testResults: 'reports/vitest-junit.xml' } }
        }

        // Branches and PRs: plain production build with CI-only values. On main the image build below is the build.
        stage('Build') {
          when { beforeAgent true; expression { env.ON_MAIN != 'true' } }
          agent { docker { image 'node:22-bookworm'; reuseNode true } }
          // The Type check stage already ran tsc; checking again inside next build ran the agent out of memory (exit 137).
          environment { NEXT_IGNORE_TS_ERRORS = '1' }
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
          // Its own next build: skip the type check there too (the Type check stage ran it; doing it again ran out of memory).
          environment { NEXT_IGNORE_TS_ERRORS = '1' }
          steps {
            // Report-only: the reference screenshots were made on Windows, so a Linux run can differ. A failure marks the
            // build UNSTABLE and is in the archived report, but does not stop the image, push and deploy stages.
            catchError(buildResult: 'UNSTABLE', stageResult: 'FAILURE') { sh 'npm run e2e:parity' }
          }
          post {
            always {
              // Archived rather than publishHTML, so no extra plugin is needed: open playwright-report/index.html from the build's artifacts.
              archiveArtifacts artifacts: 'playwright-report/**, test-results/**', allowEmptyArchive: true
            }
          }
        }

        stage('Docker image') {
          when { expression { env.ON_MAIN == 'true' } }
          steps {
            withCredentials([file(credentialsId: 'cluvex-prod-build-env', variable: 'BUILD_ENV_FILE')]) {
              sh '''
                set -eu
                DOCKER_BUILDKIT=1 docker build \
                  --pull \
                  --build-arg NEXT_PUBLIC_APP_ORIGIN="${CLUVEX_PUBLIC_ORIGIN:-https://cluvex.in}" \
                  --build-arg NEXT_IGNORE_TS_ERRORS=1 \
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
          when { expression { env.ON_MAIN == 'true' } }
          steps {
            withCredentials([usernamePassword(credentialsId: 'docker', usernameVariable: 'REG_USER', passwordVariable: 'REG_PASS')]) {
              sh '''
                set -eu
                # A registry host has a dot or port (ghcr.io, host:5000) or is localhost; otherwise it's Docker Hub.
                FIRST="${IMAGE_REPO%%/*}"
                case "$FIRST" in *.*|*:*|localhost) REGISTRY="$FIRST" ;; *) REGISTRY="" ;; esac
                echo "$REG_PASS" | docker login ${REGISTRY:+"$REGISTRY"} -u "$REG_USER" --password-stdin
                docker push "$IMAGE_REF"
                docker push "$IMAGE_REPO:main"
              '''
            }
            // The deploy runs in a later stage (maybe on another agent): carry the same commit's deploy files over.
            stash name: 'deploy-files', includes: 'deploy/docker/**'
            script { currentBuild.description = "image ${env.IMAGE_REF}" }
          }
          post {
            always {
              sh '''
                FIRST="${IMAGE_REPO%%/*}"
                case "$FIRST" in *.*|*:*|localhost) docker logout "$FIRST" ;; *) docker logout ;; esac || true
              '''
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

    // No agent while waiting: an open approval doesn't hold an executor.
    stage('Approve deploy') {
      when { expression { env.ON_MAIN == 'true' } }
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
      when { beforeAgent true; expression { env.ON_MAIN == 'true' } }
      agent any   // any node with Docker, git and ssh installed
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

              # known_hosts without Windows line endings: a file saved on Windows (CRLF) matches no host.
              KH="$(mktemp)"
              trap 'rm -f "$KH"' EXIT
              tr -d '\\r' < "$KNOWN_HOSTS" > "$KH"
              if ! ssh-keygen -F "$CLUVEX_PROD_HOST" -f "$KH" > /dev/null; then
                echo "The cluvex-prod-known-hosts file has no key for '$CLUVEX_PROD_HOST' (the CLUVEX_PROD_HOST value)." >&2
                echo "Its entries (host keys are public):" >&2
                ssh-keygen -l -f "$KH" >&2 || echo "  (none readable: the file is empty or not in known_hosts format)" >&2
                echo "Fix: on the Jenkins server run  ssh-keyscan -t ed25519 $CLUVEX_PROD_HOST > cluvex_known_hosts  and upload that file to the credential." >&2
                exit 1
              fi

              # Functions, not a string: the key and known_hosts paths live under "CI Pipeline@tmp" (a space).
              rssh() { ssh -i "$SSH_KEY" -o IdentitiesOnly=yes -o UserKnownHostsFile="$KH" -o StrictHostKeyChecking=yes "$@"; }
              rscp() { scp -i "$SSH_KEY" -o IdentitiesOnly=yes -o UserKnownHostsFile="$KH" -o StrictHostKeyChecking=yes "$@"; }

              # Ship this commit's compose file, then run the deploy script on the server.
              rscp deploy/docker/docker-compose.prod.yml "$SSH_USER@$CLUVEX_PROD_HOST:$APP_DIR/docker-compose.yml"
              rssh "$SSH_USER@$CLUVEX_PROD_HOST" "CLUVEX_APP_DIR='$APP_DIR' bash -s -- '$IMAGE_REF'" < deploy/docker/remote-deploy.sh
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
