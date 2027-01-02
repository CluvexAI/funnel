-- Website funnels: how much of each uploaded video a visitor watched. One row per visitor and video; `parts` is the video cut into 100 pieces,
-- a 1 for each piece that has actually played. video_visitor_leads says which CRM lead (by the form's event id) a visitor turned into; names,
-- emails and phones stay in the CRM. Times are epoch milliseconds. Accessed only with the server-side admin key; RLS is on with no policies.
CREATE TABLE IF NOT EXISTS public.video_watches (
  workspace   text     NOT NULL,          -- 'agency' or the reseller id
  site_id     text     NOT NULL,
  page_id     text     NOT NULL,
  node_id     text     NOT NULL,
  visitor_id  text     NOT NULL,
  video_url   text     NOT NULL,          -- in the key, so a swapped video starts a fresh count
  funnel_id   text     NOT NULL,
  duration_s  integer  NOT NULL,
  parts       bit(100) NOT NULL,
  first_at    bigint   NOT NULL,
  updated_at  bigint   NOT NULL,
  PRIMARY KEY (workspace, site_id, page_id, node_id, visitor_id, video_url)
);
CREATE INDEX IF NOT EXISTS video_watches_funnel_idx  ON public.video_watches (workspace, funnel_id);
CREATE INDEX IF NOT EXISTS video_watches_updated_idx ON public.video_watches (updated_at);

CREATE TABLE IF NOT EXISTS public.video_visitor_leads (
  workspace     text   NOT NULL,
  visitor_id    text   NOT NULL,
  lead_event_id text   NOT NULL,
  linked_at     bigint NOT NULL,
  PRIMARY KEY (workspace, visitor_id, lead_event_id)
);
CREATE INDEX IF NOT EXISTS video_visitor_leads_event_idx ON public.video_visitor_leads (workspace, lead_event_id);
CREATE INDEX IF NOT EXISTS video_visitor_leads_age_idx   ON public.video_visitor_leads (linked_at);

ALTER TABLE public.video_watches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_visitor_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.video_watches FROM anon, authenticated;
REVOKE ALL ON public.video_visitor_leads FROM anon, authenticated;

-- One statement, so two reports arriving together add up instead of one erasing the other.
CREATE OR REPLACE FUNCTION public.merge_video_watch(
  p_workspace text, p_site_id text, p_page_id text, p_node_id text, p_visitor_id text, p_video_url text,
  p_funnel_id text, p_duration_s integer, p_parts text, p_now bigint
) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.video_watches AS w
    (workspace, site_id, page_id, node_id, visitor_id, video_url, funnel_id, duration_s, parts, first_at, updated_at)
  VALUES
    (p_workspace, p_site_id, p_page_id, p_node_id, p_visitor_id, p_video_url, p_funnel_id, p_duration_s, p_parts::bit(100), p_now, p_now)
  ON CONFLICT (workspace, site_id, page_id, node_id, visitor_id, video_url) DO UPDATE
    SET parts = w.parts | excluded.parts, funnel_id = excluded.funnel_id, duration_s = excluded.duration_s, updated_at = excluded.updated_at;
$$;
REVOKE ALL ON FUNCTION public.merge_video_watch(text, text, text, text, text, text, text, integer, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_video_watch(text, text, text, text, text, text, text, integer, text, bigint) TO project_admin;
