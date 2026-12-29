CREATE TABLE public.dafter_product_outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('product.created', 'product.updated')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'dead_letter')),
  payload jsonb NOT NULL,
  installation_id uuid REFERENCES public.dafter_workspace_installations(id) ON DELETE SET NULL,
  idempotency_key text NOT NULL UNIQUE,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_error text,
  last_response_status integer,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX dafter_product_outbox_active_idx
  ON public.dafter_product_outbox_events(status, next_attempt_at);
CREATE INDEX dafter_product_outbox_item_idx
  ON public.dafter_product_outbox_events(workspace_id, item_id, created_at DESC);

ALTER TABLE public.dafter_product_outbox_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dafter_product_outbox_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dafter_product_outbox_events TO service_role;

CREATE OR REPLACE FUNCTION public.capture_dafter_product_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_installation_id uuid;
  v_event_type text;
  cover_image text;
  event_payload jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND NOT (
    NEW.name IS DISTINCT FROM OLD.name OR
    NEW.image_url IS DISTINCT FROM OLD.image_url OR
    NEW.image_urls IS DISTINCT FROM OLD.image_urls OR
    NEW.cost_price IS DISTINCT FROM OLD.cost_price
  ) THEN
    RETURN NEW;
  END IF;

  SELECT i.id INTO v_installation_id
  FROM public.dafter_workspace_installations AS i
  WHERE i.workspace_id = NEW.workspace_id AND i.status = 'active'
  ORDER BY i.created_at, i.id
  LIMIT 1;
  IF v_installation_id IS NULL THEN RETURN NEW; END IF;

  v_event_type := CASE WHEN TG_OP = 'INSERT' THEN 'product.created' ELSE 'product.updated' END;
  cover_image := COALESCE(NULLIF(btrim(NEW.image_urls[1]), ''), NULLIF(btrim(NEW.image_url), ''));
  event_payload := jsonb_build_object(
    'modrator_product_id', NEW.id,
    'name', NEW.name,
    'cover_image', cover_image,
    'purchase_price', NEW.cost_price,
    'occurred_at', clock_timestamp()
  );

  UPDATE public.dafter_product_outbox_events
  SET payload = event_payload,
      installation_id = v_installation_id,
      updated_at = now(),
      next_attempt_at = now(),
      locked_until = NULL,
      last_error = NULL,
      last_response_status = NULL
  WHERE workspace_id = NEW.workspace_id
    AND item_id = NEW.id
    AND event_type = v_event_type
    AND status IN ('pending', 'failed');

  IF NOT FOUND THEN
    INSERT INTO public.dafter_product_outbox_events(
      workspace_id, item_id, event_type, payload, installation_id, idempotency_key
    ) VALUES (
      NEW.workspace_id, NEW.id, v_event_type, event_payload, v_installation_id,
      'modrator:product-event:' || gen_random_uuid()::text
    );
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER capture_dafter_product_event
AFTER INSERT OR UPDATE ON public.catalog_items
FOR EACH ROW EXECUTE FUNCTION public.capture_dafter_product_event();

CREATE OR REPLACE FUNCTION public.claim_dafter_product_outbox_batch(
  p_limit integer DEFAULT 25,
  p_lock_seconds integer DEFAULT 120
)
RETURNS SETOF public.dafter_product_outbox_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  RETURN QUERY
  WITH candidates AS (
    SELECT e.id
    FROM public.dafter_product_outbox_events AS e
    WHERE e.status IN ('pending', 'failed')
      AND e.next_attempt_at <= now()
      AND (e.locked_until IS NULL OR e.locked_until <= now())
    ORDER BY e.next_attempt_at, e.created_at, e.id
    FOR UPDATE SKIP LOCKED
    LIMIT greatest(1, least(coalesce(p_limit, 25), 100))
  )
  UPDATE public.dafter_product_outbox_events AS e
  SET status = 'processing',
      attempts = e.attempts + 1,
      locked_until = now() + make_interval(secs => greatest(1, least(coalesce(p_lock_seconds, 120), 3600))),
      updated_at = now()
  FROM candidates AS c
  WHERE e.id = c.id
  RETURNING e.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_dafter_product_outbox_event(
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
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'dead_letter') THEN RAISE EXCEPTION 'invalid_product_outbox_status'; END IF;
  UPDATE public.dafter_product_outbox_events
  SET status = p_status,
      last_error = NULLIF(left(coalesce(p_error, ''), 1000), ''),
      last_response_status = p_response_status,
      locked_until = NULL,
      next_attempt_at = CASE WHEN p_status = 'failed' THEN now() + make_interval(secs => greatest(0, least(coalesce(p_backoff_seconds, 0), 86400))) ELSE next_attempt_at END,
      sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE sent_at END,
      updated_at = now()
  WHERE id = p_event_id AND status = 'processing';
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.capture_dafter_product_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_dafter_product_outbox_batch(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_dafter_product_outbox_event(uuid, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_dafter_product_outbox_batch(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_dafter_product_outbox_event(uuid, text, text, integer, integer) TO service_role;
