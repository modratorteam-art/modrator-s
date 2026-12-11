REVOKE ALL ON FUNCTION public.save_dafter_item_mapping(uuid,uuid,uuid,text,text) FROM authenticated;
REVOKE ALL ON FUNCTION public.backfill_dafter_order_events(uuid,integer) FROM authenticated;
DO $$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.save_dafter_item_mapping(uuid,uuid,uuid,text,text)'::regprocedure) INTO definition;
 definition:=replace(definition,'_external_variant_id text)','_external_variant_id text, _actor uuid)');
 definition:=replace(definition,'auth.uid()','_actor');
 EXECUTE definition;
 SELECT pg_get_functiondef('public.backfill_dafter_order_events(uuid,integer)'::regprocedure) INTO definition;
 definition:=replace(definition,'_limit integer DEFAULT 100)','_limit integer, _actor uuid)');
 definition:=replace(definition,'auth.uid()','_actor');
 EXECUTE definition;
END $$;
REVOKE ALL ON FUNCTION public.save_dafter_item_mapping(uuid,uuid,uuid,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_dafter_item_mapping(uuid,uuid,uuid,text,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.backfill_dafter_order_events(uuid,integer,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.backfill_dafter_order_events(uuid,integer,uuid) TO service_role;