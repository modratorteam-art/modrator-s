CREATE OR REPLACE FUNCTION public.knowledge_row(_type text, _id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE _type
    WHEN 'guidance' THEN (SELECT jsonb_build_object('title', title, 'description', description, 'dont_text', dont_text, 'resolve_text', resolve_text, 'item_ids', to_jsonb(item_ids), 'status', status) FROM guidance_cards WHERE id = _id)
    WHEN 'general' THEN (SELECT jsonb_build_object('kind', kind, 'title', title, 'body', body, 'keywords', to_jsonb(keywords), 'active', active) FROM workspace_knowledge WHERE id = _id)
    WHEN 'policy' THEN (SELECT jsonb_build_object('policy_key', policy_key, 'title', title, 'content', content, 'active', active) FROM account_policies WHERE id = _id)
    WHEN 'item' THEN (SELECT jsonb_build_object('name', name, 'summary', summary, 'description', description, 'price', price, 'currency', currency, 'status', status, 'image_urls', to_jsonb(coalesce(image_urls, '{}'))) FROM catalog_items WHERE id = _id)
    WHEN 'variant' THEN (SELECT jsonb_build_object('name', name, 'option_type', option_type, 'price', price, 'stock', stock, 'notes', notes, 'status', status, 'item_id', item_id) FROM item_variants WHERE id = _id)
    WHEN 'shipping' THEN (SELECT jsonb_build_object('region', region, 'price', price) FROM shipping_rates WHERE id = _id)
    WHEN 'offer' THEN (SELECT jsonb_build_object('name', name, 'offer_type', offer_type, 'description', description, 'terms', terms, 'item_id', item_id, 'active', active) FROM product_recommendations WHERE id = _id)
    WHEN 'field' THEN (SELECT jsonb_build_object('scope', scope, 'label', label, 'description', description, 'data_type', data_type, 'active', active) FROM data_fields WHERE id = _id)
  END $$;

CREATE OR REPLACE FUNCTION public.knowledge_table(_type text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _type WHEN 'guidance' THEN 'guidance_cards' WHEN 'general' THEN 'workspace_knowledge' WHEN 'policy' THEN 'account_policies' WHEN 'field' THEN 'data_fields'
    WHEN 'item' THEN 'catalog_items' WHEN 'variant' THEN 'item_variants' WHEN 'offer' THEN 'product_recommendations' END $$;

-- Deactivation patch per type (used by deprecate and by rolling back a creation).
CREATE OR REPLACE FUNCTION public.knowledge_off(_type text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _type WHEN 'guidance' THEN '{"status":"archived"}'::jsonb WHEN 'item' THEN '{"status":"archived"}'::jsonb
    WHEN 'variant' THEN '{"status":"inactive"}'::jsonb ELSE '{"active":false}'::jsonb END $$;

-- Item/variant/offer writes (owner-approved proposals only). Other types keep their existing path.
CREATE OR REPLACE FUNCTION public.knowledge_write_catalog(_type text, _ws uuid, _sys public.business_system, _id uuid, _d jsonb) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE rid uuid := _id; imgs text[]; it uuid;
BEGIN
  IF _type = 'item' THEN
    IF _d ? 'image_urls' THEN
      imgs := ARRAY(SELECT x FROM jsonb_array_elements_text(_d->'image_urls') x WHERE x LIKE _ws::text || '/%' OR x ~ '^https?://');
    END IF;
    IF rid IS NULL THEN
      INSERT INTO catalog_items (workspace_id, system, name, summary, description, price, currency, status, image_urls)
      VALUES (_ws, _sys, coalesce(_d->>'name',''), nullif(_d->>'summary',''), nullif(_d->>'description',''), nullif(_d->>'price','')::numeric,
        coalesce(nullif(_d->>'currency',''), 'EGP'), coalesce(nullif(_d->>'status',''), 'active')::item_status, coalesce(imgs, '{}')) RETURNING id INTO rid;
    ELSE
      UPDATE catalog_items SET name = coalesce(_d->>'name', name),
        summary = CASE WHEN _d ? 'summary' THEN nullif(_d->>'summary','') ELSE summary END,
        description = CASE WHEN _d ? 'description' THEN nullif(_d->>'description','') ELSE description END,
        price = CASE WHEN _d ? 'price' THEN nullif(_d->>'price','')::numeric ELSE price END,
        currency = coalesce(nullif(_d->>'currency',''), currency),
        status = coalesce(nullif(_d->>'status','')::item_status, status),
        image_urls = CASE WHEN _d ? 'image_urls' THEN imgs ELSE image_urls END
      WHERE id = rid AND workspace_id = _ws AND system = _sys;
      IF NOT FOUND THEN RAISE EXCEPTION 'المصدر غير موجود في هذا المتجر'; END IF;
    END IF;
  ELSIF _type = 'variant' THEN
    it := coalesce(nullif(_d->>'item_id','')::uuid, (SELECT item_id FROM item_variants WHERE id = rid));
    IF NOT EXISTS (SELECT 1 FROM catalog_items WHERE id = it AND workspace_id = _ws AND system = _sys) THEN RAISE EXCEPTION 'المتغير لازم يتربط بمنتج من نفس المتجر'; END IF;
    IF rid IS NULL THEN
      INSERT INTO item_variants (workspace_id, system, item_id, name, option_type, price, stock, notes, status, sort_order)
      VALUES (_ws, _sys, it, coalesce(_d->>'name',''), nullif(_d->>'option_type',''), nullif(_d->>'price','')::numeric, nullif(_d->>'stock','')::int,
        nullif(_d->>'notes',''), coalesce(nullif(_d->>'status',''), 'active'),
        coalesce((SELECT max(sort_order) + 1 FROM item_variants WHERE item_id = it), 0)) RETURNING id INTO rid;
    ELSE
      UPDATE item_variants SET name = coalesce(_d->>'name', name), item_id = it,
        option_type = CASE WHEN _d ? 'option_type' THEN nullif(_d->>'option_type','') ELSE option_type END,
        price = CASE WHEN _d ? 'price' THEN nullif(_d->>'price','')::numeric ELSE price END,
        stock = CASE WHEN _d ? 'stock' THEN nullif(_d->>'stock','')::int ELSE stock END,
        notes = CASE WHEN _d ? 'notes' THEN nullif(_d->>'notes','') ELSE notes END,
        status = coalesce(nullif(_d->>'status',''), status)
      WHERE id = rid AND workspace_id = _ws AND system = _sys;
      IF NOT FOUND THEN RAISE EXCEPTION 'المصدر غير موجود في هذا المتجر'; END IF;
    END IF;
  ELSIF _type = 'offer' THEN
    it := CASE WHEN _d ? 'item_id' THEN nullif(_d->>'item_id','')::uuid ELSE (SELECT item_id FROM product_recommendations WHERE id = rid) END;
    IF it IS NOT NULL AND NOT EXISTS (SELECT 1 FROM catalog_items WHERE id = it AND workspace_id = _ws AND system = _sys) THEN RAISE EXCEPTION 'العرض لازم يتربط بمنتج من نفس المتجر'; END IF;
    IF rid IS NULL THEN
      INSERT INTO product_recommendations (workspace_id, system, name, offer_type, description, terms, item_id, active)
      VALUES (_ws, _sys, coalesce(_d->>'name',''), coalesce(nullif(_d->>'offer_type',''), 'separate_sale'), nullif(_d->>'description',''), nullif(_d->>'terms',''), it,
        coalesce((_d->>'active')::boolean, true)) RETURNING id INTO rid;
    ELSE
      UPDATE product_recommendations SET name = coalesce(_d->>'name', name), offer_type = coalesce(nullif(_d->>'offer_type',''), offer_type),
        description = CASE WHEN _d ? 'description' THEN nullif(_d->>'description','') ELSE description END,
        terms = CASE WHEN _d ? 'terms' THEN nullif(_d->>'terms','') ELSE terms END,
        item_id = it, active = coalesce((_d->>'active')::boolean, active)
      WHERE id = rid AND workspace_id = _ws AND system = _sys;
      IF NOT FOUND THEN RAISE EXCEPTION 'المصدر غير موجود في هذا المتجر'; END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'نوع مصدر غير مدعوم: %', _type;
  END IF;
  RETURN rid;
END $$;
REVOKE EXECUTE ON FUNCTION public.knowledge_write_catalog(text, uuid, public.business_system, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- Route catalog types to the new writer; keep the existing writer for everything else.
DO $do$
DECLARE src text;
BEGIN
  SELECT pg_get_functiondef('public.knowledge_write(text, uuid, public.business_system, uuid, jsonb)'::regprocedure) INTO src;
  IF position('knowledge_write_catalog' in src) = 0 THEN
    src := replace(src, 'DECLARE rid uuid := _id;
BEGIN', 'DECLARE rid uuid := _id;
BEGIN
  IF _type IN (''item'',''variant'',''offer'') THEN RETURN knowledge_write_catalog(_type, _ws, _sys, _id, _d); END IF;');
    IF position('knowledge_write_catalog' in src) = 0 THEN RAISE EXCEPTION 'knowledge_write body not recognized'; END IF;
    EXECUTE src;
  END IF;
END $do$;
REVOKE EXECUTE ON FUNCTION public.knowledge_write(text, uuid, public.business_system, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- Deprecate/rollback use the per-type deactivation patch.
DO $do$
DECLARE src text;
BEGIN
  SELECT pg_get_functiondef('public.knowledge_apply_proposal(uuid, jsonb)'::regprocedure) INTO src;
  src := replace(src, $q$d := CASE p.target_source_type WHEN 'guidance' THEN '{"status":"archived"}'::jsonb ELSE '{"active":false}'::jsonb END;$q$, 'd := knowledge_off(p.target_source_type);');
  EXECUTE src;
  SELECT pg_get_functiondef('public.knowledge_rollback(uuid)'::regprocedure) INTO src;
  src := replace(src, $q$WHEN s.source_type = 'guidance' THEN '{"status":"archived"}'::jsonb
    ELSE '{"active":false}'::jsonb END;$q$, 'ELSE knowledge_off(s.source_type) END;');
  EXECUTE src;
END $do$;
REVOKE EXECUTE ON FUNCTION public.knowledge_rollback(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_rollback(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.knowledge_apply_proposal(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_apply_proposal(uuid, jsonb) TO authenticated;