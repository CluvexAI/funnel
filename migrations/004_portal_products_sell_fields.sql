-- 004_portal_products_sell_fields.sql
-- Store Studio plan §2 (data model): selling fields that already exist in the
-- TypeScript types + file-backed store, added to the SQL reference schema so the
-- two shapes stop drifting. Idempotent (Postgres 9.6+ supports IF NOT EXISTS on
-- ADD COLUMN).

ALTER TABLE portal_products ADD COLUMN IF NOT EXISTS compare_at_price NUMERIC(12, 2) NULL;
ALTER TABLE portal_products ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'menu_item';
ALTER TABLE portal_products ADD COLUMN IF NOT EXISTS badges JSONB NOT NULL DEFAULT '[]';
ALTER TABLE portal_products ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE portal_products ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'live';
ALTER TABLE portal_products ADD COLUMN IF NOT EXISTS ai_confidence NUMERIC(3, 2) NULL;

-- Store-level fields used by the AI agent and WhatsApp ordering (plan §2).
ALTER TABLE client_portals ADD COLUMN IF NOT EXISTS business_category TEXT NULL;
ALTER TABLE client_portals ADD COLUMN IF NOT EXISTS business_sub_type TEXT NULL;
ALTER TABLE client_portals ADD COLUMN IF NOT EXISTS whatsapp_number TEXT NULL;

-- Guardrail: products.status drives the draft → live lifecycle
-- (AI items are created as 'draft'; Save & Publish flips them to 'live').
CREATE INDEX IF NOT EXISTS idx_portal_products_status ON portal_products (portal_id, status);
