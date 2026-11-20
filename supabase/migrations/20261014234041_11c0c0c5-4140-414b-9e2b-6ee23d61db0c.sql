CREATE TABLE public.meta_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  app_id text,
  graph_version text NOT NULL DEFAULT 'v21.0',
  public_base_url text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.meta_settings TO authenticated;
GRANT ALL ON public.meta_settings TO service_role;
ALTER TABLE public.meta_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "platform admin reads meta settings" ON public.meta_settings FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE POLICY "platform admin updates meta settings" ON public.meta_settings FOR UPDATE TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());
INSERT INTO public.meta_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TRIGGER meta_settings_updated BEFORE UPDATE ON public.meta_settings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.channel_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL UNIQUE REFERENCES public.channel_connections(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  channel public.channel_kind NOT NULL,
  ciphertext text NOT NULL,
  iv text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.channel_credentials TO service_role;
ALTER TABLE public.channel_credentials ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER channel_credentials_updated BEFORE UPDATE ON public.channel_credentials FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.meta_oauth_states (
  state text PRIMARY KEY,
  user_id uuid NOT NULL,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  redirect_uri text NOT NULL,
  user_token_ciphertext text,
  user_token_iv text,
  granted_scopes text[],
  error text,
  consumed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.meta_oauth_states TO service_role;
ALTER TABLE public.meta_oauth_states ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.channel_connections
  ADD COLUMN IF NOT EXISTS granted_scopes text[],
  ADD COLUMN IF NOT EXISTS webhook_subscribed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS connected_by uuid,
  ADD COLUMN IF NOT EXISTS connected_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS channel_connections_channel_external_uniq ON public.channel_connections(channel, external_id) WHERE external_id IS NOT NULL;