-- Store Studio ▸ Mobile App — Android APK pipeline schema
-- (adoll-store-studio-android-app-apk-implementation-plan.md §12).
-- Mirrors the record shapes of lib/client-portals/types.ts and the file-backed
-- store in lib/client-portals/store.ts; swap the repository for these tables
-- without touching the route handlers. PostgreSQL dialect, like 001–004.

-- ── Mobile apps (one Android app per portal) ────────────────────────────────

CREATE TABLE IF NOT EXISTS mobile_apps (
  id                 TEXT PRIMARY KEY,
  portal_id          TEXT NOT NULL UNIQUE,
  platform           TEXT NOT NULL DEFAULT 'android',
  mode               TEXT NOT NULL DEFAULT 'webview' CHECK (mode IN ('webview', 'twa')),
  package_name       TEXT NOT NULL UNIQUE,
  app_name           TEXT NOT NULL,
  short_name         TEXT NOT NULL DEFAULT '',
  start_url          TEXT NOT NULL,
  origin_host        TEXT NOT NULL DEFAULT '',
  icon               JSONB NOT NULL DEFAULT '{}',
  splash             JSONB NOT NULL DEFAULT '{}',
  colors             JSONB NOT NULL DEFAULT '{}',
  features           JSONB NOT NULL DEFAULT '{}',
  version_name       TEXT NOT NULL DEFAULT '1.0.0',
  version_code       INTEGER NOT NULL DEFAULT 1,
  status             TEXT NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'building', 'ready', 'failed', 'revoked')),
  distribution       JSONB NOT NULL DEFAULT '{}',
  play_app_signing   BOOLEAN NOT NULL DEFAULT TRUE,
  key_custody        TEXT NOT NULL DEFAULT 'platform' CHECK (key_custody IN ('platform', 'owner')),
  built_input_hash   TEXT NULL,
  created_by         TEXT NOT NULL DEFAULT 'system',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_package_at  TIMESTAMPTZ NULL
);

-- ── Builds (one row per gradle/toolchain run) ───────────────────────────────

CREATE TABLE IF NOT EXISTS app_builds (
  id              TEXT PRIMARY KEY,
  app_id          TEXT NOT NULL REFERENCES mobile_apps (id) ON DELETE CASCADE,
  portal_id       TEXT NOT NULL,
  version_name    TEXT NOT NULL,
  version_code    INTEGER NOT NULL,
  trigger         TEXT NOT NULL
                    CHECK (trigger IN ('manual', 'auto_rebuild', 'rollback', 'on_demand')),
  status          TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued', 'building', 'verifying', 'ready', 'failed')),
  started_at      TIMESTAMPTZ NULL,
  finished_at     TIMESTAMPTZ NULL,
  template_version TEXT NOT NULL DEFAULT '',
  sdk_versions    JSONB NOT NULL DEFAULT '{}',
  input_hash      TEXT NOT NULL DEFAULT '',
  logs_ref        TEXT NULL,
  error           JSONB NULL,
  checks          JSONB NOT NULL DEFAULT '{}',
  built_by        TEXT NOT NULL DEFAULT 'system',
  credits_charged INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_app_builds_app_created ON app_builds (app_id, created_at);

-- ── Artifacts (APK / AAB / Studio ZIP / Play kit / build report) ────────────

CREATE TABLE IF NOT EXISTS app_artifacts (
  id            TEXT PRIMARY KEY,
  build_id      TEXT NOT NULL REFERENCES app_builds (id) ON DELETE CASCADE,
  app_id        TEXT NOT NULL,
  portal_id     TEXT NOT NULL,
  type          TEXT NOT NULL
                  CHECK (type IN ('apk', 'aab', 'studio_zip', 'play_kit', 'build_report', 'keystore')),
  storage_key   TEXT NOT NULL,
  size_bytes    BIGINT NOT NULL DEFAULT 0,
  sha256        TEXT NOT NULL DEFAULT '',
  min_sdk       INTEGER NOT NULL DEFAULT 24,
  target_sdk    INTEGER NOT NULL DEFAULT 36,
  cert_sha256   JSONB NOT NULL DEFAULT '[]',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at    TIMESTAMPTZ NULL,
  revoked_reason TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_artifacts_build_type ON app_artifacts (build_id, type);

-- ── Signing keys (platform-managed, KMS-encrypted at rest) ──────────────────

CREATE TABLE IF NOT EXISTS app_signing_keys (
  id               TEXT PRIMARY KEY,
  app_id           TEXT NOT NULL REFERENCES mobile_apps (id) ON DELETE CASCADE,
  purpose          TEXT NOT NULL CHECK (purpose IN ('upload', 'direct_apk')),
  alias            TEXT NOT NULL,
  keystore_enc_ref TEXT NOT NULL,
  password_enc_ref TEXT NOT NULL,
  cert_sha256      TEXT NOT NULL DEFAULT '',
  algorithm        TEXT NOT NULL DEFAULT 'RSA-4096',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  rotated_at       TIMESTAMPTZ NULL,
  exported_at      TIMESTAMPTZ NULL,
  exported_by      TEXT NULL
);

-- ── Digital Asset Links (per-origin verification, §8) ───────────────────────

CREATE TABLE IF NOT EXISTS asset_links (
  host                 TEXT PRIMARY KEY,
  package_name         TEXT NOT NULL,
  sha256_fingerprints  JSONB NOT NULL DEFAULT '[]',
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Play Store listing (§9) ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS app_play_listing (
  app_id              TEXT PRIMARY KEY REFERENCES mobile_apps (id) ON DELETE CASCADE,
  short_desc          TEXT NOT NULL DEFAULT '',
  full_desc           TEXT NOT NULL DEFAULT '',
  category            TEXT NOT NULL DEFAULT '',
  contact_email       TEXT NOT NULL DEFAULT '',
  privacy_url         TEXT NOT NULL DEFAULT '',
  screenshots         JSONB NOT NULL DEFAULT '[]',
  feature_graphic_url TEXT NOT NULL DEFAULT '',
  checklist           JSONB NOT NULL DEFAULT '{}',
  play_url            TEXT NOT NULL DEFAULT ''
);

-- ── Install funnel analytics (§4/§10) ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS app_install_events (
  id              TEXT PRIMARY KEY,
  portal_id       TEXT NOT NULL,
  app_id          TEXT NULL,
  event           TEXT NOT NULL,
  platform        TEXT NOT NULL DEFAULT 'android',
  android_version TEXT NULL,
  source          TEXT NOT NULL DEFAULT 'shop',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_app_install_events_portal_created
  ON app_install_events (portal_id, created_at);

-- ── App audit (key exports, revocations — plan §7/§15) ──────────────────────

CREATE TABLE IF NOT EXISTS app_audit (
  id         TEXT PRIMARY KEY,
  app_id     TEXT NOT NULL,
  actor_id   TEXT NOT NULL,
  action     TEXT NOT NULL,
  details    JSONB NOT NULL DEFAULT '{}',
  ip         TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
