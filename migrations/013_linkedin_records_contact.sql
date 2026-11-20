-- Outreach LinkedIn database: the contact details the email finder and phone provider add to a captured person (never read from
-- LinkedIn), and where a row came from. Same access rules as 012: server-side admin key only, RLS on with no policies.
ALTER TABLE public.linkedin_records ADD COLUMN IF NOT EXISTS email        text NOT NULL DEFAULT '';
ALTER TABLE public.linkedin_records ADD COLUMN IF NOT EXISTS email_status text NOT NULL DEFAULT 'unknown';
ALTER TABLE public.linkedin_records ADD COLUMN IF NOT EXISTS phone        text NOT NULL DEFAULT '';
ALTER TABLE public.linkedin_records ADD COLUMN IF NOT EXISTS phone_source text NOT NULL DEFAULT '';
ALTER TABLE public.linkedin_records ADD COLUMN IF NOT EXISTS source       text NOT NULL DEFAULT 'extension';
CREATE INDEX IF NOT EXISTS linkedin_records_ws_email_idx ON public.linkedin_records (workspace, lower(email)) WHERE email <> '';
