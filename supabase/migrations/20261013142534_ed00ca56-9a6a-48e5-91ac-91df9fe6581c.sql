CREATE OR REPLACE FUNCTION public.guard_test_flag()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.is_test IS DISTINCT FROM OLD.is_test THEN
    RAISE EXCEPTION 'is_test cannot change';
  END IF;
  IF TG_TABLE_NAME = 'conversations' THEN
    IF NEW.customer_id IS NOT NULL
       AND (SELECT is_test FROM public.customers WHERE id = NEW.customer_id) IS DISTINCT FROM NEW.is_test THEN
      RAISE EXCEPTION 'test conversations must use test customers';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;