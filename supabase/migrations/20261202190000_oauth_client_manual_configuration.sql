-- Extend the existing outbound connection rows to also represent saved OAuth provider
-- configuration. No parallel provider/configuration table is introduced.
ALTER TABLE public.oauth_connections
  ADD COLUMN IF NOT EXISTS provider_name text,
  ADD COLUMN IF NOT EXISTS issuer_url text,
  ADD COLUMN IF NOT EXISTS metadata_url text,
  ADD COLUMN IF NOT EXISTS authorization_url text,
  ADD COLUMN IF NOT EXISTS token_url text,
  ADD COLUMN IF NOT EXISTS revocation_url text,
  ADD COLUMN IF NOT EXISTS client_id text,
  ADD COLUMN IF NOT EXISTS token_endpoint_auth_method text,
  ADD COLUMN IF NOT EXISTS pkce_method text NOT NULL DEFAULT 'S256',
  ADD COLUMN IF NOT EXISTS grant_types text[] NOT NULL DEFAULT ARRAY['authorization_code','refresh_token'],
  ADD COLUMN IF NOT EXISTS response_types text[] NOT NULL DEFAULT ARRAY['code'];

ALTER TABLE public.oauth_connection_secrets
  ALTER COLUMN access_token_ciphertext DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS client_secret_ciphertext text;

ALTER TABLE public.oauth_connections
  ADD CONSTRAINT oauth_connections_auth_method_check
    CHECK (token_endpoint_auth_method IS NULL OR token_endpoint_auth_method IN ('client_secret_basic','client_secret_post','none')),
  ADD CONSTRAINT oauth_connections_pkce_method_check
    CHECK (pkce_method = 'S256'),
  ADD CONSTRAINT oauth_connections_provider_name_check
    CHECK (provider_name IS NULL OR char_length(provider_name) BETWEEN 1 AND 120),
  ADD CONSTRAINT oauth_connections_provider_urls_check
    CHECK (
      (issuer_url IS NULL OR char_length(issuer_url) <= 2048) AND
      (metadata_url IS NULL OR char_length(metadata_url) <= 2048) AND
      (authorization_url IS NULL OR char_length(authorization_url) <= 2048) AND
      (token_url IS NULL OR char_length(token_url) <= 2048) AND
      (revocation_url IS NULL OR char_length(revocation_url) <= 2048)
    );

COMMENT ON COLUMN public.oauth_connections.provider_name IS 'User-managed outbound OAuth provider display name; NULL for legacy environment-defined integrations.';
COMMENT ON COLUMN public.oauth_connection_secrets.client_secret_ciphertext IS 'OAuth provider client secret encrypted with the server-only OAuth encryption key.';
