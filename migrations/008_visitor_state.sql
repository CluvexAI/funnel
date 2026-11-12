-- Per-browser state for anonymous visitors (exit-popup shown, banner dismissed, course favourites, webinar
-- session, course access token, ...). Keyed by a random id kept in an HttpOnly cookie; rows older than a year
-- are deleted by the platform cron. Accessed only with the server-side admin key.
CREATE TABLE IF NOT EXISTS public.visitor_state (
  vid        text        NOT NULL,
  key        text        NOT NULL,
  value      text        NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vid, key)
);
CREATE INDEX IF NOT EXISTS visitor_state_updated_at_idx ON public.visitor_state (updated_at);
ALTER TABLE public.visitor_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visitor_state FROM anon, authenticated;
