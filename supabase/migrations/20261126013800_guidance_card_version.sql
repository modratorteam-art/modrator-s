-- Guidance card processing, stage 1: every card carries a version number that rises on each content edit.
ALTER TABLE public.guidance_cards ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.bump_guidance_card_version()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.title IS DISTINCT FROM OLD.title OR NEW.description IS DISTINCT FROM OLD.description THEN
    NEW.version := OLD.version + 1;
  ELSE
    NEW.version := OLD.version;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS bump_guidance_card_version ON public.guidance_cards;
CREATE TRIGGER bump_guidance_card_version BEFORE UPDATE ON public.guidance_cards
FOR EACH ROW EXECUTE FUNCTION public.bump_guidance_card_version();
