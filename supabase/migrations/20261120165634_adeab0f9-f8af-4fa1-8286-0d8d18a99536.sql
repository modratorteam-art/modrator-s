ALTER TABLE public.catalog_items ADD COLUMN IF NOT EXISTS image_urls text[] NOT NULL DEFAULT '{}';

UPDATE public.catalog_items SET image_urls = ARRAY[image_url]
WHERE image_url IS NOT NULL AND btrim(image_url) <> '' AND cardinality(image_urls) = 0;

ALTER TABLE public.catalog_items ADD CONSTRAINT catalog_items_image_urls_max CHECK (cardinality(image_urls) <= 20);

-- The first picture is the cover; keep image_url (read by older code paths) in sync with it.
CREATE OR REPLACE FUNCTION public.sync_item_cover_image()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.image_urls IS DISTINCT FROM OLD.image_urls THEN
    NEW.image_url := NEW.image_urls[1];
  ELSIF NEW.image_url IS DISTINCT FROM OLD.image_url THEN
    NEW.image_urls := CASE WHEN NEW.image_url IS NULL OR btrim(NEW.image_url) = '' THEN NEW.image_urls[2:]
                           ELSE ARRAY[NEW.image_url] || array_remove(NEW.image_urls[2:], NEW.image_url) END;
  END IF;
  IF TG_OP = 'INSERT' AND cardinality(NEW.image_urls) = 0 AND NEW.image_url IS NOT NULL AND btrim(NEW.image_url) <> '' THEN
    NEW.image_urls := ARRAY[NEW.image_url];
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER sync_item_cover_image BEFORE INSERT OR UPDATE ON public.catalog_items
FOR EACH ROW EXECUTE FUNCTION public.sync_item_cover_image();