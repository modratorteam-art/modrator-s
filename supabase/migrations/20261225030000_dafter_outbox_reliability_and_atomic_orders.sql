BEGIN;

ALTER TABLE public.dafter_outbox_events
  DROP CONSTRAINT IF EXISTS dafter_outbox_events_status_check;
ALTER TABLE public.dafter_outbox_events
  ADD CONSTRAINT dafter_outbox_events_status_check
  CHECK (status = ANY (ARRAY['pending'::text, 'processing'::text, 'sent'::text, 'failed'::text, 'dead_letter'::text]));

CREATE INDEX IF NOT EXISTS dafter_outbox_order_fifo_idx
  ON public.dafter_outbox_events (order_id, created_at, id)
  WHERE status IN ('pending', 'processing', 'failed');

UPDATE public.orders
SET shipping_amount = 0,
    subtotal = COALESCE(subtotal, total)
WHERE shipping_amount IS NULL
  AND status_source = 'manual';

CREATE OR REPLACE FUNCTION public.create_order_with_items(p_order jsonb, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_order public.orders;
  v_order_id uuid;
  v_item jsonb;
  v_shipping numeric;
BEGIN
  IF p_order IS NULL OR NULLIF(p_order->>'workspace_id', '') IS NULL
    OR NULLIF(p_order->>'system', '') IS NULL
    OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
    OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'order_workspace_system_and_nonempty_items_required' USING ERRCODE = '22023';
  END IF;

  v_order_id := COALESCE(NULLIF(p_order->>'id', '')::uuid, pg_catalog.gen_random_uuid());
  v_shipping := COALESCE(NULLIF(p_order->>'shipping_amount', '')::numeric, 0);

  INSERT INTO public.orders (
    id, workspace_id, system, customer_id, conversation_id, reference, total,
    subtotal, shipping_amount, discount_amount, currency, status, status_source,
    is_active, recipient_name, phone, shipping_address, shipping_city, notes
  ) VALUES (
    v_order_id,
    (p_order->>'workspace_id')::uuid,
    (p_order->>'system')::public.business_system,
    NULLIF(p_order->>'customer_id', '')::uuid,
    NULLIF(p_order->>'conversation_id', '')::uuid,
    p_order->>'reference',
    NULLIF(p_order->>'total', '')::numeric,
    NULLIF(p_order->>'subtotal', '')::numeric,
    v_shipping,
    COALESCE(NULLIF(p_order->>'discount_amount', '')::numeric, 0),
    COALESCE(NULLIF(p_order->>'currency', ''), 'EGP'),
    COALESCE(NULLIF(p_order->>'status', ''), 'pending')::public.order_status,
    p_order->>'status_source',
    COALESCE(NULLIF(p_order->>'is_active', '')::boolean, true),
    p_order->>'recipient_name',
    p_order->>'phone',
    p_order->>'shipping_address',
    p_order->>'shipping_city',
    p_order->>'notes'
  ) RETURNING * INTO v_order;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.order_items (
      order_id, workspace_id, system, item_id, variant_id, item_name,
      quantity, unit_price, total_price, notes
    ) VALUES (
      v_order.id,
      v_order.workspace_id,
      v_order.system,
      NULLIF(v_item->>'item_id', '')::uuid,
      NULLIF(v_item->>'variant_id', '')::uuid,
      COALESCE(v_item->>'item_name', 'منتج'),
      COALESCE(NULLIF(v_item->>'quantity', '')::integer, 1),
      NULLIF(v_item->>'unit_price', '')::numeric,
      NULLIF(v_item->>'total_price', '')::numeric,
      v_item->>'notes'
    );
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_order.id,
    'reference', v_order.reference,
    'customer_id', v_order.customer_id,
    'conversation_id', v_order.conversation_id,
    'total', v_order.total,
    'subtotal', v_order.subtotal,
    'shipping_amount', v_order.shipping_amount
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.create_order_with_items(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_with_items(jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.settle_dafter_outbox_event_v2(
  p_event_id uuid,
  p_status text,
  p_error text,
  p_response_status integer,
  p_backoff_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  affected integer;
BEGIN
  IF p_event_id IS NULL OR p_status IS NULL
    OR p_status NOT IN ('sent', 'failed', 'dead_letter')
    OR p_backoff_seconds IS NULL OR p_backoff_seconds NOT BETWEEN 0 AND 86400 THEN
    RAISE EXCEPTION 'invalid_outbox_settlement' USING ERRCODE = '22023';
  END IF;

  UPDATE public.dafter_outbox_events
  SET status = p_status,
      last_error = CASE
        WHEN p_status = 'sent' THEN NULL
        WHEN p_status = 'dead_letter' THEN left(coalesce(p_error, 'Quarantined (DLQ)'), 500)
        ELSE left(coalesce(p_error, 'Dafter dispatch failed'), 500)
      END,
      response_status = p_response_status,
      next_attempt_at = CASE
        WHEN p_status = 'dead_letter' THEN 'infinity'::timestamptz
        WHEN p_status = 'failed' THEN pg_catalog.now() + pg_catalog.make_interval(secs => p_backoff_seconds)
        ELSE next_attempt_at
      END,
      locked_until = NULL,
      sent_at = CASE WHEN p_status = 'sent' THEN pg_catalog.now() ELSE sent_at END,
      updated_at = pg_catalog.now()
  WHERE id = p_event_id
    AND locked_until > pg_catalog.now();

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_dafter_outbox_batch_v2(p_limit integer, p_lock_seconds integer)
RETURNS SETOF public.dafter_outbox_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
    OR p_lock_seconds IS NULL OR p_lock_seconds NOT BETWEEN 15 AND 3600 THEN
    RAISE EXCEPTION 'invalid_outbox_claim_parameters' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH eligible AS MATERIALIZED (
    SELECT e.id
    FROM public.dafter_outbox_events AS e
    WHERE (e.status IN ('pending', 'failed')
        OR (e.status = 'processing' AND e.locked_until <= pg_catalog.now()))
      AND e.next_attempt_at <= pg_catalog.now()
      AND (e.locked_until IS NULL OR e.locked_until <= pg_catalog.now())
      AND NOT EXISTS (
        SELECT 1
        FROM public.dafter_outbox_events AS older
        WHERE older.order_id = e.order_id
          AND older.status IN ('pending', 'processing', 'failed')
          AND (older.created_at, older.id) < (e.created_at, e.id)
      )
  ), candidates AS MATERIALIZED (
    SELECT e.id
    FROM public.dafter_outbox_events AS e
    JOIN eligible AS candidate ON candidate.id = e.id
    ORDER BY e.next_attempt_at, e.created_at, e.id
    FOR UPDATE OF e SKIP LOCKED
    LIMIT p_limit
  )
  UPDATE public.dafter_outbox_events AS e
  SET status = 'processing',
      locked_until = pg_catalog.now() + pg_catalog.make_interval(secs => p_lock_seconds),
      attempts = e.attempts + 1,
      updated_at = pg_catalog.now()
  FROM candidates AS c
  WHERE e.id = c.id
  RETURNING e.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_dafter_order_event(p_order_id uuid)
RETURNS SETOF public.dafter_outbox_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  RETURN QUERY
  WITH candidate AS (
    SELECT e.id
    FROM public.dafter_outbox_events AS e
    WHERE e.order_id = p_order_id
      AND (e.status IN ('pending', 'failed')
        OR (e.status = 'processing' AND e.locked_until <= pg_catalog.now()))
      AND e.next_attempt_at <= pg_catalog.now()
      AND (e.locked_until IS NULL OR e.locked_until <= pg_catalog.now())
      AND e.payload IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.dafter_outbox_events AS older
        WHERE older.order_id = e.order_id
          AND older.status IN ('pending', 'processing', 'failed')
          AND (older.created_at, older.id) < (e.created_at, e.id)
      )
    ORDER BY e.created_at, e.id
    FOR UPDATE OF e SKIP LOCKED
    LIMIT 1
  )
  UPDATE public.dafter_outbox_events AS e
  SET status = 'processing',
      locked_until = pg_catalog.now() + interval '120 seconds',
      attempts = e.attempts + 1,
      updated_at = pg_catalog.now()
  FROM candidate AS c
  WHERE e.id = c.id
  RETURNING e.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.retry_dafter_outbox_events(p_workspace_id uuid, p_event_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  affected integer;
BEGIN
  IF p_workspace_id IS NULL THEN
    RAISE EXCEPTION 'workspace_id_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.dafter_outbox_events AS e
  SET status = 'pending',
      next_attempt_at = pg_catalog.now(),
      locked_until = NULL,
      attempts = 0,
      updated_at = pg_catalog.now()
  WHERE e.workspace_id = p_workspace_id
    AND (p_event_id IS NULL OR e.id = p_event_id)
    AND (
      e.status IN ('failed', 'dead_letter')
      OR (p_event_id IS NULL AND e.status = 'processing' AND e.locked_until <= pg_catalog.now())
    );

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$function$;
REVOKE ALL ON FUNCTION public.retry_dafter_outbox_events(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retry_dafter_outbox_events(uuid, uuid) TO service_role;

UPDATE public.dafter_outbox_events
SET status = 'dead_letter',
    next_attempt_at = 'infinity'::timestamptz,
    locked_until = NULL,
    updated_at = pg_catalog.now()
WHERE status = 'failed'
  AND (last_error LIKE 'Quarantined%' OR last_error = 'لا يمكن مزامنة طلب بلا أصناف محفوظة');

UPDATE public.dafter_outbox_events
SET status = 'dead_letter',
    next_attempt_at = 'infinity'::timestamptz,
    locked_until = NULL,
    updated_at = pg_catalog.now()
WHERE status = 'failed'
  AND event_type = 'order.updated'
  AND last_error = 'رسوم الشحن غير محفوظة للطلب';

REVOKE ALL ON FUNCTION public.claim_dafter_outbox_batch_v2(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_dafter_order_event(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_dafter_outbox_event_v2(uuid, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_dafter_outbox_batch_v2(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_dafter_order_event(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_dafter_outbox_event_v2(uuid, text, text, integer, integer) TO service_role;

COMMIT;
