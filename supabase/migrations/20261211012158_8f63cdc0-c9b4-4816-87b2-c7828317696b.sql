ALTER TABLE public.dafter_outbox_events ADD COLUMN IF NOT EXISTS event_payload_version integer NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS idempotency_key text, ADD COLUMN IF NOT EXISTS installation_id uuid, ADD COLUMN IF NOT EXISTS capture_transaction bigint;
UPDATE public.dafter_outbox_events SET idempotency_key='modrator:order-event:'||id::text WHERE idempotency_key IS NULL;
ALTER TABLE public.dafter_outbox_events ALTER COLUMN idempotency_key SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dafter_outbox_idempotency_idx ON public.dafter_outbox_events(idempotency_key);
DROP INDEX IF EXISTS public.dafter_outbox_pending_order_event_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS dafter_outbox_transaction_idx ON public.dafter_outbox_events(order_id,capture_transaction) WHERE capture_transaction IS NOT NULL;
CREATE TABLE public.dafter_item_mappings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 modrator_item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE, modrator_variant_id uuid REFERENCES public.item_variants(id) ON DELETE CASCADE,
 dafter_product_id text NOT NULL, dafter_variant_id text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.dafter_item_mappings TO authenticated;
GRANT ALL ON public.dafter_item_mappings TO service_role;
ALTER TABLE public.dafter_item_mappings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their Dafter catalog mappings" ON public.dafter_item_mappings FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id,(select auth.uid())));
CREATE UNIQUE INDEX dafter_mapping_identity_idx ON public.dafter_item_mappings(workspace_id,modrator_item_id,coalesce(modrator_variant_id,'00000000-0000-0000-0000-000000000000'::uuid));
CREATE OR REPLACE FUNCTION public.validate_dafter_item_mapping() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.catalog_items WHERE id=NEW.modrator_item_id AND workspace_id=NEW.workspace_id) OR (NEW.modrator_variant_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.item_variants WHERE id=NEW.modrator_variant_id AND item_id=NEW.modrator_item_id AND workspace_id=NEW.workspace_id)) THEN RAISE EXCEPTION 'mapping_scope_mismatch' USING ERRCODE='42501'; END IF;
 IF length(trim(NEW.dafter_product_id)) NOT BETWEEN 1 AND 200 OR (NEW.dafter_variant_id IS NOT NULL AND length(trim(NEW.dafter_variant_id)) NOT BETWEEN 1 AND 200) THEN RAISE EXCEPTION 'invalid_mapping_identity' USING ERRCODE='22023'; END IF;
 NEW.updated_at=now(); RETURN NEW; END $$;
