-- AI Ads Portal accounts: the sign-up profile (person, business profile, niche), sign-in credentials and the saved
-- "Inserts" (business default values + custom insert) that personalise ads. One row per account.
-- Accessed only with the server-side admin key (RLS on, no policies, nothing granted to anon/authenticated).
-- `workspace` is the reseller workspace id ('agency' for the agency's own workspace); email is unique inside it.
CREATE TABLE IF NOT EXISTS public.ai_ads_accounts (
  id                     text        PRIMARY KEY,
  workspace              text        NOT NULL DEFAULT 'agency',
  owner_user_id          text        NOT NULL,
  first_name             text        NOT NULL,
  last_name              text        NOT NULL DEFAULT '',
  email                  text        NOT NULL,
  phone                  text        NOT NULL,
  country                text        NOT NULL DEFAULT 'in',
  -- scrypt hash (never the password). NULL on accounts that still have to set one via "Forgot password".
  pw_hash          text,
  pw_reset_at      timestamptz,
  -- Business profile (sign-up step 2)
  business_name          text        NOT NULL,
  business_niche         text        NOT NULL,
  business_location      text        NOT NULL,
  business_street        text        NOT NULL,
  business_suite         text        NOT NULL DEFAULT '',
  business_city          text        NOT NULL,
  business_zip           text        NOT NULL,
  business_state         text        NOT NULL DEFAULT '',
  business_phone_country text        NOT NULL DEFAULT 'in',
  business_phone         text        NOT NULL,
  -- Inserts tab (NULL until edited; the app derives defaults from the profile above)
  inserts                jsonb,
  sign_in_count          integer     NOT NULL DEFAULT 0,
  last_sign_in_at        timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_ads_accounts_workspace_email_key UNIQUE (workspace, email)
);
CREATE INDEX IF NOT EXISTS ai_ads_accounts_owner_idx ON public.ai_ads_accounts (workspace, owner_user_id);
ALTER TABLE public.ai_ads_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_ads_accounts FROM anon, authenticated;
