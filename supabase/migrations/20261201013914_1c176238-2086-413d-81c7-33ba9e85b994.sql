ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS discount_amount numeric(12,2) NOT NULL DEFAULT 0;

CREATE TABLE public.sales_offers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 system public.business_system NOT NULL,
 title text NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 120),
 details text NOT NULL DEFAULT '' CHECK (length(details) <= 2000),
 discount_percent numeric(5,2) CHECK (discount_percent IS NULL OR (discount_percent > 0 AND discount_percent <= 90)),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.sales_offers TO authenticated;
GRANT ALL ON public.sales_offers TO service_role;
ALTER TABLE public.sales_offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY offers_read ON public.sales_offers FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id,auth.uid()));
CREATE POLICY offers_insert ON public.sales_offers FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY offers_update ON public.sales_offers FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK (public.has_workspace_role(workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY offers_delete ON public.sales_offers FOR DELETE TO authenticated USING (public.has_workspace_role(workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]));
CREATE INDEX sales_offers_ws ON public.sales_offers(workspace_id);
CREATE TRIGGER sales_offers_scope BEFORE INSERT OR UPDATE ON public.sales_offers FOR EACH ROW EXECUTE FUNCTION public.validate_store_scope();
CREATE TRIGGER sales_offers_updated BEFORE UPDATE ON public.sales_offers FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE FUNCTION public.manage_runtime_order(_ws uuid,_conversation uuid,_action text,_draft jsonb,_patch jsonb DEFAULT '{}'::jsonb,_region uuid DEFAULT NULL,_offer uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.runtime_order_drafts; o public.orders; li public.order_items; v public.item_variants; f public.sales_offers;
 qty integer; fee numeric; city text; sub numeric; pct numeric; disc numeric; ph text; changed boolean:=false;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'not allowed'; END IF;
 IF _action NOT IN ('track','edit','accept_offer') OR jsonb_typeof(_draft)<>'object' OR jsonb_typeof(_patch)<>'object' THEN RAISE EXCEPTION 'invalid request'; END IF;
 SELECT * INTO s FROM public.runtime_order_drafts WHERE conversation_id=_conversation AND workspace_id=_ws FOR UPDATE;
 IF NOT FOUND OR s.order_id IS NULL THEN RAISE EXCEPTION 'no saved order'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=s.order_id AND workspace_id=_ws FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'no saved order'; END IF;
 IF _action<>'track' AND o.status IN ('pending','review','confirmed','deferred') THEN
  SELECT * INTO li FROM public.order_items WHERE order_id=o.id AND workspace_id=_ws ORDER BY created_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order line missing'; END IF;
  qty:=li.quantity; fee:=o.shipping_amount; city:=o.shipping_city; pct:=coalesce(nullif(_draft->>'discountPercent','')::numeric,0);
  IF _action='edit' THEN
   IF _patch ? 'quantity' THEN qty:=(_patch->>'quantity')::integer; IF qty IS NULL OR qty<1 OR qty>1000 THEN RAISE EXCEPTION 'invalid quantity'; END IF;
    IF nullif(_draft->>'variantId','') IS NOT NULL THEN SELECT * INTO v FROM public.item_variants WHERE id=(_draft->>'variantId')::uuid AND workspace_id=_ws;
     IF FOUND AND v.stock IS NOT NULL AND v.stock<qty THEN RAISE EXCEPTION 'insufficient stock'; END IF; END IF; END IF;
   IF _region IS NOT NULL THEN SELECT price,name INTO fee,city FROM public.shipping_regions WHERE id=_region AND workspace_id=_ws; IF fee IS NULL THEN RAISE EXCEPTION 'shipping unavailable'; END IF; END IF;
   ph:=_patch->>'phone'; IF ph IS NOT NULL AND ph !~ '^01[0125][0-9]{8}$' THEN RAISE EXCEPTION 'invalid phone'; END IF;
   IF _patch ? 'name' AND length(btrim(_patch->>'name'))<2 THEN RAISE EXCEPTION 'invalid name'; END IF;
   IF _patch ? 'address' AND length(btrim(_patch->>'address'))<6 THEN RAISE EXCEPTION 'invalid address'; END IF;
  ELSE
   SELECT * INTO f FROM public.sales_offers WHERE id=_offer AND workspace_id=_ws AND active;
   IF NOT FOUND THEN RAISE EXCEPTION 'offer unavailable'; END IF;
   pct:=coalesce(f.discount_percent,0);
  END IF;
  sub:=round(li.unit_price*qty,2); disc:=round(sub*pct/100,2);
  UPDATE public.order_items SET quantity=qty,total_price=sub WHERE id=li.id;
  UPDATE public.orders SET subtotal=sub,shipping_amount=fee,shipping_city=city,discount_amount=disc,total=round(sub+fee-disc,2),
   recipient_name=coalesce(nullif(btrim(_patch->>'name'),''),recipient_name),phone=coalesce(ph,phone),
   shipping_address=coalesce(nullif(btrim(_patch->>'address'),''),shipping_address),
   notes=CASE WHEN _action='accept_offer' THEN concat_ws(' | ',nullif(notes,''),'عرض: '||f.title) ELSE notes END
  WHERE id=o.id RETURNING * INTO o;
  changed:=true;
 END IF;
 UPDATE public.runtime_order_drafts SET draft=_draft,revision=revision+1 WHERE conversation_id=_conversation;
 RETURN jsonb_build_object('status',o.status,'changed',changed,'order',to_jsonb(o),'item',(SELECT item_name FROM public.order_items WHERE order_id=o.id ORDER BY created_at LIMIT 1));
END $$;
REVOKE ALL ON FUNCTION public.manage_runtime_order(uuid,uuid,text,jsonb,jsonb,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_runtime_order(uuid,uuid,text,jsonb,jsonb,uuid,uuid) TO service_role;