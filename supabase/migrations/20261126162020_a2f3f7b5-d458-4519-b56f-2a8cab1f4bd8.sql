CREATE TABLE public.card_processing_runs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  card_id UUID NOT NULL REFERENCES public.guidance_cards(id) ON DELETE CASCADE,
  card_version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','failed')),
  stage SMALLINT NOT NULL DEFAULT 2,
  understanding JSONB,
  classified JSONB,
  match_file JSONB,
  decisions JSONB,
  execution JSONB,
  report TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.card_processing_runs TO authenticated;
GRANT ALL ON public.card_processing_runs TO service_role;
ALTER TABLE public.card_processing_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view card runs" ON public.card_processing_runs FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Owners insert card runs" ON public.card_processing_runs FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Owners update card runs" ON public.card_processing_runs FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE TRIGGER update_card_processing_runs_updated_at BEFORE UPDATE ON public.card_processing_runs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX card_processing_runs_card_idx ON public.card_processing_runs (card_id, created_at DESC);

CREATE TABLE public.merge_info_issues (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  run_id UUID REFERENCES public.card_processing_runs(id) ON DELETE SET NULL,
  card_id UUID REFERENCES public.guidance_cards(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('conflict','review')),
  old_entry_id UUID REFERENCES public.merge_info_entries(id) ON DELETE SET NULL,
  new_info JSONB NOT NULL DEFAULT '{}'::jsonb,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.merge_info_issues TO authenticated;
GRANT ALL ON public.merge_info_issues TO service_role;
ALTER TABLE public.merge_info_issues ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view merge issues" ON public.merge_info_issues FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Owners insert merge issues" ON public.merge_info_issues FOR INSERT TO authenticated
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Owners update merge issues" ON public.merge_info_issues FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Owners delete merge issues" ON public.merge_info_issues FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE TRIGGER update_merge_info_issues_updated_at BEFORE UPDATE ON public.merge_info_issues
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();