-- Optimistic-concurrency guard for the document store. Every write now says "I last saw version N"; if another
-- server instance (or a script) changed the row in the meantime, the write is refused instead of overwriting it.
-- Safe to run more than once. Run it BEFORE deploying the matching app version (the app falls back to unguarded
-- writes with a loud warning if the column is missing).
ALTER TABLE public.app_documents ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 0;
