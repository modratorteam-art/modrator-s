CREATE TABLE public.merge_info_entries (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  section_name TEXT NOT NULL,
  section_id TEXT NOT NULL,
  subsection_name TEXT NOT NULL DEFAULT '',
  subsection_id TEXT NOT NULL DEFAULT '',
  info_name TEXT NOT NULL,
  info_id TEXT NOT NULL,
  info_value TEXT NOT NULL,
  use_when TEXT NOT NULL DEFAULT '',
  do_not_use_when TEXT NOT NULL DEFAULT '',
  usage_conditions TEXT NOT NULL DEFAULT '',
  use_with_whom TEXT NOT NULL DEFAULT '',
  do_not_use_with_whom TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  source_method TEXT NOT NULL DEFAULT 'ثابتة',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  CONSTRAINT merge_info_entries_scope_info_id_unique UNIQUE (workspace_id, system, info_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.merge_info_entries TO authenticated;
GRANT ALL ON public.merge_info_entries TO service_role;

ALTER TABLE public.merge_info_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view workspace merge info"
ON public.merge_info_entries
FOR SELECT
TO authenticated
USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE POLICY "Owners and admins can insert workspace merge info"
ON public.merge_info_entries
FOR INSERT
TO authenticated
WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner', 'admin']::public.workspace_role[]));

CREATE POLICY "Owners and admins can update workspace merge info"
ON public.merge_info_entries
FOR UPDATE
TO authenticated
USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner', 'admin']::public.workspace_role[]))
WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner', 'admin']::public.workspace_role[]));

CREATE POLICY "Owners and admins can delete workspace merge info"
ON public.merge_info_entries
FOR DELETE
TO authenticated
USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner', 'admin']::public.workspace_role[]));

CREATE INDEX merge_info_entries_scope_idx ON public.merge_info_entries (workspace_id, system, status);

CREATE TRIGGER update_merge_info_entries_updated_at
BEFORE UPDATE ON public.merge_info_entries
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();