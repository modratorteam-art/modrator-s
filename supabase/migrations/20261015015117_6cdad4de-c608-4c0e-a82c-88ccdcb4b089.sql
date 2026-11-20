ALTER TABLE public.meta_settings
  ADD COLUMN IF NOT EXISTS app_secret_ciphertext text, ADD COLUMN IF NOT EXISTS app_secret_iv text, ADD COLUMN IF NOT EXISTS app_secret_last4 text, ADD COLUMN IF NOT EXISTS app_secret_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS verify_token_ciphertext text, ADD COLUMN IF NOT EXISTS verify_token_iv text, ADD COLUMN IF NOT EXISTS verify_token_last4 text, ADD COLUMN IF NOT EXISTS verify_token_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS wa_phone_number_id text, ADD COLUMN IF NOT EXISTS wa_waba_id text,
  ADD COLUMN IF NOT EXISTS wa_token_ciphertext text, ADD COLUMN IF NOT EXISTS wa_token_iv text, ADD COLUMN IF NOT EXISTS wa_token_last4 text, ADD COLUMN IF NOT EXISTS wa_token_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS wa_verify_ciphertext text, ADD COLUMN IF NOT EXISTS wa_verify_iv text, ADD COLUMN IF NOT EXISTS wa_verify_last4 text, ADD COLUMN IF NOT EXISTS wa_verify_updated_at timestamptz;
REVOKE SELECT, UPDATE ON public.meta_settings FROM authenticated;
GRANT SELECT (id, app_id, graph_version, public_base_url, updated_at, updated_by, created_at, wa_phone_number_id, wa_waba_id) ON public.meta_settings TO authenticated;
GRANT UPDATE (app_id, graph_version, public_base_url, updated_by) ON public.meta_settings TO authenticated;