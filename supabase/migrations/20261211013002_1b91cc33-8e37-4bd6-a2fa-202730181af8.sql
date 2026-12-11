CREATE OR REPLACE FUNCTION public.claim_dafter_order_event(p_order_id uuid) RETURNS SETOF public.dafter_outbox_events LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ BEGIN
 RETURN QUERY WITH candidate AS (SELECT id FROM public.dafter_outbox_events WHERE order_id=p_order_id AND status IN ('pending','failed') AND (locked_until IS NULL OR locked_until<=now()) AND payload IS NOT NULL ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
 UPDATE public.dafter_outbox_events e SET locked_until=now()+interval '1 hour',attempts=e.attempts+1,updated_at=now() FROM candidate c WHERE e.id=c.id RETURNING e.*;
END $$;
REVOKE ALL ON FUNCTION public.claim_dafter_order_event(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_dafter_order_event(uuid) TO service_role;