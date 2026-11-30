#!/usr/bin/env bash
# Runs ON THE VPS (piped over SSH by the Jenkins Deploy stage, or run by hand):
#
#   ssh deploy@host "bash -s -- <docker-hub-user>/cluvex-funnel:<sha>" < deploy/docker/remote-deploy.sh   # deploy an image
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
