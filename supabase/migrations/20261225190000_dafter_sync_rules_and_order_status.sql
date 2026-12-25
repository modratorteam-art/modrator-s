BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS last_sync_status text,
  ADD COLUMN IF NOT EXISTS last_sync_app text,
  ADD COLUMN IF NOT EXISTS last_sync_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_sync_error text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_last_sync_status_check'
  ) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_last_sync_status_check
      CHECK (last_sync_status IS NULL OR last_sync_status IN ('send_succeeded', 'send_failed', 'update_succeeded', 'update_failed'));
  END IF;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.record_order_sync_status(
  p_order_id uuid,
  p_status text,
  p_app text DEFAULT 'Dafter',
  p_occurred_at timestamptz DEFAULT pg_catalog.now(),
  p_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF p_order_id IS NULL OR p_status IS NULL
    OR p_status NOT IN ('send_succeeded', 'send_failed', 'update_succeeded', 'update_failed') THEN
    RAISE EXCEPTION 'invalid_sync_status' USING ERRCODE = '22023';
  END IF;
  UPDATE public.orders
  SET last_sync_status = p_status,
      last_sync_app = COALESCE(NULLIF(trim(p_app), ''), 'Dafter'),
      last_sync_at = COALESCE(p_occurred_at, pg_catalog.now()),
      last_sync_error = CASE
        WHEN p_status IN ('send_succeeded', 'update_succeeded') THEN NULL
        ELSE left(NULLIF(trim(coalesce(p_error, '')), ''), 500)
      END
  WHERE id = p_order_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_order_sync_status(uuid, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_sync_status(uuid, text, text, timestamptz, text) TO service_role;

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
DECLARE
  ws uuid;
  iid uuid;
  recorded uuid;
  previous timestamptz;
  stale boolean;
  signed_iid text;
  signed_eid uuid;
  signed_key text;
BEGIN
  IF p_order_id IS NULL OR p_status IS NULL OR p_dafter_status IS NULL
    OR NOT ((p_status='shipped' AND p_dafter_status='assigned')
      OR (p_status='delivered' AND p_dafter_status='delivered')
      OR (p_status='partially_delivered' AND p_dafter_status='returned_partial')
      OR (p_status='returned' AND p_dafter_status='returned_full')
      OR (p_status='cancelled' AND p_dafter_status='cancelled'))
    OR (p_collected_amount IS NOT NULL AND (p_collected_amount < 0 OR p_collected_amount::text IN ('NaN','Infinity','-Infinity')))
    OR p_occurred_at IS NULL OR NOT isfinite(p_occurred_at)
    OR p_payload_hash IS NULL OR p_payload_hash !~ '^[0-9a-f]{64}$'
    OR p_raw_payload IS NULL THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_order_id::text,0));
  SELECT workspace_id,status_updated_at INTO ws,previous FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF ws IS NULL THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE='P0002'; END IF;
  signed_iid=p_raw_payload->>'installation_id';
  signed_key=p_raw_payload->>'idempotency_key';
  IF p_raw_payload->>'event_id' IS NOT NULL THEN signed_eid=(p_raw_payload->>'event_id')::uuid; END IF;
  SELECT i.id INTO iid
    FROM public.dafter_workspace_installations i
   WHERE i.workspace_id=ws AND i.status='active'
     AND (signed_iid IS NULL OR i.id::text=signed_iid)
     AND public.has_workspace_role(ws,i.user_id,ARRAY['owner','admin']::public.workspace_role[])
     AND EXISTS(SELECT 1 FROM public.oauth_connections c WHERE c.user_id=i.user_id AND c.provider='dafter' AND c.status='connected');
  IF iid IS NULL THEN RAISE EXCEPTION 'installation_not_active' USING ERRCODE='42501'; END IF;
  SELECT id INTO recorded FROM public.dafter_inbound_events
   WHERE order_id=p_order_id AND installation_id=iid
     AND (payload_hash=p_payload_hash OR (signed_eid IS NOT NULL AND event_id=signed_eid) OR (signed_key IS NOT NULL AND idempotency_key=signed_key))
   LIMIT 1;
  IF recorded IS NOT NULL THEN RETURN jsonb_build_object('accepted',true,'duplicate',true,'updated',false,'order_id',p_order_id); END IF;
  IF EXISTS(SELECT 1 FROM public.dafter_inbound_events WHERE payload_hash=p_payload_hash OR (installation_id=iid AND ((signed_eid IS NOT NULL AND event_id=signed_eid) OR (signed_key IS NOT NULL AND idempotency_key=signed_key)))) THEN
    RAISE EXCEPTION 'event_identity_conflict' USING ERRCODE='22023';
  END IF;
  stale=previous IS NOT NULL AND previous>=p_occurred_at;
  INSERT INTO public.dafter_inbound_events(order_id,workspace_id,installation_id,event_type,status,dafter_status,collected_amount,occurred_at,payload_hash,payload,event_id,idempotency_key)
  VALUES(p_order_id,ws,iid,'order.status_changed',p_status,p_dafter_status,p_collected_amount,p_occurred_at,p_payload_hash,p_raw_payload,signed_eid,signed_key)
  RETURNING id INTO recorded;
  IF NOT stale THEN
    UPDATE public.orders
       SET status=p_status::public.order_status,
           dafter_status=p_dafter_status,
           collected_amount=p_collected_amount,
           dafter_occurred_at=p_occurred_at,
           status_source='dafter',
           status_updated_at=p_occurred_at,
           last_sync_status='update_succeeded',
           last_sync_app='Dafter',
           last_sync_at=pg_catalog.now(),
           last_sync_error=NULL
     WHERE id=p_order_id AND workspace_id=ws;
  END IF;
  RETURN jsonb_build_object('accepted',true,'duplicate',false,'updated',NOT stale,
    'reason',CASE WHEN stale THEN 'stale_event' ELSE NULL END,
    'order_id',p_order_id,'workspace_id',ws,'installation_id',iid,'event_id',recorded);
