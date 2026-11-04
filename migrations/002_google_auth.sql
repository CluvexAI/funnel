-- Google sign-in — token storage (AI Ads Portal).
-- Mirrors the record shape of lib/google/store.ts; swap the file-backed repository
-- for this table without touching the route handlers.
--
-- Security: encrypted_access_token / encrypted_refresh_token hold AES-256-GCM payloads
-- (iv:tag:ciphertext). Plaintext tokens are never stored, logged or sent to the client.

CREATE TABLE IF NOT EXISTS google_tokens (
  user_id                  TEXT PRIMARY KEY,
  google_user_id           TEXT NOT NULL,           -- OIDC `sub`
  email                    TEXT NOT NULL,           -- the connected Gmail address
  name                     TEXT NOT NULL DEFAULT '',
  encrypted_access_token   TEXT NOT NULL,
  encrypted_refresh_token  TEXT NOT NULL DEFAULT '', -- offline access (may be empty)
  expires_at               TIMESTAMPTZ NOT NULL,
  reauthenticated_at       TIMESTAMPTZ NOT NULL,
  customer_ids             JSONB NOT NULL DEFAULT '[]',  -- Google Ads customers (ListAccessibleCustomers)
  scopes                   JSONB NOT NULL DEFAULT '[]',
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_google_tokens_user_reauth
  ON google_tokens (user_id, reauthenticated_at DESC);

-- Optional audit of sign-ins (recommended for compliance reviews).
CREATE TABLE IF NOT EXISTS google_auth_events (
  id         BIGSERIAL PRIMARY KEY,
  user_id    TEXT NOT NULL,
  google_user_id TEXT,
  event      TEXT NOT NULL,            -- connected | reauthenticated | denied | expired | disconnected
  detail     JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_google_auth_events_user
  ON google_auth_events (user_id, created_at DESC);
