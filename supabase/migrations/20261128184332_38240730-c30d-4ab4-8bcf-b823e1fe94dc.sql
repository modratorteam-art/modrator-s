ALTER TABLE public.system_settings ADD COLUMN active_reply_engine text NOT NULL DEFAULT 'legacy' CHECK (active_reply_engine IN ('legacy','engine2','off')), ADD COLUMN reply_engine_revision uuid NOT NULL DEFAULT gen_random_uuid();
CREATE OR REPLACE FUNCTION public.guard_reply_engine_selection() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NEW.active_reply_engine IS DISTINCT FROM OLD.active_reply_engine THEN
  IF auth.uid() IS NOT NULL AND NOT public.has_workspace_role(OLD.workspace_id,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'Only workspace owners and admins can switch reply engines'; END IF;
  NEW.reply_engine_revision := gen_random_uuid();
 ELSE NEW.reply_engine_revision := OLD.reply_engine_revision; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_reply_engine_selection BEFORE UPDATE ON public.system_settings FOR EACH ROW EXECUTE FUNCTION public.guard_reply_engine_selection();
CREATE OR REPLACE FUNCTION public.set_reply_engine(_ws uuid, _engine text, _enabled boolean) RETURNS public.system_settings LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$ DECLARE result public.system_settings; BEGIN
 IF _engine NOT IN ('legacy','engine2') THEN RAISE EXCEPTION 'Unknown reply engine'; END IF;
 IF NOT public.has_workspace_role(_ws,auth.uid(),ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'Only workspace owners and admins can switch reply engines'; END IF;
 SELECT * INTO result FROM public.system_settings WHERE workspace_id=_ws FOR UPDATE;
 IF result.id IS NULL THEN
  INSERT INTO public.system_settings(workspace_id,system) SELECT id,system FROM public.workspaces WHERE id=_ws RETURNING * INTO result;
 END IF;
 IF _enabled THEN
  UPDATE public.system_settings SET active_reply_engine=_engine,auto_reply_enabled=true WHERE id=result.id RETURNING * INTO result;
 ELSIF result.active_reply_engine=_engine THEN
  UPDATE public.system_settings SET active_reply_engine='off',auto_reply_enabled=false WHERE id=result.id RETURNING * INTO result;
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.set_reply_engine(uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_reply_engine(uuid,text,boolean) TO authenticated,service_role;
ALTER TABLE public.engine2_runs ADD COLUMN engine_revision uuid, ADD COLUMN message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL, ADD COLUMN event_id uuid REFERENCES public.engine_events(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX engine2_runs_event_unique ON public.engine2_runs(event_id) WHERE event_id IS NOT NULL;
CREATE INDEX engine2_runs_message_idx ON public.engine2_runs(message_id);
CREATE TRIGGER engine2_runs_message_scope BEFORE INSERT OR UPDATE ON public.engine2_runs FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('messages','message_id');
CREATE TRIGGER engine2_runs_event_scope BEFORE INSERT OR UPDATE ON public.engine2_runs FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('engine_events','event_id');