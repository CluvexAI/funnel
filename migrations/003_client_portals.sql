-- Client Portals — full schema (adoll-client-portals-implementation-plan.md §15).
-- Mirrors the record shapes of lib/client-portals/types.ts and the file-backed store in
-- lib/client-portals/store.ts; swap the repository for these tables without touching
-- the route handlers. PostgreSQL dialect, like 001/002.

-- ─── Snapshots (templates) ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS snapshots (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  category         TEXT NOT NULL,
  thumbnail_url    TEXT NOT NULL DEFAULT '',
  setup_guide_url  TEXT NOT NULL DEFAULT '',
  type             TEXT NOT NULL CHECK (type IN ('system', 'mine', 'imported')),
  owner_id         TEXT NULL,
  schema_version   INTEGER NOT NULL,
  config_json      JSONB NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_snapshots_type_active ON snapshots (type, is_active);

-- ─── Portals ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS client_portals (
  id                  UUID PRIMARY KEY,
  agency_id           TEXT NOT NULL,
  snapshot_id         TEXT NOT NULL,
  snapshot_version    INTEGER NOT NULL,
  first_name          TEXT NOT NULL,
  last_name           TEXT NOT NULL DEFAULT '',
  email               TEXT NOT NULL,
  business_name       TEXT NOT NULL,
  niche               TEXT NOT NULL DEFAULT '',
  phone               TEXT NOT NULL DEFAULT '',
  website             TEXT NOT NULL DEFAULT '',
  timezone            TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  address             TEXT NOT NULL DEFAULT '',
  city                TEXT NOT NULL DEFAULT '',
  state               TEXT NOT NULL DEFAULT '',
  country             TEXT NOT NULL DEFAULT '',
  zip                 TEXT NOT NULL DEFAULT '',
  lat                 DOUBLE PRECISION NULL,
  lng                 DOUBLE PRECISION NULL,
  google_place_id     TEXT NULL,
  include_sample_data BOOLEAN NOT NULL DEFAULT FALSE,
  account_type        TEXT NOT NULL DEFAULT 'business',
  slug                TEXT NOT NULL UNIQUE,
  previous_slugs      JSONB NOT NULL DEFAULT '[]',           -- 90-day redirects
  status              TEXT NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'paused', 'archived', 'deleted', 'frozen')),
  -- Access code: hash for validation, AES-256-GCM copy for the agency reveal (CP-4).
  access_code_hash    TEXT NOT NULL,
  access_code_enc     TEXT NOT NULL,
  code_digits         SMALLINT NOT NULL DEFAULT 6,
  code_changed_at     TIMESTAMPTZ NULL,
  code_failed_attempts INTEGER NOT NULL DEFAULT 0,
  code_locked_until   TIMESTAMPTZ NULL,
  owner_first_login_at TIMESTAMPTZ NULL,
  agency_can_reveal   BOOLEAN NOT NULL DEFAULT TRUE,
  client_id           TEXT NULL,                             -- Reselling Program link
  created_by          TEXT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at          TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_client_portals_agency_status ON client_portals (agency_id, status);
CREATE INDEX IF NOT EXISTS idx_client_portals_slug ON client_portals (slug);

