ALTER TABLE public.reply_conditions ADD COLUMN criterion text NOT NULL DEFAULT '', ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.guidance_cards_v2 ADD COLUMN action_text text NOT NULL DEFAULT '', ADD COLUMN trigger_attachments jsonb NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN reply_attachments jsonb NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN action_attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.engine2_runs ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN context_attachments jsonb NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN final_attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE OR REPLACE FUNCTION public.validate_engine2_media() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE col text; a jsonb; arr jsonb; p text; cols text[];
BEGIN
 cols := CASE TG_TABLE_NAME WHEN 'reply_conditions' THEN ARRAY['attachments'] WHEN 'guidance_cards_v2' THEN ARRAY['trigger_attachments','reply_attachments','action_attachments'] ELSE ARRAY['attachments','context_attachments','final_attachments'] END;
 FOREACH col IN ARRAY cols LOOP
  arr := to_jsonb(NEW)->col;
  IF jsonb_typeof(arr) <> 'array' THEN RAISE EXCEPTION 'Invalid media list'; END IF;
  FOR a IN SELECT value FROM jsonb_array_elements(arr) LOOP
   p := a->>'path';
   IF p IS NULL OR p NOT LIKE NEW.workspace_id::text || '/%' OR p LIKE '%..%' OR p LIKE '%\\%' OR coalesce(a->>'kind','') NOT IN ('image','audio') OR coalesce(a->>'mime','') !~ '^(image|audio)/' THEN RAISE EXCEPTION 'Invalid media scope or type'; END IF;
   IF TG_TABLE_NAME IN ('reply_conditions','guidance_cards_v2') AND p NOT LIKE NEW.workspace_id::text || '/guidance/' || NEW.system::text || '/%' THEN RAISE EXCEPTION 'Invalid guidance media system'; END IF;
  END LOOP;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER reply_conditions_media_guard BEFORE INSERT OR UPDATE ON public.reply_conditions FOR EACH ROW EXECUTE FUNCTION public.validate_engine2_media();
CREATE TRIGGER guidance_cards_v2_media_guard BEFORE INSERT OR UPDATE ON public.guidance_cards_v2 FOR EACH ROW EXECUTE FUNCTION public.validate_engine2_media();
CREATE TRIGGER engine2_runs_media_guard BEFORE INSERT OR UPDATE ON public.engine2_runs FOR EACH ROW EXECUTE FUNCTION public.validate_engine2_media();