
-- ===== helper: validate a linked field belongs to the same scope + right field scope
CREATE OR REPLACE FUNCTION public.check_field_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ok boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.data_fields f WHERE f.id = NEW.field_id AND f.workspace_id = NEW.workspace_id AND f.system = NEW.system AND f.scope = TG_ARGV[0])
    INTO ok;
  IF NOT ok THEN RAISE EXCEPTION 'field does not belong to this account or scope'; END IF;
  RETURN NEW;
END; $$;

-- ===== data_fields
CREATE TABLE public.data_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  scope text NOT NULL,
  field_key text NOT NULL,
  label text NOT NULL,
  description text,
  data_type text NOT NULL DEFAULT 'text',
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, system, scope, field_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.data_fields TO authenticated;
GRANT ALL ON public.data_fields TO service_role;
ALTER TABLE public.data_fields ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.data_fields FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.data_fields FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.data_fields FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.data_fields FOR DELETE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));

CREATE OR REPLACE FUNCTION public.validate_data_field()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.scope NOT IN ('item','variant','offer') THEN RAISE EXCEPTION 'invalid field scope'; END IF;
  IF NEW.data_type NOT IN ('text','long_text','number','money','list','boolean','date') THEN RAISE EXCEPTION 'invalid field type'; END IF;
  IF NEW.field_key !~ '^[a-z][a-z0-9_]{1,40}$' THEN RAISE EXCEPTION 'field key must be lowercase latin letters, digits or _'; END IF;
  IF length(trim(NEW.label)) < 2 THEN RAISE EXCEPTION 'field name is required'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.field_key <> OLD.field_key OR NEW.scope <> OLD.scope) THEN
    RAISE EXCEPTION 'field key and scope are permanent';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER validate_data_field BEFORE INSERT OR UPDATE ON public.data_fields FOR EACH ROW EXECUTE FUNCTION public.validate_data_field();
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.data_fields FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.data_fields FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== item_field_values
CREATE TABLE public.item_field_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  field_id uuid NOT NULL REFERENCES public.data_fields(id) ON DELETE CASCADE,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_id, field_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.item_field_values TO authenticated;
GRANT ALL ON public.item_field_values TO service_role;
ALTER TABLE public.item_field_values ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.item_field_values FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.item_field_values FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members update" ON public.item_field_values FOR UPDATE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members delete" ON public.item_field_values FOR DELETE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.item_field_values FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items', 'item_id');
CREATE TRIGGER scope_field BEFORE INSERT OR UPDATE ON public.item_field_values FOR EACH ROW EXECUTE FUNCTION public.check_field_scope('item');
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.item_field_values FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.item_field_values FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== variants: extra columns
ALTER TABLE public.item_variants
  ADD COLUMN IF NOT EXISTS option_type text,
  ADD COLUMN IF NOT EXISTS stock integer,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS image_url text;
CREATE OR REPLACE FUNCTION public.validate_variant()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status NOT IN ('active','inactive') THEN RAISE EXCEPTION 'invalid variant status'; END IF;
  IF NEW.stock IS NOT NULL AND NEW.stock < 0 THEN RAISE EXCEPTION 'stock cannot be negative'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER validate_variant BEFORE INSERT OR UPDATE ON public.item_variants FOR EACH ROW EXECUTE FUNCTION public.validate_variant();

