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
# 1 skips the type check inside `next build` (next.config.ts). CI passes 1 because its own Type check stage already ran;
# the default (0) keeps the check for builds made by hand.
ARG NEXT_IGNORE_TS_ERRORS=0
RUN test -n "$NEXT_PUBLIC_APP_ORIGIN" || (echo "NEXT_PUBLIC_APP_ORIGIN build arg is required" >&2; exit 1)
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_ORIGIN=$NEXT_PUBLIC_APP_ORIGIN \
    NEXT_IGNORE_TS_ERRORS=$NEXT_IGNORE_TS_ERRORS \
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
# Chromium for AI Meeting live demos (src/lib/ai-meeting/demo-runner.ts launches it through Playwright). Installed as root, with its
# system libraries, into a shared path the node user can read. Build with --build-arg INSTALL_CHROMIUM=0 to leave it out
# (live demos then fail with a clear message instead).
ARG INSTALL_CHROMIUM=1
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN if [ "$INSTALL_CHROMIUM" = "1" ]; then \
      node_modules/.bin/playwright install --with-deps chromium \
      && chmod -R a+rX /ms-playwright \
      && rm -rf /var/lib/apt/lists/*; \
    fi
RUN mkdir -p /app/.data /app/uploads && chown node:node /app/.data /app/uploads
USER node
EXPOSE 3000
VOLUME ["/app/.data", "/app/uploads"]
# /login answers 200 without a session. Long start period: instrumentation.ts loads InsForge docs on boot.
HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 \
  CMD curl -fsS -o /dev/null http://127.0.0.1:3000/login || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
