CREATE TABLE public.api_settings (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  key_hash text UNIQUE,
  key_last4 text,
  signing_ciphertext text,
  signing_iv text,
  external_name text,
  external_url text,
  external_token_ciphertext text,
  external_token_iv text,
  external_token_last4 text,
  external_events text[] NOT NULL DEFAULT '{}',
  external_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.api_settings TO service_role;
ALTER TABLE public.api_settings ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER api_settings_updated BEFORE UPDATE ON public.api_settings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.api_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  method text NOT NULL,
  target text NOT NULL,
  status_code integer,
  ok boolean NOT NULL DEFAULT false,
  request jsonb,
  response jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_logs_ws_dir_idx ON public.api_logs (workspace_id, direction, created_at DESC);
GRANT SELECT ON public.api_logs TO authenticated;
GRANT ALL ON public.api_logs TO service_role;
ALTER TABLE public.api_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read api logs" ON public.api_logs FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, (select auth.uid())));