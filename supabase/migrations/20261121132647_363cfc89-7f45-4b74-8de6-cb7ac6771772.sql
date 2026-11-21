-- Knowledge layer: index of official sources, proposals, versions, owner-assistant chat.
CREATE TABLE public.knowledge_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  source_type text NOT NULL,
  official_table text NOT NULL,
  record_id uuid NOT NULL,
  title text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active',
  current_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (official_table, record_id)
);
GRANT SELECT ON public.knowledge_sources TO authenticated;
GRANT ALL ON public.knowledge_sources TO service_role;
ALTER TABLE public.knowledge_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY ks_read ON public.knowledge_sources FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE TABLE public.knowledge_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  title text NOT NULL DEFAULT 'محادثة جديدة',
  origin text NOT NULL DEFAULT 'owner',
  origin_ref text,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'open',
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX knowledge_threads_origin_uq ON public.knowledge_threads (workspace_id, origin_ref) WHERE origin_ref IS NOT NULL;
GRANT SELECT, INSERT, UPDATE ON public.knowledge_threads TO authenticated;
GRANT ALL ON public.knowledge_threads TO service_role;
ALTER TABLE public.knowledge_threads ENABLE ROW LEVEL SECURITY;
CREATE POLICY kt_read ON public.knowledge_threads FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY kt_ins ON public.knowledge_threads FOR INSERT TO authenticated WITH CHECK (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
CREATE POLICY kt_upd ON public.knowledge_threads FOR UPDATE TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));

CREATE TABLE public.knowledge_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.knowledge_threads(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','assistant','system')),
  body text NOT NULL DEFAULT '',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  client_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX knowledge_messages_key_uq ON public.knowledge_messages (thread_id, client_key) WHERE client_key IS NOT NULL;
CREATE INDEX knowledge_messages_thread_idx ON public.knowledge_messages (thread_id, created_at);
GRANT SELECT, INSERT ON public.knowledge_messages TO authenticated;
GRANT ALL ON public.knowledge_messages TO service_role;
ALTER TABLE public.knowledge_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY km_read ON public.knowledge_messages FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY km_ins ON public.knowledge_messages FOR INSERT TO authenticated WITH CHECK (
  public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[])
  AND EXISTS (SELECT 1 FROM public.knowledge_threads t WHERE t.id = thread_id AND t.workspace_id = knowledge_messages.workspace_id));

CREATE TABLE public.knowledge_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  action_type text NOT NULL CHECK (action_type IN ('create','update','merge','split','deprecate','schema_change')),
  target_source_type text NOT NULL,
  target_source_id uuid,
  target_record_id uuid,
  base_snapshot jsonb,
  proposed_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  facts jsonb NOT NULL DEFAULT '[]'::jsonb,
  reason_context text NOT NULL DEFAULT '',
  impact text NOT NULL DEFAULT '',
  thread_id uuid REFERENCES public.knowledge_threads(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('draft','pending_approval','approved','rejected','conflict')),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.knowledge_proposals TO authenticated;
GRANT UPDATE (status, decided_by, decided_at, updated_at) ON public.knowledge_proposals TO authenticated;
GRANT ALL ON public.knowledge_proposals TO service_role;
ALTER TABLE public.knowledge_proposals ENABLE ROW LEVEL SECURITY;
CREATE POLICY kp_read ON public.knowledge_proposals FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY kp_ins ON public.knowledge_proposals FOR INSERT TO authenticated WITH CHECK (status IN ('draft','pending_approval') AND public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));
-- Only rejection is a direct update; approval goes through knowledge_apply_proposal.
CREATE POLICY kp_reject ON public.knowledge_proposals FOR UPDATE TO authenticated
  USING (status IN ('draft','pending_approval','conflict') AND public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]))
  WITH CHECK (status = 'rejected');

