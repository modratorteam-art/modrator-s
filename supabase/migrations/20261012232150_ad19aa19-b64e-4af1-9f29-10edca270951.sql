
CREATE TYPE public.item_status AS ENUM ('draft','active','archived');
CREATE TYPE public.conversation_status AS ENUM ('open','needs_human','closed');
CREATE TYPE public.message_direction AS ENUM ('inbound','outbound','note');
CREATE TYPE public.channel_kind AS ENUM ('messenger','whatsapp','other');
CREATE TYPE public.knowledge_kind AS ENUM ('policy','faq','rule');
CREATE TYPE public.review_status AS ENUM ('pending','approved','rejected','edited');
CREATE TYPE public.order_status AS ENUM ('pending','confirmed','shipped','delivered','cancelled');
CREATE TYPE public.booking_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TYPE public.flow_status AS ENUM ('draft','active','archived');

-- Generic scope check: referenced parent row must share workspace + system.
CREATE OR REPLACE FUNCTION public.check_same_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pid uuid; ok boolean;
BEGIN
  pid := NULLIF(to_jsonb(NEW)->>TG_ARGV[1], '')::uuid;
  IF pid IS NULL THEN RETURN NEW; END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE id=$1 AND workspace_id=$2 AND system=$3)', TG_ARGV[0])
    INTO ok USING pid, NEW.workspace_id, NEW.system;
  IF NOT ok THEN RAISE EXCEPTION 'linked % does not belong to the same workspace/system', TG_ARGV[0]; END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.check_same_scope() FROM PUBLIC, anon, authenticated;

-- customers
CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  name text NOT NULL,
  phone text, email text, notes text,
  status public.record_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.customers(workspace_id, system);

CREATE TABLE public.customer_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  channel public.channel_kind NOT NULL,
  handle text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.customer_channels(customer_id);

CREATE TABLE public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  channel public.channel_kind NOT NULL DEFAULT 'other',
  subject text,
  status public.conversation_status NOT NULL DEFAULT 'open',
  auto_reply_paused boolean NOT NULL DEFAULT false,
  unread_count integer NOT NULL DEFAULT 0,
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.conversations(workspace_id, system, last_message_at DESC);
CREATE INDEX ON public.conversations(customer_id);

CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  direction public.message_direction NOT NULL,
  body text NOT NULL,
  author_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.messages(conversation_id, created_at);

CREATE TABLE public.conversation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  actor_id uuid,
  event text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.conversation_events(conversation_id, created_at);

-- catalog
CREATE TABLE public.catalog_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  name text NOT NULL,
  summary text, description text,
  price numeric(12,2), currency text NOT NULL DEFAULT 'EGP',
  image_url text,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  status public.item_status NOT NULL DEFAULT 'active',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.catalog_items(workspace_id, system, status);

CREATE TABLE public.item_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  name text NOT NULL,
  price numeric(12,2),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.item_variants(item_id);

CREATE TABLE public.item_knowledge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  kind public.knowledge_kind NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.item_knowledge(item_id, kind);

CREATE TABLE public.item_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  actor_id uuid,
  entity text NOT NULL,
  action text NOT NULL,
  changes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.item_audit_log(item_id, created_at DESC);

CREATE TABLE public.learning_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  customer_message text,
  context text,
  manual_reply text,
  estimated_intent text,
  flow_label text,
  stage text,
  outcome text,
  human_reason text,
  review_status public.review_status NOT NULL DEFAULT 'pending',
  edited_reply text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.learning_cases(item_id, review_status);

-- orders / bookings
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL DEFAULT 'ecommerce' CHECK (system = 'ecommerce'),
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  reference text,
  total numeric(12,2), currency text NOT NULL DEFAULT 'EGP',
  status public.order_status NOT NULL DEFAULT 'pending',
  status_source text,
  status_updated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.orders(workspace_id, created_at DESC);

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL DEFAULT 'ecommerce' CHECK (system = 'ecommerce'),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.catalog_items(id) ON DELETE SET NULL,
  item_name text NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  unit_price numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.order_items(order_id);

CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL DEFAULT 'services' CHECK (system = 'services'),
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  item_id uuid REFERENCES public.catalog_items(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  scheduled_at timestamptz,
  status public.booking_status NOT NULL DEFAULT 'pending',
  status_source text,
  status_updated_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.bookings(workspace_id, scheduled_at);

CREATE TABLE public.flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  name text NOT NULL,
  description text,
  status public.flow_status NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.flows(workspace_id, system);

CREATE TABLE public.system_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  ai_tone text NOT NULL DEFAULT 'friendly',
  ai_language text NOT NULL DEFAULT 'ar',
  ai_instructions text,
  auto_reply_enabled boolean NOT NULL DEFAULT false,
  handoff_rules text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, system)
);

-- Grants
GRANT SELECT, INSERT, UPDATE ON public.customers, public.conversations, public.catalog_items, public.learning_cases, public.flows, public.system_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_channels, public.item_variants, public.item_knowledge TO authenticated;
GRANT SELECT, INSERT ON public.messages TO authenticated;
GRANT SELECT ON public.conversation_events, public.item_audit_log, public.orders, public.order_items, public.bookings TO authenticated;
GRANT ALL ON public.customers, public.customer_channels, public.conversations, public.messages, public.conversation_events,
  public.catalog_items, public.item_variants, public.item_knowledge, public.item_audit_log, public.learning_cases,
  public.orders, public.order_items, public.bookings, public.flows, public.system_settings TO service_role;

