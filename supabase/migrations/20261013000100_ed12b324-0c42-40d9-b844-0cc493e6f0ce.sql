
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS item_id uuid REFERENCES public.catalog_items(id) ON DELETE SET NULL;
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');

ALTER TABLE public.flows ADD COLUMN IF NOT EXISTS item_id uuid REFERENCES public.catalog_items(id) ON DELETE SET NULL;
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.flows FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');

-- Flow versions (immutable)
CREATE TABLE public.flow_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  flow_id uuid NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  version integer NOT NULL,
  definition jsonb NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (flow_id, version)
);
GRANT SELECT, INSERT ON public.flow_versions TO authenticated;
GRANT ALL ON public.flow_versions TO service_role;
ALTER TABLE public.flow_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.flow_versions FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.flow_versions FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER scope_flow BEFORE INSERT ON public.flow_versions FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('flows','flow_id');

ALTER TABLE public.flows ADD COLUMN IF NOT EXISTS current_version_id uuid REFERENCES public.flow_versions(id) ON DELETE SET NULL;

-- Engine events (dedupe)
CREATE TABLE public.engine_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  dedupe_key text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','processing','processed','failed','skipped')),
  attempts integer NOT NULL DEFAULT 0,
  error text,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, dedupe_key)
);
GRANT SELECT, INSERT, UPDATE ON public.engine_events TO authenticated;
GRANT ALL ON public.engine_events TO service_role;
ALTER TABLE public.engine_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.engine_events FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.engine_events FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members update" ON public.engine_events FOR UPDATE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER scope_conv BEFORE INSERT OR UPDATE ON public.engine_events FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.engine_events FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER upd BEFORE UPDATE ON public.engine_events FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Intent evaluations (append-only history)
CREATE TABLE public.intent_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  event_id uuid REFERENCES public.engine_events(id) ON DELETE SET NULL,
  primary_intent text,
  sub_intents jsonb NOT NULL DEFAULT '[]'::jsonb,
  alternatives jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence numeric NOT NULL DEFAULT 0,
  state text NOT NULL CHECK (state IN ('undetermined','possible','likely','confirmed')),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  missing_info jsonb NOT NULL DEFAULT '[]'::jsonb,
  conflicts jsonb NOT NULL DEFAULT '[]'::jsonb,
  previous_intent text,
  changed boolean NOT NULL DEFAULT false,
  next_intent text,
  provider text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.intent_evaluations TO authenticated;
GRANT ALL ON public.intent_evaluations TO service_role;
ALTER TABLE public.intent_evaluations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.intent_evaluations FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.intent_evaluations FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER scope_conv BEFORE INSERT ON public.intent_evaluations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');
CREATE INDEX ON public.intent_evaluations (conversation_id, created_at DESC);

-- Workflow executions
CREATE TABLE public.workflow_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  flow_id uuid NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  flow_version_id uuid NOT NULL REFERENCES public.flow_versions(id),
  status text NOT NULL CHECK (status IN ('running','waiting','paused','completed','failed')),
  current_node text,
  step_count integer NOT NULL DEFAULT 0,
  step_budget integer NOT NULL DEFAULT 50,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.workflow_executions TO authenticated;
GRANT ALL ON public.workflow_executions TO service_role;
ALTER TABLE public.workflow_executions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.workflow_executions FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.workflow_executions FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members update" ON public.workflow_executions FOR UPDATE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER scope_conv BEFORE INSERT OR UPDATE ON public.workflow_executions FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');
CREATE TRIGGER scope_flow BEFORE INSERT OR UPDATE ON public.workflow_executions FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('flows','flow_id');
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.workflow_executions FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER upd BEFORE UPDATE ON public.workflow_executions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.workflow_execution_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  execution_id uuid NOT NULL REFERENCES public.workflow_executions(id) ON DELETE CASCADE,
  event_id uuid REFERENCES public.engine_events(id) ON DELETE SET NULL,
  node_id text NOT NULL,
  node_type text NOT NULL,
  outcome text NOT NULL,
  reason text,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.workflow_execution_steps TO authenticated;
GRANT ALL ON public.workflow_execution_steps TO service_role;
ALTER TABLE public.workflow_execution_steps ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.workflow_execution_steps FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.workflow_execution_steps FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER scope_exec BEFORE INSERT ON public.workflow_execution_steps FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('workflow_executions','execution_id');

-- Reply drafts
CREATE TABLE public.reply_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  event_id uuid REFERENCES public.engine_events(id) ON DELETE SET NULL,
  intent_evaluation_id uuid REFERENCES public.intent_evaluations(id) ON DELETE SET NULL,
  execution_id uuid REFERENCES public.workflow_executions(id) ON DELETE SET NULL,
  node_id text,
  origin text NOT NULL CHECK (origin IN ('engine','manual')),
  mode text NOT NULL CHECK (mode IN ('auto','review','human','held')),
  body text NOT NULL DEFAULT '',
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  hold_reason text,
  status text NOT NULL CHECK (status IN ('draft','needs_review','approved','sent','send_failed','cancelled')),
  created_by uuid,
  approved_by uuid,
  approved_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.reply_drafts TO authenticated;
GRANT ALL ON public.reply_drafts TO service_role;
ALTER TABLE public.reply_drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.reply_drafts FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.reply_drafts FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members update" ON public.reply_drafts FOR UPDATE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER scope_conv BEFORE INSERT OR UPDATE ON public.reply_drafts FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.reply_drafts FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER upd BEFORE UPDATE ON public.reply_drafts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- No "sent" without an actual send: users may not set sent/send_failed (Phase 4 channel adapters only, via service role).
CREATE OR REPLACE FUNCTION public.guard_reply_status() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IN ('sent','send_failed') AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'reply can only be marked sent by a channel adapter';
  END IF;
  IF NEW.status = 'approved' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    NEW.approved_by := auth.uid(); NEW.approved_at := now();
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER guard_status BEFORE INSERT OR UPDATE ON public.reply_drafts FOR EACH ROW EXECUTE FUNCTION public.guard_reply_status();

-- Learning cases: allow recording from human intervention
CREATE POLICY "Members insert" ON public.learning_cases FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
GRANT INSERT ON public.learning_cases TO authenticated;
