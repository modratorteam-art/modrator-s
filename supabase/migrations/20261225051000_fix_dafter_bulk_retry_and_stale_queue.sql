BEGIN;

CREATE OR REPLACE FUNCTION public.retry_dafter_outbox_events(
  p_workspace_id uuid,
  p_event_id uuid DEFAULT NULL::uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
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
      last_error = NULL,
      response_status = NULL,
      updated_at = pg_catalog.now()
  WHERE e.workspace_id = p_workspace_id
    AND (p_event_id IS NULL OR e.id = p_event_id)
    AND (
      (p_event_id IS NOT NULL AND e.status IN ('failed', 'dead_letter'))
      OR (
        p_event_id IS NULL
        AND (
          e.status = 'failed'
          OR (e.status = 'processing' AND e.locked_until <= pg_catalog.now())
        )
      )
    );

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$function$;

REVOKE ALL ON FUNCTION public.retry_dafter_outbox_events(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retry_dafter_outbox_events(uuid, uuid) TO service_role;

-- إعادة عزل الصفوف القديمة التالفة التي أعيدت بالخطأ إلى pending عند الضغط الجماعي السابق
UPDATE public.dafter_outbox_events
SET status = 'dead_letter',
    next_attempt_at = 'infinity'::timestamptz,
    locked_until = NULL,
    updated_at = pg_catalog.now()
WHERE status = 'pending'
  AND (
    last_error = 'رسوم الشحن غير محفوظة للطلب'
    OR (id = '4d0ac232-b397-4596-8ad0-311551316912' AND last_error LIKE '%401%')
  );

COMMIT;
