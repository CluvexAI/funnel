-- 006_content_studio.sql — Social Content Calendar & Publishing Pipeline.
-- PostgreSQL contract mirroring the TS record shapes in lib/content-studio/types.ts.
-- Like migrations/003_client_portals.sql this is the "swap-in-Postgres-later" contract:
-- the app runs on the JSON file store (lib/content-studio/store.ts) with the exact same
-- record shape, so repositories can be swapped without touching the routes.

CREATE TABLE IF NOT EXISTS brand_profiles (
  portal_id       TEXT PRIMARY KEY,
  industry        TEXT NOT NULL DEFAULT '',
  audience        TEXT NOT NULL DEFAULT '',
  voice           TEXT NOT NULL DEFAULT '',
  banned_topics   JSONB NOT NULL DEFAULT '[]',
  banned_claims   JSONB NOT NULL DEFAULT '[]',
  hashtags        JSONB NOT NULL DEFAULT '[]',
  cta_defaults    JSONB NOT NULL DEFAULT '[]',
  languages       JSONB NOT NULL DEFAULT '["en"]',
  learnings       JSONB NOT NULL DEFAULT '[]',
  updated_at      BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS social_connections (
  id               TEXT PRIMARY KEY,
  portal_id        TEXT NOT NULL REFERENCES client_portals(id),
  platform         TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'gbp')),
  external_id      TEXT NOT NULL DEFAULT '',
  name             TEXT NOT NULL DEFAULT '',
  encrypted_token  TEXT NOT NULL DEFAULT '',
  scopes           TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'connected'
                   CHECK (status IN ('connected', 'reconnect_needed', 'revoked', 'disconnected')),
  expires_at       BIGINT,
  connected_at     BIGINT NOT NULL,
  last_health_at   BIGINT,
  health_reason    TEXT NOT NULL DEFAULT '',
  extra            JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS social_connections_portal_idx ON social_connections(portal_id);

