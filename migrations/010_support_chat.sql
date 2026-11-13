-- Technical Support chat (resellers <-> the admin technical team). One row per conversation plus one row per message, so a
-- new message is an INSERT and can never overwrite another one (the old store kept the whole chat in a single JSON document).
-- Times are epoch milliseconds, like the rest of the app. Accessed only with the server-side admin key; RLS is on with no
-- policies, so anon / signed-in browser clients can read and write nothing.
CREATE TABLE IF NOT EXISTS public.support_threads (
  reseller_id     text   PRIMARY KEY,
  name            text   NOT NULL DEFAULT '',
  email           text   NOT NULL DEFAULT '',
  status          text   NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  admin_unread    integer NOT NULL DEFAULT 0,
  reseller_unread integer NOT NULL DEFAULT 0,
  last_from       text   CHECK (last_from IN ('reseller', 'admin')),
  last_text       text   NOT NULL DEFAULT '',
  last_at         bigint NOT NULL DEFAULT 0,
  message_count   integer NOT NULL DEFAULT 0,
  created_at      bigint NOT NULL,
  updated_at      bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS support_threads_updated_idx ON public.support_threads (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id          text   PRIMARY KEY,
  reseller_id text   NOT NULL REFERENCES public.support_threads (reseller_id) ON DELETE CASCADE,
  from_side   text   NOT NULL CHECK (from_side IN ('reseller', 'admin')),
  author      text   NOT NULL DEFAULT '',
  body        text   NOT NULL,
  at          bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS support_messages_thread_at_idx ON public.support_messages (reseller_id, at);

ALTER TABLE public.support_threads  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_threads  FROM anon, authenticated;
REVOKE ALL ON public.support_messages FROM anon, authenticated;
