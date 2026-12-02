-- OAuth integration layer adapted from the Page Clone Package to Modrator's existing workspaces model.
-- No source data, tokens, or secrets are imported.

CREATE OR REPLACE FUNCTION public.oauth_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TABLE public.oauth_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_id text NOT NULL CHECK (char_length(app_id) BETWEEN 1 AND 64),
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  status text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected', 'needs_reauth')),
  scopes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scopes) = 'array'),
  external_account_ref text,
  token_expires_at timestamptz,
  connected_at timestamptz,
  last_refreshed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT oauth_connections_unique_workspace_app_dir UNIQUE (workspace_id, app_id, direction)
);
CREATE INDEX oauth_connections_owner_idx ON public.oauth_connections (owner_user_id, app_id);
CREATE INDEX oauth_connections_workspace_app_idx ON public.oauth_connections (workspace_id, app_id);
CREATE INDEX oauth_connections_workspace_owner_idx ON public.oauth_connections (workspace_id, owner_user_id);
GRANT SELECT ON public.oauth_connections TO authenticated;
GRANT ALL ON public.oauth_connections TO service_role;
ALTER TABLE public.oauth_connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY oauth_connections_owner_select ON public.oauth_connections FOR SELECT TO authenticated USING (owner_user_id = (select auth.uid()));
CREATE TRIGGER touch_oauth_connections_updated_at BEFORE UPDATE ON public.oauth_connections FOR EACH ROW EXECUTE FUNCTION public.oauth_touch_updated_at();

CREATE TABLE public.oauth_connection_secrets (
  connection_id uuid PRIMARY KEY REFERENCES public.oauth_connections(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  access_token_ciphertext text NOT NULL,
  refresh_token_ciphertext text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_connection_secrets_workspace_idx ON public.oauth_connection_secrets (workspace_id, owner_user_id);
CREATE INDEX oauth_connection_secrets_owner_idx ON public.oauth_connection_secrets (owner_user_id);
GRANT ALL ON public.oauth_connection_secrets TO service_role;
ALTER TABLE public.oauth_connection_secrets ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER touch_oauth_connection_secrets_updated_at BEFORE UPDATE ON public.oauth_connection_secrets FOR EACH ROW EXECUTE FUNCTION public.oauth_touch_updated_at();

CREATE TABLE public.oauth_client_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_id text NOT NULL CHECK (char_length(app_id) BETWEEN 1 AND 64),
  state_hash text NOT NULL UNIQUE CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  code_verifier_ciphertext text NOT NULL,
  redirect_uri text NOT NULL CHECK (char_length(redirect_uri) BETWEEN 1 AND 2048),
  scopes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scopes) = 'array'),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_client_states_workspace_idx ON public.oauth_client_states (workspace_id, owner_user_id);
CREATE INDEX oauth_client_states_expires_idx ON public.oauth_client_states (expires_at);
CREATE INDEX oauth_client_states_owner_idx ON public.oauth_client_states (owner_user_id);
GRANT ALL ON public.oauth_client_states TO service_role;
ALTER TABLE public.oauth_client_states ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.oauth_authorization_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_id text NOT NULL CHECK (char_length(app_id) BETWEEN 1 AND 64),
  client_id text NOT NULL CHECK (char_length(client_id) BETWEEN 1 AND 128),
  code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  redirect_uri text NOT NULL CHECK (char_length(redirect_uri) BETWEEN 1 AND 2048),
  scopes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scopes) = 'array'),
  code_challenge text NOT NULL CHECK (char_length(code_challenge) BETWEEN 43 AND 128),
  code_challenge_method text NOT NULL DEFAULT 'S256' CHECK (code_challenge_method = 'S256'),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_authorization_codes_workspace_idx ON public.oauth_authorization_codes (workspace_id, owner_user_id);
