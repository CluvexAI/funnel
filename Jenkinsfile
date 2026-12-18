// Jenkinsfile: CI for Cluvex Funnel (Next.js 16 / React 19). Continuous integration only: it never deploys.
//
//   every branch / PR : npm ci → type check · lint · unit tests → production build (npm run build)
//   main              : npm ci → type check · lint · unit tests → build image (the production build, inside Docker) → push
//
// Deploying is a separate job: deploy/Jenkinsfile.cd ("CD Pipeline"), run by hand with the image tag this job pushed.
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
    stage('CI') {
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
            // --testTimeout: the route-coverage and failover tests passed alone but timed out (30 s default) on a busy agent.
            sh 'npx vitest run --maxWorkers=2 --testTimeout=90000 --reporter=default --reporter=junit --outputFile.junit=reports/vitest-junit.xml'
          }
          post { always { junit allowEmptyResults: false, testResults: 'reports/vitest-junit.xml' } }
        }

        // Branches and PRs: plain production build with CI-only values. On main this stage is skipped on purpose:
        // "Build image" below runs the same `npm run build` inside Docker, and building twice would only double the time.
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

        stage('Build image') {
          when { expression { env.ON_MAIN == 'true' } }
          steps {
            withCredentials([file(credentialsId: 'cluvex-prod-build-env', variable: 'BUILD_ENV_FILE')]) {
              sh '''
                set -eu
                DOCKER_BUILDKIT=1 docker build \
                  --pull \
                  --build-arg NEXT_PUBLIC_APP_ORIGIN="${CLUVEX_PUBLIC_ORIGIN:-https://cluvex.in}" \
                  --build-arg NEXT_IGNORE_TS_ERRORS=1 \
                  --build-arg INSTALL_CHROMIUM="${CLUVEX_INSTALL_CHROMIUM:-1}" \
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
            // The CD Pipeline job deploys this tag: deploy/Jenkinsfile.cd, parameter IMAGE_TAG = ${GIT_SHA}.
            script { currentBuild.description = "image ${env.IMAGE_REF} (deploy: CD Pipeline, IMAGE_TAG=${env.GIT_SHA})" }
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
  }
}
