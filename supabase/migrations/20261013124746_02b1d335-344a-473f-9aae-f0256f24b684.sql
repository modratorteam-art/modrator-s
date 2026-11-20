CREATE TABLE public.workspace_knowledge (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id),
  system public.business_system NOT NULL,
  kind public.knowledge_kind NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  keywords text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_knowledge_scope_idx ON public.workspace_knowledge(workspace_id, system, active);
GRANT SELECT, INSERT, UPDATE ON public.workspace_knowledge TO authenticated;
GRANT ALL ON public.workspace_knowledge TO service_role;
ALTER TABLE public.workspace_knowledge ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.workspace_knowledge FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.workspace_knowledge FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.workspace_knowledge FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.workspace_knowledge FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.workspace_knowledge FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE OR REPLACE FUNCTION public.log_knowledge_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.audit_logs(workspace_id, system, actor_id, action, target, details)
  VALUES (NEW.workspace_id, NEW.system, auth.uid(), 'workspace_knowledge.' || lower(TG_OP), NEW.id::text,
    jsonb_build_object('title', NEW.title, 'kind', NEW.kind, 'active', NEW.active,
      'old_active', CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD.active) ELSE NULL END));
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.log_knowledge_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER knowledge_audit AFTER INSERT OR UPDATE ON public.workspace_knowledge FOR EACH ROW EXECUTE FUNCTION public.log_knowledge_change();