CREATE INDEX oauth_authorization_codes_expires_idx ON public.oauth_authorization_codes (expires_at);
CREATE INDEX oauth_authorization_codes_owner_idx ON public.oauth_authorization_codes (owner_user_id);
GRANT ALL ON public.oauth_authorization_codes TO service_role;
ALTER TABLE public.oauth_authorization_codes ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.oauth_server_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.oauth_connections(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_id text NOT NULL CHECK (char_length(app_id) BETWEEN 1 AND 64),
  client_id text NOT NULL CHECK (char_length(client_id) BETWEEN 1 AND 128),
  token_family_id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_code_id uuid REFERENCES public.oauth_authorization_codes(id) ON DELETE SET NULL,
  access_token_hash text NOT NULL UNIQUE CHECK (access_token_hash ~ '^[0-9a-f]{64}$'),
  refresh_token_hash text NOT NULL UNIQUE CHECK (refresh_token_hash ~ '^[0-9a-f]{64}$'),
  scopes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scopes) = 'array'),
  access_expires_at timestamptz NOT NULL,
  refresh_expires_at timestamptz NOT NULL,
  rotated_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_server_tokens_connection_idx ON public.oauth_server_tokens (connection_id);
CREATE INDEX oauth_server_tokens_family_idx ON public.oauth_server_tokens (token_family_id);
CREATE INDEX oauth_server_tokens_source_code_idx ON public.oauth_server_tokens (source_code_id);
CREATE INDEX oauth_server_tokens_workspace_idx ON public.oauth_server_tokens (workspace_id, owner_user_id);
CREATE INDEX oauth_server_tokens_owner_idx ON public.oauth_server_tokens (owner_user_id);
GRANT ALL ON public.oauth_server_tokens TO service_role;
ALTER TABLE public.oauth_server_tokens ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.oauth_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  app_id text NOT NULL CHECK (char_length(app_id) BETWEEN 1 AND 64),
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  event_type text NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 80),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_audit_events_owner_created_idx ON public.oauth_audit_events (owner_user_id, created_at DESC);
CREATE INDEX oauth_audit_events_workspace_idx ON public.oauth_audit_events (workspace_id, owner_user_id);
CREATE INDEX oauth_audit_events_actor_idx ON public.oauth_audit_events (actor_user_id);
GRANT SELECT ON public.oauth_audit_events TO authenticated;
GRANT ALL ON public.oauth_audit_events TO service_role;
ALTER TABLE public.oauth_audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY oauth_audit_events_owner_select ON public.oauth_audit_events FOR SELECT TO authenticated USING (owner_user_id = (select auth.uid()));

-- Explicit deny policies: secrets, authorization state, codes, and token hashes are server-only.
CREATE POLICY oauth_connection_secrets_deny_client ON public.oauth_connection_secrets FOR ALL TO authenticated USING (false) WITH CHECK (false);
CREATE POLICY oauth_client_states_deny_client ON public.oauth_client_states FOR ALL TO authenticated USING (false) WITH CHECK (false);
CREATE POLICY oauth_authorization_codes_deny_client ON public.oauth_authorization_codes FOR ALL TO authenticated USING (false) WITH CHECK (false);
CREATE POLICY oauth_server_tokens_deny_client ON public.oauth_server_tokens FOR ALL TO authenticated USING (false) WITH CHECK (false);

CREATE TABLE public.oauth_server_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id text NOT NULL UNIQUE CHECK (app_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  client_id text NOT NULL UNIQUE CHECK (char_length(client_id) BETWEEN 1 AND 128),
  secret_hash text CHECK (secret_hash IS NULL OR secret_hash ~ '^[0-9a-f]{64}$'),
  secret_ciphertext text,
  redirect_uris text[] NOT NULL CHECK (cardinality(redirect_uris) BETWEEN 1 AND 20),
  allowed_scopes text[] NOT NULL CHECK (cardinality(allowed_scopes) BETWEEN 1 AND 5),
  is_active boolean NOT NULL DEFAULT true,
  is_public boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_secret_rotated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT oauth_server_clients_secret_mode_check CHECK ((is_public AND secret_hash IS NULL AND secret_ciphertext IS NULL) OR (NOT is_public AND secret_hash IS NOT NULL AND secret_ciphertext IS NOT NULL))
);
CREATE INDEX oauth_server_clients_active_idx ON public.oauth_server_clients (client_id) WHERE is_active;
ALTER TABLE public.oauth_server_clients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oauth_server_clients FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.oauth_server_clients TO service_role;
CREATE POLICY oauth_server_clients_deny_client ON public.oauth_server_clients FOR ALL TO authenticated USING (false) WITH CHECK (false);
CREATE TRIGGER touch_oauth_server_clients_updated_at BEFORE UPDATE ON public.oauth_server_clients FOR EACH ROW EXECUTE FUNCTION public.oauth_touch_updated_at();
