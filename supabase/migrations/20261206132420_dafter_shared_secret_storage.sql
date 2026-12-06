BEGIN;

ALTER TABLE public.platform_vault
  ADD COLUMN IF NOT EXISTS dafter_webhook_secret_ciphertext text,
  ADD COLUMN IF NOT EXISTS dafter_webhook_secret_iv text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.platform_vault'::regclass
      AND conname = 'platform_vault_dafter_secret_box_check'
  ) THEN
    ALTER TABLE public.platform_vault
      ADD CONSTRAINT platform_vault_dafter_secret_box_check
      CHECK ((dafter_webhook_secret_ciphertext IS NULL) = (dafter_webhook_secret_iv IS NULL));
  END IF;
END;
$$;

COMMENT ON COLUMN public.platform_vault.dafter_webhook_secret_ciphertext IS
  'Encrypted shared Modrator-Dafter webhook secret; plaintext is never stored.';
COMMENT ON COLUMN public.platform_vault.dafter_webhook_secret_iv IS
  'IV for the encrypted shared Modrator-Dafter webhook secret.';

GRANT UPDATE ON public.platform_vault TO service_role;

COMMIT;
