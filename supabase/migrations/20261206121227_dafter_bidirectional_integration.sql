-- Additive schema for the Dafter contract. No existing columns, rows, enums or financial rules are removed or renamed.
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS alternate_phone text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS landmark text;

ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS dafter_merchant_id text,
  ADD COLUMN IF NOT EXISTS dafter_merchant_name text,
  ADD COLUMN IF NOT EXISTS dafter_merchant_phone text;

ALTER TABLE public.catalog_items ADD COLUMN IF NOT EXISTS cost_price numeric;
ALTER TABLE public.item_variants ADD COLUMN IF NOT EXISTS cost_price numeric;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_zone_id uuid,
  ADD COLUMN IF NOT EXISTS dafter_status text,
  ADD COLUMN IF NOT EXISTS collected_amount numeric,
  ADD COLUMN IF NOT EXISTS dafter_occurred_at timestamptz;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_delivery_zone_id_fkey
  FOREIGN KEY (delivery_zone_id) REFERENCES public.shipping_regions(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_collected_amount_nonnegative
  CHECK (collected_amount IS NULL OR collected_amount >= 0) NOT VALID;
ALTER TABLE public.orders VALIDATE CONSTRAINT orders_collected_amount_nonnegative;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS variant_id uuid,
  ADD COLUMN IF NOT EXISTS unit_cost numeric,
  ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_variant_id_fkey
  FOREIGN KEY (variant_id) REFERENCES public.item_variants(id) ON DELETE SET NULL;

ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_unit_cost_nonnegative
  CHECK (unit_cost IS NULL OR unit_cost >= 0) NOT VALID;
ALTER TABLE public.order_items VALIDATE CONSTRAINT order_items_unit_cost_nonnegative;

ALTER TABLE public.catalog_items
  ADD CONSTRAINT catalog_items_cost_price_nonnegative
  CHECK (cost_price IS NULL OR cost_price >= 0) NOT VALID;
ALTER TABLE public.catalog_items VALIDATE CONSTRAINT catalog_items_cost_price_nonnegative;
ALTER TABLE public.item_variants
  ADD CONSTRAINT item_variants_cost_price_nonnegative
  CHECK (cost_price IS NULL OR cost_price >= 0) NOT VALID;
ALTER TABLE public.item_variants VALIDATE CONSTRAINT item_variants_cost_price_nonnegative;

CREATE TABLE public.dafter_outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('order.created','order.updated','order.cancelled')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','sent')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  payload jsonb,
  last_error text,
  response_status integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX dafter_outbox_due_idx ON public.dafter_outbox_events(next_attempt_at, created_at) WHERE status IN ('pending','processing');
CREATE UNIQUE INDEX dafter_outbox_pending_order_event_uidx
  ON public.dafter_outbox_events(order_id,event_type) WHERE status IN ('pending','processing');
ALTER TABLE public.dafter_outbox_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dafter_outbox_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dafter_outbox_events TO service_role;

CREATE TABLE public.dafter_inbound_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type = 'order.status_changed'),
  status text NOT NULL,
  dafter_status text NOT NULL,
  collected_amount numeric NOT NULL CHECK (collected_amount >= 0),
  occurred_at timestamptz NOT NULL,
  payload_hash text NOT NULL UNIQUE CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dafter_inbound_order_idx ON public.dafter_inbound_events(order_id,occurred_at DESC);
ALTER TABLE public.dafter_inbound_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dafter_inbound_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dafter_inbound_events TO service_role;