CREATE TABLE IF NOT EXISTS research_runs (
  id             TEXT PRIMARY KEY,
  portal_id      TEXT NOT NULL REFERENCES client_portals(id),
  prompt_version TEXT NOT NULL,
  model          TEXT NOT NULL,
  source         TEXT NOT NULL CHECK (source IN ('perplexity', 'builtin')),
  raw_response   JSONB NOT NULL DEFAULT '{}',
  citations      JSONB NOT NULL DEFAULT '[]',
  idea_ids       JSONB NOT NULL DEFAULT '[]',
  cost_usd       NUMERIC NOT NULL DEFAULT 0,
  created_at     BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS research_runs_portal_idx ON research_runs(portal_id, created_at DESC);

CREATE TABLE IF NOT EXISTS content_ideas (
  id                 TEXT PRIMARY KEY,
  research_run_id    TEXT REFERENCES research_runs(id),
  portal_id          TEXT NOT NULL REFERENCES client_portals(id),
  lens               TEXT NOT NULL DEFAULT '',
  topic              TEXT NOT NULL,
  audience_question  TEXT NOT NULL DEFAULT '',
  why_now            TEXT NOT NULL DEFAULT '',
  angle              TEXT NOT NULL DEFAULT '',
  source_urls        JSONB NOT NULL DEFAULT '[]',
  best_platforms     JSONB NOT NULL DEFAULT '[]',
  format_suggestion  TEXT NOT NULL DEFAULT '',
  score              NUMERIC NOT NULL DEFAULT 0,
  status             TEXT NOT NULL DEFAULT 'new'
                     CHECK (status IN ('new', 'drafted', 'scheduled', 'dismissed')),
  created_at         BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS content_ideas_portal_idx ON content_ideas(portal_id, created_at DESC);

CREATE TABLE IF NOT EXISTS calendar_items (
  id              TEXT PRIMARY KEY,
  portal_id       TEXT NOT NULL REFERENCES client_portals(id),
  idea_id         TEXT REFERENCES content_ideas(id),
  title           TEXT NOT NULL,
  scheduled_at    BIGINT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'idea'
                  CHECK (status IN ('idea', 'drafted', 'pending_approval', 'approved',
                                    'scheduled', 'publishing', 'published', 'failed', 'paused', 'rejected')),
  autonomy_level  TEXT NOT NULL DEFAULT 'approve_then_publish',
  campaign        TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT '',
  created_by      TEXT NOT NULL DEFAULT 'owner',
  created_at      BIGINT NOT NULL,
  updated_at      BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS calendar_items_portal_idx ON calendar_items(portal_id, scheduled_at);

CREATE TABLE IF NOT EXISTS post_variants (
  id                TEXT PRIMARY KEY,
  calendar_item_id  TEXT NOT NULL REFERENCES calendar_items(id),
  portal_id         TEXT NOT NULL REFERENCES client_portals(id),
  platform          TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'gbp')),
  connection_id     TEXT REFERENCES social_connections(id),
  format            TEXT NOT NULL
                    CHECK (format IN ('text', 'image', 'video', 'reel', 'carousel', 'offer', 'event')),
  caption           TEXT NOT NULL DEFAULT '',
  hashtags          JSONB NOT NULL DEFAULT '[]',
  cta               TEXT NOT NULL DEFAULT '',
  media_ids         JSONB NOT NULL DEFAULT '[]',
  policy_status     TEXT NOT NULL DEFAULT 'unchecked'
                    CHECK (policy_status IN ('unchecked', 'pass', 'flagged', 'failed')),
  policy_reasons    JSONB NOT NULL DEFAULT '[]',
  status            TEXT NOT NULL DEFAULT 'drafted',
  external_post_id  TEXT,
  permalink         TEXT,
  error             TEXT NOT NULL DEFAULT '',
  published_at      BIGINT,
  extra             JSONB NOT NULL DEFAULT '{}',
  updated_at        BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS post_variants_portal_idx ON post_variants(portal_id);
CREATE INDEX IF NOT EXISTS post_variants_item_idx ON post_variants(calendar_item_id);

CREATE TABLE IF NOT EXISTS media_assets (
  id              TEXT PRIMARY KEY,
  portal_id       TEXT NOT NULL REFERENCES client_portals(id),
  type            TEXT NOT NULL CHECK (type IN ('image', 'video')),
  storage_url     TEXT NOT NULL,
  file_name       TEXT NOT NULL DEFAULT '',
  bytes           BIGINT NOT NULL DEFAULT 0,
  width           INT,
  height          INT,
  duration_ms     BIGINT,
  spec_validation JSONB NOT NULL DEFAULT '{}',
  source          TEXT NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'generated')),
  alt_text        TEXT NOT NULL DEFAULT '',
  created_at      BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_assets_portal_idx ON media_assets(portal_id);

CREATE TABLE IF NOT EXISTS publish_jobs (
  id                TEXT PRIMARY KEY,
  portal_id         TEXT NOT NULL REFERENCES client_portals(id),
  post_variant_id   TEXT NOT NULL REFERENCES post_variants(id),
  calendar_item_id  TEXT NOT NULL REFERENCES calendar_items(id),
  idempotency_key   TEXT NOT NULL UNIQUE,
  state             TEXT NOT NULL DEFAULT 'scheduled'
                    CHECK (state IN ('scheduled', 'running', 'published', 'failed', 'cancelled')),
  attempts          INT NOT NULL DEFAULT 0,
  max_attempts      INT NOT NULL DEFAULT 5,
  next_attempt_at   BIGINT NOT NULL,
  external_post_id  TEXT,
  permalink         TEXT,
  error             TEXT NOT NULL DEFAULT '',
  error_class       TEXT NOT NULL DEFAULT ''
                    CHECK (error_class IN ('', 'retryable', 'needs_attention', 'fatal')),
  created_at        BIGINT NOT NULL,
  updated_at        BIGINT NOT NULL,
  published_at      BIGINT
);
CREATE INDEX IF NOT EXISTS publish_jobs_due_idx ON publish_jobs(state, next_attempt_at);
CREATE INDEX IF NOT EXISTS publish_jobs_portal_idx ON publish_jobs(portal_id);

CREATE TABLE IF NOT EXISTS post_metrics (
  id                 TEXT PRIMARY KEY,
  post_variant_id    TEXT NOT NULL REFERENCES post_variants(id),
  portal_id          TEXT NOT NULL REFERENCES client_portals(id),
  captured_at        BIGINT NOT NULL,
  window             TEXT NOT NULL CHECK (window IN ('24h', '72h', '7d')),
  reach              INT NOT NULL DEFAULT 0,
  impressions        INT NOT NULL DEFAULT 0,
  engagement         INT NOT NULL DEFAULT 0,
  clicks             INT NOT NULL DEFAULT 0,
  video_views        INT NOT NULL DEFAULT 0,
  shares             INT NOT NULL DEFAULT 0,
  saves              INT NOT NULL DEFAULT 0,
  calls              INT NOT NULL DEFAULT 0,
  direction_requests INT NOT NULL DEFAULT 0,
  UNIQUE (post_variant_id, window)
);
CREATE INDEX IF NOT EXISTS post_metrics_portal_idx ON post_metrics(portal_id, captured_at DESC);

-- Tamper-evident audit log: each row carries the hash of its predecessor (hash chain),
-- mirroring components/ai-ads/audit.ts. Verify by re-walking the chain.
CREATE TABLE IF NOT EXISTS content_audit_log (
  id         TEXT PRIMARY KEY,
  portal_id  TEXT NOT NULL,
  actor      TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'ai_agent', 'rule', 'system')),
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL DEFAULT '',
  before     JSONB,
  after      JSONB,
  prev_hash  TEXT NOT NULL,
  hash       TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS content_audit_log_portal_idx ON content_audit_log(portal_id, created_at);

