CREATE OR REPLACE FUNCTION public.save_dafter_item_mapping(_workspace_id uuid, _item_id uuid, _variant_id uuid, _product_id text, _external_variant_id text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE mapping_id uuid;
BEGIN
 IF NOT public.has_workspace_role(_workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'access_denied_workspace_admin_required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.catalog_items WHERE id=_item_id AND workspace_id=_workspace_id) OR (_variant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.item_variants WHERE id=_variant_id AND item_id=_item_id AND workspace_id=_workspace_id)) THEN RAISE EXCEPTION 'mapping_scope_mismatch' USING ERRCODE='42501'; END IF;
 IF _product_id IS NULL THEN
 DELETE FROM public.dafter_item_mappings WHERE workspace_id=_workspace_id AND modrator_item_id=_item_id AND modrator_variant_id IS NOT DISTINCT FROM _variant_id;
 RETURN NULL;
 END IF;
 IF length(btrim(_product_id)) NOT BETWEEN 1 AND 200 OR (_external_variant_id IS NOT NULL AND length(btrim(_external_variant_id)) NOT BETWEEN 1 AND 200) THEN RAISE EXCEPTION 'invalid_mapping_identity' USING ERRCODE='22023'; END IF;
 INSERT INTO public.dafter_item_mappings(workspace_id,modrator_item_id,modrator_variant_id,dafter_product_id,dafter_variant_id)
 VALUES(_workspace_id,_item_id,_variant_id,btrim(_product_id),CASE WHEN _external_variant_id IS NULL THEN NULL ELSE btrim(_external_variant_id) END)
 ON CONFLICT (workspace_id,modrator_item_id,(coalesce(modrator_variant_id,'00000000-0000-0000-0000-000000000000'::uuid))) DO UPDATE SET dafter_product_id=EXCLUDED.dafter_product_id,dafter_variant_id=EXCLUDED.dafter_variant_id,updated_at=now() RETURNING id INTO mapping_id;
 RETURN mapping_id;
END $$;
REVOKE ALL ON FUNCTION public.save_dafter_item_mapping(uuid,uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_dafter_item_mapping(uuid,uuid,uuid,text,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.backfill_dafter_order_events(_workspace_id uuid,_limit integer DEFAULT 100) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE o record; captured integer:=0;
BEGIN
 IF NOT public.has_workspace_role(_workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'access_denied_workspace_admin_required' USING ERRCODE='42501'; END IF;
 IF _limit IS NULL OR _limit NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid_backfill_limit' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dafter_workspace_installations i WHERE i.workspace_id=_workspace_id AND i.status='active' AND public.has_workspace_role(_workspace_id,i.user_id,ARRAY['owner','admin']::public.workspace_role[]) AND EXISTS(SELECT 1 FROM public.oauth_connections c WHERE c.user_id=i.user_id AND c.provider='dafter' AND c.status='connected')) THEN RAISE EXCEPTION 'installation_not_active' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('dafter-backfill:'||_workspace_id::text,0));
 FOR o IN SELECT id,status FROM public.orders WHERE workspace_id=_workspace_id AND status_source IS DISTINCT FROM 'dafter' AND NOT EXISTS(SELECT 1 FROM public.dafter_outbox_events e WHERE e.order_id=orders.id) ORDER BY id LIMIT _limit FOR UPDATE SKIP LOCKED LOOP
 PERFORM public.enqueue_dafter_order_event(o.id,CASE WHEN o.status='cancelled' THEN 'order.cancelled' ELSE 'order.created' END);
 captured:=captured+1;
 END LOOP;
 RETURN captured;
END $$;
REVOKE ALL ON FUNCTION public.backfill_dafter_order_events(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.backfill_dafter_order_events(uuid,integer) TO authenticated;