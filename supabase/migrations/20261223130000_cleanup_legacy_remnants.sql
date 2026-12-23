-- 1) إعادة تسمية جدول منع تكرار الردود الحية مع الحفاظ على جميع الصفوف (932 صفاً)
ALTER TABLE public.architecture_action_executions
  RENAME TO auto_reply_executions;

-- 2) تحديث manage_runtime_order لإزالة أي اعتماد على جدول sales_offers المحذوف
CREATE OR REPLACE FUNCTION public.manage_runtime_order(
  _ws uuid,
  _conversation uuid,
  _action text,
  _draft jsonb,
  _patch jsonb DEFAULT '{}'::jsonb,
  _region uuid DEFAULT NULL::uuid,
  _offer uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  s public.runtime_order_drafts;
  o public.orders;
  li public.order_items;
  v public.item_variants;
  qty integer;
  fee numeric;
  city text;
  sub numeric;
  pct numeric;
  disc numeric;
  ph text;
  changed boolean := false;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF _action NOT IN ('track', 'edit', 'accept_offer')
     OR jsonb_typeof(_draft) <> 'object'
     OR jsonb_typeof(_patch) <> 'object' THEN
    RAISE EXCEPTION 'invalid request';
  END IF;
  IF _action = 'accept_offer' THEN
    RAISE EXCEPTION 'offer unavailable';
  END IF;

  SELECT * INTO s
  FROM public.runtime_order_drafts
  WHERE conversation_id = _conversation AND workspace_id = _ws
  FOR UPDATE;
  IF NOT FOUND OR s.order_id IS NULL THEN
    RAISE EXCEPTION 'no saved order';
  END IF;

  SELECT * INTO o
  FROM public.orders
  WHERE id = s.order_id AND workspace_id = _ws
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no saved order';
  END IF;

  IF _action = 'edit' AND _patch = '{}'::jsonb THEN
    RETURN jsonb_build_object(
      'status', o.status,
      'changed', false,
      'order', to_jsonb(o),
      'item', (SELECT item_name FROM public.order_items WHERE order_id = o.id ORDER BY created_at LIMIT 1)
    );
  END IF;

  IF _action <> 'track' AND o.status IN ('pending', 'review', 'confirmed', 'deferred') THEN
    SELECT * INTO li
    FROM public.order_items
    WHERE order_id = o.id AND workspace_id = _ws
    ORDER BY created_at LIMIT 1
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'order line missing';
    END IF;

    qty := li.quantity;
    fee := o.shipping_amount;
    city := o.shipping_city;
    pct := coalesce(nullif(_draft->>'discountPercent', '')::numeric, 0);

    IF _action = 'edit' THEN
      IF _patch ? 'quantity' THEN
        qty := (_patch->>'quantity')::integer;
        IF qty IS NULL OR qty < 1 OR qty > 1000 THEN
          RAISE EXCEPTION 'invalid quantity';
        END IF;
        IF nullif(_draft->>'variantId', '') IS NOT NULL THEN
          SELECT * INTO v
          FROM public.item_variants
          WHERE id = (_draft->>'variantId')::uuid AND workspace_id = _ws;
          IF FOUND AND v.stock IS NOT NULL AND v.stock < qty THEN
            RAISE EXCEPTION 'insufficient stock';
          END IF;
        END IF;
      END IF;
      IF _region IS NOT NULL THEN
        SELECT price, name INTO fee, city
        FROM public.shipping_regions
        WHERE id = _region AND workspace_id = _ws;
        IF fee IS NULL THEN
          RAISE EXCEPTION 'shipping unavailable';
        END IF;
      END IF;
      ph := _patch->>'phone';
      IF ph IS NOT NULL AND ph !~ '^01[0125][0-9]{8}$' THEN
        RAISE EXCEPTION 'invalid phone';
      END IF;
      IF _patch ? 'name' AND length(btrim(_patch->>'name')) < 2 THEN
        RAISE EXCEPTION 'invalid name';
      END IF;
      IF _patch ? 'address' AND length(btrim(_patch->>'address')) < 6 THEN
        RAISE EXCEPTION 'invalid address';
      END IF;
    END IF;

    sub := round(li.unit_price * qty, 2);
    disc := round(sub * pct / 100, 2);
    UPDATE public.order_items SET quantity = qty, total_price = sub WHERE id = li.id;
    UPDATE public.orders
    SET subtotal = sub,
        shipping_amount = fee,
        shipping_city = city,
        delivery_zone_id = CASE WHEN _region IS NOT NULL THEN _region ELSE delivery_zone_id END,
        discount_amount = disc,
        total = round(sub + fee - disc, 2),
        recipient_name = coalesce(nullif(btrim(_patch->>'name'), ''), recipient_name),
        phone = coalesce(ph, phone),
        shipping_address = coalesce(nullif(btrim(_patch->>'address'), ''), shipping_address)
    WHERE id = o.id
    RETURNING * INTO o;
    changed := true;
  END IF;

  UPDATE public.runtime_order_drafts
  SET draft = _draft, revision = revision + 1
  WHERE conversation_id = _conversation;

  RETURN jsonb_build_object(
    'status', o.status,
    'changed', changed,
    'order', to_jsonb(o),
    'item', (SELECT item_name FROM public.order_items WHERE order_id = o.id ORDER BY created_at LIMIT 1)
  );
END $function$;

-- 3) حذف الدوال القديمة غير المستخدمة
DROP TRIGGER IF EXISTS seed_data_transfer_reference_workspace ON public.workspaces;
DROP FUNCTION IF EXISTS public.seed_data_transfer_reference(uuid);
DROP FUNCTION IF EXISTS public.seed_data_transfer_reference_for_workspace();
DROP FUNCTION IF EXISTS public.seed_data_transfer_reference_internal(uuid);
DROP FUNCTION IF EXISTS public.wallet_post(uuid, text, numeric, text, text, public.business_system, text, uuid);

-- 4) حذف الجداول القديمة الميتة
DROP TABLE IF EXISTS public.defined_card_contents CASCADE;
DROP TABLE IF EXISTS public.defined_card_sessions CASCADE;
DROP TABLE IF EXISTS public.reply_engine_settings CASCADE;
DROP TABLE IF EXISTS public.sales_offers CASCADE;
DROP TABLE IF EXISTS public.data_transfer_reference_items CASCADE;
DROP TABLE IF EXISTS public.wallet_transactions CASCADE;
DROP TABLE IF EXISTS public.wallets CASCADE;

-- 5) حذف الأنواع (ENUM) القديمة غير المستخدمة
DROP TYPE IF EXISTS public.data_transfer_reference_status;
DROP TYPE IF EXISTS public.flow_status;
