-- ===== offers: simplified model
DROP TRIGGER IF EXISTS validate_recommendation ON public.product_recommendations;
DROP TRIGGER IF EXISTS scope_type ON public.product_recommendations;
DROP TRIGGER IF EXISTS scope_base ON public.product_recommendations;
DROP TRIGGER IF EXISTS scope_suggested ON public.product_recommendations;
DROP TRIGGER IF EXISTS scope_variant ON public.product_recommendations;
DROP TABLE IF EXISTS public.recommendation_field_values;

ALTER TABLE public.product_recommendations
  DROP COLUMN IF EXISTS type_id,
  DROP COLUMN IF EXISTS suggested_item_id,
  DROP COLUMN IF EXISTS suggested_variant_id,
  DROP COLUMN IF EXISTS price,
  DROP COLUMN IF EXISTS offer_price,
  DROP COLUMN IF EXISTS discount,
  DROP COLUMN IF EXISTS conditions,
  DROP COLUMN IF EXISTS eligibility,
  DROP COLUMN IF EXISTS limits,
  DROP COLUMN IF EXISTS starts_at,
  DROP COLUMN IF EXISTS ends_at,
  DROP COLUMN IF EXISTS compatibility,
  DROP COLUMN IF EXISTS display_conditions,
  DROP COLUMN IF EXISTS priority;
ALTER TABLE public.product_recommendations RENAME COLUMN base_item_id TO item_id;
ALTER TABLE public.product_recommendations ALTER COLUMN item_id DROP NOT NULL;
ALTER TABLE public.product_recommendations
  ADD COLUMN offer_type text NOT NULL DEFAULT 'order_addon',
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN terms text NOT NULL DEFAULT '';
DROP TABLE IF EXISTS public.recommendation_types;
DROP FUNCTION IF EXISTS public.validate_recommendation_type();

CREATE OR REPLACE FUNCTION public.validate_recommendation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF length(trim(NEW.name)) < 2 THEN RAISE EXCEPTION 'offer name is required'; END IF;
  IF NEW.offer_type NOT IN ('order_addon','separate_sale','upgrade') THEN RAISE EXCEPTION 'invalid offer type'; END IF;
  IF NEW.offer_type = 'upgrade' AND NEW.system <> 'services' THEN RAISE EXCEPTION 'upgrade offers are for services accounts only'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER validate_recommendation BEFORE INSERT OR UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.validate_recommendation();
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items', 'item_id');

-- ===== custom fields: offers no longer take owner-defined fields
DELETE FROM public.data_fields WHERE scope = 'offer';
CREATE OR REPLACE FUNCTION public.validate_data_field()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.scope NOT IN ('item','variant') THEN RAISE EXCEPTION 'invalid field scope'; END IF;
  IF NEW.data_type NOT IN ('text','long_text','number','money','list','boolean','date') THEN RAISE EXCEPTION 'invalid field type'; END IF;
  IF NEW.field_key !~ '^[a-z][a-z0-9_]{1,40}$' THEN RAISE EXCEPTION 'field key must be lowercase latin letters, digits or _'; END IF;
  IF length(trim(NEW.label)) < 2 THEN RAISE EXCEPTION 'field name is required'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.field_key <> OLD.field_key OR NEW.scope <> OLD.scope) THEN
    RAISE EXCEPTION 'field key and scope are permanent';
  END IF;
  RETURN NEW;
END; $$;

-- ===== shipping rates (store accounts)
CREATE TABLE public.shipping_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  region text NOT NULL,
  price numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, system, region)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shipping_rates TO authenticated;
GRANT ALL ON public.shipping_rates TO service_role;
ALTER TABLE public.shipping_rates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.shipping_rates FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.shipping_rates FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.shipping_rates FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.shipping_rates FOR DELETE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));

CREATE OR REPLACE FUNCTION public.validate_shipping_rate()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.system <> 'ecommerce' THEN RAISE EXCEPTION 'shipping rates are for store accounts only'; END IF;
  NEW.region := trim(NEW.region);
  IF length(NEW.region) < 2 THEN RAISE EXCEPTION 'region is required'; END IF;
  IF NEW.price < 0 THEN RAISE EXCEPTION 'shipping price cannot be negative'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER validate_shipping_rate BEFORE INSERT OR UPDATE ON public.shipping_rates FOR EACH ROW EXECUTE FUNCTION public.validate_shipping_rate();
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.shipping_rates FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.shipping_rates FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();