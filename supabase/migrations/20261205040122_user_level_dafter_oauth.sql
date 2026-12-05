-- User-level OAuth for Dafter <-> Modrator.
-- Provider-app secrets, authorization codes, client PKCE state, and user tokens
-- are service-role-only. The browser never reads OAuth token ciphertext or hashes.
BEGIN;

CREATE TABLE public.oauth_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'dafter' CHECK (provider = 'dafter'),
  access_token_ciphertext text NOT NULL,
  access_token_iv text NOT NULL,
  refresh_token_ciphertext text,
  refresh_token_iv text,
  token_type text NOT NULL DEFAULT 'Bearer',
  scopes text[] NOT NULL DEFAULT '{}',
  expires_at timestamptz,
  remote_account_id text,
  remote_account_label text,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'expired', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider),
  CHECK ((refresh_token_ciphertext IS NULL) = (refresh_token_iv IS NULL))
);
CREATE INDEX idx_oauth_conn_user ON public.oauth_connections(user_id);

CREATE TABLE public.oauth_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id text NOT NULL UNIQUE,
  client_secret_hash text NOT NULL,
  client_secret_last4 text NOT NULL,
  name text NOT NULL,
  redirect_uris text[] NOT NULL,
  allowed_scopes text[] NOT NULL DEFAULT ARRAY['user:profile']::text[],
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(redirect_uris) > 0),
  CHECK (allowed_scopes <@ ARRAY['user:profile']::text[])
);
CREATE INDEX idx_oauth_clients_active ON public.oauth_clients(is_active) WHERE is_active;

CREATE TABLE public.oauth_authorization_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash text NOT NULL UNIQUE,
  client_id text NOT NULL REFERENCES public.oauth_clients(client_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  scopes text[] NOT NULL,
  code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_oauth_auth_codes_expiry ON public.oauth_authorization_codes(expires_at);
CREATE INDEX idx_oauth_auth_codes_user ON public.oauth_authorization_codes(user_id);

CREATE TABLE public.oauth_issued_user_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  refresh_token_hash text UNIQUE,
  client_id text NOT NULL REFERENCES public.oauth_clients(client_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scopes text[] NOT NULL,
  expires_at timestamptz NOT NULL,
  refresh_expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_oauth_issued_tokens_user ON public.oauth_issued_user_tokens(user_id);
CREATE INDEX idx_oauth_issued_tokens_expiry ON public.oauth_issued_user_tokens(expires_at);

-- Short-lived client-flow state and the encrypted PKCE verifier used by the Dafter token exchange.
CREATE TABLE public.oauth_client_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_verifier_ciphertext text NOT NULL,
  code_verifier_iv text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_oauth_client_states_expiry ON public.oauth_client_states(expires_at);

CREATE OR REPLACE FUNCTION public.oauth_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.oauth_touch_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER oauth_connections_touch_updated_at
BEFORE UPDATE ON public.oauth_connections
FOR EACH ROW EXECUTE FUNCTION public.oauth_touch_updated_at();
CREATE TRIGGER oauth_clients_touch_updated_at
BEFORE UPDATE ON public.oauth_clients
FOR EACH ROW EXECUTE FUNCTION public.oauth_touch_updated_at();

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'oauth_connections',
    'oauth_clients',
    'oauth_authorization_codes',
    'oauth_issued_user_tokens',
    'oauth_client_states'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      t || '_deny_clients', t
    );
  END LOOP;
END;
$$;

COMMIT;
