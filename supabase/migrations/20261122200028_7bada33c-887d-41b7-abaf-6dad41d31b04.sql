DROP TABLE IF EXISTS public.knowledge_source_versions CASCADE;
DROP TABLE IF EXISTS public.knowledge_sources CASCADE;
DROP TABLE IF EXISTS public.knowledge_messages CASCADE;
DROP TABLE IF EXISTS public.knowledge_proposals CASCADE;
DROP TABLE IF EXISTS public.knowledge_threads CASCADE;
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('knowledge_apply_proposal','knowledge_rollback','knowledge_record_version','knowledge_write','knowledge_write_catalog','knowledge_row','knowledge_table')
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE'; END LOOP;
END $$;