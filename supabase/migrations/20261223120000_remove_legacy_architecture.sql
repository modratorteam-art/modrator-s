-- 1. إضافة مفتاح تشغيل الرد الآلي المباشر لجدول مساحات العمل
ALTER TABLE public.workspaces
ADD COLUMN IF NOT EXISTS auto_reply_enabled boolean NOT NULL DEFAULT true;

-- 2. تحديث دالة save_runtime_order لفك ارتباطها بجدول architecture_versions
CREATE OR REPLACE FUNCTION public.save_runtime_order(
  _ws uuid,
  _conversation uuid,
  _revision integer,
  _draft jsonb,
  _complete boolean,
  _region uuid DEFAULT NULL,
  _version uuid DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  c public.conversations;
  s public.runtime_order_drafts;
  p public.catalog_items;
  v public.item_variants;
  o public.orders;
  unit numeric;
  fee numeric;
  qty integer;
  item_title text;
  new_id uuid;
  new_ref text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'not allowed';
  END IF;

  SELECT * INTO c FROM public.conversations
  WHERE id = _conversation AND workspace_id = _ws FOR UPDATE;

  IF NOT FOUND OR c.system <> 'ecommerce' OR c.status <> 'open' THEN
    RAISE EXCEPTION 'conversation unavailable';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.workspaces
    WHERE id = _ws AND auto_reply_enabled = true
  ) THEN
    RAISE EXCEPTION 'automatic replies stopped';
  END IF;

  INSERT INTO public.runtime_order_drafts(conversation_id, workspace_id)
  VALUES (_conversation, _ws)
  ON CONFLICT DO NOTHING;

  SELECT * INTO s FROM public.runtime_order_drafts
  WHERE conversation_id = _conversation AND workspace_id = _ws FOR UPDATE;

  IF s.order_id IS NOT NULL THEN
    SELECT * INTO o FROM public.orders WHERE id = s.order_id AND workspace_id = _ws;
    RETURN jsonb_build_object('draft', s.draft, 'revision', s.revision, 'order', to_jsonb(o), 'reused', true);
  END IF;

  IF s.revision <> _revision THEN
    RAISE EXCEPTION 'order draft changed, retry';
  END IF;

  IF jsonb_typeof(_draft) <> 'object' THEN
    RAISE EXCEPTION 'invalid draft';
  END IF;

  IF _complete THEN
    qty := (_draft->>'quantity')::integer;
    IF qty IS NULL OR qty < 1 OR qty > 1000
       OR length(trim(coalesce(_draft->>'name', ''))) < 2
       OR coalesce(_draft->>'phone', '') !~ '^01[0125][0-9]{8}$'
       OR length(trim(coalesce(_draft->>'address', ''))) < 6
       OR length(trim(coalesce(_draft->>'region', ''))) < 2 THEN
      RAISE EXCEPTION 'incomplete order';
    END IF;

    SELECT * INTO p FROM public.catalog_items
    WHERE id = (_draft->>'productId')::uuid AND workspace_id = _ws AND system = c.system AND status = 'active';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'product unavailable';
    END IF;

    unit := p.price;
    item_title := p.name;

    IF nullif(_draft->>'variantId', '') IS NOT NULL THEN
      SELECT * INTO v FROM public.item_variants
      WHERE id = (_draft->>'variantId')::uuid AND item_id = p.id AND workspace_id = _ws AND status = 'active';
      IF NOT FOUND THEN
        RAISE EXCEPTION 'variant unavailable';
      END IF;
      unit := coalesce(v.price, p.price);
      item_title := p.name || ' (' || v.name || ')';
      IF v.stock IS NOT NULL AND v.stock < qty THEN
        RAISE EXCEPTION 'insufficient stock';
      END IF;
    END IF;

    IF unit IS NULL OR unit < 0 THEN
      RAISE EXCEPTION 'price unavailable';
    END IF;

    SELECT price INTO fee FROM public.shipping_regions
    WHERE id = _region AND workspace_id = _ws AND system = c.system;
    IF fee IS NULL OR fee < 0 THEN
      RAISE EXCEPTION 'shipping unavailable';
    END IF;

    new_id := gen_random_uuid();
    new_ref := upper(substr(replace(new_id::text, '-', ''), 1, 8));

    INSERT INTO public.orders(
      id, workspace_id, system, customer_id, conversation_id, reference,
      total, currency, status, status_source, subtotal, shipping_amount,
      recipient_name, phone, shipping_address, shipping_city, notes
    ) VALUES (
      new_id, _ws, c.system, c.customer_id, c.id, new_ref,
      round(unit * qty + fee, 2), 'EGP', 'pending', 'automatic',
      round(unit * qty, 2), fee, _draft->>'name', _draft->>'phone',
      _draft->>'address', _draft->>'region', _draft->>'notes'
    ) RETURNING * INTO o;

    INSERT INTO public.order_items(
      workspace_id, system, order_id, item_id, item_name, quantity, unit_price, total_price
    ) VALUES (
      _ws, c.system, o.id, p.id, item_title, qty, unit, round(unit * qty, 2)
    );

    UPDATE public.conversations SET order_id = o.id, item_id = p.id WHERE id = c.id;
  END IF;

  UPDATE public.runtime_order_drafts
  SET draft = _draft, revision = revision + 1, order_id = o.id
  WHERE conversation_id = c.id
  RETURNING * INTO s;

  RETURN jsonb_build_object(
    'draft', s.draft,
    'revision', s.revision,
    'order', CASE WHEN o.id IS NULL THEN NULL ELSE to_jsonb(o) END,
    'reused', false
  );
END $$;

REVOKE ALL ON FUNCTION public.save_runtime_order(uuid, uuid, integer, jsonb, boolean, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_runtime_order(uuid, uuid, integer, jsonb, boolean, uuid, uuid) TO service_role;

-- 3. حذف جداول المعمارية القديمة والتوجيه القديم
DROP TABLE IF EXISTS public.architecture_node_data_sources CASCADE;
DROP TABLE IF EXISTS public.architecture_node_inputs CASCADE;
DROP TABLE IF EXISTS public.architecture_node_outputs CASCADE;
DROP TABLE IF EXISTS public.architecture_connections CASCADE;
DROP TABLE IF EXISTS public.architecture_change_logs CASCADE;
DROP TABLE IF EXISTS public.architecture_nodes CASCADE;
DROP TABLE IF EXISTS public.architecture_lines CASCADE;
DROP TABLE IF EXISTS public.architecture_paths CASCADE;
DROP TABLE IF EXISTS public.architecture_stages CASCADE;
DROP TABLE IF EXISTS public.architecture_data_fields CASCADE;
DROP TABLE IF EXISTS public.architecture_data_sources CASCADE;
DROP TABLE IF EXISTS public.architecture_versions CASCADE;
DROP TABLE IF EXISTS public.guidance_cards CASCADE;
DROP TABLE IF EXISTS public.guidance_prompts CASCADE;