-- RLS
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers','customer_channels','conversations','messages','conversation_events','catalog_items',
    'item_variants','item_knowledge','item_audit_log','learning_cases','orders','order_items','bookings','flows','system_settings'] LOOP
    EXECUTE format('CREATE POLICY "Members read" ON public.%I FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['customers','customer_channels','catalog_items','item_variants','item_knowledge','flows','system_settings'] LOOP
    EXECUTE format('CREATE POLICY "Members insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['customers','customer_channels','conversations','catalog_items','item_variants','item_knowledge','learning_cases','flows','system_settings'] LOOP
    EXECUTE format('CREATE POLICY "Members update" ON public.%I FOR UPDATE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['customer_channels','item_variants','item_knowledge'] LOOP
    EXECUTE format('CREATE POLICY "Members delete" ON public.%I FOR DELETE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()))', t);
  END LOOP;
END $$;

-- Staff may only add internal notes (no real sending before phase 4)
CREATE POLICY "Members add notes" ON public.messages FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND direction = 'note' AND author_id = auth.uid());

-- Scope triggers
CREATE TRIGGER scope_customer BEFORE INSERT OR UPDATE ON public.customer_channels FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('customers','customer_id');
CREATE TRIGGER scope_customer BEFORE INSERT OR UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('customers','customer_id');
CREATE TRIGGER scope_conv BEFORE INSERT OR UPDATE ON public.messages FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.item_variants FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.item_knowledge FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.learning_cases FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');
CREATE TRIGGER scope_conv BEFORE INSERT OR UPDATE ON public.learning_cases FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');
CREATE TRIGGER scope_customer BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('customers','customer_id');
CREATE TRIGGER scope_conv BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');
CREATE TRIGGER scope_order BEFORE INSERT OR UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('orders','order_id');
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');
CREATE TRIGGER scope_customer BEFORE INSERT OR UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('customers','customer_id');
CREATE TRIGGER scope_item BEFORE INSERT OR UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');
CREATE TRIGGER scope_conv BEFORE INSERT OR UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');

-- Prevent moving records across workspace/system
CREATE OR REPLACE FUNCTION public.lock_scope()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.workspace_id <> OLD.workspace_id OR NEW.system <> OLD.system THEN
    RAISE EXCEPTION 'workspace/system cannot be changed';
  END IF;
  RETURN NEW;
END; $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers','customer_channels','conversations','catalog_items','item_variants','item_knowledge','learning_cases','flows','system_settings'] LOOP
    EXECUTE format('CREATE TRIGGER lock_scope BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.lock_scope()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['customers','conversations','catalog_items','item_variants','item_knowledge','learning_cases','orders','bookings','flows','system_settings'] LOOP
    EXECUTE format('CREATE TRIGGER trg_updated BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
END $$;

-- Item audit log
CREATE OR REPLACE FUNCTION public.log_item_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; o jsonb; iid uuid; diff jsonb := '{}'::jsonb; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN r := to_jsonb(OLD); ELSE r := to_jsonb(NEW); END IF;
  IF TG_TABLE_NAME = 'catalog_items' THEN iid := (r->>'id')::uuid; ELSE iid := (r->>'item_id')::uuid; END IF;
  IF TG_OP = 'UPDATE' THEN
    o := to_jsonb(OLD);
    FOR k IN SELECT jsonb_object_keys(r) LOOP
      IF k NOT IN ('updated_at') AND (r->k) IS DISTINCT FROM (o->k) THEN
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', o->k, 'to', r->k));
      END IF;
    END LOOP;
    IF diff = '{}'::jsonb THEN RETURN NEW; END IF;
  ELSE
    diff := jsonb_build_object('title', COALESCE(r->>'name', r->>'title'));
  END IF;
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME <> 'catalog_items' AND NOT EXISTS (SELECT 1 FROM public.catalog_items WHERE id = iid) THEN
    RETURN OLD;
  END IF;
  INSERT INTO public.item_audit_log(workspace_id, system, item_id, actor_id, entity, action, changes)
  VALUES ((r->>'workspace_id')::uuid, (r->>'system')::public.business_system, iid, auth.uid(), TG_TABLE_NAME, lower(TG_OP), diff);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.log_item_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER audit_item AFTER INSERT OR UPDATE ON public.catalog_items FOR EACH ROW EXECUTE FUNCTION public.log_item_change();
CREATE TRIGGER audit_item AFTER INSERT OR UPDATE OR DELETE ON public.item_variants FOR EACH ROW EXECUTE FUNCTION public.log_item_change();
CREATE TRIGGER audit_item AFTER INSERT OR UPDATE OR DELETE ON public.item_knowledge FOR EACH ROW EXECUTE FUNCTION public.log_item_change();

-- Conversation change log
CREATE OR REPLACE FUNCTION public.log_conversation_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.conversation_events(workspace_id, system, conversation_id, actor_id, event, details)
    VALUES (NEW.workspace_id, NEW.system, NEW.id, auth.uid(), 'status_changed', jsonb_build_object('from', OLD.status, 'to', NEW.status));
  END IF;
  IF NEW.auto_reply_paused IS DISTINCT FROM OLD.auto_reply_paused THEN
    INSERT INTO public.conversation_events(workspace_id, system, conversation_id, actor_id, event, details)
    VALUES (NEW.workspace_id, NEW.system, NEW.id, auth.uid(), CASE WHEN NEW.auto_reply_paused THEN 'auto_reply_paused' ELSE 'auto_reply_resumed' END, '{}'::jsonb);
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.log_conversation_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER log_changes AFTER UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.log_conversation_change();

-- Learning case review stamps reviewer
CREATE OR REPLACE FUNCTION public.stamp_learning_review()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.review_status IS DISTINCT FROM OLD.review_status OR NEW.edited_reply IS DISTINCT FROM OLD.edited_reply THEN
    NEW.reviewed_by := auth.uid(); NEW.reviewed_at := now();
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER stamp_review BEFORE UPDATE ON public.learning_cases FOR EACH ROW EXECUTE FUNCTION public.stamp_learning_review();
