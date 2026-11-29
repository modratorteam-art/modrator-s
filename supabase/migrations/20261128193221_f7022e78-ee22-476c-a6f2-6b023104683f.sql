ALTER TABLE public.engine2_prompts ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE public.engine2_media (workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE, system public.business_system NOT NULL, path text NOT NULL, kind text NOT NULL, mime text NOT NULL, understood text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,system,path));
GRANT SELECT ON public.engine2_media TO authenticated;
GRANT ALL ON public.engine2_media TO service_role;
ALTER TABLE public.engine2_media ENABLE ROW LEVEL SECURITY;
CREATE POLICY engine2_media_read ON public.engine2_media FOR SELECT TO authenticated USING(public.is_workspace_member(workspace_id,(SELECT auth.uid())));
CREATE TRIGGER engine2_media_touch BEFORE UPDATE ON public.engine2_media FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE OR REPLACE FUNCTION public.validate_engine2_media() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE col text; a jsonb; arr jsonb; p text; cols text[];
BEGIN
 cols := CASE TG_TABLE_NAME WHEN 'engine2_prompts' THEN ARRAY['attachments'] WHEN 'reply_conditions' THEN ARRAY['attachments'] WHEN 'guidance_cards_v2' THEN ARRAY['trigger_attachments','reply_attachments','action_attachments'] ELSE ARRAY['attachments','context_attachments','final_attachments'] END;
 FOREACH col IN ARRAY cols LOOP
  arr := to_jsonb(NEW)->col;
  IF jsonb_typeof(arr) <> 'array' THEN RAISE EXCEPTION 'Invalid media list'; END IF;
  FOR a IN SELECT value FROM jsonb_array_elements(arr) LOOP
   p := a->>'path';
   IF p IS NULL OR p NOT LIKE NEW.workspace_id::text || '/%' OR p LIKE '%..%' OR position(chr(92) in p)>0 OR coalesce(a->>'kind','') NOT IN ('image','audio') OR coalesce(a->>'mime','') !~ '^(image|audio)/' THEN RAISE EXCEPTION 'Invalid media scope or type'; END IF;
   IF TG_TABLE_NAME IN ('reply_conditions','guidance_cards_v2','engine2_prompts') AND p NOT LIKE NEW.workspace_id::text || '/guidance/' || NEW.system::text || '/%' THEN RAISE EXCEPTION 'Invalid guidance media system'; END IF;
  END LOOP;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER engine2_prompts_media_guard BEFORE INSERT OR UPDATE ON public.engine2_prompts FOR EACH ROW EXECUTE FUNCTION public.validate_engine2_media();