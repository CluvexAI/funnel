-- Agent Configuration Center: tables for the BUSY, queried data (hybrid option). NOT APPLIED. Review it, apply it to a staging copy of
-- the InsForge project first, and apply it to the live project only on an explicit go-ahead. Nothing in the app depends on it yet:
-- the app keeps using the "agent-config" and "agent-runs" documents (lib/agents/store.ts) until the switch-over below is done.
--
-- What moves: runs, test runs, suggestions and approvals (they grow, and are asked "by agent, by date, by cost").
-- What stays as documents: the registry, versions, files, guardrails, tiers, connectors, memory, schedules and tests (small, read by id).
--
-- Switch-over (after approval): 1) apply this file; 2) write new runs to both stores for a short period; 3) backfill the history from
-- the "agent-runs" document; 4) move the reads (Performance tab, registry, spend caps) to these tables; 5) remove the old writes.
-- Times are epoch milliseconds, like the rest of the app. Accessed only with the server-side admin key: RLS is on with no policies,
-- so anon and signed-in browser clients can read and write nothing. Run inputs and outputs are already redacted of secrets by the app.

CREATE TABLE IF NOT EXISTS public.agent_runs (
  id            text    PRIMARY KEY,
  agent         text    NOT NULL,
  version_id    text,
  version_n     integer,
  at            bigint  NOT NULL,
  input         text    NOT NULL DEFAULT '',
  output        text    NOT NULL DEFAULT '',
  ok            boolean NOT NULL DEFAULT true,
  engine        text    NOT NULL CHECK (engine IN ('claude', 'fallback', 'rules')),
  model         text    NOT NULL DEFAULT '',
  tokens_in     integer NOT NULL DEFAULT 0 CHECK (tokens_in >= 0),
  tokens_out    integer NOT NULL DEFAULT 0 CHECK (tokens_out >= 0),
  cost_usd      numeric(12, 6) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  latency_ms    integer NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
  tier_outcome  text    NOT NULL DEFAULT 'n/a' CHECK (tier_outcome IN ('automated', 'queued', 'human_approved', 'blocked', 'n/a')),
  fallback      boolean NOT NULL DEFAULT false,
  rating        text    CHECK (rating IN ('up', 'down')),
  edited        boolean NOT NULL DEFAULT false,
  outcome       text    NOT NULL DEFAULT '',
  source        text    NOT NULL DEFAULT 'run' CHECK (source IN ('run', 'test', 'improve'))
);
CREATE INDEX IF NOT EXISTS agent_runs_agent_at_idx ON public.agent_runs (agent, at DESC);
CREATE INDEX IF NOT EXISTS agent_runs_at_idx ON public.agent_runs (at DESC);

CREATE TABLE IF NOT EXISTS public.agent_test_runs (
  id          text    PRIMARY KEY,
  agent       text    NOT NULL,
  version_id  text,
  version_n   integer,
  at          bigint  NOT NULL,
  total       integer NOT NULL CHECK (total >= 0),
  passed      integer NOT NULL CHECK (passed >= 0 AND passed <= total),
  mode        text    NOT NULL CHECK (mode IN ('model', 'fallback', 'skipped')),
  results     jsonb   NOT NULL DEFAULT '[]'::jsonb,
  cost_usd    numeric(12, 6) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0)
);
CREATE INDEX IF NOT EXISTS agent_test_runs_agent_at_idx ON public.agent_test_runs (agent, at DESC);

CREATE TABLE IF NOT EXISTS public.agent_suggestions (
  id                   text    PRIMARY KEY,
  agent                text    NOT NULL,
  source               text    NOT NULL CHECK (source IN ('runs', 'tests', 'rejections', 'manual')),
  target               text    NOT NULL CHECK (target IN ('role', 'instructions', 'file')),
  file_path            text    NOT NULL DEFAULT '',
  file_kind            text,
  before_text          text    NOT NULL DEFAULT '',
  after_text           text    NOT NULL DEFAULT '',
  rationale            text    NOT NULL DEFAULT '',
  evidence_run_ids     text[]  NOT NULL DEFAULT '{}',
  status               text    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at           bigint  NOT NULL,
  decided_at           bigint,
  reviewer             text    NOT NULL DEFAULT '',
  decision_note        text    NOT NULL DEFAULT '',
  resulting_version_n   integer
);
CREATE INDEX IF NOT EXISTS agent_suggestions_agent_status_idx ON public.agent_suggestions (agent, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.agent_approvals (
  id          text    PRIMARY KEY,
  agent       text    NOT NULL,
  action      text    NOT NULL,
  detail      text    NOT NULL DEFAULT '',
  status      text    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  at          bigint  NOT NULL,
  decided_by  text    NOT NULL DEFAULT '',
  decided_at  bigint
);
CREATE INDEX IF NOT EXISTS agent_approvals_agent_status_idx ON public.agent_approvals (agent, status, at DESC);

ALTER TABLE public.agent_runs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_test_runs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_approvals   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_runs        FROM anon, authenticated;
REVOKE ALL ON public.agent_test_runs   FROM anon, authenticated;
REVOKE ALL ON public.agent_suggestions FROM anon, authenticated;
REVOKE ALL ON public.agent_approvals   FROM anon, authenticated;
