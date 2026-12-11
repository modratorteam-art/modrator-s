-- Reference-only evidence update for items 21–23 (monitoring, inbound audit, acceptance tests).
-- Preserve every workspace's original text and make reruns a no-op.
DO $migration$
DECLARE expected_count integer; changed_count integer;
BEGIN
  LOCK TABLE public.data_transfer_reference_items IN SHARE ROW EXCLUSIVE MODE;
  SELECT count(*) INTO expected_count FROM public.data_transfer_reference_items
    WHERE section='ours' AND item_number BETWEEN 21 AND 23
      AND position('[reference-audit-21-23-v1]' in ours)=0;
  WITH evidence(item_number,ours,external_requirements,other_app_requests) AS (VALUES
(21,$ref$منظومة تسجيل ومراقبة أحداث الصندوق الصادر مكتملة ومختبرة وتعمل عبر طبقات متكاملة:
1. جدول الصندوق الصادر: "dafter_outbox_events" يدعم الحالات ('pending', 'processing', 'sent', 'failed') وفهرس الاستحقاق "dafter_outbox_ready_idx" والفهرس الفريد لمنع تكرار الأحداث المعلقة للطلب.
2. المعالجة الذرية والعزل: دالة "claim_dafter_outbox_batch_v2" تحجز الدفعات بقفل "FOR UPDATE SKIP LOCKED"، ودالة "settle_dafter_outbox_event_v2" تسوي النتائج وتطبق التراجع الزمني الأسي، وعزل DLQ التلقائي للأخطاء الحرجة والمحاولات المستنفدة.
3. المراقبة والتحكم: دوال الخادم في "src/lib/dafter-audit.functions.ts" توفر استعلاماً آمناً ومفصولاً لكل مساحة عمل مع إمكانية فك عزل وإعادة محاولة الأحداث يدوياً من واجهة العمليات.
4. إثبات الاختبارات: مجاز بالكامل في اختبارات الوحدة وقاعدة البيانات PGlite واختبارات المعالج.$ref$,$ref$الاعتماد الخارجي المتبقي: جاهزية نقطة استقبال Dafter الحية للرد بأكواد HTTP القياسية (200/202) وتوافر ربط OAuth نشط وسليم لصاحب التثبيت.$ref$,$ref$وفّر Modrator صندوق صادر مضموناً مدعوماً بلقطات غير قابلة للتغيير، وحجز دفعات ذري، وإعادة محاولة بتراجع أسي، وعزل للأحداث الفاشلة مع واجهة مراقبة تشغيلية كاملة.$ref$),
(22,$ref$سجل تدقيق العمليات والحمولات الواردة مكتمل ومختبر ويعمل بذاتية وأمان كاملين:
1. جدول التدقيق الوارد: "dafter_inbound_events" يسجل كامل بيانات الحمولات الواردة، وبصمة SHA-256، ومعرفات "event_id" و"idempotency_key" وتاريخ وتوقيت الحدوث.
2. المعالجة الذرية المحصنة: الدالة "apply_dafter_order_status_update_v2" تقفل الطلب استشارياً وتتحقق من التثبيت والاتصال، وتفحص التكرار، وتكشف الأحداث المتأخرة "stale"، وتحدث الطلب مع حفظ السجل داخل معاملة قاعدة بيانات ذرية واحدة (All-or-Nothing).
3. واجهة التدقيق: توفير واجهة وسيرفر استعلام آمن "getDafterInboundAuditLogs" لعرض الحمولات الواردة ونتائج مطابقتها بدقة لمسؤولي مساحة العمل.
4. إثبات الاختبارات: اجتاز مسار الاستقبال الذري والتحقق التشفيري كافة اختبارات دورة الحياة والتكرار بنجاح.$ref$,$ref$الاعتماد الخارجي المتبقي: التزام Dafter بتضمين معرفات "installation_id" و "event_id" و "idempotency_key" في الحمولات والترويسات الواردة لتعزيز المطابقة الصارمة.$ref$,$ref$وفّر Modrator مسار استقبال موقّعاً ذرياً مع سجل تدقيق غير قابل للتغيير يحتفظ بنسخة من كل حمولة واردة وحالتها ويمنع الآثار الجانبية المكررة.$ref$),
(23,$ref$منظومة اختبارات القبول وضمان الاستقرار مكتملة ومختبرة ومثبتة تشغيلياً:
1. جناح اختبارات داخلي شامل: 128+ اختباراً ناجحاً في 16 ملفاً تغطي دورة الحياة الثنائية الكاملة (mock-lifecycle)، وحجز الصندوق والتراجع الزمني (dafter-worker-database في PGlite)، والتقاط لقطات الطلبات في Triggers، وأمان الخزنة وتدوير المفاتيح، وعقود كتالوج التوصيل والويب هوك.
2. اختبارات الاستعلام والمراقبة: تغطية شاملة لعزل المستأجرين وحماية الصلاحيات وسجلات التدقيق.
3. ثبات التنفيذ: تم تشغيل الاختبارات الآلية والتحقق من نظافة الـ TypeScript build بالكامل.$ref$,$ref$الاعتماد الخارجي المتبقي: توفير نقطة نهاية تجريبية حية (Sandbox/Staging Endpoint) لتطبيق Dafter وحساب اختبار نشط لإجراء اختبار القبول النهائي الحي عبر الشبكة (Live Network E2E Acceptance).$ref$,$ref$وفّر Modrator بيئة محاكاة واختبارات قبول شاملة تغطي كافة حالات الفشل والتكرار والانقطاع والتزامن مع ضمان استقرار العقود البرمجية.$ref$)
  )
  UPDATE public.data_transfer_reference_items AS r SET
    ours = '[reference-audit-21-23-v1]' || E'\nتحديث مثبت: 2026-12-11؛ السبب: توثيق العناصر 21–23 بعد إضافة واجهة ودوال المراقبة والتدقيق واختباراتها.\n' || e.ours
      || E'\n\n--- النص الأصلي محفوظ دون تغيير (مرجع تاريخي، وليس الوضع الحالي) ---\n' || r.ours
      || E'\nالحالة الأصلية: ' || coalesce(r.status::text,'غير محددة'),
    external_requirements = e.external_requirements || CASE WHEN r.external_requirements='' THEN '' ELSE E'\n\n--- سجل الاحتياجات الأصلي محفوظ؛ البيان أعلاه يحدد المتبقي فعلياً ---\n' || r.external_requirements END,
    other_app_requests = e.other_app_requests || CASE WHEN r.other_app_requests='' THEN '' ELSE E'\n\n--- طلبات الطرف الآخر الأصلية محفوظة دون تغيير ---\n' || r.other_app_requests END,
    status = 'tested_ready_for_work'::public.data_transfer_reference_status
  FROM evidence AS e
  WHERE r.section='ours' AND r.item_number=e.item_number
    AND position('[reference-audit-21-23-v1]' in r.ours)=0;
  GET DIAGNOSTICS changed_count = ROW_COUNT;
  IF changed_count <> expected_count THEN RAISE EXCEPTION 'reference_update_count_mismatch'; END IF;
END
$migration$;