DROP TABLE IF EXISTS public.merge_info_entries CASCADE;
DROP TABLE IF EXISTS public.merge_info_issues CASCADE;
DROP TABLE IF EXISTS public.card_processing_runs CASCADE;
DROP TABLE IF EXISTS public.card_processing_prompts CASCADE;
DROP TABLE IF EXISTS public.reply_engine_prompts CASCADE;
DROP FUNCTION IF EXISTS public.set_merge_info_identifiers() CASCADE;
DROP FUNCTION IF EXISTS public.touch_reply_engine_prompt() CASCADE;
ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS system_settings_active_reply_engine_check;
ALTER TABLE public.system_settings ALTER COLUMN active_reply_engine SET DEFAULT 'engine2';
UPDATE public.system_settings SET active_reply_engine = CASE WHEN active_reply_engine='off' THEN 'off' ELSE 'engine2' END WHERE active_reply_engine <> 'engine2';
ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_active_reply_engine_check CHECK (active_reply_engine IN ('engine2','off'));
CREATE OR REPLACE FUNCTION public.guard_reply_engine_selection() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NEW.active_reply_engine IS DISTINCT FROM OLD.active_reply_engine THEN
  IF auth.uid() IS NOT NULL AND NOT public.has_workspace_role(OLD.workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'Only workspace owners and admins can change automatic replies'; END IF;
  NEW.reply_engine_revision := gen_random_uuid();
 ELSE NEW.reply_engine_revision := OLD.reply_engine_revision; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.set_reply_engine(_ws uuid, _engine text, _enabled boolean) RETURNS public.system_settings LANGUAGE plpgsql SET search_path=public AS $$ DECLARE result public.system_settings; BEGIN
 IF _engine <> 'engine2' THEN RAISE EXCEPTION 'Unknown reply engine'; END IF;
 IF NOT public.has_workspace_role(_ws,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'Only workspace owners and admins can change automatic replies'; END IF;
 SELECT * INTO result FROM public.system_settings WHERE workspace_id=_ws FOR UPDATE;
 IF result.id IS NULL THEN
  INSERT INTO public.system_settings(workspace_id,system) SELECT id,system FROM public.workspaces WHERE id=_ws RETURNING * INTO result;
 END IF;
 UPDATE public.system_settings SET active_reply_engine=CASE WHEN _enabled THEN 'engine2' ELSE 'off' END,auto_reply_enabled=_enabled WHERE id=result.id RETURNING * INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.set_reply_engine(uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_reply_engine(uuid,text,boolean) TO authenticated,service_role;