-- ===== variant_field_values
CREATE TABLE public.variant_field_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  variant_id uuid NOT NULL REFERENCES public.item_variants(id) ON DELETE CASCADE,
  field_id uuid NOT NULL REFERENCES public.data_fields(id) ON DELETE CASCADE,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (variant_id, field_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.variant_field_values TO authenticated;
GRANT ALL ON public.variant_field_values TO service_role;
ALTER TABLE public.variant_field_values ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.variant_field_values FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.variant_field_values FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members update" ON public.variant_field_values FOR UPDATE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members delete" ON public.variant_field_values FOR DELETE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER scope_variant BEFORE INSERT OR UPDATE ON public.variant_field_values FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('item_variants', 'variant_id');
CREATE TRIGGER scope_field BEFORE INSERT OR UPDATE ON public.variant_field_values FOR EACH ROW EXECUTE FUNCTION public.check_field_scope('variant');
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.variant_field_values FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.variant_field_values FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== guidance cards: definition vs components
ALTER TABLE public.guidance_cards
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS instructions text,
  ADD COLUMN IF NOT EXISTS activation_conditions text,
  ADD COLUMN IF NOT EXISTS conflict_rules text;

-- ===== recommendation types
CREATE TABLE public.recommendation_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  type_key text NOT NULL,
  name text NOT NULL,
  description text,
  category text NOT NULL DEFAULT 'cross_sell',
  use_cases text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, system, type_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recommendation_types TO authenticated;
GRANT ALL ON public.recommendation_types TO service_role;
ALTER TABLE public.recommendation_types ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.recommendation_types FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.recommendation_types FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.recommendation_types FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.recommendation_types FOR DELETE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE OR REPLACE FUNCTION public.validate_recommendation_type()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.category NOT IN ('cross_sell','up_sell','other') THEN RAISE EXCEPTION 'invalid recommendation category'; END IF;
  IF NEW.type_key !~ '^[a-z][a-z0-9_]{1,40}$' THEN RAISE EXCEPTION 'type key must be lowercase latin letters, digits or _'; END IF;
  IF TG_OP = 'UPDATE' AND NEW.type_key <> OLD.type_key THEN RAISE EXCEPTION 'type key is permanent'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER validate_recommendation_type BEFORE INSERT OR UPDATE ON public.recommendation_types FOR EACH ROW EXECUTE FUNCTION public.validate_recommendation_type();
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.recommendation_types FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.recommendation_types FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== recommendations (offers)
CREATE TABLE public.product_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  type_id uuid NOT NULL REFERENCES public.recommendation_types(id) ON DELETE RESTRICT,
  name text NOT NULL,
  base_item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  suggested_item_id uuid REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  suggested_variant_id uuid REFERENCES public.item_variants(id) ON DELETE SET NULL,
  price numeric,
  offer_price numeric,
  discount text,
  conditions text,
  eligibility text,
  limits text,
  starts_at timestamptz,
  ends_at timestamptz,
  compatibility text,
  display_conditions text,
  priority integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_recommendations_base_idx ON public.product_recommendations (workspace_id, system, base_item_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_recommendations TO authenticated;
GRANT ALL ON public.product_recommendations TO service_role;
ALTER TABLE public.product_recommendations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.product_recommendations FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.product_recommendations FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.product_recommendations FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.product_recommendations FOR DELETE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE OR REPLACE FUNCTION public.validate_recommendation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF length(trim(NEW.name)) < 2 THEN RAISE EXCEPTION 'offer name is required'; END IF;
  IF NEW.starts_at IS NOT NULL AND NEW.ends_at IS NOT NULL AND NEW.ends_at <= NEW.starts_at THEN RAISE EXCEPTION 'offer end must be after its start'; END IF;
  IF NEW.suggested_item_id IS NOT NULL AND NEW.suggested_item_id = NEW.base_item_id AND NEW.suggested_variant_id IS NULL THEN
    RAISE EXCEPTION 'suggest a different item or a specific variant';
  END IF;
  IF NEW.suggested_variant_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.item_variants v WHERE v.id = NEW.suggested_variant_id AND v.item_id = COALESCE(NEW.suggested_item_id, NEW.base_item_id)
  ) THEN RAISE EXCEPTION 'suggested variant must belong to the suggested item'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER validate_recommendation BEFORE INSERT OR UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.validate_recommendation();
CREATE TRIGGER scope_type BEFORE INSERT OR UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('recommendation_types', 'type_id');
CREATE TRIGGER scope_base BEFORE INSERT OR UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items', 'base_item_id');
CREATE TRIGGER scope_suggested BEFORE INSERT OR UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items', 'suggested_item_id');
CREATE TRIGGER scope_variant BEFORE INSERT OR UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('item_variants', 'suggested_variant_id');
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.product_recommendations FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== recommendation_field_values
CREATE TABLE public.recommendation_field_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  recommendation_id uuid NOT NULL REFERENCES public.product_recommendations(id) ON DELETE CASCADE,
  field_id uuid NOT NULL REFERENCES public.data_fields(id) ON DELETE CASCADE,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recommendation_id, field_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recommendation_field_values TO authenticated;
GRANT ALL ON public.recommendation_field_values TO service_role;
ALTER TABLE public.recommendation_field_values ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.recommendation_field_values FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.recommendation_field_values FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.recommendation_field_values FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.recommendation_field_values FOR DELETE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE TRIGGER scope_rec BEFORE INSERT OR UPDATE ON public.recommendation_field_values FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('product_recommendations', 'recommendation_id');
CREATE TRIGGER scope_field BEFORE INSERT OR UPDATE ON public.recommendation_field_values FOR EACH ROW EXECUTE FUNCTION public.check_field_scope('offer');
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.recommendation_field_values FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.recommendation_field_values FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== account policies (per account type)
CREATE TABLE public.account_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  policy_key text NOT NULL,
  title text NOT NULL,
  content text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, system, policy_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_policies TO authenticated;
GRANT ALL ON public.account_policies TO service_role;
ALTER TABLE public.account_policies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.account_policies FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Admins insert" ON public.account_policies FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins update" ON public.account_policies FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])) WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY "Admins delete" ON public.account_policies FOR DELETE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE OR REPLACE FUNCTION public.validate_account_policy()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT ((NEW.system = 'ecommerce' AND NEW.policy_key = 'shipping_and_return_policy') OR (NEW.system = 'services' AND NEW.policy_key = 'privacy_policy')) THEN
    RAISE EXCEPTION 'this policy is not available for this account type';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.policy_key <> OLD.policy_key THEN RAISE EXCEPTION 'policy key is permanent'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER validate_account_policy BEFORE INSERT OR UPDATE ON public.account_policies FOR EACH ROW EXECUTE FUNCTION public.validate_account_policy();
CREATE TRIGGER lock_scope BEFORE UPDATE ON public.account_policies FOR EACH ROW EXECUTE FUNCTION public.lock_scope();
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.account_policies FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