CREATE TABLE public.knowledge_source_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES public.knowledge_sources(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  version_number int NOT NULL,
  snapshot_before jsonb,
  snapshot_after jsonb NOT NULL,
  diff_summary text NOT NULL DEFAULT '',
  author_type text NOT NULL DEFAULT 'owner',
  author_id uuid,
  proposal_id uuid REFERENCES public.knowledge_proposals(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, version_number)
);
CREATE UNIQUE INDEX knowledge_versions_proposal_uq ON public.knowledge_source_versions (proposal_id) WHERE proposal_id IS NOT NULL;
GRANT SELECT ON public.knowledge_source_versions TO authenticated;
GRANT ALL ON public.knowledge_source_versions TO service_role;
ALTER TABLE public.knowledge_source_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY kv_read ON public.knowledge_source_versions FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE TRIGGER ks_touch BEFORE UPDATE ON public.knowledge_sources FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER kt_touch BEFORE UPDATE ON public.knowledge_threads FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER kp_touch BEFORE UPDATE ON public.knowledge_proposals FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Official content of a source, by type (only the fields the assistant may change).
CREATE OR REPLACE FUNCTION public.knowledge_row(_type text, _id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE _type
    WHEN 'guidance' THEN (SELECT jsonb_build_object('title', title, 'description', description, 'dont_text', dont_text, 'resolve_text', resolve_text, 'item_ids', to_jsonb(item_ids), 'status', status) FROM guidance_cards WHERE id = _id)
    WHEN 'general' THEN (SELECT jsonb_build_object('kind', kind, 'title', title, 'body', body, 'keywords', to_jsonb(keywords), 'active', active) FROM workspace_knowledge WHERE id = _id)
    WHEN 'policy' THEN (SELECT jsonb_build_object('policy_key', policy_key, 'title', title, 'content', content, 'active', active) FROM account_policies WHERE id = _id)
  END $$;

-- Writes official content (runs as the caller, so table RLS still applies). Returns the record id.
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
  ELSE
    RAISE EXCEPTION 'نوع مصدر غير مدعوم: %', _type;
  END IF;
  RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION public.knowledge_table(_type text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _type WHEN 'guidance' THEN 'guidance_cards' WHEN 'general' THEN 'workspace_knowledge' WHEN 'policy' THEN 'account_policies' END $$;

-- Records a new version of a source (creating its index row on first use).
CREATE OR REPLACE FUNCTION public.knowledge_record_version(_type text, _ws uuid, _sys public.business_system, _rid uuid, _before jsonb, _after jsonb, _summary text, _proposal uuid, _author text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sid uuid; vid uuid; n int;
BEGIN
  IF NOT public.has_workspace_role(_ws, auth.uid(), ARRAY['owner','admin']::workspace_role[]) THEN RAISE EXCEPTION 'الاعتماد متاح لمالك المتجر أو المدير فقط'; END IF;
  INSERT INTO knowledge_sources (workspace_id, system, source_type, official_table, record_id, title, description, status)
  VALUES (_ws, _sys, _type, knowledge_table(_type), _rid, coalesce(_after->>'title',''), left(coalesce(_after->>'description', _after->>'body', _after->>'content',''), 300),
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

-- Atomic approval: idempotent, refuses stale proposals, writes the official table + version + status together.
CREATE OR REPLACE FUNCTION public.knowledge_apply_proposal(_id uuid, _payload jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE p knowledge_proposals; cur jsonb; d jsonb; rid uuid; aft jsonb; sid uuid; k text;
BEGIN
  SELECT * INTO p FROM knowledge_proposals WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'المقترح غير موجود'; END IF;
  IF NOT public.has_workspace_role(p.workspace_id, auth.uid(), ARRAY['owner','admin']::workspace_role[]) THEN RAISE EXCEPTION 'الاعتماد متاح لمالك المتجر أو المدير فقط'; END IF;
  IF p.status = 'approved' THEN RETURN jsonb_build_object('status','already_approved'); END IF;
  IF p.status NOT IN ('pending_approval','draft') THEN RAISE EXCEPTION 'لا يمكن اعتماد مقترح حالته %', p.status; END IF;
  IF p.action_type NOT IN ('create','update','deprecate') THEN RAISE EXCEPTION 'هذا النوع من التغيير يحتاج تنفيذًا يدويًا حاليًا'; END IF;
  d := coalesce(_payload, p.proposed_payload);
  rid := p.target_record_id;
  IF p.action_type <> 'create' THEN
    IF rid IS NULL THEN RAISE EXCEPTION 'المقترح لا يحدد المصدر'; END IF;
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
    IF p.action_type = 'deprecate' THEN
      d := CASE p.target_source_type WHEN 'guidance' THEN '{"status":"archived"}'::jsonb ELSE '{"active":false}'::jsonb END;
    END IF;
  END IF;
  rid := knowledge_write(p.target_source_type, p.workspace_id, p.system, rid, d);
  aft := knowledge_row(p.target_source_type, rid);
  sid := knowledge_record_version(p.target_source_type, p.workspace_id, p.system, rid, cur, aft, coalesce(nullif(p.reason_context,''), p.action_type), p.id, 'assistant_approved');
  UPDATE knowledge_proposals SET status = 'approved', decided_by = auth.uid(), decided_at = now(), target_record_id = rid, target_source_id = sid WHERE id = _id;
  RETURN jsonb_build_object('status','approved','source_id',sid,'record_id',rid);
END $$;

-- Rollback = a new version carrying the target version's content; history is never edited.
CREATE OR REPLACE FUNCTION public.knowledge_rollback(_version uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v knowledge_source_versions; s knowledge_sources; cur jsonb; aft jsonb;
BEGIN
  SELECT * INTO v FROM knowledge_source_versions WHERE id = _version;
  IF NOT FOUND THEN RAISE EXCEPTION 'الإصدار غير موجود'; END IF;
  SELECT * INTO s FROM knowledge_sources WHERE id = v.source_id FOR UPDATE;
  IF NOT public.has_workspace_role(s.workspace_id, auth.uid(), ARRAY['owner','admin']::workspace_role[]) THEN RAISE EXCEPTION 'التراجع متاح لمالك المتجر أو المدير فقط'; END IF;
  cur := knowledge_row(s.source_type, s.record_id);
  PERFORM knowledge_write(s.source_type, s.workspace_id, s.system, s.record_id, v.snapshot_after - 'policy_key');
  aft := knowledge_row(s.source_type, s.record_id);
  PERFORM knowledge_record_version(s.source_type, s.workspace_id, s.system, s.record_id, cur, aft, 'رجوع لمحتوى الإصدار ' || v.version_number, NULL, 'rollback');
  RETURN jsonb_build_object('status','ok');
END $$;

REVOKE ALL ON FUNCTION public.knowledge_record_version(text, uuid, public.business_system, uuid, jsonb, jsonb, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.knowledge_apply_proposal(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.knowledge_rollback(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.knowledge_record_version(text, uuid, public.business_system, uuid, jsonb, jsonb, text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.knowledge_row(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.knowledge_write(text, uuid, public.business_system, uuid, jsonb) TO authenticated;