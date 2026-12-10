BEGIN;

-- The deployed Dafter outbox predates the checked-in migrations. Keep this migration
-- compatible with both existing installations and fresh schema reconstruction.
CREATE TABLE IF NOT EXISTS public.dafter_outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  payload jsonb,
  last_error text,
  response_status integer,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.dafter_outbox_events
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS locked_until timestamptz,
  ADD COLUMN IF NOT EXISTS response_status integer,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS dafter_outbox_ready_idx
  ON public.dafter_outbox_events (next_attempt_at, created_at)
  WHERE status IN ('pending', 'failed');
CREATE INDEX IF NOT EXISTS dafter_outbox_workspace_order_idx
  ON public.dafter_outbox_events (workspace_id, order_id);

ALTER TABLE public.dafter_outbox_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dafter_outbox_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dafter_outbox_events TO service_role;
DO $$ BEGIN
  CREATE POLICY dafter_outbox_events_deny_clients
    ON public.dafter_outbox_events FOR ALL TO anon, authenticated
    USING (false) WITH CHECK (false);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.claim_dafter_outbox_batch_v2(
  p_limit integer,
  p_lock_seconds integer
)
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
  WITH candidates AS (
    SELECT e.id
    FROM public.dafter_outbox_events AS e
    WHERE e.status IN ('pending', 'failed')
      AND e.next_attempt_at <= pg_catalog.now()
      AND (e.locked_until IS NULL OR e.locked_until <= pg_catalog.now())
    ORDER BY e.next_attempt_at, e.created_at, e.id
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  )
  UPDATE public.dafter_outbox_events AS e
    SET locked_until = pg_catalog.now() + pg_catalog.make_interval(secs => p_lock_seconds),
        attempts = e.attempts + 1,
        updated_at = pg_catalog.now()
    FROM candidates AS c
    WHERE e.id = c.id
    RETURNING e.*;
END;
$function$;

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
  IF p_event_id IS NULL OR p_status IS NULL OR p_status NOT IN ('sent', 'failed')
    OR p_backoff_seconds IS NULL OR p_backoff_seconds NOT BETWEEN 0 AND 86400 THEN
    RAISE EXCEPTION 'invalid_outbox_settlement' USING ERRCODE = '22023';
  END IF;

  UPDATE public.dafter_outbox_events
    SET status = p_status,
        last_error = CASE WHEN p_status = 'sent' THEN NULL ELSE left(coalesce(p_error, 'Dafter dispatch failed'), 500) END,
        response_status = p_response_status,
        next_attempt_at = CASE
          WHEN p_status = 'sent' THEN next_attempt_at
          ELSE pg_catalog.now() + pg_catalog.make_interval(secs => p_backoff_seconds)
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

REVOKE ALL ON FUNCTION public.claim_dafter_outbox_batch_v2(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_dafter_outbox_event_v2(uuid, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_dafter_outbox_batch_v2(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_dafter_outbox_event_v2(uuid, text, text, integer, integer) TO service_role;

-- Inbound order changes are atomic with the event ledger and require an active Dafter
-- binding owned by the order's workspace. Source-installation attestation remains an
-- external contract prerequisite because this plan's signature has no installation_id.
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
  target_workspace_id uuid;
  target_installation_id uuid;
  event_record_id uuid;
BEGIN
  IF p_order_id IS NULL
    OR p_status IS NULL
    OR p_dafter_status IS NULL
    OR p_status NOT IN ('shipped', 'delivered', 'partially_delivered', 'returned', 'cancelled')
    OR p_dafter_status NOT IN ('assigned', 'delivered', 'returned_partial', 'returned_full', 'cancelled')
    OR p_collected_amount IS NULL OR p_collected_amount < 0
    OR p_collected_amount = 'NaN'::numeric
    OR p_occurred_at IS NULL OR p_payload_hash IS NULL
    OR p_payload_hash !~ '^[0-9a-f]{64}$'
    OR p_raw_payload IS NULL THEN
    RAISE EXCEPTION 'invalid_dafter_order_update' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_payload_hash, 0));
  SELECT e.id INTO event_record_id
  FROM public.dafter_inbound_events AS e
  WHERE e.payload_hash = p_payload_hash
  LIMIT 1;
  IF event_record_id IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'accepted', true,
      'duplicate', true,
      'updated', false,
      'order_id', p_order_id
    );
  END IF;

  SELECT o.workspace_id INTO target_workspace_id
  FROM public.orders AS o
  WHERE o.id = p_order_id
  FOR UPDATE;
  IF target_workspace_id IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT i.id INTO target_installation_id
  FROM public.dafter_workspace_installations AS i
  WHERE i.workspace_id = target_workspace_id
    AND i.status = 'active'
    AND EXISTS (
      SELECT 1 FROM public.workspaces AS w
      WHERE w.id = target_workspace_id AND w.owner_id = i.user_id
    )
    AND EXISTS (
      SELECT 1 FROM public.oauth_connections AS c
      WHERE c.user_id = i.user_id
        AND c.provider = 'dafter'
        AND c.status = 'connected'
    )
  LIMIT 1;
  IF target_installation_id IS NULL THEN
    RAISE EXCEPTION 'installation_not_active' USING ERRCODE = '42501';
  END IF;

  UPDATE public.orders
    SET status = p_status::public.order_status,
        dafter_status = p_dafter_status,
        collected_amount = p_collected_amount,
        dafter_occurred_at = p_occurred_at,
        status_source = 'dafter',
        status_updated_at = p_occurred_at
    WHERE id = p_order_id
      AND workspace_id = target_workspace_id;

  INSERT INTO public.dafter_inbound_events (
    order_id, workspace_id, installation_id, event_type, status,
    dafter_status, collected_amount, occurred_at, payload_hash, payload, received_at
  ) VALUES (
    p_order_id, target_workspace_id, target_installation_id,
    'order.status_changed', p_status, p_dafter_status,
    p_collected_amount, p_occurred_at, p_payload_hash, p_raw_payload, pg_catalog.now()
  ) RETURNING id INTO event_record_id;

  RETURN pg_catalog.jsonb_build_object(
    'accepted', true,
    'duplicate', false,
    'updated', true,
    'order_id', p_order_id,
    'workspace_id', target_workspace_id,
    'installation_id', target_installation_id,
    'event_id', event_record_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_dafter_order_status_update_v2(uuid, text, text, numeric, timestamptz, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_dafter_order_status_update_v2(uuid, text, text, numeric, timestamptz, text, jsonb) TO service_role;

COMMIT;
