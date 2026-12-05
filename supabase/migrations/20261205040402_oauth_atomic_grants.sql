-- Atomic authorization-code redemption and refresh-token rotation/reuse detection.
BEGIN;

ALTER TABLE public.oauth_issued_user_tokens
  ADD COLUMN token_family_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE public.oauth_issued_user_tokens
  ADD CONSTRAINT oauth_issued_user_tokens_token_family_id_key UNIQUE (token_family_id);

CREATE TABLE public.oauth_refresh_token_history (
  token_hash text PRIMARY KEY,
  token_family_id uuid NOT NULL REFERENCES public.oauth_issued_user_tokens(token_family_id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES public.oauth_clients(client_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  used_at timestamptz NOT NULL DEFAULT now(),
  reuse_detected_at timestamptz
);
ALTER TABLE public.oauth_refresh_token_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.oauth_refresh_token_history FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.oauth_refresh_token_history TO service_role;
CREATE POLICY oauth_refresh_token_history_deny_clients
  ON public.oauth_refresh_token_history FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.oauth_redeem_authorization_code(
  p_code_hash text,
  p_client_id text,
  p_redirect_uri text,
  p_code_challenge text,
  p_access_token_hash text,
  p_refresh_token_hash text,
  p_access_expires_at timestamptz,
  p_refresh_expires_at timestamptz
)
RETURNS TABLE(user_id uuid, scopes text[], token_family_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  code_row public.oauth_authorization_codes%ROWTYPE;
  family_id uuid := gen_random_uuid();
BEGIN
  UPDATE public.oauth_authorization_codes AS c
  SET used_at = pg_catalog.now()
  WHERE c.code_hash = p_code_hash
    AND c.client_id = p_client_id
    AND c.redirect_uri = p_redirect_uri
    AND c.code_challenge = p_code_challenge
    AND c.used_at IS NULL
    AND c.expires_at > pg_catalog.now()
  RETURNING c.* INTO code_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_grant';
  END IF;

  INSERT INTO public.oauth_issued_user_tokens (
    token_hash, refresh_token_hash, client_id, user_id, scopes,
    expires_at, refresh_expires_at, token_family_id
  ) VALUES (
    p_access_token_hash, p_refresh_token_hash, p_client_id, code_row.user_id,
    code_row.scopes, p_access_expires_at, p_refresh_expires_at, family_id
  );

  RETURN QUERY SELECT code_row.user_id, code_row.scopes, family_id;
END;
$$;
REVOKE ALL ON FUNCTION public.oauth_redeem_authorization_code(text, text, text, text, text, text, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oauth_redeem_authorization_code(text, text, text, text, text, text, timestamptz, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.oauth_rotate_refresh_token(
  p_refresh_token_hash text,
  p_client_id text,
  p_new_access_token_hash text,
  p_new_refresh_token_hash text,
  p_access_expires_at timestamptz,
  p_refresh_expires_at timestamptz
)
RETURNS TABLE(result text, user_id uuid, client_id text, scopes text[], token_family_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  token_row public.oauth_issued_user_tokens%ROWTYPE;
  history_row public.oauth_refresh_token_history%ROWTYPE;
BEGIN
  SELECT t.* INTO token_row
  FROM public.oauth_issued_user_tokens AS t
  WHERE t.refresh_token_hash = p_refresh_token_hash
    AND t.client_id = p_client_id
  FOR UPDATE;

  IF FOUND THEN
    IF token_row.revoked_at IS NOT NULL
       OR token_row.refresh_expires_at IS NULL
       OR token_row.refresh_expires_at <= pg_catalog.now() THEN
      RETURN QUERY SELECT 'invalid'::text, token_row.user_id, token_row.client_id, token_row.scopes, token_row.token_family_id;
      RETURN;
    END IF;

    INSERT INTO public.oauth_refresh_token_history(token_hash, token_family_id, client_id, user_id)
    VALUES (p_refresh_token_hash, token_row.token_family_id, token_row.client_id, token_row.user_id);

    UPDATE public.oauth_issued_user_tokens AS t
    SET token_hash = p_new_access_token_hash,
        refresh_token_hash = p_new_refresh_token_hash,
        expires_at = p_access_expires_at,
        refresh_expires_at = p_refresh_expires_at
    WHERE t.id = token_row.id
      AND t.refresh_token_hash = p_refresh_token_hash
      AND t.revoked_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'refresh_rotation_conflict';
    END IF;
    RETURN QUERY SELECT 'rotated'::text, token_row.user_id, token_row.client_id, token_row.scopes, token_row.token_family_id;
    RETURN;
  END IF;

  SELECT h.* INTO history_row
  FROM public.oauth_refresh_token_history AS h
  WHERE h.token_hash = p_refresh_token_hash
    AND h.client_id = p_client_id
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.oauth_refresh_token_history AS h
    SET reuse_detected_at = COALESCE(h.reuse_detected_at, pg_catalog.now())
    WHERE h.token_hash = p_refresh_token_hash;
    UPDATE public.oauth_issued_user_tokens AS t
    SET revoked_at = COALESCE(t.revoked_at, pg_catalog.now())
    WHERE t.token_family_id = history_row.token_family_id;
    RETURN QUERY SELECT 'reuse'::text, history_row.user_id, history_row.client_id, ARRAY[]::text[], history_row.token_family_id;
    RETURN;
  END IF;

  RETURN QUERY SELECT 'invalid'::text, NULL::uuid, NULL::text, ARRAY[]::text[], NULL::uuid;
END;
$$;
REVOKE ALL ON FUNCTION public.oauth_rotate_refresh_token(text, text, text, text, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oauth_rotate_refresh_token(text, text, text, text, timestamptz, timestamptz) TO service_role;

COMMIT;
