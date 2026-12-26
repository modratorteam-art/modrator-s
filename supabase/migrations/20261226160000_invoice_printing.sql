BEGIN;

CREATE TABLE IF NOT EXISTS public.invoice_settings (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  company_name text NOT NULL DEFAULT '',
  logo_path text NULL,
  support_phone text NOT NULL DEFAULT '',
  elements jsonb NOT NULL DEFAULT '{"logo":true,"companyName":true,"orderNumber":true,"createdAt":true,"printedAt":true,"customerName":true,"customerPhone":true,"alternatePhone":true,"shippingCity":true,"shippingAddress":true,"items":true,"subtotal":true,"shippingAmount":true,"total":true,"notes":true,"supportPhone":true,"status":false}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT invoice_settings_logo_path_safe CHECK (logo_path IS NULL OR (logo_path !~ '^https?://' AND logo_path NOT LIKE '%..%'))
);
ALTER TABLE public.invoice_settings ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'invoice_settings' AND policyname = 'members read invoice settings') THEN
    CREATE POLICY "members read invoice settings" ON public.invoice_settings FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'invoice_settings' AND policyname = 'admins insert invoice settings') THEN
    CREATE POLICY "admins insert invoice settings" ON public.invoice_settings FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'invoice_settings' AND policyname = 'admins update invoice settings') THEN
    CREATE POLICY "admins update invoice settings" ON public.invoice_settings FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON public.invoice_settings TO authenticated;
GRANT ALL ON public.invoice_settings TO service_role;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS printed_at timestamptz NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS print_count integer NOT NULL DEFAULT 0 CHECK (print_count >= 0);
CREATE INDEX IF NOT EXISTS idx_orders_workspace_printed_at ON public.orders (workspace_id, system, printed_at);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'admins delete invoice logos') THEN
    CREATE POLICY "admins delete invoice logos" ON storage.objects FOR DELETE TO authenticated USING (
      bucket_id = 'chat-media' AND (storage.foldername(name))[2] = 'invoice'
      AND public.has_workspace_role(((storage.foldername(name))[1])::uuid, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])
    );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.mark_orders_printed(_workspace_id uuid, _order_ids uuid[])
RETURNS TABLE(id uuid, printed_at timestamptz, print_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_workspace_member(_workspace_id, auth.uid()) THEN RAISE EXCEPTION 'Unauthorized workspace access'; END IF;
  RETURN QUERY UPDATE public.orders o SET printed_at = now(), print_count = o.print_count + 1
    WHERE o.workspace_id = _workspace_id AND o.id = ANY(_order_ids)
    RETURNING o.id, o.printed_at, o.print_count;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_orders_printed(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_orders_printed(uuid, uuid[]) TO authenticated, service_role;

COMMIT;
