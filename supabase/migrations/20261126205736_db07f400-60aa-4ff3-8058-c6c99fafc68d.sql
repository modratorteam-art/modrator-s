CREATE TABLE IF NOT EXISTS public.reply_engine_prompts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  stage SMALLINT NOT NULL CHECK (stage IN (1, 4, 6)),
  prompt TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT reply_engine_prompts_scope_stage_unique UNIQUE (workspace_id, system, stage)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reply_engine_prompts TO authenticated;
GRANT ALL ON public.reply_engine_prompts TO service_role;
ALTER TABLE public.reply_engine_prompts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view reply prompts" ON public.reply_engine_prompts FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Owners insert reply prompts" ON public.reply_engine_prompts FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Owners update reply prompts" ON public.reply_engine_prompts FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Owners delete reply prompts" ON public.reply_engine_prompts FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE OR REPLACE FUNCTION public.touch_reply_engine_prompt() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TRIGGER touch_reply_engine_prompt BEFORE UPDATE ON public.reply_engine_prompts FOR EACH ROW EXECUTE FUNCTION public.touch_reply_engine_prompt();