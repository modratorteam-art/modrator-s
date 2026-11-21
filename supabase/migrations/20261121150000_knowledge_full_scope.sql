-- Knowledge assistant: read access to catalog/variants/shipping/offers, custom-field proposals (schema_change),
-- and merge/split of guidance cards. Everything still runs as the caller, so table RLS applies.
CREATE OR REPLACE FUNCTION public.knowledge_row(_type text, _id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE _type
    WHEN 'guidance' THEN (SELECT jsonb_build_object('title', title, 'description', description, 'dont_text', dont_text, 'resolve_text', resolve_text, 'item_ids', to_jsonb(item_ids), 'status', status) FROM guidance_cards WHERE id = _id)
    WHEN 'general' THEN (SELECT jsonb_build_object('kind', kind, 'title', title, 'body', body, 'keywords', to_jsonb(keywords), 'active', active) FROM workspace_knowledge WHERE id = _id)
    WHEN 'policy' THEN (SELECT jsonb_build_object('policy_key', policy_key, 'title', title, 'content', content, 'active', active) FROM account_policies WHERE id = _id)
    WHEN 'item' THEN (SELECT jsonb_build_object('name', name, 'summary', summary, 'description', description, 'price', price, 'currency', currency, 'status', status) FROM catalog_items WHERE id = _id)
    WHEN 'variant' THEN (SELECT jsonb_build_object('name', name, 'option_type', option_type, 'price', price, 'stock', stock, 'notes', notes, 'status', status, 'item_id', item_id) FROM item_variants WHERE id = _id)
    WHEN 'shipping' THEN (SELECT jsonb_build_object('region', region, 'price', price) FROM shipping_rates WHERE id = _id)
    WHEN 'offer' THEN (SELECT jsonb_build_object('name', name, 'offer_type', offer_type, 'description', description, 'terms', terms, 'item_id', item_id, 'active', active) FROM product_recommendations WHERE id = _id)
    WHEN 'field' THEN (SELECT jsonb_build_object('scope', scope, 'label', label, 'description', description, 'data_type', data_type, 'active', active) FROM data_fields WHERE id = _id)
  END $$;

CREATE OR REPLACE FUNCTION public.knowledge_table(_type text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _type WHEN 'guidance' THEN 'guidance_cards' WHEN 'general' THEN 'workspace_knowledge' WHEN 'policy' THEN 'account_policies' WHEN 'field' THEN 'data_fields' END $$;

-- Writes official content. Catalog/variant/shipping/offer stay read-only here (edited on their own pages).
CREATE OR REPLACE FUNCTION public.knowledge_write(_type text, _ws uuid, _sys public.business_system, _id uuid, _d jsonb) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE rid uuid := _id;
BEGIN
  IF _type = 'guidance' THEN
    IF rid IS NULL THEN
      INSERT INTO guidance_cards (workspace_id, system, title, description, dont_text, resolve_text, item_ids, status)
      VALUES (_ws, _sys, coalesce(_d->>'title',''), coalesce(_d->>'description',''), coalesce(_d->>'dont_text',''), nullif(_d->>'resolve_text',''),
        coalesce(ARRAY(SELECT jsonb_array_elements_text(_d->'item_ids'))::uuid[], '{}'), coalesce(_d->>'status','active')) RETURNING id INTO rid;
    ELSE
      UPDATE guidance_cards SET
        title = coalesce(_d->>'title', title), description = coalesce(_d->>'description', description), dont_text = coalesce(_d->>'dont_text', dont_text),
        resolve_text = CASE WHEN _d ? 'resolve_text' THEN nullif(_d->>'resolve_text','') ELSE resolve_text END,
        item_ids = CASE WHEN _d ? 'item_ids' THEN ARRAY(SELECT jsonb_array_elements_text(_d->'item_ids'))::uuid[] ELSE item_ids END,
        status = coalesce(_d->>'status', status)
      WHERE id = rid AND workspace_id = _ws AND system = _sys;
      IF NOT FOUND THEN RAISE EXCEPTION 'المصدر غير موجود في هذا المتجر'; END IF;
    END IF;
  ELSIF _type = 'general' THEN
    IF rid IS NULL THEN
      INSERT INTO workspace_knowledge (workspace_id, system, kind, title, body, keywords, active)
      VALUES (_ws, _sys, coalesce(_d->>'kind','rule')::knowledge_kind, coalesce(_d->>'title',''), coalesce(_d->>'body',''),
        coalesce(ARRAY(SELECT jsonb_array_elements_text(_d->'keywords')), '{}'), coalesce((_d->>'active')::boolean, true)) RETURNING id INTO rid;
    ELSE
      UPDATE workspace_knowledge SET kind = coalesce((_d->>'kind')::knowledge_kind, kind), title = coalesce(_d->>'title', title), body = coalesce(_d->>'body', body),
        keywords = CASE WHEN _d ? 'keywords' THEN ARRAY(SELECT jsonb_array_elements_text(_d->'keywords')) ELSE keywords END,
        active = coalesce((_d->>'active')::boolean, active)
      WHERE id = rid AND workspace_id = _ws AND system = _sys;
      IF NOT FOUND THEN RAISE EXCEPTION 'المصدر غير موجود في هذا المتجر'; END IF;
    END IF;
  ELSIF _type = 'policy' THEN
    IF rid IS NULL THEN
      INSERT INTO account_policies (workspace_id, system, policy_key, title, content, active)
      VALUES (_ws, _sys, _d->>'policy_key', coalesce(_d->>'title',''), coalesce(_d->>'content',''), coalesce((_d->>'active')::boolean, true))
      ON CONFLICT (workspace_id, system, policy_key) DO UPDATE SET title = excluded.title, content = excluded.content, active = excluded.active
      RETURNING id INTO rid;
    ELSE
      UPDATE account_policies SET title = coalesce(_d->>'title', title), content = coalesce(_d->>'content', content), active = coalesce((_d->>'active')::boolean, active)
      WHERE id = rid AND workspace_id = _ws AND system = _sys;
      IF NOT FOUND THEN RAISE EXCEPTION 'المصدر غير موجود في هذا المتجر'; END IF;
    END IF;
  ELSIF _type = 'field' THEN
    IF rid IS NULL THEN
      INSERT INTO data_fields (workspace_id, system, scope, field_key, label, description, data_type, active)
      VALUES (_ws, _sys, coalesce(_d->>'scope','item'), 'f_' || substr(replace(gen_random_uuid()::text,'-',''),1,12), coalesce(_d->>'label',''),
        nullif(_d->>'description',''), coalesce(_d->>'data_type','text'), coalesce((_d->>'active')::boolean, true)) RETURNING id INTO rid;
    ELSE
      UPDATE data_fields SET label = coalesce(_d->>'label', label), description = CASE WHEN _d ? 'description' THEN nullif(_d->>'description','') ELSE description END,
        active = coalesce((_d->>'active')::boolean, active)
      WHERE id = rid AND workspace_id = _ws AND system = _sys;
      IF NOT FOUND THEN RAISE EXCEPTION 'المصدر غير موجود في هذا المتجر'; END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'هذا المصدر يُعدَّل من صفحته فقط: %', _type;
  END IF;
  RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION public.knowledge_apply_proposal(_id uuid, _payload jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE p knowledge_proposals; cur jsonb; d jsonb; rid uuid; aft jsonb; sid uuid; k text; oid uuid; ocur jsonb; part jsonb; created uuid[] := '{}';
BEGIN
  SELECT * INTO p FROM knowledge_proposals WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المقترح غير موجود'; END IF;
  IF NOT public.has_workspace_role(p.workspace_id, auth.uid(), ARRAY['owner','admin']::workspace_role[]) THEN RAISE EXCEPTION 'الاعتماد متاح لمالك المتجر أو المدير فقط'; END IF;
  IF p.status = 'approved' THEN RETURN jsonb_build_object('status','already_approved'); END IF;
  IF p.status NOT IN ('pending_approval','draft') THEN RAISE EXCEPTION 'لا يمكن اعتماد مقترح حالته %', p.status; END IF;
  IF p.action_type IN ('merge','split') AND p.target_source_type <> 'guidance' THEN RAISE EXCEPTION 'الدمج والتقسيم لبطاقات التوجيه فقط'; END IF;
  IF p.action_type = 'schema_change' AND p.target_source_type <> 'field' THEN RAISE EXCEPTION 'تغيير الحقول يخص الخانات فقط'; END IF;
  d := coalesce(_payload, p.proposed_payload);
  rid := p.target_record_id;
  IF p.action_type <> 'create' AND rid IS NOT NULL THEN
    cur := knowledge_row(p.target_source_type, rid);
    IF cur IS NULL THEN RAISE EXCEPTION 'المصدر لم يعد موجودًا'; END IF;
    IF p.base_snapshot IS NOT NULL THEN
      FOR k IN SELECT jsonb_object_keys(p.base_snapshot) LOOP
        IF (cur->k) IS DISTINCT FROM (p.base_snapshot->k) THEN
          UPDATE knowledge_proposals SET status = 'conflict' WHERE id = _id;
          RETURN jsonb_build_object('status','conflict','current',cur);
        END IF;
      END LOOP;
    END IF;
  ELSIF p.action_type IN ('update','deprecate','merge','split') THEN
    RAISE EXCEPTION 'المقترح لا يحدد المصدر';
  END IF;

  IF p.action_type = 'merge' THEN
    -- The target card absorbs the merged content; the other cards are archived (each gets its own version).
    IF jsonb_typeof(d->'merge_ids') IS DISTINCT FROM 'array' OR jsonb_array_length(d->'merge_ids') = 0 THEN RAISE EXCEPTION 'الدمج يحتاج بطاقة أخرى على الأقل'; END IF;
    rid := knowledge_write('guidance', p.workspace_id, p.system, rid, d - 'merge_ids');
    FOR oid IN SELECT (jsonb_array_elements_text(coalesce(d->'merge_ids','[]')))::uuid LOOP
      IF oid = rid THEN CONTINUE; END IF;
      ocur := knowledge_row('guidance', oid);
      IF ocur IS NULL THEN RAISE EXCEPTION 'بطاقة الدمج غير موجودة'; END IF;
      PERFORM knowledge_write('guidance', p.workspace_id, p.system, oid, '{"status":"archived"}');
      PERFORM knowledge_record_version('guidance', p.workspace_id, p.system, oid, ocur, knowledge_row('guidance', oid), 'دُمجت في بطاقة أخرى', p.id, 'assistant_approved');
    END LOOP;
  ELSIF p.action_type = 'split' THEN
    -- Each part becomes a new card; the original is archived.
    IF jsonb_typeof(d->'parts') IS DISTINCT FROM 'array' OR jsonb_array_length(d->'parts') < 2 THEN RAISE EXCEPTION 'التقسيم يحتاج جزأين على الأقل'; END IF;
    FOR part IN SELECT jsonb_array_elements(d->'parts') LOOP
      oid := knowledge_write('guidance', p.workspace_id, p.system, NULL, part);
      PERFORM knowledge_record_version('guidance', p.workspace_id, p.system, oid, NULL, knowledge_row('guidance', oid), 'جزء من تقسيم بطاقة', p.id, 'assistant_approved');
      created := created || oid;
    END LOOP;
    PERFORM knowledge_write('guidance', p.workspace_id, p.system, rid, '{"status":"archived"}');
  ELSE
    IF p.action_type = 'deprecate' THEN
      d := CASE p.target_source_type WHEN 'guidance' THEN '{"status":"archived"}'::jsonb ELSE '{"active":false}'::jsonb END;
    END IF;
    rid := knowledge_write(p.target_source_type, p.workspace_id, p.system, rid, d);
  END IF;
  aft := knowledge_row(p.target_source_type, rid);
  sid := knowledge_record_version(p.target_source_type, p.workspace_id, p.system, rid, cur, aft, coalesce(nullif(p.reason_context,''), p.action_type), p.id, 'assistant_approved');
  UPDATE knowledge_proposals SET status = 'approved', decided_by = auth.uid(), decided_at = now(), target_record_id = rid, target_source_id = sid WHERE id = _id;
  RETURN jsonb_build_object('status','approved','source_id',sid,'record_id',rid,'created',to_jsonb(created));
END $$;

-- Version index title for every writable type (fields have a label, not a title).
CREATE OR REPLACE FUNCTION public.knowledge_record_version(_type text, _ws uuid, _sys public.business_system, _rid uuid, _before jsonb, _after jsonb, _summary text, _proposal uuid, _author text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sid uuid; vid uuid; n int;
BEGIN
  IF NOT public.has_workspace_role(_ws, auth.uid(), ARRAY['owner','admin']::workspace_role[]) THEN RAISE EXCEPTION 'الاعتماد متاح لمالك المتجر أو المدير فقط'; END IF;
  INSERT INTO knowledge_sources (workspace_id, system, source_type, official_table, record_id, title, description, status)
  VALUES (_ws, _sys, _type, knowledge_table(_type), _rid, coalesce(_after->>'title', _after->>'label', ''), left(coalesce(_after->>'description', _after->>'body', _after->>'content',''), 300),
    CASE WHEN _after->>'status' = 'archived' OR _after->>'active' = 'false' THEN 'deprecated' ELSE 'active' END)
  ON CONFLICT (official_table, record_id) DO UPDATE SET title = excluded.title, description = excluded.description, status = excluded.status
  RETURNING id INTO sid;
  IF (SELECT workspace_id FROM knowledge_sources WHERE id = sid) <> _ws THEN RAISE EXCEPTION 'مصدر من متجر آخر'; END IF;
  SELECT coalesce(max(version_number), 0) + 1 INTO n FROM knowledge_source_versions WHERE source_id = sid;
  INSERT INTO knowledge_source_versions (source_id, workspace_id, version_number, snapshot_before, snapshot_after, diff_summary, author_type, author_id, proposal_id)
  VALUES (sid, _ws, n, _before, _after, _summary, _author, auth.uid(), _proposal) RETURNING id INTO vid;
  UPDATE knowledge_sources SET current_version_id = vid WHERE id = sid;
  RETURN sid;
END $$;
REVOKE EXECUTE ON FUNCTION public.knowledge_record_version(text, uuid, public.business_system, uuid, jsonb, jsonb, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.knowledge_write(text, uuid, public.business_system, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- One approval can version several records (merge archives the absorbed cards, split creates the parts), so
-- idempotency is one version per (proposal, record) instead of one per proposal.
DROP INDEX IF EXISTS public.knowledge_versions_proposal_uq;
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_versions_proposal_source_uq ON public.knowledge_source_versions (proposal_id, source_id) WHERE proposal_id IS NOT NULL;

-- Rollback undoes one version: restores what that version replaced; a version that created the record deactivates it.
CREATE OR REPLACE FUNCTION public.knowledge_rollback(_version uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v knowledge_source_versions; s knowledge_sources; cur jsonb; aft jsonb; target jsonb;
BEGIN
  SELECT * INTO v FROM knowledge_source_versions WHERE id = _version;
  IF NOT FOUND THEN RAISE EXCEPTION 'الإصدار غير موجود'; END IF;
  SELECT * INTO s FROM knowledge_sources WHERE id = v.source_id FOR UPDATE;
  IF NOT public.has_workspace_role(s.workspace_id, auth.uid(), ARRAY['owner','admin']::workspace_role[]) THEN RAISE EXCEPTION 'التراجع متاح لمالك المتجر أو المدير فقط'; END IF;
  cur := knowledge_row(s.source_type, s.record_id);
  IF cur IS NULL THEN RAISE EXCEPTION 'المصدر لم يعد موجودًا'; END IF;
  target := CASE
    WHEN v.snapshot_before IS NOT NULL THEN v.snapshot_before - 'policy_key'
    WHEN s.source_type = 'guidance' THEN '{"status":"archived"}'::jsonb
    ELSE '{"active":false}'::jsonb END;
  PERFORM knowledge_write(s.source_type, s.workspace_id, s.system, s.record_id, target);
  aft := knowledge_row(s.source_type, s.record_id);
  PERFORM knowledge_record_version(s.source_type, s.workspace_id, s.system, s.record_id, cur, aft, 'تراجع عن الإصدار ' || v.version_number, NULL, 'rollback');
  RETURN jsonb_build_object('status','ok');
END $$;
REVOKE EXECUTE ON FUNCTION public.knowledge_rollback(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_rollback(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.knowledge_apply_proposal(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_apply_proposal(uuid, jsonb) TO authenticated;
-- CREATE OR REPLACE above resets function attributes: keep approval as the privileged entry point and pin search paths.
ALTER FUNCTION public.knowledge_apply_proposal(uuid, jsonb) SECURITY DEFINER;
ALTER FUNCTION public.knowledge_table(text) SET search_path = public;
