ALTER TABLE public.card_processing_runs DROP CONSTRAINT card_processing_runs_card_id_fkey;
ALTER TABLE public.merge_info_issues DROP CONSTRAINT merge_info_issues_card_id_fkey;
ALTER TABLE public.card_processing_runs DROP COLUMN card_id, DROP COLUMN card_version;
ALTER TABLE public.card_processing_runs ADD COLUMN input_media jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.merge_info_issues DROP COLUMN card_id;
DROP TRIGGER detach_deleted_item ON public.catalog_items;
DROP FUNCTION public.detach_deleted_item();
CREATE OR REPLACE FUNCTION public.resolve_reply_conflict(_workspace uuid, _system business_system, _source_a text, _source_b text, _body text, _title text, _choice text, _note uuid DEFAULT NULL::uuid, _item uuid DEFAULT NULL::uuid, _expected_a text DEFAULT NULL::text, _expected_b text DEFAULT NULL::text)
RETURNS uuid LANGUAGE plpgsql SET search_path TO 'public' AS $function$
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
 IF split_part(sid,':',1) NOT IN ('knowledge','offer') THEN RAISE EXCEPTION 'صحح المعلومة المتعارضة في صفحة دمج المعلومات أو نموذج مصدرها الأصلي أولًا'; END IF;
 rid:=split_part(sid,':',2)::uuid;
 IF split_part(sid,':',1)='knowledge' THEN
 SELECT body INTO old_text FROM public.workspace_knowledge WHERE id=rid AND workspace_id=_workspace AND system=_system AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'المصدر تغير؛ حدّث الملاحظات'; END IF;
 IF (_note IS NULL) AND old_text IS DISTINCT FROM (CASE WHEN sid=_source_a THEN _expected_a ELSE _expected_b END) THEN RAISE EXCEPTION 'المصدر تغير؛ حدّث الملاحظات'; END IF;
 UPDATE public.workspace_knowledge SET active=false WHERE id=rid;
 ELSE
 UPDATE public.product_recommendations SET active=false WHERE id=rid AND workspace_id=_workspace AND system=_system AND active;
 GET DIAGNOSTICS row_count=ROW_COUNT; IF row_count<>1 THEN RAISE EXCEPTION 'المصدر تغير؛ حدّث الملاحظات'; END IF;
 END IF;
END LOOP;
INSERT INTO public.workspace_knowledge(workspace_id,system,kind,title,body,active) VALUES(_workspace,_system,'rule',left(_title,300),trim(_body),true) RETURNING id INTO result_id;
IF _note IS NOT NULL THEN UPDATE public.guidance_decisions SET data_status=jsonb_set(data_status,'{conflict_alert,resolved}','true'::jsonb) WHERE id=_note; END IF;
RETURN result_id;
END $function$;
DROP TABLE public.guidance_cards;
DROP FUNCTION public.bump_guidance_card_version();
DROP FUNCTION public.log_guidance_change();
DROP FUNCTION public.log_guidance_delete();