END;
$function$;
REVOKE ALL ON FUNCTION public.apply_dafter_order_status_update_v2(uuid,text,text,numeric,timestamptz,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_dafter_order_status_update_v2(uuid,text,text,numeric,timestamptz,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.capture_dafter_order_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  changed_business boolean;
  changed_status boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id, 'order.created');
    RETURN NEW;
  END IF;
  changed_business := (to_jsonb(NEW) - ARRAY['updated_at','status_updated_at','status_source','dafter_status','collected_amount','dafter_occurred_at','status','lifecycle','last_sync_status','last_sync_app','last_sync_at','last_sync_error'])
                      IS DISTINCT FROM
                      (to_jsonb(OLD) - ARRAY['updated_at','status_updated_at','status_source','dafter_status','collected_amount','dafter_occurred_at','status','lifecycle','last_sync_status','last_sync_app','last_sync_at','last_sync_error']);
  changed_status := OLD.status IS DISTINCT FROM NEW.status;
  IF NEW.status_source = 'dafter' AND NOT changed_business THEN RETURN NEW; END IF;
  IF changed_status AND NEW.status::text = 'cancelled' THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id, 'order.cancelled');
  ELSIF changed_status OR changed_business THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id, 'order.updated');
  END IF;
  RETURN NEW;
END;
$function$;

-- These columns were already nullable in this schema; keep that contract explicit.
ALTER TABLE public.orders ALTER COLUMN shipping_amount DROP NOT NULL;
ALTER TABLE public.orders ALTER COLUMN subtotal DROP NOT NULL;
ALTER TABLE public.orders ALTER COLUMN recipient_name DROP NOT NULL;
ALTER TABLE public.orders ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE public.orders ALTER COLUMN shipping_address DROP NOT NULL;
ALTER TABLE public.orders ALTER COLUMN shipping_city DROP NOT NULL;

COMMIT;
