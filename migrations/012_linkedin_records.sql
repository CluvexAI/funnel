-- Outreach: the LinkedIn database. One row per person or company captured from LinkedIn with the browser extension, kept PER WORKSPACE
-- (a reseller only ever reads and searches their own captures; nothing is pooled across customers). Every filter in the Outreach
-- "Search prospects" form is a real column here, so searching is SQL rather than reading a document. Accessed only with the
-- server-side admin key; RLS is on with no policies, so anon / signed-in browser clients can read and write nothing.
-- Times are epoch milliseconds, like the rest of the app. `skills` and `specialities` are "A|B|C" text searched with ILIKE.
CREATE TABLE IF NOT EXISTS public.linkedin_records (
  id               text    PRIMARY KEY,
  workspace        text    NOT NULL,                      -- 'agency' or the reseller id
  kind             text    NOT NULL CHECK (kind IN ('person', 'company')),
  linkedin_url     text    NOT NULL,
  first_name       text    NOT NULL DEFAULT '',
  last_name        text    NOT NULL DEFAULT '',
  headline         text    NOT NULL DEFAULT '',
  title            text    NOT NULL DEFAULT '',
  company          text    NOT NULL DEFAULT '',
  domain           text    NOT NULL DEFAULT '',
  location         text    NOT NULL DEFAULT '',
  industry         text    NOT NULL DEFAULT '',
  management_level text    NOT NULL DEFAULT '',
  department       text    NOT NULL DEFAULT '',
  company_size     text    NOT NULL DEFAULT '',
  revenue          bigint,
  founded          integer,
  skills           text    NOT NULL DEFAULT '',
  specialities     text    NOT NULL DEFAULT '',
  captured_at      bigint  NOT NULL,
  updated_at       bigint  NOT NULL,
  UNIQUE (workspace, linkedin_url)
);
CREATE INDEX IF NOT EXISTS linkedin_records_ws_kind_idx     ON public.linkedin_records (workspace, kind, captured_at DESC);
CREATE INDEX IF NOT EXISTS linkedin_records_ws_industry_idx ON public.linkedin_records (workspace, industry);
CREATE INDEX IF NOT EXISTS linkedin_records_ws_size_idx     ON public.linkedin_records (workspace, company_size);
CREATE INDEX IF NOT EXISTS linkedin_records_ws_level_idx    ON public.linkedin_records (workspace, management_level);
CREATE INDEX IF NOT EXISTS linkedin_records_ws_company_idx  ON public.linkedin_records (workspace, lower(company));

ALTER TABLE public.linkedin_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.linkedin_records FROM anon, authenticated;