CREATE TRIGGER validate_dafter_mapping BEFORE INSERT OR UPDATE ON public.dafter_item_mappings FOR EACH ROW EXECUTE FUNCTION public.validate_dafter_item_mapping();
CREATE OR REPLACE FUNCTION public.enqueue_dafter_order_event(_order_id uuid,_event_type text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE o public.orders; w public.workspaces; iid uuid; eid uuid:=gen_random_uuid(); snapshot jsonb;
BEGIN
 IF _event_type NOT IN ('order.created','order.updated','order.cancelled') THEN RAISE EXCEPTION 'invalid_event_type'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=_order_id; IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO w FROM public.workspaces WHERE id=o.workspace_id;
 SELECT id INTO iid FROM public.dafter_workspace_installations WHERE workspace_id=o.workspace_id AND status='active';
 SELECT jsonb_build_object('snapshot_version',1,'installation_id',iid,'merchant',jsonb_build_object('workspace_id',w.id,'store_name',coalesce(nullif(w.dafter_merchant_name,''),w.name),'contact_phone',w.dafter_merchant_phone),
 'order',jsonb_build_object('id',o.id,'reference',o.reference,'workspace_id',o.workspace_id,'status',o.status,'status_source',o.status_source,'total',o.total,'subtotal',o.subtotal,'shipping_amount',o.shipping_amount,'discount_amount',o.discount_amount,'recipient_name',o.recipient_name,'phone',o.phone,'shipping_address',o.shipping_address,'shipping_city',o.shipping_city,'delivery_zone_id',o.delivery_zone_id,
 'customers',(SELECT jsonb_build_object('name',c.name,'phone',c.phone,'alternate_phone',c.alternate_phone,'governorate',c.governorate,'city',c.city,'address',c.address,'landmark',c.landmark) FROM public.customers c WHERE c.id=o.customer_id AND c.workspace_id=o.workspace_id),
 'shipping_regions',(SELECT jsonb_build_object('dafter_delivery_zone_id',r.dafter_delivery_zone_id) FROM public.shipping_regions r WHERE r.id=o.delivery_zone_id AND r.workspace_id=o.workspace_id),
 'order_items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id,'item_id',l.item_id,'variant_id',l.variant_id,'quantity',l.quantity,'unit_price',l.unit_price,'unit_cost',l.unit_cost,'dafter_product_id',m.dafter_product_id,'dafter_variant_id',m.dafter_variant_id) ORDER BY l.created_at,l.id) FROM public.order_items l LEFT JOIN public.dafter_item_mappings m ON m.workspace_id=l.workspace_id AND m.modrator_item_id=l.item_id AND m.modrator_variant_id IS NOT DISTINCT FROM l.variant_id WHERE l.order_id=o.id AND l.workspace_id=o.workspace_id),'[]'::jsonb))) INTO snapshot;
 INSERT INTO public.dafter_outbox_events(id,workspace_id,order_id,event_type,payload,idempotency_key,installation_id,capture_transaction)
 VALUES(eid,o.workspace_id,o.id,CASE WHEN o.status='cancelled' THEN 'order.cancelled' ELSE _event_type END,snapshot,'modrator:order-event:'||eid::text,iid,txid_current())
 ON CONFLICT (order_id,capture_transaction) WHERE capture_transaction IS NOT NULL DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.enqueue_dafter_order_event(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_dafter_order_event(uuid,text) TO service_role;
CREATE OR REPLACE FUNCTION public.capture_dafter_order_item_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN PERFORM public.enqueue_dafter_order_event(CASE WHEN TG_OP='DELETE' THEN OLD.order_id ELSE NEW.order_id END,'order.updated'); IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;
DROP TRIGGER IF EXISTS dafter_capture_order_event ON public.orders;
CREATE CONSTRAINT TRIGGER dafter_capture_order_event AFTER INSERT OR UPDATE ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_dafter_order_event();
DROP TRIGGER IF EXISTS dafter_capture_order_item_event ON public.order_items;
CREATE CONSTRAINT TRIGGER dafter_capture_order_item_event AFTER INSERT OR UPDATE OR DELETE ON public.order_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_dafter_order_item_event();
ALTER FUNCTION public.seed_data_transfer_reference(uuid) RENAME TO seed_data_transfer_reference_internal;
REVOKE ALL ON FUNCTION public.seed_data_transfer_reference_internal(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.seed_data_transfer_reference_internal(uuid) TO service_role;
CREATE FUNCTION public.seed_data_transfer_reference(_workspace_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ BEGIN
 IF NOT public.has_workspace_role(_workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'access_denied_workspace_admin_required' USING ERRCODE='42501'; END IF;
 PERFORM public.seed_data_transfer_reference_internal(_workspace_id); END $$;
REVOKE ALL ON FUNCTION public.seed_data_transfer_reference(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.seed_data_transfer_reference(uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.seed_data_transfer_reference_for_workspace() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ BEGIN PERFORM public.seed_data_transfer_reference_internal(NEW.id); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.apply_dafter_order_status_update_v2(p_order_id uuid,p_status text,p_dafter_status text,p_collected_amount numeric,p_occurred_at timestamptz,p_payload_hash text,p_raw_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE ws uuid; iid uuid; recorded uuid; previous timestamptz; stale boolean; signed_iid text; signed_eid uuid; signed_key text;
BEGIN
 IF p_order_id IS NULL OR p_status IS NULL OR p_dafter_status IS NULL OR NOT ((p_status='shipped' AND p_dafter_status='assigned') OR (p_status='delivered' AND p_dafter_status='delivered') OR (p_status='partially_delivered' AND p_dafter_status='returned_partial') OR (p_status='returned' AND p_dafter_status='returned_full') OR (p_status='cancelled' AND p_dafter_status='cancelled')) OR p_collected_amount IS NULL OR p_collected_amount<0 OR p_collected_amount::text IN ('NaN','Infinity','-Infinity') OR p_occurred_at IS NULL OR NOT isfinite(p_occurred_at) OR p_payload_hash IS NULL OR p_payload_hash !~ '^[0-9a-f]{64}$' OR p_raw_payload IS NULL THEN RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_order_id::text,0));
 SELECT workspace_id,status_updated_at INTO ws,previous FROM public.orders WHERE id=p_order_id FOR UPDATE;
 IF ws IS NULL THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE='P0002'; END IF;
 signed_iid=p_raw_payload->>'installation_id'; signed_key=p_raw_payload->>'idempotency_key';
 IF p_raw_payload->>'event_id' IS NOT NULL THEN signed_eid=(p_raw_payload->>'event_id')::uuid; END IF;
 SELECT i.id INTO iid FROM public.dafter_workspace_installations i WHERE i.workspace_id=ws AND i.status='active' AND (signed_iid IS NULL OR i.id::text=signed_iid) AND public.has_workspace_role(ws,i.user_id,ARRAY['owner','admin']::public.workspace_role[]) AND EXISTS(SELECT 1 FROM public.oauth_connections c WHERE c.user_id=i.user_id AND c.provider='dafter' AND c.status='connected');
 IF iid IS NULL THEN RAISE EXCEPTION 'installation_not_active' USING ERRCODE='42501'; END IF;
 SELECT id INTO recorded FROM public.dafter_inbound_events WHERE order_id=p_order_id AND installation_id=iid AND (payload_hash=p_payload_hash OR (signed_eid IS NOT NULL AND event_id=signed_eid) OR (signed_key IS NOT NULL AND idempotency_key=signed_key)) LIMIT 1;
 IF recorded IS NOT NULL THEN RETURN jsonb_build_object('accepted',true,'duplicate',true,'updated',false,'order_id',p_order_id); END IF;
 IF EXISTS(SELECT 1 FROM public.dafter_inbound_events WHERE payload_hash=p_payload_hash OR (installation_id=iid AND ((signed_eid IS NOT NULL AND event_id=signed_eid) OR (signed_key IS NOT NULL AND idempotency_key=signed_key)))) THEN RAISE EXCEPTION 'event_identity_conflict' USING ERRCODE='22023'; END IF;
 stale=previous IS NOT NULL AND previous>=p_occurred_at;
 INSERT INTO public.dafter_inbound_events(order_id,workspace_id,installation_id,event_type,status,dafter_status,collected_amount,occurred_at,payload_hash,payload,event_id,idempotency_key) VALUES(p_order_id,ws,iid,'order.status_changed',p_status,p_dafter_status,p_collected_amount,p_occurred_at,p_payload_hash,p_raw_payload,signed_eid,signed_key) RETURNING id INTO recorded;
 IF NOT stale THEN UPDATE public.orders SET status=p_status::public.order_status,dafter_status=p_dafter_status,collected_amount=p_collected_amount,dafter_occurred_at=p_occurred_at,status_source='dafter',status_updated_at=p_occurred_at WHERE id=p_order_id AND workspace_id=ws; END IF;
 RETURN jsonb_build_object('accepted',true,'duplicate',false,'updated',NOT stale,'reason',CASE WHEN stale THEN 'stale_event' ELSE NULL END,'order_id',p_order_id,'workspace_id',ws,'installation_id',iid,'event_id',recorded);
END $$;
REVOKE ALL ON FUNCTION public.apply_dafter_order_status_update_v2(uuid,text,text,numeric,timestamptz,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_dafter_order_status_update_v2(uuid,text,text,numeric,timestamptz,text,jsonb) TO service_role;