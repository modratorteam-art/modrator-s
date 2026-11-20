-- History rows must not block deletions: clear the link instead.
ALTER TABLE public.intent_evaluations DROP CONSTRAINT intent_evaluations_customer_id_fkey,
  ADD CONSTRAINT intent_evaluations_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE SET NULL;
ALTER TABLE public.intent_evaluations DROP CONSTRAINT intent_evaluations_item_id_fkey,
  ADD CONSTRAINT intent_evaluations_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.catalog_items(id) ON DELETE SET NULL;
ALTER TABLE public.intent_evaluations DROP CONSTRAINT intent_evaluations_order_id_fkey,
  ADD CONSTRAINT intent_evaluations_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;
ALTER TABLE public.intent_evaluations DROP CONSTRAINT intent_evaluations_booking_id_fkey,
  ADD CONSTRAINT intent_evaluations_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;

-- Hard delete policies (owner/admin only).
CREATE POLICY "Admins delete" ON public.guidance_cards FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.customers FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.catalog_items FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.reply_drafts FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));

-- Orders / bookings: manual edit + delete for owner/admin.
CREATE POLICY "Admins update" ON public.orders FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.orders FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.order_items FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.order_items FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.bookings FOR UPDATE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.bookings FOR DELETE TO authenticated
  USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));

-- Deleted guidance cards leave an audit trail.
CREATE OR REPLACE FUNCTION public.log_guidance_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.audit_logs(workspace_id, system, actor_id, action, target, details)
  VALUES (OLD.workspace_id, OLD.system, auth.uid(), 'guidance_card.delete', OLD.id::text,
    jsonb_build_object('title', OLD.title, 'status', OLD.status, 'items', OLD.item_ids));
  RETURN OLD;
END $$;
CREATE TRIGGER guidance_audit_delete AFTER DELETE ON public.guidance_cards
  FOR EACH ROW EXECUTE FUNCTION public.log_guidance_delete();

-- A deleted item is removed from guidance card scopes; a card left with no items is switched off
-- (an empty scope means "everything", which would silently widen it).
CREATE OR REPLACE FUNCTION public.detach_deleted_item()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.guidance_cards
     SET item_ids = array_remove(item_ids, OLD.id),
         status = CASE WHEN cardinality(array_remove(item_ids, OLD.id)) = 0 AND status = 'active' THEN 'inactive' ELSE status END
   WHERE workspace_id = OLD.workspace_id AND OLD.id = ANY(item_ids);
  RETURN OLD;
END $$;
CREATE TRIGGER detach_deleted_item AFTER DELETE ON public.catalog_items
  FOR EACH ROW EXECUTE FUNCTION public.detach_deleted_item();

REVOKE EXECUTE ON FUNCTION public.log_guidance_delete() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.detach_deleted_item() FROM anon, authenticated, public;