BEGIN;
ALTER TABLE public.dafter_outbox_events DROP CONSTRAINT IF EXISTS dafter_outbox_events_status_check;
ALTER TABLE public.dafter_outbox_events ADD CONSTRAINT dafter_outbox_events_status_check CHECK (status IN ('pending','processing','sent','failed'));
UPDATE public.dafter_outbox_events SET status='failed', locked_until=NULL, next_attempt_at='infinity'::timestamptz, last_error='Quarantined: verify provider acceptance before resending an expired event', updated_at=now() WHERE id='89adfb57-4b98-4936-b913-eef105b738f3' AND status IN ('pending','processing') AND (locked_until IS NULL OR locked_until <= now());
ALTER TABLE public.platform_vault ADD COLUMN IF NOT EXISTS retired_keys_ciphertext text, ADD COLUMN IF NOT EXISTS retired_keys_iv text;
REVOKE ALL ON public.platform_vault FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_vault TO service_role;
CREATE OR REPLACE FUNCTION public.rotate_platform_vault(p_expected_key text, p_new_key text, p_retired_ciphertext text, p_retired_iv text, p_patches jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE current_key text; patch jsonb; affected integer; total integer := 0; target_table text; id_column text; ct_column text; iv_column text;
BEGIN
 IF p_expected_key IS NULL OR length(p_expected_key)<32 OR p_new_key IS NULL OR length(p_new_key)<32 OR p_new_key=p_expected_key OR p_retired_ciphertext IS NULL OR p_retired_iv IS NULL OR jsonb_typeof(p_patches) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_vault_rotation' USING ERRCODE='22023'; END IF;
 SELECT master_key INTO current_key FROM public.platform_vault WHERE id=1 FOR UPDATE;
 IF current_key IS DISTINCT FROM p_expected_key THEN RAISE EXCEPTION 'vault_rotation_conflict' USING ERRCODE='40001'; END IF;
 FOR patch IN SELECT value FROM jsonb_array_elements(p_patches) LOOP
  target_table:=patch->>'table'; id_column:=patch->>'idColumn'; ct_column:=patch->>'ciphertextColumn'; iv_column:=patch->>'ivColumn';
  IF NOT (
    (target_table IN ('channel_credentials','openai_credentials') AND id_column='id' AND ct_column='ciphertext' AND iv_column='iv') OR
    (target_table='oauth_connections' AND id_column='id' AND ((ct_column='access_token_ciphertext' AND iv_column='access_token_iv') OR (ct_column='refresh_token_ciphertext' AND iv_column='refresh_token_iv'))) OR
    (target_table='platform_vault' AND id_column='id' AND ct_column='dafter_webhook_secret_ciphertext' AND iv_column='dafter_webhook_secret_iv') OR
    (target_table='meta_settings' AND id_column='id' AND ct_column IN ('app_secret_ciphertext','verify_token_ciphertext','wa_token_ciphertext','wa_verify_ciphertext') AND iv_column=replace(ct_column,'_ciphertext','_iv')) OR
    (target_table='meta_pixel_settings' AND id_column='workspace_id' AND ct_column='token_ciphertext' AND iv_column='token_iv') OR
    (target_table='meta_oauth_states' AND id_column='state' AND ct_column='user_token_ciphertext' AND iv_column='user_token_iv') OR
    (target_table='oauth_client_states' AND id_column='id' AND ct_column='code_verifier_ciphertext' AND iv_column='code_verifier_iv')
  ) THEN RAISE EXCEPTION 'invalid_vault_rotation_target' USING ERRCODE='22023'; END IF;
  EXECUTE format('UPDATE public.%I SET %I=$1,%I=$2 WHERE %I::text=$3 AND %I=$4 AND %I=$5',target_table,ct_column,iv_column,id_column,ct_column,iv_column) USING patch->>'ciphertext',patch->>'iv',patch->>'id',patch->>'oldCiphertext',patch->>'oldIv';
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'vault_rotation_conflict' USING ERRCODE='40001'; END IF;
  total:=total+affected;
 END LOOP;
 UPDATE public.platform_vault SET master_key=p_new_key,previous_master_key=NULL,retired_keys_ciphertext=p_retired_ciphertext,retired_keys_iv=p_retired_iv,updated_at=now() WHERE id=1;
 RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.rotate_platform_vault(text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rotate_platform_vault(text,text,text,text,jsonb) TO service_role;
COMMIT;