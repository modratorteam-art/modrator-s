CREATE TABLE public.architecture_action_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  conversation_id uuid,
  action_type text NOT NULL,
  idempotency_key text NOT NULL,
  mode text NOT NULL DEFAULT 'live' CHECK (mode IN ('live','sandbox')),
  status text NOT NULL DEFAULT 'done',
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key)
);
GRANT SELECT ON public.architecture_action_executions TO authenticated;
GRANT ALL ON public.architecture_action_executions TO service_role;
ALTER TABLE public.architecture_action_executions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read action executions" ON public.architecture_action_executions
  FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER trg_arch_action_exec_updated BEFORE UPDATE ON public.architecture_action_executions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE UNIQUE INDEX architecture_versions_one_published ON public.architecture_versions (workspace_id) WHERE status = 'published';