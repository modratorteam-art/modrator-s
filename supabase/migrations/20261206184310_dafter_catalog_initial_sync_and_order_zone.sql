BEGIN;

-- Match Dafter sync_version bigint without allowing JavaScript numeric rounding.
ALTER TABLE public.dafter_governorates
  ALTER COLUMN version TYPE bigint USING version::bigint;
ALTER TABLE public.dafter_delivery_zones
  ALTER COLUMN version TYPE bigint USING version::bigint;

-- Preserve existing local shipping_regions and orders. This nullable mapping is explicit,
-- workspace-scoped, and does not convert local UUIDs into Dafter UUIDs.
ALTER TABLE public.shipping_regions
  ADD COLUMN dafter_delivery_zone_id uuid;
ALTER TABLE public.shipping_regions
  ADD CONSTRAINT shipping_regions_dafter_delivery_zone_fkey
  FOREIGN KEY (workspace_id, dafter_delivery_zone_id)
  REFERENCES public.dafter_delivery_zones(workspace_id, dafter_delivery_zone_id)
  ON DELETE RESTRICT;

ALTER TABLE public.dafter_workspace_installations
  ADD COLUMN initial_sync_offset integer NOT NULL DEFAULT 0 CHECK (initial_sync_offset >= 0),
  ADD COLUMN initial_sync_complete boolean NOT NULL DEFAULT false,
  ADD COLUMN initial_sync_updated_at timestamptz;

-- The event processor was created by the previous migration with integer casts. Replace only
-- those casts after widening the destination columns, and fail closed if the expected body differs.
DO $migration$
DECLARE
  function_sql text;
  replaced_sql text;
BEGIN
  SELECT pg_get_functiondef(
    'public.apply_dafter_delivery_catalog_event(uuid,uuid,uuid,text,text,text,jsonb)'::regprocedure
  ) INTO function_sql;
  replaced_sql := replace(function_sql, '::integer', '::bigint');
  IF replaced_sql = function_sql OR position('::integer' IN function_sql) = 0 THEN
    RAISE EXCEPTION 'unexpected apply_dafter_delivery_catalog_event definition';
  END IF;
  EXECUTE replaced_sql;
END
$migration$;