-- ─── Billing & credits ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal_billing (
  portal_id        UUID PRIMARY KEY REFERENCES client_portals (id) ON DELETE CASCADE,
  credits_amount   INTEGER NOT NULL,
  state            TEXT NOT NULL CHECK (state IN ('paid', 'due', 'frozen', 'cancelled')),
  term_start       TIMESTAMPTZ NOT NULL,
  term_end         TIMESTAMPTZ NOT NULL,
  grace_ends_at    TIMESTAMPTZ NULL,
  auto_renew       BOOLEAN NOT NULL DEFAULT FALSE,
  last_ledger_id   TEXT NULL,
  last_reminder_at TIMESTAMPTZ NULL,
  reminders_sent   JSONB NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id              TEXT PRIMARY KEY,
  agency_id       TEXT NOT NULL,
  portal_id       UUID NULL REFERENCES client_portals (id) ON DELETE SET NULL,
  amount          INTEGER NOT NULL,
  type            TEXT NOT NULL CHECK (type IN ('charge', 'renewal', 'refund', 'adjustment', 'topup')),
  balance_after   INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  actor_id        TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_agency_created ON credit_ledger (agency_id, created_at);

CREATE TABLE IF NOT EXISTS portal_pricing (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  credits        INTEGER NOT NULL,
  term_months    INTEGER NOT NULL,
  effective_from TIMESTAMPTZ NOT NULL,
  effective_to   TIMESTAMPTZ NULL
);

-- ─── Sessions & audit ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal_sessions (
  id          TEXT PRIMARY KEY,
  portal_id   UUID NOT NULL REFERENCES client_portals (id) ON DELETE CASCADE,
  device_hash TEXT NOT NULL,
  ip          TEXT NOT NULL DEFAULT '',
  user_agent  TEXT NOT NULL DEFAULT '',
  remember    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_portal_sessions_portal_expires ON portal_sessions (portal_id, expires_at);

CREATE TABLE IF NOT EXISTS portal_audit (
  id         TEXT PRIMARY KEY,
  portal_id  UUID NULL,
  agency_id  TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('agency', 'owner', 'system')),
  actor_id   TEXT NOT NULL,
  action     TEXT NOT NULL,
  details    JSONB NOT NULL DEFAULT '{}',
  ip         TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_portal_audit_portal_created ON portal_audit (portal_id, created_at);

CREATE TABLE IF NOT EXISTS portal_domains (
  id               TEXT PRIMARY KEY,
  portal_id        UUID NOT NULL REFERENCES client_portals (id) ON DELETE CASCADE,
  hostname         TEXT NOT NULL UNIQUE,
  type             TEXT NOT NULL CHECK (type IN ('shop', 'owner')),
  verification_token TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'failed')),
  ssl_status       TEXT NOT NULL CHECK (ssl_status IN ('none', 'issuing', 'active')),
  verified_at      TIMESTAMPTZ NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── WhatsApp store ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal_whatsapp_stores (
  portal_id       UUID PRIMARY KEY REFERENCES client_portals (id) ON DELETE CASCADE,
  wa_number       TEXT NOT NULL,
  waba_id         TEXT NOT NULL,
  phone_number_id TEXT NOT NULL,
  catalog_id      TEXT NOT NULL,
  token_enc       TEXT NOT NULL,             -- AES-256-GCM, server-side only
  status          TEXT NOT NULL CHECK (status IN ('disconnected', 'connected', 'error')),
  config_json     JSONB NOT NULL DEFAULT '{}',
  last_sync_at    TIMESTAMPTZ NULL,
  health          JSONB NULL
);

CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id               TEXT PRIMARY KEY,
  portal_id        UUID NOT NULL REFERENCES client_portals (id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  category         TEXT NOT NULL,
  language         TEXT NOT NULL,
  body             TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('approved', 'pending', 'rejected')),
  rejection_reason TEXT NULL
);

-- ─── Business app (PWA) ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal_apps (
  portal_id    UUID PRIMARY KEY REFERENCES client_portals (id) ON DELETE CASCADE,
  app_name     TEXT NOT NULL,
  icon_url     TEXT NOT NULL DEFAULT '',
  theme_json   JSONB NOT NULL DEFAULT '{}',
  manifest_json JSONB NULL,
  install_url  TEXT NOT NULL DEFAULT '',
  qr_code_url  TEXT NOT NULL DEFAULT '',
  poster_url   TEXT NOT NULL DEFAULT '',
  published_at TIMESTAMPTZ NULL,
  version      INTEGER NOT NULL DEFAULT 1
);

