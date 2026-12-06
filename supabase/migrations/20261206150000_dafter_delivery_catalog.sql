BEGIN;

ALTER TABLE public.oauth_client_states
  ADD COLUMN requested_scopes text[] NOT NULL DEFAULT '{}';

-- A workspace-specific binding. The UUID is the opaque installation identifier Dafter
-- must attach to delivery-catalog webhook events; it is not a user ID or a secret.
CREATE TABLE public.dafter_workspace_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL UNIQUE REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, workspace_id)
);
ALTER TABLE public.dafter_workspace_installations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dafter_workspace_installations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dafter_workspace_installations TO service_role;
CREATE POLICY dafter_workspace_installations_deny_clients
  ON public.dafter_workspace_installations FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TABLE public.dafter_governorates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  dafter_governorate_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 255),
  is_active boolean NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  source_updated_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, dafter_governorate_id),
  UNIQUE (id, workspace_id)
);
CREATE INDEX dafter_governorates_workspace_active_idx
  ON public.dafter_governorates (workspace_id, is_active, name);
ALTER TABLE public.dafter_governorates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dafter_governorates FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dafter_governorates TO service_role;
CREATE POLICY dafter_governorates_deny_clients
  ON public.dafter_governorates FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE TABLE public.dafter_delivery_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  dafter_delivery_zone_id uuid NOT NULL,
  dafter_governorate_id uuid NOT NULL,
  governorate_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 255),
  is_active boolean NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  source_updated_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, dafter_delivery_zone_id),
  FOREIGN KEY (governorate_id, workspace_id)
    REFERENCES public.dafter_governorates(id, workspace_id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, dafter_governorate_id)
    REFERENCES public.dafter_governorates(workspace_id, dafter_governorate_id) ON DELETE RESTRICT
);
CREATE INDEX dafter_delivery_zones_workspace_governorate_idx
  ON public.dafter_delivery_zones (workspace_id, governorate_id, is_active, name);
ALTER TABLE public.dafter_delivery_zones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dafter_delivery_zones FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dafter_delivery_zones TO service_role;
CREATE POLICY dafter_delivery_zones_deny_clients
  ON public.dafter_delivery_zones FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

-- Reuse the existing Dafter inbound ledger rather than introducing a parallel event system.
ALTER TABLE public.dafter_inbound_events
  ALTER COLUMN order_id DROP NOT NULL,
  ALTER COLUMN status DROP NOT NULL,
  ALTER COLUMN dafter_status DROP NOT NULL,
  ALTER COLUMN collected_amount DROP NOT NULL,
  ALTER COLUMN occurred_at DROP NOT NULL;
ALTER TABLE public.dafter_inbound_events
  DROP CONSTRAINT dafter_inbound_events_event_type_check;
ALTER TABLE public.dafter_inbound_events
  ADD CONSTRAINT dafter_inbound_events_event_type_check
  CHECK (event_type IN ('order.status_changed', 'governorate.upsert', 'delivery_zone.upsert'));
ALTER TABLE public.dafter_inbound_events
  ADD COLUMN workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  ADD COLUMN installation_id uuid,
  ADD COLUMN event_id uuid,
  ADD COLUMN idempotency_key text,
  ADD COLUMN payload jsonb;
