ALTER FUNCTION public.knowledge_table(text) SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.knowledge_record_version(text, uuid, public.business_system, uuid, jsonb, jsonb, text, uuid, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.knowledge_write(text, uuid, public.business_system, uuid, jsonb) FROM PUBLIC, anon, authenticated;
-- Approval/rollback are the only entry points; each verifies owner/admin of the record's own workspace first.
ALTER FUNCTION public.knowledge_apply_proposal(uuid, jsonb) SECURITY DEFINER;
ALTER FUNCTION public.knowledge_rollback(uuid) SECURITY DEFINER;
REVOKE EXECUTE ON FUNCTION public.knowledge_apply_proposal(uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.knowledge_rollback(uuid) FROM PUBLIC, anon;
CREATE INDEX IF NOT EXISTS km_ws_idx ON public.knowledge_messages (workspace_id);
CREATE INDEX IF NOT EXISTS kp_thread_idx ON public.knowledge_proposals (thread_id);
CREATE INDEX IF NOT EXISTS kp_ws_idx ON public.knowledge_proposals (workspace_id, status);
CREATE INDEX IF NOT EXISTS kv_ws_idx ON public.knowledge_source_versions (workspace_id);
CREATE INDEX IF NOT EXISTS ks_ws_idx ON public.knowledge_sources (workspace_id, system);