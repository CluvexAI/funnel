-- Server-side document store: one row per former .data/*.json store (booking, courses, payments, ...).
-- Accessed only with the server-side admin API key; RLS is on with no policies so anon/user clients see nothing.
CREATE TABLE IF NOT EXISTS public.app_documents (
  key        text PRIMARY KEY,
  doc        jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_documents FROM anon, authenticated;