-- ─── Owner workspace data ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal_categories (
  id       TEXT PRIMARY KEY,
  portal_id UUID NOT NULL REFERENCES client_portals (id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS portal_products (
  id          TEXT PRIMARY KEY,
  portal_id   UUID NOT NULL REFERENCES client_portals (id) ON DELETE CASCADE,
  category_id TEXT NULL REFERENCES portal_categories (id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price       NUMERIC(12, 2) NOT NULL DEFAULT 0,
  currency    TEXT NOT NULL DEFAULT 'INR',
  image_url   TEXT NOT NULL DEFAULT '',
  tags        JSONB NOT NULL DEFAULT '[]',
  variants    JSONB NOT NULL DEFAULT '[]',
  stock       INTEGER NULL,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_portal_products_portal ON portal_products (portal_id, position);

CREATE TABLE IF NOT EXISTS portal_customers (
  id         TEXT PRIMARY KEY,
  portal_id  UUID NOT NULL REFERENCES client_portals (id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL,
  email      TEXT NOT NULL DEFAULT '',
  channel    TEXT NOT NULL CHECK (channel IN ('web', 'whatsapp', 'app', 'table_qr', 'manual')),
  opted_in   BOOLEAN NOT NULL DEFAULT FALSE,
  notes      TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_portal_customers_portal ON portal_customers (portal_id, phone);

CREATE TABLE IF NOT EXISTS portal_orders (
  id               TEXT PRIMARY KEY,
  portal_id        UUID NOT NULL REFERENCES client_portals (id) ON DELETE CASCADE,
  customer_id      TEXT NULL REFERENCES portal_customers (id) ON DELETE SET NULL,
  channel          TEXT NOT NULL CHECK (channel IN ('web', 'whatsapp', 'app', 'table_qr')),
  items            JSONB NOT NULL DEFAULT '[]',
  subtotal         NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax              NUMERIC(12, 2) NOT NULL DEFAULT 0,
  delivery_fee     NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total            NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method   TEXT NOT NULL CHECK (payment_method IN ('cod', 'upi', 'link', 'card')),
  payment_status   TEXT NOT NULL CHECK (payment_status IN ('pending', 'paid', 'failed')),
  fulfillment_type TEXT NOT NULL CHECK (fulfillment_type IN ('delivery', 'pickup', 'dine_in')),
  address          JSONB NULL,
  status           TEXT NOT NULL CHECK (status IN ('new', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled')),
  notes            TEXT NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_portal_orders_portal_status_created ON portal_orders (portal_id, status, created_at);

CREATE TABLE IF NOT EXISTS portal_settings (
  portal_id      UUID PRIMARY KEY REFERENCES client_portals (id) ON DELETE CASCADE,
  hours          JSONB NOT NULL DEFAULT '{}',
  delivery       JSONB NOT NULL DEFAULT '{}',
  payments       JSONB NOT NULL DEFAULT '{}',
  notifications  JSONB NOT NULL DEFAULT '{}',
  branding       JSONB NOT NULL DEFAULT '{}',
  exclusive_owner_control BOOLEAN NOT NULL DEFAULT FALSE
);

-- ─── Notifications ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS notification_log (
  id                  TEXT PRIMARY KEY,
  portal_id           UUID NULL REFERENCES client_portals (id) ON DELETE SET NULL,
  agency_id           TEXT NOT NULL,
  channel             TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp', 'inapp')),
  template            TEXT NOT NULL,
  recipient           TEXT NOT NULL,
  subject             TEXT NOT NULL DEFAULT '',
  body                TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'delivered', 'failed')),
  provider_message_id TEXT NULL,
  error               TEXT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at        TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_notification_log_portal_created ON notification_log (portal_id, created_at);

-- ─── Idempotency (creation replays) ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS portal_idempotency (
  idempotency_key TEXT PRIMARY KEY,
  portal_id       UUID NOT NULL REFERENCES client_portals (id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Security note: access_code_* columns are readable only by the Portals Service role;
-- the shop-facing role has no access to access_code_*, orders (read), customers or
-- settings secrets (CP-7, §15).
