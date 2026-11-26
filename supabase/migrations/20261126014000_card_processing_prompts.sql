-- System Prompts pasted by the owner for the AI stages of guidance-card processing (2, 3, 5, 7), used verbatim.
CREATE TABLE public.card_processing_prompts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  stage SMALLINT NOT NULL CHECK (stage IN (2, 3, 5, 7)),
  prompt TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT card_processing_prompts_scope_stage_unique UNIQUE (workspace_id, system, stage)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.card_processing_prompts TO authenticated;
GRANT ALL ON public.card_processing_prompts TO service_role;
ALTER TABLE public.card_processing_prompts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view card prompts" ON public.card_processing_prompts FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Owners insert card prompts" ON public.card_processing_prompts FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Owners update card prompts" ON public.card_processing_prompts FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Owners delete card prompts" ON public.card_processing_prompts FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE TRIGGER update_card_processing_prompts_updated_at BEFORE UPDATE ON public.card_processing_prompts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
