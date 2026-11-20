-- New order status: returned (مرتجع)
ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'returned';

-- Per-workspace Meta pixel (Conversions API) settings. Token is sealed server-side; its columns are never granted to the browser.
CREATE TABLE public.meta_pixel_settings (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  pixel_id text,
  token_ciphertext text,
  token_iv text,
  token_last4 text,
  test_event_code text,
  enabled boolean NOT NULL DEFAULT false,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pixel_id_digits CHECK (pixel_id IS NULL OR pixel_id ~ '^[0-9]{5,25}$')
);
GRANT SELECT (workspace_id, pixel_id, token_last4, test_event_code, enabled, updated_at) ON public.meta_pixel_settings TO authenticated;
GRANT ALL ON public.meta_pixel_settings TO service_role;
ALTER TABLE public.meta_pixel_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read pixel settings" ON public.meta_pixel_settings FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.meta_pixel_settings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Outbox of order events to send to the pixel (one row per order + moment; event_id is the dedup key at Meta).
CREATE TABLE public.meta_pixel_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('placed','delivered','returned')),
  event_id text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, kind)
);
CREATE INDEX meta_pixel_events_pending ON public.meta_pixel_events (status, created_at) WHERE status = 'pending';
CREATE INDEX meta_pixel_events_ws ON public.meta_pixel_events (workspace_id, created_at DESC);
GRANT SELECT ON public.meta_pixel_events TO authenticated;
GRANT ALL ON public.meta_pixel_events TO service_role;
ALTER TABLE public.meta_pixel_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read pixel events" ON public.meta_pixel_events FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));

-- Queue an event when a real order is placed, delivered or returned, only while the workspace's pixel is enabled.
CREATE OR REPLACE FUNCTION public.queue_pixel_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text;
BEGIN
  IF NEW.is_test THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN k := 'placed';
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status::text IN ('delivered','returned') THEN k := NEW.status::text;
  ELSE RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.meta_pixel_settings s WHERE s.workspace_id = NEW.workspace_id AND s.enabled) THEN RETURN NEW; END IF;
  INSERT INTO public.meta_pixel_events (workspace_id, order_id, kind, event_id)
  VALUES (NEW.workspace_id, NEW.id, k, NEW.id::text || ':' || k)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.queue_pixel_event() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER queue_pixel_event AFTER INSERT OR UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.queue_pixel_event();