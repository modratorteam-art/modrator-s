CREATE OR REPLACE FUNCTION public.log_guidance_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.audit_logs(workspace_id, system, actor_id, action, target, details)
  VALUES (NEW.workspace_id, NEW.system, auth.uid(), 'guidance_card.' || lower(TG_OP), NEW.id::text,
    jsonb_build_object('title', NEW.title, 'status', NEW.status, 'items', NEW.item_ids, 'situations', NEW.situation_ids));
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.log_guidance_change() FROM PUBLIC, anon, authenticated;