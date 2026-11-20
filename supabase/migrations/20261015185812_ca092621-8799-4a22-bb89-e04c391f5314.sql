CREATE TABLE public.meta_admin_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.meta_admin_audit TO authenticated;
GRANT ALL ON public.meta_admin_audit TO service_role;
ALTER TABLE public.meta_admin_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "platform admins read meta audit" ON public.meta_admin_audit FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE INDEX meta_admin_audit_created_idx ON public.meta_admin_audit (created_at DESC);

CREATE TABLE public.meta_data_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  confirmation_code text NOT NULL UNIQUE,
  meta_user_id text NOT NULL,
  status text NOT NULL DEFAULT 'received',
  connections_affected integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
GRANT ALL ON public.meta_data_requests TO service_role;
ALTER TABLE public.meta_data_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.channel_connections ADD COLUMN IF NOT EXISTS meta_user_id text;
CREATE INDEX IF NOT EXISTS channel_connections_meta_user_idx ON public.channel_connections (meta_user_id);

ALTER TABLE public.meta_settings ADD COLUMN IF NOT EXISTS wa_webhook_test_at timestamptz, ADD COLUMN IF NOT EXISTS wa_webhook_test_ok boolean, ADD COLUMN IF NOT EXISTS wa_webhook_test_error text;