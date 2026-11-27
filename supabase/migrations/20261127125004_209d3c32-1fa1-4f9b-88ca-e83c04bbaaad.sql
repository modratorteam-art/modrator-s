-- Backfill only missing subsection identifiers, preserving existing content and identifiers.
DO $$
DECLARE g record; chosen text;
BEGIN
  FOR g IN SELECT workspace_id, system, section_id, btrim(subsection_name) AS name
    FROM public.merge_info_entries WHERE btrim(subsection_name) <> ''
    GROUP BY workspace_id, system, section_id, btrim(subsection_name)
    HAVING bool_or(btrim(subsection_id) = '')
  LOOP
    SELECT subsection_id INTO chosen FROM public.merge_info_entries
      WHERE workspace_id = g.workspace_id AND system = g.system AND section_id = g.section_id
        AND btrim(subsection_name) = g.name AND btrim(subsection_id) <> ''
      ORDER BY created_at, id LIMIT 1;
    IF chosen IS NULL THEN
      LOOP
        chosen := 'sub_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.merge_info_entries WHERE workspace_id = g.workspace_id AND system = g.system AND section_id = g.section_id AND subsection_id = chosen);
      END LOOP;
    END IF;
    UPDATE public.merge_info_entries SET subsection_id = chosen
      WHERE workspace_id = g.workspace_id AND system = g.system AND section_id = g.section_id
        AND btrim(subsection_name) = g.name AND btrim(subsection_id) = '';
  END LOOP;
END $$;

-- Invoker rights preserve existing RLS; serialize siblings to avoid competing allocations.
CREATE OR REPLACE FUNCTION public.ensure_merge_subsection_id()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE known text;
BEGIN
  IF btrim(NEW.subsection_name) = '' THEN
    NEW.subsection_id := '';
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.workspace_id::text || ':' || NEW.system::text || ':' || NEW.section_id, 0));
  SELECT e.subsection_id INTO known FROM public.merge_info_entries e
    WHERE e.workspace_id = NEW.workspace_id AND e.system = NEW.system AND e.section_id = NEW.section_id
      AND btrim(e.subsection_name) = btrim(NEW.subsection_name) AND btrim(e.subsection_id) <> ''
      AND e.id <> NEW.id ORDER BY e.created_at, e.id LIMIT 1;
  IF known IS NOT NULL THEN
    NEW.subsection_id := known;
  ELSIF btrim(NEW.subsection_id) = '' OR EXISTS (
    SELECT 1 FROM public.merge_info_entries e WHERE e.workspace_id = NEW.workspace_id AND e.system = NEW.system
      AND e.section_id = NEW.section_id AND e.subsection_id = NEW.subsection_id
      AND btrim(e.subsection_name) <> btrim(NEW.subsection_name) AND e.id <> NEW.id
  ) THEN
    LOOP
      NEW.subsection_id := 'sub_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.merge_info_entries e WHERE e.workspace_id = NEW.workspace_id
        AND e.system = NEW.system AND e.section_id = NEW.section_id AND e.subsection_id = NEW.subsection_id);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ensure_merge_subsection_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_merge_subsection_id() TO authenticated, service_role;
CREATE TRIGGER ensure_merge_subsection_id BEFORE INSERT OR UPDATE OF subsection_name, subsection_id, section_id
ON public.merge_info_entries FOR EACH ROW EXECUTE FUNCTION public.ensure_merge_subsection_id();
ALTER TABLE public.merge_info_entries ADD CONSTRAINT merge_named_subsection_has_id
CHECK (btrim(subsection_name) = '' OR btrim(subsection_id) <> '');