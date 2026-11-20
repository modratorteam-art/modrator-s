CREATE TABLE public.guidance_situations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id),
  system public.business_system NOT NULL,
  name text NOT NULL,
  normalized_name text NOT NULL,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, system, normalized_name)
);
GRANT SELECT, INSERT ON public.guidance_situations TO authenticated;
GRANT ALL ON public.guidance_situations TO service_role;
ALTER TABLE public.guidance_situations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.guidance_situations FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.guidance_situations FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));

CREATE TABLE public.guidance_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id),
  system public.business_system NOT NULL,
  situation_ids uuid[] NOT NULL DEFAULT '{}',
  kind text NOT NULL DEFAULT 'intent',
  item_ids uuid[] NOT NULL DEFAULT '{}',
  do_text text NOT NULL DEFAULT '',
  dont_text text NOT NULL DEFAULT '',
  resolve_text text,
  status text NOT NULL DEFAULT 'active',
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guidance_kind CHECK (kind IN ('intent','action')),
  CONSTRAINT guidance_status CHECK (status IN ('active','archived'))
);
GRANT SELECT, INSERT, UPDATE ON public.guidance_cards TO authenticated;
GRANT ALL ON public.guidance_cards TO service_role;
ALTER TABLE public.guidance_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.guidance_cards FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.guidance_cards FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.guidance_cards FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.guidance_cards FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.guidance_cards FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE OR REPLACE FUNCTION public.log_guidance_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.audit_logs(workspace_id, system, actor_id, action, target, details)
  VALUES (NEW.workspace_id, NEW.system, auth.uid(), 'guidance_card.' || lower(TG_OP), NEW.id::text,
    jsonb_build_object('status', NEW.status, 'kind', NEW.kind, 'items', NEW.item_ids, 'situations', NEW.situation_ids));
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.log_guidance_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guidance_audit AFTER INSERT OR UPDATE ON public.guidance_cards FOR EACH ROW EXECUTE FUNCTION public.log_guidance_change();

CREATE TABLE public.guidance_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id),
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id),
  event_id uuid REFERENCES public.engine_events(id),
  path text NOT NULL,
  path_reason text,
  general_intent text,
  message_intent text,
  card_ids uuid[] NOT NULL DEFAULT '{}',
  data_needed jsonb NOT NULL DEFAULT '[]',
  data_status jsonb NOT NULL DEFAULT '{}',
  decision jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.guidance_decisions TO authenticated;
GRANT ALL ON public.guidance_decisions TO service_role;
ALTER TABLE public.guidance_decisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.guidance_decisions FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.guidance_decisions FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
ALTER TABLE public.intent_evaluations ADD COLUMN IF NOT EXISTS general_intent text, ADD COLUMN IF NOT EXISTS message_intent text;