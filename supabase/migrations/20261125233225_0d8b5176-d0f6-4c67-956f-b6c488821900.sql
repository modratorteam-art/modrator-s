CREATE OR REPLACE FUNCTION public.log_guidance_change()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.audit_logs(workspace_id, system, actor_id, action, target, details)
  VALUES (NEW.workspace_id, NEW.system, auth.uid(), 'guidance_card.' || lower(TG_OP), NEW.id::text,
    jsonb_build_object('title', NEW.title, 'status', NEW.status, 'items', NEW.item_ids));
  RETURN NULL;
END $function$;