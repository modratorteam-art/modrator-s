ALTER TABLE public.guidance_cards DROP CONSTRAINT guidance_status;
ALTER TABLE public.guidance_cards ADD CONSTRAINT guidance_status CHECK (status IN ('active','inactive','archived'));
GRANT UPDATE ON public.guidance_situations TO authenticated;
CREATE POLICY "Admins update" ON public.guidance_situations FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));