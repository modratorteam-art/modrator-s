CREATE OR REPLACE FUNCTION public.resolve_reply_conflict(_workspace uuid, _system public.business_system, _source_a text, _source_b text, _body text, _title text, _choice text, _note uuid DEFAULT NULL, _item uuid DEFAULT NULL, _expected_a text DEFAULT NULL, _expected_b text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE sid text; rid uuid; result_id uuid; note_row public.guidance_decisions; row_count integer; old_text text;
BEGIN
IF NOT public.has_workspace_role(_workspace, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'لا تملك صلاحية اعتماد الرد'; END IF;
IF _choice NOT IN ('a','b','merge') OR length(trim(_body))=0 OR length(_body)>8000 THEN RAISE EXCEPTION 'اكتب الرد المعتمد'; END IF;
IF _note IS NOT NULL THEN
 SELECT * INTO note_row FROM public.guidance_decisions WHERE id=_note AND workspace_id=_workspace AND system=_system FOR UPDATE;
 IF NOT FOUND OR note_row.data_status->'conflict_alert' IS NULL OR coalesce((note_row.data_status->'conflict_alert'->>'resolved')::boolean,false) THEN RAISE EXCEPTION 'تم التعامل مع الملاحظة أو لا يمكن الوصول إليها'; END IF;
 IF coalesce(note_row.data_status->'conflict_alert'->>'source_a','')<>coalesce(_source_a,'') OR coalesce(note_row.data_status->'conflict_alert'->>'source_b','')<>coalesce(_source_b,'') THEN RAISE EXCEPTION 'مراجع التعارض لا تطابق الملاحظة'; END IF;
END IF;
FOREACH sid IN ARRAY ARRAY[_source_a,_source_b] LOOP
 IF sid IS NULL OR sid='' THEN CONTINUE; END IF;
 IF split_part(sid,':',1) NOT IN ('knowledge','guidance','offer') THEN RAISE EXCEPTION 'صحح المعلومة المتعارضة في نموذج مصدرها الأصلي أولًا؛ لا يمكن تهميش سجل منتج أو عميل بالكامل'; END IF;
 rid:=split_part(sid,':',2)::uuid;
 IF split_part(sid,':',1)='knowledge' THEN
 SELECT body INTO old_text FROM public.workspace_knowledge WHERE id=rid AND workspace_id=_workspace AND system=_system AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'المصدر تغير؛ حدّث الملاحظات'; END IF;
 IF (_note IS NULL) AND old_text IS DISTINCT FROM (CASE WHEN sid=_source_a THEN _expected_a ELSE _expected_b END) THEN RAISE EXCEPTION 'المصدر تغير؛ حدّث الملاحظات'; END IF;
 UPDATE public.workspace_knowledge SET active=false WHERE id=rid;
 ELSIF split_part(sid,':',1)='guidance' THEN
 UPDATE public.guidance_cards SET status='inactive' WHERE id=rid AND workspace_id=_workspace AND system=_system AND status='active';
 GET DIAGNOSTICS row_count=ROW_COUNT; IF row_count<>1 THEN RAISE EXCEPTION 'المصدر تغير؛ حدّث الملاحظات'; END IF;
 ELSE
 UPDATE public.product_recommendations SET active=false WHERE id=rid AND workspace_id=_workspace AND system=_system AND active;
 GET DIAGNOSTICS row_count=ROW_COUNT; IF row_count<>1 THEN RAISE EXCEPTION 'المصدر تغير؛ حدّث الملاحظات'; END IF;
 END IF;
END LOOP;
INSERT INTO public.workspace_knowledge(workspace_id,system,kind,title,body,active) VALUES(_workspace,_system,'rule',left(_title,300),trim(_body),true) RETURNING id INTO result_id;
INSERT INTO public.guidance_cards(workspace_id,system,title,description,item_ids,status) VALUES(_workspace,_system,left(_title,300),trim(_body),CASE WHEN _item IS NULL THEN '{}'::uuid[] ELSE ARRAY[_item] END,'active');
IF _note IS NOT NULL THEN UPDATE public.guidance_decisions SET data_status=jsonb_set(data_status,'{conflict_alert,resolved}','true'::jsonb) WHERE id=_note; END IF;
RETURN result_id;
END $$;
REVOKE ALL ON FUNCTION public.resolve_reply_conflict(uuid,public.business_system,text,text,text,text,text,uuid,uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_reply_conflict(uuid,public.business_system,text,text,text,text,text,uuid,uuid,text,text) TO authenticated;