CREATE TABLE IF NOT EXISTS content_settings (
  portal_id                 TEXT PRIMARY KEY REFERENCES client_portals(id),
  autonomy_level            TEXT NOT NULL DEFAULT 'approve_then_publish',
  per_platform_autonomy     JSONB NOT NULL DEFAULT '{}',
  research_cadence_days     INT NOT NULL DEFAULT 7,
  posts_per_day             INT NOT NULL DEFAULT 1,
  per_platform_caps         JSONB NOT NULL DEFAULT '{}',
  posting_window_start_hour INT NOT NULL DEFAULT 9,
  posting_window_end_hour   INT NOT NULL DEFAULT 20,
  posting_days              JSONB NOT NULL DEFAULT '[1,2,3,4,5,6,0]',
  timezone                  TEXT NOT NULL DEFAULT 'UTC',
  owner_timezone            TEXT NOT NULL DEFAULT 'UTC',
  kill_switch               BOOLEAN NOT NULL DEFAULT FALSE,
  paused_all                BOOLEAN NOT NULL DEFAULT FALSE,
  alert_channel             TEXT NOT NULL DEFAULT 'email',
  perplexity_model          TEXT NOT NULL DEFAULT 'sonar',
  research_budget_usd       NUMERIC NOT NULL DEFAULT 20,
  research_spend_usd        NUMERIC NOT NULL DEFAULT 0,
  research_spend_month      TEXT NOT NULL DEFAULT '',
  updated_at                BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_alerts (
  id          TEXT PRIMARY KEY,
  portal_id   TEXT NOT NULL REFERENCES client_portals(id),
  kind        TEXT NOT NULL,
  message     TEXT NOT NULL,
  entity      TEXT NOT NULL DEFAULT '',
  created_at  BIGINT NOT NULL,
  read_at     BIGINT
);
CREATE INDEX IF NOT EXISTS content_alerts_portal_idx ON content_alerts(portal_id, created_at DESC);
