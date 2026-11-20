ALTER TABLE public.workspaces ADD COLUMN system public.business_system NOT NULL DEFAULT 'services';
UPDATE public.workspaces w SET system = p.active_system FROM public.profiles p WHERE p.id = w.owner_id;

CREATE OR REPLACE FUNCTION public.lock_workspace_system() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.system IS DISTINCT FROM OLD.system THEN RAISE EXCEPTION 'workspace system is immutable'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER workspaces_lock_system BEFORE UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.lock_workspace_system();

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ws uuid; nm text; bn text; sys public.business_system;
BEGIN
  nm := COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email,'@',1));
  bn := COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'business_name'), ''), 'مساحة ' || nm);
  sys := CASE WHEN NEW.raw_user_meta_data->>'business_system' = 'ecommerce' THEN 'ecommerce'::public.business_system ELSE 'services'::public.business_system END;
  INSERT INTO public.workspaces(name, owner_id, system) VALUES (bn, NEW.id, sys) RETURNING id INTO ws;
  INSERT INTO public.workspace_members(workspace_id, user_id, role) VALUES (ws, NEW.id, 'owner');
  INSERT INTO public.profiles(id, display_name, active_workspace_id, active_system) VALUES (NEW.id, nm, ws, sys);
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_workspace(_name text, _system public.business_system) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ws uuid; uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF _name IS NULL OR length(trim(_name)) = 0 THEN RAISE EXCEPTION 'name required'; END IF;
  INSERT INTO public.workspaces(name, owner_id, system) VALUES (trim(_name), uid, _system) RETURNING id INTO ws;
  INSERT INTO public.workspace_members(workspace_id, user_id, role) VALUES (ws, uid, 'owner');
  UPDATE public.profiles SET active_workspace_id = ws, active_system = _system WHERE id = uid;
  RETURN ws;
END; $$;
REVOKE EXECUTE ON FUNCTION public.create_workspace(text, public.business_system) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_workspace(text, public.business_system) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_active_workspace(_ws uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sys public.business_system;
BEGIN
  IF NOT public.is_workspace_member(_ws, auth.uid()) THEN RAISE EXCEPTION 'not a member'; END IF;
  SELECT system INTO sys FROM public.workspaces WHERE id = _ws;
  UPDATE public.profiles SET active_workspace_id = _ws, active_system = sys WHERE id = auth.uid();
END; $$;
REVOKE EXECUTE ON FUNCTION public.set_active_workspace(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_active_workspace(uuid) TO authenticated;