CREATE UNIQUE INDEX dafter_inbound_events_installation_idempotency_key
  ON public.dafter_inbound_events (installation_id, idempotency_key)
  WHERE installation_id IS NOT NULL AND idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX dafter_inbound_events_installation_event_id
  ON public.dafter_inbound_events (installation_id, event_id)
  WHERE installation_id IS NOT NULL AND event_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.apply_dafter_delivery_catalog_event(
  p_workspace_id uuid,
  p_installation_id uuid,
  p_event_id uuid,
  p_idempotency_key text,
  p_event_type text,
  p_payload_hash text,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  event_row_id uuid;
  gov jsonb;
  zone jsonb;
  gov_id uuid;
  zone_id uuid;
  gov_row_id uuid;
  applied boolean := false;
  event_record_id uuid;
BEGIN
  IF p_event_type NOT IN ('governorate.upsert', 'delivery_zone.upsert')
    OR p_payload_hash !~ '^[0-9a-f]{64}$'
    OR p_idempotency_key IS NULL OR length(p_idempotency_key) NOT BETWEEN 1 AND 256 THEN
    RAISE EXCEPTION 'invalid_delivery_catalog_event' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.dafter_workspace_installations i
    WHERE i.id = p_installation_id
      AND i.workspace_id = p_workspace_id
      AND i.status = 'active'
      AND EXISTS (
        SELECT 1 FROM public.oauth_connections c
        WHERE c.user_id = i.user_id
          AND c.provider = 'dafter'
          AND c.status = 'connected'
          AND 'delivery_catalog:read' = ANY(c.scopes)
      )
  ) THEN
    RAISE EXCEPTION 'installation_not_active' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.dafter_inbound_events (
    order_id, workspace_id, installation_id, event_id, idempotency_key,
    event_type, status, payload_hash, payload, received_at
  ) VALUES (
    NULL, p_workspace_id, p_installation_id, p_event_id, p_idempotency_key,
    p_event_type, 'received', p_payload_hash, p_payload, now()
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO event_record_id;

  IF event_record_id IS NULL THEN
    RETURN jsonb_build_object('accepted', true, 'duplicate', true, 'applied', false);
  END IF;

  IF p_event_type = 'governorate.upsert' THEN
    gov := p_payload->'governorate';
    IF jsonb_typeof(gov) <> 'object'
      OR coalesce(gov->>'governorate_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      OR coalesce(gov->>'version', '') !~ '^[1-9][0-9]*$'
      OR jsonb_typeof(gov->'is_active') <> 'boolean'
      OR length(btrim(coalesce(gov->>'name', ''))) NOT BETWEEN 1 AND 255
      OR coalesce(gov->>'updated_at', '') = '' THEN
      RAISE EXCEPTION 'invalid_governorate_payload' USING ERRCODE = '22023';
    END IF;
    gov_id := (gov->>'governorate_id')::uuid;
    INSERT INTO public.dafter_governorates (
      workspace_id, dafter_governorate_id, name, is_active, version, source_updated_at
    ) VALUES (
      p_workspace_id, gov_id, btrim(gov->>'name'), (gov->>'is_active')::boolean,
      (gov->>'version')::integer, (gov->>'updated_at')::timestamptz
    )
    ON CONFLICT (workspace_id, dafter_governorate_id) DO UPDATE SET
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active,
      version = EXCLUDED.version,
      source_updated_at = EXCLUDED.source_updated_at,
      received_at = now()
    WHERE EXCLUDED.version > public.dafter_governorates.version
    RETURNING id INTO gov_row_id;
    applied := gov_row_id IS NOT NULL;
  ELSE
    zone := p_payload->'delivery_zone';
    gov := zone->'governorate';
    IF jsonb_typeof(zone) <> 'object'
      OR coalesce(zone->>'delivery_zone_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      OR coalesce(zone->>'version', '') !~ '^[1-9][0-9]*$'
      OR jsonb_typeof(zone->'is_active') <> 'boolean'
      OR length(btrim(coalesce(zone->>'name', ''))) NOT BETWEEN 1 AND 255
      OR coalesce(zone->>'updated_at', '') = ''
      OR jsonb_typeof(gov) <> 'object'
      OR coalesce(gov->>'governorate_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      OR coalesce(gov->>'version', '') !~ '^[1-9][0-9]*$'
      OR jsonb_typeof(gov->'is_active') <> 'boolean'
      OR length(btrim(coalesce(gov->>'name', ''))) NOT BETWEEN 1 AND 255
      OR coalesce(gov->>'updated_at', '') = '' THEN
      RAISE EXCEPTION 'invalid_delivery_zone_payload' USING ERRCODE = '22023';
    END IF;

    gov_id := (gov->>'governorate_id')::uuid;
    zone_id := (zone->>'delivery_zone_id')::uuid;
    INSERT INTO public.dafter_governorates (
      workspace_id, dafter_governorate_id, name, is_active, version, source_updated_at
    ) VALUES (
      p_workspace_id, gov_id, btrim(gov->>'name'), (gov->>'is_active')::boolean,
      (gov->>'version')::integer, (gov->>'updated_at')::timestamptz
    )
    ON CONFLICT (workspace_id, dafter_governorate_id) DO UPDATE SET
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active,
      version = EXCLUDED.version,
      source_updated_at = EXCLUDED.source_updated_at,
      received_at = now()
    WHERE EXCLUDED.version > public.dafter_governorates.version
    RETURNING id INTO gov_row_id;

    IF gov_row_id IS NULL THEN
      SELECT id INTO gov_row_id FROM public.dafter_governorates
      WHERE workspace_id = p_workspace_id AND dafter_governorate_id = gov_id;
    END IF;
    IF gov_row_id IS NULL THEN
      RAISE EXCEPTION 'governorate_not_resolved' USING ERRCODE = '23503';
    END IF;

    INSERT INTO public.dafter_delivery_zones (
      workspace_id, dafter_delivery_zone_id, dafter_governorate_id, governorate_id,
      name, is_active, version, source_updated_at
    ) VALUES (
      p_workspace_id, zone_id, gov_id, gov_row_id, btrim(zone->>'name'),
      (zone->>'is_active')::boolean, (zone->>'version')::integer,
      (zone->>'updated_at')::timestamptz
    )
    ON CONFLICT (workspace_id, dafter_delivery_zone_id) DO UPDATE SET
      dafter_governorate_id = EXCLUDED.dafter_governorate_id,
      governorate_id = EXCLUDED.governorate_id,
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active,
      version = EXCLUDED.version,
      source_updated_at = EXCLUDED.source_updated_at,
      received_at = now()
    WHERE EXCLUDED.version > public.dafter_delivery_zones.version
    RETURNING id INTO event_row_id;
    applied := event_row_id IS NOT NULL;
  END IF;

  UPDATE public.dafter_inbound_events
    SET status = CASE WHEN applied THEN 'processed' ELSE 'stale' END
    WHERE id = event_record_id;

  RETURN jsonb_build_object(
    'accepted', true,
    'duplicate', false,
    'applied', applied,
    'reason', CASE WHEN applied THEN NULL ELSE 'stale_version' END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_dafter_delivery_catalog_event(uuid, uuid, uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_dafter_delivery_catalog_event(uuid, uuid, uuid, text, text, text, jsonb) TO service_role;

COMMIT;
