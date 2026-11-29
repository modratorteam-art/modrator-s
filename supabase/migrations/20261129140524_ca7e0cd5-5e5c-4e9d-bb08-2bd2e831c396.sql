ALTER TABLE public.guidance_cards_v2 ADD COLUMN IF NOT EXISTS item_id uuid REFERENCES public.catalog_items(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS guidance_cards_v2_item_idx ON public.guidance_cards_v2(item_id);
DROP TRIGGER IF EXISTS scope_item ON public.guidance_cards_v2;
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.guidance_cards_v2 FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');
CREATE OR REPLACE FUNCTION public.validate_guidance_card_v2()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
BEGIN
 NEW.customer_trigger := btrim(NEW.customer_trigger);
 NEW.reply_text := btrim(NEW.reply_text);
 IF NEW.customer_trigger = '' AND jsonb_array_length(coalesce(NEW.trigger_attachments,'[]'::jsonb)) = 0 THEN RAISE EXCEPTION 'Question is required'; END IF;
 IF NEW.reply_text = '' AND btrim(coalesce(NEW.action_text,'')) = '' AND jsonb_array_length(coalesce(NEW.reply_attachments,'[]'::jsonb)) = 0 AND jsonb_array_length(coalesce(NEW.action_attachments,'[]'::jsonb)) = 0 THEN RAISE EXCEPTION 'Reply or action is required'; END IF;
 NEW.condition_ids := coalesce(NEW.condition_ids, '{}'::uuid[]);
 IF EXISTS (SELECT 1 FROM unnest(NEW.condition_ids) AS selected(id) WHERE selected.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.reply_conditions c WHERE c.id = selected.id AND c.workspace_id = NEW.workspace_id AND c.system = NEW.system)) THEN
 RAISE EXCEPTION 'Reply conditions must belong to the same workspace and system'; END IF;
 NEW.condition_ids := ARRAY(SELECT DISTINCT x FROM unnest(NEW.condition_ids) AS x ORDER BY x);
 RETURN NEW;
END; $function$;