CREATE INDEX engine2_runs_conversation ON public.engine2_runs(conversation_id);
CREATE INDEX engine2_steps_workspace ON public.engine2_steps(workspace_id);
ALTER POLICY engine2_runs_read ON public.engine2_runs USING(public.is_workspace_member(workspace_id,(select auth.uid())));
ALTER POLICY engine2_steps_read ON public.engine2_steps USING(public.is_workspace_member(workspace_id,(select auth.uid())));
ALTER POLICY engine2_prompts_read ON public.engine2_prompts USING(public.is_workspace_member(workspace_id,(select auth.uid())));
ALTER POLICY engine2_prompts_insert ON public.engine2_prompts WITH CHECK(public.has_workspace_role(workspace_id,(select auth.uid()),ARRAY['owner','admin']::public.workspace_role[]));
ALTER POLICY engine2_prompts_update ON public.engine2_prompts USING(public.has_workspace_role(workspace_id,(select auth.uid()),ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK(public.has_workspace_role(workspace_id,(select auth.uid()),ARRAY['owner','admin']::public.workspace_role[]));