CREATE OR REPLACE FUNCTION public.log_flow_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  r := COALESCE(NEW, OLD);
  INSERT INTO public.audit_logs(workspace_id, system, actor_id, action, target, details)
  VALUES (r.workspace_id, r.system, auth.uid(), TG_TABLE_NAME || '.' || lower(TG_OP),
    CASE WHEN TG_TABLE_NAME = 'flows' THEN r.id::text ELSE (to_jsonb(r)->>'flow_id') END,
    jsonb_build_object('status', to_jsonb(NEW)->>'status', 'old_status', to_jsonb(OLD)->>'status', 'version', to_jsonb(NEW)->>'version', 'name', to_jsonb(NEW)->>'name'));
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.log_flow_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS flows_audit ON public.flows;
CREATE TRIGGER flows_audit AFTER INSERT OR UPDATE ON public.flows FOR EACH ROW EXECUTE FUNCTION public.log_flow_change();
DROP TRIGGER IF EXISTS flow_versions_audit ON public.flow_versions;
CREATE TRIGGER flow_versions_audit AFTER INSERT ON public.flow_versions FOR EACH ROW EXECUTE FUNCTION public.log_flow_change();