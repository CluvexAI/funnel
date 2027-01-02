-- The button under a funnel video: one row per visitor and video, so a visitor is counted once. The visitor is tied to a lead through
-- video_visitor_leads (014). Times are epoch milliseconds. Accessed only with the server-side admin key; RLS is on with no policies.
CREATE TABLE IF NOT EXISTS public.video_offer_clicks (
  workspace   text   NOT NULL,
  site_id     text   NOT NULL,
  page_id     text   NOT NULL,
  node_id     text   NOT NULL,
  visitor_id  text   NOT NULL,
  funnel_id   text   NOT NULL,
  clicked_at  bigint NOT NULL,
  PRIMARY KEY (workspace, site_id, page_id, node_id, visitor_id)
);
CREATE INDEX IF NOT EXISTS video_offer_clicks_funnel_idx ON public.video_offer_clicks (workspace, funnel_id);
CREATE INDEX IF NOT EXISTS video_offer_clicks_age_idx    ON public.video_offer_clicks (clicked_at);

ALTER TABLE public.video_offer_clicks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.video_offer_clicks FROM anon, authenticated;
