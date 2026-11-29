GRANT UPDATE ON public.reply_conditions TO authenticated;
CREATE POLICY "members edit reply conditions" ON public.reply_conditions FOR UPDATE TO authenticated USING (public.is_workspace_member(workspace_id,(SELECT auth.uid()))) WITH CHECK (public.is_workspace_member(workspace_id,(SELECT auth.uid())) AND category IN ('customer','product','order','conversation','told','quantity') AND length(btrim(label)) BETWEEN 1 AND 300);
CREATE TRIGGER reply_conditions_lock_scope BEFORE UPDATE ON public.reply_conditions FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='guidance_cards_v2') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.guidance_cards_v2; END IF;
IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='reply_conditions') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.reply_conditions; END IF;
END $$;