CREATE OR REPLACE FUNCTION public.enqueue_dafter_order_event(_order_id uuid,_event_type text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  INSERT INTO public.dafter_outbox_events(workspace_id,order_id,event_type)
  SELECT workspace_id,id,_event_type FROM public.orders WHERE id=_order_id
  ON CONFLICT (order_id,event_type) WHERE status IN ('pending','processing') DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.enqueue_dafter_order_event(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_dafter_order_event(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.capture_dafter_order_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE changed_business boolean;
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id,'order.created');
    RETURN NEW;
  END IF;

  changed_business := (to_jsonb(NEW) - ARRAY['updated_at','status_updated_at','status_source','dafter_status','collected_amount','dafter_occurred_at','status','lifecycle'])
                     IS DISTINCT FROM
                     (to_jsonb(OLD) - ARRAY['updated_at','status_updated_at','status_source','dafter_status','collected_amount','dafter_occurred_at','status','lifecycle']);
  IF NEW.status_source='dafter' AND NOT changed_business THEN
    RETURN NEW;
  END IF;
  IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status::text='cancelled' THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id,'order.cancelled');
  ELSIF (to_jsonb(NEW) - ARRAY['updated_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['updated_at']) THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id,'order.updated');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_dafter_order_event() FROM PUBLIC,anon,authenticated;

CREATE TRIGGER dafter_capture_order_event
AFTER INSERT OR UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.capture_dafter_order_event();

CREATE OR REPLACE FUNCTION public.capture_dafter_order_item_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE target_order uuid;
BEGIN
  target_order:=CASE WHEN TG_OP='DELETE' THEN OLD.order_id ELSE NEW.order_id END;
  IF NOT EXISTS (
    SELECT 1 FROM public.dafter_outbox_events e
    WHERE e.order_id=target_order AND e.event_type='order.created' AND e.status IN ('pending','processing')
  ) THEN
    PERFORM public.enqueue_dafter_order_event(target_order,'order.updated');
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
REVOKE ALL ON FUNCTION public.capture_dafter_order_item_event() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER dafter_capture_order_item_event
AFTER INSERT OR UPDATE OR DELETE ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public.capture_dafter_order_item_event();

CREATE OR REPLACE FUNCTION public.claim_dafter_outbox(_limit integer DEFAULT 25)
RETURNS SETOF public.dafter_outbox_events LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'not allowed'; END IF;
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.dafter_outbox_events
    WHERE status IN ('pending','processing') AND next_attempt_at<=now()
      AND (locked_until IS NULL OR locked_until<=now())
    ORDER BY created_at
    FOR UPDATE SKIP LOCKED LIMIT greatest(1,least(coalesce(_limit,25),100))
  )
  UPDATE public.dafter_outbox_events e
  SET status='processing',locked_until=now()+interval '90 seconds',attempts=e.attempts+1
  FROM due WHERE e.id=due.id
  RETURNING e.*;
END $$;
REVOKE ALL ON FUNCTION public.claim_dafter_outbox(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_dafter_outbox(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_dafter_outbox(_id uuid,_success boolean,_error text DEFAULT NULL,_response_status integer DEFAULT NULL,_payload jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'not allowed'; END IF;
  UPDATE public.dafter_outbox_events
  SET status=CASE WHEN _success THEN 'sent' ELSE 'pending' END,
      sent_at=CASE WHEN _success THEN now() ELSE NULL END,
      locked_until=NULL,
      next_attempt_at=CASE WHEN _success THEN next_attempt_at
        ELSE now()+CASE WHEN attempts<=1 THEN interval '1 minute' WHEN attempts=2 THEN interval '5 minutes' ELSE interval '15 minutes' END END,
      last_error=CASE WHEN _success THEN NULL ELSE left(coalesce(_error,'delivery failed'),500) END,
      response_status=_response_status,
      payload=coalesce(payload,_payload)
  WHERE id=_id AND status='processing';
END $$;
REVOKE ALL ON FUNCTION public.finish_dafter_outbox(uuid,boolean,text,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_dafter_outbox(uuid,boolean,text,integer,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.apply_dafter_order_status(_payload jsonb,_payload_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  target_id uuid;
  event_id uuid;
  status_value text;
  dafter_value text;
  mapped_status public.order_status;
  collected numeric;
  event_time timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF jsonb_typeof(_payload)<>'object' OR _payload_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'invalid webhook'; END IF;
  IF _payload->>'event_type'<>'order.status_changed' THEN RAISE EXCEPTION 'unsupported event'; END IF;
  BEGIN
    target_id:=(_payload->>'modrator_order_id')::uuid;
    collected:=(_payload->>'collected_amount')::numeric;
    event_time:=(_payload->>'occurred_at')::timestamptz;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'invalid webhook fields';
  END;
  status_value:=_payload->>'status';
  dafter_value:=_payload->>'dafter_status';
  IF collected IS NULL OR collected<0 OR event_time IS NULL THEN RAISE EXCEPTION 'invalid webhook fields'; END IF;
  IF status_value='in_delivery' AND dafter_value='assigned' THEN mapped_status:='shipped';
  ELSIF status_value='delivered' AND dafter_value='delivered' THEN mapped_status:='delivered';
  ELSIF status_value='partially_delivered' AND dafter_value='returned_partial' THEN mapped_status:='partially_delivered';
  ELSIF status_value='returned' AND dafter_value='returned_full' THEN mapped_status:='returned';
  ELSIF status_value='cancelled' AND dafter_value='cancelled' THEN mapped_status:='cancelled';
  ELSE RAISE EXCEPTION 'unsupported status mapping'; END IF;
  PERFORM 1 FROM public.orders WHERE id=target_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found'; END IF;
  INSERT INTO public.dafter_inbound_events(order_id,event_type,status,dafter_status,collected_amount,occurred_at,payload_hash)
  VALUES(target_id,'order.status_changed',status_value,dafter_value,collected,event_time,_payload_hash)
  ON CONFLICT (payload_hash) DO NOTHING RETURNING id INTO event_id;
  IF event_id IS NULL THEN RETURN jsonb_build_object('accepted',true,'duplicate',true); END IF;
  UPDATE public.orders
  SET status=mapped_status,status_source='dafter',status_updated_at=event_time,
      dafter_status=dafter_value,collected_amount=collected,dafter_occurred_at=event_time
  WHERE id=target_id;
  RETURN jsonb_build_object('accepted',true,'duplicate',false,'modrator_order_id',target_id);
END $$;
REVOKE ALL ON FUNCTION public.apply_dafter_order_status(jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_dafter_order_status(jsonb,text) TO service_role;

-- Maintain the existing runtime order behavior and financial calculation while persisting zone, variant and cost snapshots.
CREATE OR REPLACE FUNCTION public.save_runtime_order(_ws uuid,_conversation uuid,_revision integer,_draft jsonb,_complete boolean,_region uuid DEFAULT NULL,_version uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.conversations; s public.runtime_order_drafts; p public.catalog_items; v public.item_variants; o public.orders;
 unit numeric; fee numeric; qty integer; item_title text; new_id uuid; new_ref text; unit_cost_value numeric; variant_id_value uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'not allowed'; END IF;
 SELECT * INTO c FROM public.conversations WHERE id=_conversation AND workspace_id=_ws FOR UPDATE;
 IF NOT FOUND OR c.system<>'ecommerce' OR c.status<>'open' THEN RAISE EXCEPTION 'conversation unavailable'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.architecture_versions WHERE id=_version AND workspace_id=_ws AND status='active') THEN RAISE EXCEPTION 'automatic replies stopped'; END IF;
 INSERT INTO public.runtime_order_drafts(conversation_id,workspace_id) VALUES(_conversation,_ws) ON CONFLICT DO NOTHING;
 SELECT * INTO s FROM public.runtime_order_drafts WHERE conversation_id=_conversation AND workspace_id=_ws FOR UPDATE;
 IF s.order_id IS NOT NULL THEN
  SELECT * INTO o FROM public.orders WHERE id=s.order_id AND workspace_id=_ws;
  RETURN jsonb_build_object('draft',s.draft,'revision',s.revision,'order',to_jsonb(o),'reused',true);
 END IF;
 IF s.revision<>_revision THEN RAISE EXCEPTION 'order draft changed, retry'; END IF;
 IF jsonb_typeof(_draft)<>'object' THEN RAISE EXCEPTION 'invalid draft'; END IF;
 IF _complete THEN
  qty:=(_draft->>'quantity')::integer;
  IF qty IS NULL OR qty<1 OR qty>1000 OR length(trim(coalesce(_draft->>'name','')))<2 OR coalesce(_draft->>'phone','') !~ '^01[0125][0-9]{8}$' OR length(trim(coalesce(_draft->>'address','')))<6 OR length(trim(coalesce(_draft->>'region','')))<2 THEN RAISE EXCEPTION 'incomplete order'; END IF;
  SELECT * INTO p FROM public.catalog_items WHERE id=(_draft->>'productId')::uuid AND workspace_id=_ws AND system=c.system AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'product unavailable'; END IF;
  unit:=p.price; unit_cost_value:=p.cost_price; item_title:=p.name;
  IF nullif(_draft->>'variantId','') IS NOT NULL THEN
   variant_id_value:=(_draft->>'variantId')::uuid;
   SELECT * INTO v FROM public.item_variants WHERE id=variant_id_value AND item_id=p.id AND workspace_id=_ws AND status='active';
   IF NOT FOUND THEN RAISE EXCEPTION 'variant unavailable'; END IF;
   unit:=coalesce(v.price,p.price); unit_cost_value:=coalesce(v.cost_price,p.cost_price); item_title:=p.name||' ('||v.name||')';
   IF v.stock IS NOT NULL AND v.stock<qty THEN RAISE EXCEPTION 'insufficient stock'; END IF;
  END IF;
  IF unit IS NULL OR unit<0 THEN RAISE EXCEPTION 'price unavailable'; END IF;
  SELECT price INTO fee FROM public.shipping_regions WHERE id=_region AND workspace_id=_ws AND system=c.system;
  IF fee IS NULL OR fee<0 THEN RAISE EXCEPTION 'shipping unavailable'; END IF;
  new_id:=gen_random_uuid(); new_ref:=upper(substr(replace(new_id::text,'-',''),1,8));
  INSERT INTO public.orders(id,workspace_id,system,customer_id,conversation_id,reference,total,currency,status,status_source,subtotal,shipping_amount,delivery_zone_id,recipient_name,phone,shipping_address,shipping_city,notes)
  VALUES(new_id,_ws,c.system,c.customer_id,c.id,new_ref,round(unit*qty+fee,2),'EGP','pending','automatic',round(unit*qty,2),fee,_region,_draft->>'name',_draft->>'phone',_draft->>'address',_draft->>'region',_draft->>'notes') RETURNING * INTO o;
  INSERT INTO public.order_items(workspace_id,system,order_id,item_id,variant_id,item_name,quantity,unit_price,unit_cost,total_price)
  VALUES(_ws,c.system,o.id,p.id,variant_id_value,item_title,qty,unit,unit_cost_value,round(unit*qty,2));
  UPDATE public.conversations SET order_id=o.id,item_id=p.id WHERE id=c.id;
 END IF;
 UPDATE public.runtime_order_drafts SET draft=_draft,revision=revision+1,order_id=o.id WHERE conversation_id=c.id RETURNING * INTO s;
 RETURN jsonb_build_object('draft',s.draft,'revision',s.revision,'order',CASE WHEN o.id IS NULL THEN NULL ELSE to_jsonb(o) END,'reused',false);
END $$;
REVOKE ALL ON FUNCTION public.save_runtime_order(uuid,uuid,integer,jsonb,boolean,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_runtime_order(uuid,uuid,integer,jsonb,boolean,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.manage_runtime_order(_ws uuid,_conversation uuid,_action text,_draft jsonb,_patch jsonb DEFAULT '{}'::jsonb,_region uuid DEFAULT NULL,_offer uuid DEFAULT NULL)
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
 IF _action='edit' AND _patch='{}'::jsonb THEN
  RETURN jsonb_build_object('status',o.status,'changed',false,'order',to_jsonb(o),'item',(SELECT item_name FROM public.order_items WHERE order_id=o.id ORDER BY created_at LIMIT 1));
 END IF;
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
  UPDATE public.orders SET subtotal=sub,shipping_amount=fee,shipping_city=city,
   delivery_zone_id=CASE WHEN _region IS NOT NULL THEN _region ELSE delivery_zone_id END,
   discount_amount=disc,total=round(sub+fee-disc,2),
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
