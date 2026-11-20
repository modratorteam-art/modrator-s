CREATE TABLE public.openai_credentials (
  kind text PRIMARY KEY CHECK (kind IN ('admin','usage')),
  ciphertext text NOT NULL,
  iv text NOT NULL,
  last4 text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  last_test_at timestamptz,
  last_test_status text,
  last_test_message text
);
REVOKE ALL ON public.openai_credentials FROM anon, authenticated;
GRANT ALL ON public.openai_credentials TO service_role;
ALTER TABLE public.openai_credentials ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.billing_settings
  ADD COLUMN IF NOT EXISTS openai_chat_model text,
  ADD COLUMN IF NOT EXISTS openai_transcribe_model text;

CREATE UNIQUE INDEX IF NOT EXISTS ai_sync_one_success_per_period
  ON public.ai_provider_sync_runs (period_end) WHERE status = 'success';

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'pricing_sync_cron_token') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'pricing_sync_cron_token');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.verify_pricing_cron_token(_token text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, vault AS $$
  SELECT coalesce(length(_token) > 0, false) AND EXISTS (
    SELECT 1 FROM vault.decrypted_secrets WHERE name = 'pricing_sync_cron_token' AND decrypted_secret = _token);
$$;
REVOKE EXECUTE ON FUNCTION public.verify_pricing_cron_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_pricing_cron_token(text) TO service_role;

CREATE OR REPLACE FUNCTION public.pricing_cron_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, cron AS $$
  SELECT jsonb_build_object(
    'job', (SELECT jsonb_build_object('schedule', schedule, 'active', active) FROM cron.job WHERE jobname = 'pricing-sync-12h'),
    'runs', (SELECT coalesce(jsonb_agg(r ORDER BY r.start_time DESC), '[]'::jsonb) FROM (
      SELECT d.status, d.return_message, d.start_time FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid
      WHERE j.jobname = 'pricing-sync-12h' ORDER BY d.start_time DESC LIMIT 5) r),
    'http', (SELECT coalesce(jsonb_agg(h ORDER BY h.created DESC), '[]'::jsonb) FROM (
      SELECT status_code, left(content, 200) AS content, error_msg, created FROM net._http_response ORDER BY created DESC LIMIT 5) h)
  );
$$;
REVOKE EXECUTE ON FUNCTION public.pricing_cron_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pricing_cron_status() TO service_role;

SELECT cron.unschedule('pricing-sync-12h') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'pricing-sync-12h');
SELECT cron.schedule('pricing-sync-12h', '0 */12 * * *', $cron$
  SELECT net.http_post(
    url := 'https://project--8b546f2a-c392-435b-8062-46c4fd8118c5-dev.lovable.app/api/public/pricing/sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
      (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pricing_sync_cron_token')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$cron$);