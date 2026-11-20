SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'pricing-sync-12h'),
  command := $cmd$
  SELECT net.http_post(
    url := 'https://project--1585081a-aaab-44f8-bd94-013f81c2ae32-dev.lovable.app/api/public/pricing/sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
      (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pricing_sync_cron_token')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$cmd$);