-- Permanently remove partner-app OAuth and Store API. Meta/Facebook/Messenger/WhatsApp
-- resources and the shared public.platform_vault master key are intentionally preserved.
BEGIN;

DROP TABLE IF EXISTS public.oauth_partner_provider_secrets CASCADE;
DROP TABLE IF EXISTS public.oauth_server_tokens CASCADE;
DROP TABLE IF EXISTS public.oauth_connection_secrets CASCADE;
DROP TABLE IF EXISTS public.oauth_authorization_codes CASCADE;
DROP TABLE IF EXISTS public.oauth_connections CASCADE;
DROP TABLE IF EXISTS public.oauth_client_states CASCADE;
DROP TABLE IF EXISTS public.oauth_server_clients CASCADE;
DROP TABLE IF EXISTS public.oauth_partner_providers CASCADE;
DROP TABLE IF EXISTS public.oauth_audit_events CASCADE;
DROP TABLE IF EXISTS public.api_logs CASCADE;
DROP TABLE IF EXISTS public.api_settings CASCADE;

DROP FUNCTION IF EXISTS public.oauth_encryption_key_ready() CASCADE;
DROP FUNCTION IF EXISTS public.oauth_ensure_encryption_key() CASCADE;
DROP FUNCTION IF EXISTS public.oauth_get_encryption_key() CASCADE;
DROP FUNCTION IF EXISTS public.oauth_touch_updated_at() CASCADE;
DROP FUNCTION IF EXISTS public.touch_oauth_partner_provider_updated_at() CASCADE;

DELETE FROM vault.secrets
WHERE name = 'modrator_oauth_token_encryption_key';

COMMIT;
