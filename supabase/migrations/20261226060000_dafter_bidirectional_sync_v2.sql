BEGIN;

ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'redispatch';

CREATE OR REPLACE FUNCTION public.capture_dafter_order_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  changed_business boolean;
  changed_status boolean;
BEGIN
  IF pg_catalog.current_setting('modrator.integration_origin', true) = 'dafter' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id, 'order.created');
    RETURN NEW;
  END IF;
  changed_business := (to_jsonb(NEW) - ARRAY['updated_at','status_updated_at','status_source','dafter_status','collected_amount','dafter_occurred_at','status','lifecycle','last_sync_status','last_sync_app','last_sync_at','last_sync_error'])
                      IS DISTINCT FROM
                      (to_jsonb(OLD) - ARRAY['updated_at','status_updated_at','status_source','dafter_status','collected_amount','dafter_occurred_at','status','lifecycle','last_sync_status','last_sync_app','last_sync_at','last_sync_error']);
  changed_status := OLD.status IS DISTINCT FROM NEW.status;
  IF changed_status AND NEW.status::text = 'cancelled' THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id, 'order.cancelled');
  ELSIF changed_status OR changed_business THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id, 'order.updated');
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.capture_dafter_order_item_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF pg_catalog.current_setting('modrator.integration_origin', true) = 'dafter' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  PERFORM public.enqueue_dafter_order_event(
    CASE WHEN TG_OP = 'DELETE' THEN OLD.order_id ELSE NEW.order_id END,
    'order.updated'
  );
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_dafter_order_event_v3(
  p_order_id uuid,
  p_status text,
  p_dafter_status text,
  p_collected_amount numeric,
  p_occurred_at timestamptz,
  p_payload_hash text,
  p_raw_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  ws uuid;
  iid uuid;
  recorded uuid;
  previous timestamptz;
  stale boolean;
  signed_iid text;
  signed_eid uuid;
  signed_key text;
  event_kind text;
  financials jsonb;
  customer jsonb;
  raw_value jsonb;
  shipping_value jsonb;
  shipping_present boolean := false;
  shipping_update boolean := false;
  shipping_amount_value numeric;
  subtotal_update boolean := false;
  subtotal_value numeric;
  total_update boolean := false;
  total_value numeric;
  recipient_update boolean := false;
  recipient_value text;
  phone_update boolean := false;
  phone_value text;
  city_update boolean := false;
  city_value text;
  address_update boolean := false;
  address_value text;
  notes_update boolean := false;
  notes_value text;
  item jsonb;
  product_key text;
  variant_key text;
  local_item_id uuid;
  local_variant_id uuid;
  variant_supplied boolean;
  quantity_value integer;
  price_value numeric;
  cost_value numeric;
BEGIN
  IF p_order_id IS NULL
    OR (p_status IS NOT NULL AND p_status <> ALL(ARRAY[
      'pending','confirmed','review','deferred','shipped','delivered',
      'partially_delivered','partially_returned','returned','cancelled','redispatch'
    ]::text[]))
    OR (p_dafter_status IS NOT NULL AND p_dafter_status <> ALL(ARRAY[
      'new','confirmed','review','postponed','assigned','received','delivered',
      'partially_delivered','returned_partial','returned_full','cancelled','redispatch'
    ]::text[]))
    OR (p_collected_amount IS NOT NULL AND (p_collected_amount < 0 OR p_collected_amount::text IN ('NaN','Infinity','-Infinity')))
    OR p_occurred_at IS NULL OR NOT pg_catalog.isfinite(p_occurred_at)
    OR p_payload_hash IS NULL OR p_payload_hash !~ '^[0-9a-f]{64}$'
    OR p_raw_payload IS NULL OR pg_catalog.jsonb_typeof(p_raw_payload) <> 'object' THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;

  event_kind := coalesce(p_raw_payload->>'event_type', p_raw_payload->>'event');
  IF event_kind IS NULL OR event_kind NOT IN ('order.created','order.updated','order.cancelled','order.status_changed') THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;
  IF p_raw_payload ? 'financials' AND pg_catalog.jsonb_typeof(p_raw_payload->'financials') <> 'object' THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;
  financials := p_raw_payload->'financials';
  IF event_kind = 'order.created' AND (
    financials IS NULL OR NOT (financials ? 'total_cod_amount')
    OR pg_catalog.jsonb_typeof(financials->'total_cod_amount') <> 'number'
    OR (financials->>'total_cod_amount')::numeric < 0
    OR NOT (p_raw_payload ? 'items')
    OR pg_catalog.jsonb_typeof(p_raw_payload->'items') <> 'array'
    OR pg_catalog.jsonb_array_length(p_raw_payload->'items') = 0
  ) THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;

  IF p_raw_payload ? 'shipping_cost_confirmed'
    AND pg_catalog.jsonb_typeof(p_raw_payload->'shipping_cost_confirmed') <> 'boolean' THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;
  IF p_raw_payload ? 'shipping_fee' THEN
    shipping_present := true; shipping_value := p_raw_payload->'shipping_fee';
  ELSIF p_raw_payload ? 'shipping_cost' THEN
    shipping_present := true; shipping_value := p_raw_payload->'shipping_cost';
  ELSIF p_raw_payload ? 'shipping_amount' THEN
    shipping_present := true; shipping_value := p_raw_payload->'shipping_amount';
  ELSIF financials ? 'shipping_fee' THEN
    shipping_present := true; shipping_value := financials->'shipping_fee';
  END IF;
  IF shipping_present AND pg_catalog.jsonb_typeof(shipping_value) = 'null' THEN
    IF p_raw_payload->'shipping_cost_confirmed' IS DISTINCT FROM 'false'::jsonb THEN
      RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
    END IF;
  ELSIF shipping_present THEN
    IF pg_catalog.jsonb_typeof(shipping_value) <> 'number' OR (shipping_value#>>'{}')::numeric < 0 THEN
      RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
    END IF;
    shipping_amount_value := (shipping_value#>>'{}')::numeric;
    shipping_update := true;
  END IF;
  IF p_raw_payload->'shipping_cost_confirmed' = 'true'::jsonb AND NOT shipping_update THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;

  IF financials ? 'items_subtotal' THEN raw_value := financials->'items_subtotal';
  ELSIF p_raw_payload ? 'subtotal' THEN raw_value := p_raw_payload->'subtotal';
  ELSE raw_value := NULL;
  END IF;
  IF raw_value IS NOT NULL AND pg_catalog.jsonb_typeof(raw_value) <> 'null' THEN
    IF pg_catalog.jsonb_typeof(raw_value) <> 'number' OR (raw_value#>>'{}')::numeric < 0 THEN
      RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
    END IF;
    subtotal_value := (raw_value#>>'{}')::numeric; subtotal_update := true;
  END IF;
  IF financials ? 'total_cod_amount' THEN raw_value := financials->'total_cod_amount';
  ELSIF p_raw_payload ? 'total' THEN raw_value := p_raw_payload->'total';
  ELSE raw_value := NULL;
  END IF;
  IF raw_value IS NOT NULL AND pg_catalog.jsonb_typeof(raw_value) <> 'null' THEN
    IF pg_catalog.jsonb_typeof(raw_value) <> 'number' OR (raw_value#>>'{}')::numeric < 0 THEN
      RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
    END IF;
    total_value := (raw_value#>>'{}')::numeric; total_update := true;
  END IF;

  IF p_raw_payload ? 'customer' AND pg_catalog.jsonb_typeof(p_raw_payload->'customer') <> 'object' THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;
  customer := p_raw_payload->'customer';
  IF customer ? 'name' THEN recipient_update := true; recipient_value := customer->>'name';
  ELSIF p_raw_payload ? 'name' THEN recipient_update := true; recipient_value := p_raw_payload->>'name'; END IF;
  IF customer ? 'phone' THEN phone_update := true; phone_value := customer->>'phone';
  ELSIF p_raw_payload ? 'phone' THEN phone_update := true; phone_value := p_raw_payload->>'phone'; END IF;
  IF customer ? 'city' THEN city_update := true; city_value := customer->>'city';
  ELSIF p_raw_payload ? 'city' THEN city_update := true; city_value := p_raw_payload->>'city'; END IF;
  IF customer ? 'address' THEN address_update := true; address_value := customer->>'address';
  ELSIF p_raw_payload ? 'address' THEN address_update := true; address_value := p_raw_payload->>'address'; END IF;
  IF p_raw_payload ? 'notes' THEN notes_update := true; notes_value := p_raw_payload->>'notes'; END IF;

  IF p_raw_payload ? 'collected_amount' AND pg_catalog.jsonb_typeof(p_raw_payload->'collected_amount') <> 'null'
    AND (pg_catalog.jsonb_typeof(p_raw_payload->'collected_amount') <> 'number'
      OR p_collected_amount IS NULL OR p_collected_amount < 0
      OR p_collected_amount::text IN ('NaN','Infinity','-Infinity')) THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_order_id::text,0));
  SELECT workspace_id,status_updated_at INTO ws,previous
  FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF ws IS NULL THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE='P0002'; END IF;

  signed_iid := p_raw_payload->>'installation_id';
  signed_key := p_raw_payload->>'idempotency_key';
  IF signed_iid IS NOT NULL AND signed_iid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;
  IF signed_key IS NOT NULL AND length(signed_key) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;
  IF p_raw_payload->>'event_id' IS NOT NULL THEN
    IF p_raw_payload->>'event_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
    END IF;
    signed_eid := (p_raw_payload->>'event_id')::uuid;
  END IF;

  SELECT i.id INTO iid
  FROM public.dafter_workspace_installations i
  WHERE i.workspace_id=ws AND i.status='active'
    AND (signed_iid IS NULL OR i.id::text=signed_iid)
    AND public.has_workspace_role(ws,i.user_id,ARRAY['owner','admin']::public.workspace_role[])
    AND EXISTS (
      SELECT 1 FROM public.oauth_connections c
      WHERE c.user_id=i.user_id AND c.provider='dafter' AND c.status='connected'
    );
  IF iid IS NULL THEN RAISE EXCEPTION 'installation_not_active' USING ERRCODE='42501'; END IF;

  SELECT e.id INTO recorded
  FROM public.dafter_inbound_events e
  WHERE e.order_id=p_order_id AND e.installation_id=iid
    AND (e.payload_hash=p_payload_hash
      OR (signed_eid IS NOT NULL AND e.event_id=signed_eid)
      OR (signed_key IS NOT NULL AND e.idempotency_key=signed_key))
  LIMIT 1;
  IF recorded IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object('accepted',true,'duplicate',true,'updated',false,'order_id',p_order_id);
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.dafter_inbound_events e
    WHERE e.payload_hash=p_payload_hash
      OR (e.installation_id=iid AND ((signed_eid IS NOT NULL AND e.event_id=signed_eid)
      OR (signed_key IS NOT NULL AND e.idempotency_key=signed_key)))
  ) THEN
    RAISE EXCEPTION 'event_identity_conflict' USING ERRCODE='22023';
  END IF;

  stale := previous IS NOT NULL AND previous >= p_occurred_at;
  INSERT INTO public.dafter_inbound_events(
    order_id,workspace_id,installation_id,event_type,status,dafter_status,collected_amount,
    occurred_at,payload_hash,payload,event_id,idempotency_key
  ) VALUES (
    p_order_id,ws,iid,event_kind,p_status,p_dafter_status,
    CASE WHEN p_raw_payload ? 'collected_amount' THEN p_collected_amount ELSE NULL END,
    p_occurred_at,p_payload_hash,p_raw_payload,signed_eid,signed_key
  ) RETURNING id INTO recorded;

  IF NOT stale THEN
    PERFORM pg_catalog.set_config('modrator.integration_origin','dafter',true);
    UPDATE public.orders
    SET status = CASE WHEN p_status IS NOT NULL THEN p_status::public.order_status ELSE status END,
        status_source = CASE WHEN p_status IS NOT NULL THEN 'dafter' ELSE status_source END,
        dafter_status = CASE WHEN p_dafter_status IS NOT NULL THEN p_dafter_status ELSE dafter_status END,
        collected_amount = CASE WHEN p_raw_payload ? 'collected_amount' THEN p_collected_amount ELSE collected_amount END,
        shipping_amount = CASE WHEN shipping_update THEN shipping_amount_value ELSE shipping_amount END,
        subtotal = CASE WHEN subtotal_update THEN subtotal_value ELSE subtotal END,
        total = CASE WHEN total_update THEN total_value ELSE total END,
        recipient_name = CASE WHEN recipient_update THEN recipient_value ELSE recipient_name END,
        phone = CASE WHEN phone_update THEN phone_value ELSE phone END,
        shipping_city = CASE WHEN city_update THEN city_value ELSE shipping_city END,
        shipping_address = CASE WHEN address_update THEN address_value ELSE shipping_address END,
        notes = CASE WHEN notes_update THEN notes_value ELSE notes END,
        dafter_occurred_at = p_occurred_at,
        status_updated_at = p_occurred_at,
        last_sync_status = 'update_succeeded',
        last_sync_app = 'Dafter',
        last_sync_at = pg_catalog.now(),
        last_sync_error = NULL
    WHERE id=p_order_id AND workspace_id=ws;

    IF p_raw_payload ? 'items' THEN
      IF pg_catalog.jsonb_typeof(p_raw_payload->'items') <> 'array'
        OR pg_catalog.jsonb_array_length(p_raw_payload->'items') = 0 THEN
        RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
      END IF;
      FOR item IN SELECT value FROM pg_catalog.jsonb_array_elements(p_raw_payload->'items')
      LOOP
        IF pg_catalog.jsonb_typeof(item) <> 'object' THEN
          RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
        END IF;
        product_key := coalesce(item->>'modrator_product_id',item->>'item_id');
        IF product_key IS NULL OR length(btrim(product_key)) = 0 THEN
          RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
        END IF;
        IF item ? 'name' AND (pg_catalog.jsonb_typeof(item->'name') <> 'string' OR length(btrim(item->>'name'))=0) THEN
          RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
        END IF;
        IF item ? 'quantity' AND (pg_catalog.jsonb_typeof(item->'quantity') <> 'number'
          OR (item->>'quantity')::numeric < 1 OR (item->>'quantity')::numeric <> trunc((item->>'quantity')::numeric)
          OR (item->>'quantity')::numeric > 2147483647) THEN
          RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
        END IF;
        IF item ? 'unit_price' AND pg_catalog.jsonb_typeof(item->'unit_price') <> 'null'
          AND (pg_catalog.jsonb_typeof(item->'unit_price') <> 'number' OR (item->>'unit_price')::numeric < 0) THEN
          RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
        END IF;
        IF item ? 'cost_price' AND pg_catalog.jsonb_typeof(item->'cost_price') <> 'null'
          AND (pg_catalog.jsonb_typeof(item->'cost_price') <> 'number' OR (item->>'cost_price')::numeric < 0) THEN
          RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
        END IF;
        IF item ? 'variant_id' AND pg_catalog.jsonb_typeof(item->'variant_id') <> 'null'
          AND pg_catalog.jsonb_typeof(item->'variant_id') <> 'string' THEN
          RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
        END IF;

        local_item_id := NULL;
        local_variant_id := NULL;
        variant_supplied := item ? 'variant_id' AND pg_catalog.jsonb_typeof(item->'variant_id') <> 'null';
        variant_key := CASE WHEN variant_supplied THEN item->>'variant_id' ELSE NULL END;
        IF product_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
          local_item_id := product_key::uuid;
        END IF;
        IF variant_supplied AND variant_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
          local_variant_id := variant_key::uuid;
        END IF;
        IF local_item_id IS NULL OR (variant_supplied AND local_variant_id IS NULL) THEN
          SELECT m.modrator_item_id,m.modrator_variant_id INTO local_item_id,local_variant_id
          FROM public.dafter_item_mappings m
          WHERE m.workspace_id=ws
            AND (m.dafter_product_id=product_key OR m.modrator_item_id::text=product_key)
            AND ((NOT variant_supplied AND m.modrator_variant_id IS NULL AND m.dafter_variant_id IS NULL)
              OR (variant_supplied AND (m.dafter_variant_id=variant_key OR m.modrator_variant_id::text=variant_key)))
          ORDER BY CASE WHEN m.modrator_item_id::text=product_key THEN 0 ELSE 1 END
          LIMIT 1;
        END IF;
        IF local_item_id IS NOT NULL AND (item ? 'quantity' OR item ? 'unit_price' OR item ? 'cost_price' OR item ? 'name') THEN
          quantity_value := CASE WHEN item ? 'quantity' THEN (item->>'quantity')::integer ELSE NULL END;
          price_value := CASE WHEN item ? 'unit_price' AND pg_catalog.jsonb_typeof(item->'unit_price') <> 'null' THEN (item->>'unit_price')::numeric ELSE NULL END;
          cost_value := CASE WHEN item ? 'cost_price' AND pg_catalog.jsonb_typeof(item->'cost_price') <> 'null' THEN (item->>'cost_price')::numeric ELSE NULL END;
          UPDATE public.order_items oi
          SET quantity = CASE WHEN item ? 'quantity' THEN quantity_value ELSE oi.quantity END,
              unit_price = CASE WHEN item ? 'unit_price' THEN price_value ELSE oi.unit_price END,
              unit_cost = CASE WHEN item ? 'cost_price' THEN cost_value ELSE oi.unit_cost END,
              item_name = CASE WHEN item ? 'name' THEN item->>'name' ELSE oi.item_name END
          WHERE oi.order_id=p_order_id AND oi.workspace_id=ws AND oi.item_id=local_item_id
            AND (NOT variant_supplied OR oi.variant_id IS NOT DISTINCT FROM local_variant_id);
        END IF;
      END LOOP;
    END IF;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'accepted',true,'duplicate',false,'updated',NOT stale,
    'reason',CASE WHEN stale THEN 'stale_event' ELSE NULL END,
    'order_id',p_order_id,'workspace_id',ws,'installation_id',iid,'event_id',recorded
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_dafter_order_event_v3(uuid,text,text,numeric,timestamptz,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_dafter_order_event_v3(uuid,text,text,numeric,timestamptz,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.apply_dafter_order_status_update_v2(
  p_order_id uuid,
  p_status text,
  p_dafter_status text,
  p_collected_amount numeric,
  p_occurred_at timestamptz,
  p_payload_hash text,
  p_raw_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  RETURN public.apply_dafter_order_event_v3(
    p_order_id,p_status,p_dafter_status,p_collected_amount,p_occurred_at,p_payload_hash,p_raw_payload
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.apply_dafter_order_status_update_v2(uuid,text,text,numeric,timestamptz,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_dafter_order_status_update_v2(uuid,text,text,numeric,timestamptz,text,jsonb) TO service_role;

COMMIT;
