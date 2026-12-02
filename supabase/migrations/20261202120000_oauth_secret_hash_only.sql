-- OAuth client secrets are one-time credentials: retain only a verifier hash.
ALTER TABLE public.oauth_server_clients
  DROP CONSTRAINT IF EXISTS oauth_server_clients_secret_mode_check;

-- Existing clients keep their client_id and secret_hash; their external secret remains valid.
UPDATE public.oauth_server_clients
SET secret_ciphertext = NULL
WHERE secret_ciphertext IS NOT NULL;

ALTER TABLE public.oauth_server_clients
  ADD CONSTRAINT oauth_server_clients_secret_mode_check CHECK (
    (is_public AND secret_hash IS NULL AND secret_ciphertext IS NULL)
    OR (NOT is_public AND secret_hash IS NOT NULL AND secret_ciphertext IS NULL)
  );
