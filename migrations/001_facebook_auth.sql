-- Facebook re-authentication — token storage (AI Ads Portal).
-- Mirrors the record shape of lib/facebook/store.ts; swap the file-backed repository
-- for this table without touching the route handlers.
--
-- Security: encrypted_token holds an AES-256-GCM payload (iv:tag:ciphertext).
-- The plaintext access token is never stored, logged or sent to the client.

CREATE TABLE IF NOT EXISTS facebook_tokens (
  user_id            TEXT PRIMARY KEY,
  fb_user_id         TEXT NOT NULL,
  encrypted_token    TEXT NOT NULL,
  expires_at         TIMESTAMPTZ NOT NULL,
  reauthenticated_at TIMESTAMPTZ NOT NULL,
  ad_account_ids     JSONB NOT NULL DEFAULT '[]',
  scopes             JSONB NOT NULL DEFAULT '[]',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The launch gate looks up by user and checks reauthenticated_at freshness (default 15 min).
CREATE INDEX IF NOT EXISTS idx_facebook_tokens_user_reauth
  ON facebook_tokens (user_id, reauthenticated_at DESC);

-- Optional audit of sign-ins (recommended for compliance reviews).
CREATE TABLE IF NOT EXISTS facebook_auth_events (
  id         BIGSERIAL PRIMARY KEY,
  user_id    TEXT NOT NULL,
  fb_user_id TEXT,
  event      TEXT NOT NULL,            -- connected | reauthenticated | denied | expired | disconnected
  detail     JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_facebook_auth_events_user
  ON facebook_auth_events (user_id, created_at DESC);