CREATE OR REPLACE FUNCTION public.apply_dafter_delivery_catalog_snapshot_page(
  p_workspace_id uuid,
  p_installation_id uuid,
  p_offset integer,
  p_next_offset integer,
  p_governorates jsonb,
  p_delivery_zones jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  installation public.dafter_workspace_installations%ROWTYPE;
  item jsonb;
  parent jsonb;
  gov_id uuid;
  zone_id uuid;
  gov_row_id uuid;
  zone_count integer := 0;
  governorate_count integer := 0;
  completed boolean;
BEGIN
  IF p_offset IS NULL OR p_offset < 0
    OR (p_next_offset IS NOT NULL AND p_next_offset <= p_offset)
    OR jsonb_typeof(p_governorates) <> 'array'
    OR jsonb_typeof(p_delivery_zones) <> 'array'
    OR jsonb_array_length(p_governorates) > 100
    OR jsonb_array_length(p_delivery_zones) > 200 THEN
    RAISE EXCEPTION 'invalid_catalog_page' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO installation
  FROM public.dafter_workspace_installations i
  WHERE i.id = p_installation_id
    AND i.workspace_id = p_workspace_id
    AND i.status IN ('pending', 'active')
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'installation_not_active' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.oauth_connections c
    WHERE c.user_id = installation.user_id
      AND c.provider = 'dafter'
      AND c.status = 'connected'
      AND 'delivery_catalog:read' = ANY(c.scopes)
  ) THEN
    RAISE EXCEPTION 'delivery_catalog_authorization_missing' USING ERRCODE = '42501';
  END IF;
  IF installation.initial_sync_complete THEN
    RETURN jsonb_build_object('complete', true, 'next_offset', null, 'already_complete', true);
  END IF;
  IF p_offset <> installation.initial_sync_offset THEN
    RAISE EXCEPTION 'catalog_sync_cursor_mismatch' USING ERRCODE = '40001';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_governorates)
  LOOP
    IF jsonb_typeof(item) <> 'object'
      OR coalesce(item->>'governorate_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      OR coalesce(item->>'version', '') !~ '^[1-9][0-9]*$'
      OR (item->>'version')::numeric > 9223372036854775807
      OR jsonb_typeof(item->'is_active') <> 'boolean'
      OR length(btrim(coalesce(item->>'name', ''))) NOT BETWEEN 1 AND 255
      OR coalesce(item->>'updated_at', '') = '' THEN
      RAISE EXCEPTION 'invalid_governorate_snapshot' USING ERRCODE = '22023';
    END IF;
    gov_id := (item->>'governorate_id')::uuid;
    INSERT INTO public.dafter_governorates (
      workspace_id, dafter_governorate_id, name, is_active, version, source_updated_at
    ) VALUES (
      p_workspace_id, gov_id, btrim(item->>'name'), (item->>'is_active')::boolean,
      (item->>'version')::bigint, (item->>'updated_at')::timestamptz
    )
    ON CONFLICT (workspace_id, dafter_governorate_id) DO UPDATE SET
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active,
      version = EXCLUDED.version,
      source_updated_at = EXCLUDED.source_updated_at,
      received_at = now()
    WHERE EXCLUDED.version > public.dafter_governorates.version;
    governorate_count := governorate_count + 1;
  END LOOP;

  FOR item IN SELECT value FROM jsonb_array_elements(p_delivery_zones)
  LOOP
    parent := item->'governorate';
    IF jsonb_typeof(item) <> 'object'
      OR coalesce(item->>'delivery_zone_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      OR coalesce(item->>'governorate_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      OR jsonb_typeof(parent) <> 'object'
      OR item->>'governorate_id' <> parent->>'governorate_id'
      OR coalesce(item->>'version', '') !~ '^[1-9][0-9]*$'
      OR (item->>'version')::numeric > 9223372036854775807
      OR jsonb_typeof(item->'is_active') <> 'boolean'
      OR length(btrim(coalesce(item->>'name', ''))) NOT BETWEEN 1 AND 255
      OR coalesce(item->>'updated_at', '') = ''
      OR coalesce(parent->>'version', '') !~ '^[1-9][0-9]*$'
      OR (parent->>'version')::numeric > 9223372036854775807
      OR jsonb_typeof(parent->'is_active') <> 'boolean'
      OR length(btrim(coalesce(parent->>'name', ''))) NOT BETWEEN 1 AND 255
      OR coalesce(parent->>'updated_at', '') = '' THEN
      RAISE EXCEPTION 'invalid_delivery_zone_snapshot' USING ERRCODE = '22023';
    END IF;
    gov_id := (parent->>'governorate_id')::uuid;
    zone_id := (item->>'delivery_zone_id')::uuid;

    INSERT INTO public.dafter_governorates (
      workspace_id, dafter_governorate_id, name, is_active, version, source_updated_at
    ) VALUES (
      p_workspace_id, gov_id, btrim(parent->>'name'), (parent->>'is_active')::boolean,
      (parent->>'version')::bigint, (parent->>'updated_at')::timestamptz
    )
    ON CONFLICT (workspace_id, dafter_governorate_id) DO UPDATE SET
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active,
      version = EXCLUDED.version,
      source_updated_at = EXCLUDED.source_updated_at,
      received_at = now()
    WHERE EXCLUDED.version > public.dafter_governorates.version;

    SELECT id INTO gov_row_id FROM public.dafter_governorates
    WHERE workspace_id = p_workspace_id AND dafter_governorate_id = gov_id;
    IF gov_row_id IS NULL THEN
      RAISE EXCEPTION 'governorate_not_resolved' USING ERRCODE = '23503';
    END IF;

    INSERT INTO public.dafter_delivery_zones (
      workspace_id, dafter_delivery_zone_id, dafter_governorate_id, governorate_id,
      name, is_active, version, source_updated_at
    ) VALUES (
      p_workspace_id, zone_id, gov_id, gov_row_id, btrim(item->>'name'),
      (item->>'is_active')::boolean, (item->>'version')::bigint,
      (item->>'updated_at')::timestamptz
    )
    ON CONFLICT (workspace_id, dafter_delivery_zone_id) DO UPDATE SET
      dafter_governorate_id = EXCLUDED.dafter_governorate_id,
      governorate_id = EXCLUDED.governorate_id,
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active,
      version = EXCLUDED.version,
      source_updated_at = EXCLUDED.source_updated_at,
      received_at = now()
    WHERE EXCLUDED.version > public.dafter_delivery_zones.version;
    zone_count := zone_count + 1;
  END LOOP;

  completed := p_next_offset IS NULL;
  UPDATE public.dafter_workspace_installations
  SET initial_sync_offset = coalesce(p_next_offset, p_offset),
      initial_sync_complete = completed,
      initial_sync_updated_at = now(),
      updated_at = now()
  WHERE id = p_installation_id AND workspace_id = p_workspace_id;

  RETURN jsonb_build_object(
    'complete', completed,
    'next_offset', p_next_offset,
    'governorates_seen', governorate_count,
    'zones_seen', zone_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_dafter_delivery_catalog_snapshot_page(uuid, uuid, integer, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_dafter_delivery_catalog_snapshot_page(uuid, uuid, integer, integer, jsonb, jsonb) TO service_role;

COMMIT;
