-- Reference-only update; no transport, auth, runtime or event changes.
-- Preserve each workspace's original fields verbatim and make reruns a no-op.
DO $migration$
DECLARE expected_count integer; changed_count integer;
BEGIN
  LOCK TABLE public.data_transfer_reference_items IN SHARE ROW EXCLUSIVE MODE;
  SELECT count(*) INTO expected_count FROM public.data_transfer_reference_items
    WHERE section='ours' AND item_number BETWEEN 11 AND 15
      AND position('[reference-audit-11-15-v1]' in ours)=0;
  WITH evidence(item_number,status,ours,other,external_requirements,other_app_requests) AS (VALUES
(11,$ref$complete_ready_for_testing$ref$,$ref$البنية المعمارية لتكامل Modrator مع Dafter مفصولة ومطورة وفق طبقات واضحة:
1. طبقة العقود والأنواع: "src/core/integrations/dafter/types.ts" و"mapper.ts" تضبط تحويل الحالات والبيانات والأغلفة بنسخ إصدارات واضحة ("snapshot_version: 1", "schema_version: 1").
2. طبقة الأمن والتوقيع: "src/core/integrations/dafter/signature.ts" تعتمد خوارزمية HMAC-SHA256 مع مقارنة ثابتة الزمن.
3. طبقة الخدمات والاتصال: "src/lib/dafter-sync.server.ts" و"src/lib/dafter-client.server.ts" تدير الاتصال، واستخراج رموز OAuth، وتنفيذ الإرسال.
4. طبقة قاعدة البيانات: عزل كامل لبيانات مساحات العمل والتثبيتات النشطة ("dafter_workspace_installations") ومطابقة المنتجات ("dafter_item_mappings").
5. الاستقلالية: النظام مهيأ لإضافة محولات تكامل جديدة دون المساس بالمنطق الأساسي، مع وجود عزل RLS كامل.

توضيح الفحص المثبت — 2026-12-11:
تصحيح حدود الجاهزية: الطبقات الحالية خاصة بتكامل Dafter؛ لا يوجد سجل موصلات عام متعدد التطبيقات ولا اكتشاف تلقائي لقدرات تطبيق جديد. هذه جاهزية داخلية وليست إثبات توافق حي أو وجود إطار إضافات عام.
الحالة تعني الجاهزية الداخلية فقط؛ لم نثبت Production Live.$ref$,$ref$معلومات الطرف الآخر محفوظة من المرجعية السابقة أدناه؛ لم يُفحص كود Dafter أو تشغيله الحي في هذا التحديث، فلا تُعد شهادة تشغيل جديدة. إذا كانت الخانة الأصلية فارغة فلا توجد معلومات متحققة لإضافتها.$ref$,$ref$الاعتماد الخارجي المتبقي: تأكيد التوافق الحي لعقود الطلبات والكتالوج في بيئة Dafter. يمكن اختبار الطبقات وعزل البيانات محلياً دون انتظاره؛ لا نطلب إنشاء موصلات عامة من الطرف الآخر.$ref$,$ref$وفّر Modrator عقود طلبات معيارية موحدة وموثقة تتضمن تفاصيل العميل، والشحن، والمناطق، ومطابقات بنود المنتجات.

هذه إفادة بما يوفره Modrator داخلياً وفق الاختبارات، وليست إثبات قبول Dafter الحي. الطلبات الأصلية محفوظة أدناه دون حذف أو تغيير معناها.$ref$),
(12,$ref$tested_ready_for_work$ref$,$ref$مسار الإرسال الخارجي الموقّع مكتمل ومختبر ويعمل بكفاءة:
1. قناة الإرسال: الدالة "postSignedDafterOrder" في "src/lib/dafter-sync.server.ts" ترسل الطلبات عبر HTTP POST مشفر بـ HTTPS وتضيف توقيع "x-modrator-signature" ورمز Bearer OAuth وترويسات "Idempotency-Key" و"x-dafter-installation-id".
2. المعالج الذري: الدالة "processDafterOutboxBatch" تسحب دفعات الأحداث دورياً بواسطة "claim_dafter_outbox_batch_v2" مع قفل متزامن آمن "FOR UPDATE SKIP LOCKED".
3. سياسة إعادة المحاولة: تسوية النتائج تتم عبر "settle_dafter_outbox_event_v2" مع تراجع زمني أسي ("retryDelaySeconds" يبدأ من 30 ثانية ويتضاعف حتى 3600 ثانية).
4. كبح الصدى: يتم التحقق من "order.status_source === 'dafter'" وإلغاء إعادة الإرسال ذاتياً عبر "loop_prevention".
5. مشغلات العمل: جدولة مهيأة في vercel.json عبر Vercel Cron من خلال "src/routes/api/public/cron/workflow-timeouts.ts" واستنزاف فوري للأحداث المستحقة عبر "afterResponse" في مسارات الويب هوك.

توضيح الفحص المثبت — 2026-12-11:
تصحيح التشغيل: vercel.json يطلب التشغيل كل عشر دقائق (144 مرة يومياً)، لكن تشغيله الحي يتطلب نشر Vercel وخطة تدعم التوقيت وCRON_SECRET؛ لم يثبت تفعيل الجدولة بالإنتاج. الصيانة بعد الأحداث تعمل عبر afterResponse. يتم توليد غلاف ثابت من اللقطة المحفوظة، ولا يعاد بناء حدث تاريخي من الطلب الحالي. عنوان الاستقبال الافتراضي موجود بالفعل في getDafterOutboundUrl؛ لا يلزم طلب عنوان جديد إلا إذا غيّره الطرف الآخر. نجاح HTTP في الاختبار لا يثبت التسليم الحي.
الحالة تعني الجاهزية الداخلية فقط؛ لم نثبت Production Live.$ref$,$ref$معلومات الطرف الآخر محفوظة من المرجعية السابقة أدناه؛ لم يُفحص كود Dafter أو تشغيله الحي في هذا التحديث، فلا تُعد شهادة تشغيل جديدة. إذا كانت الخانة الأصلية فارغة فلا توجد معلومات متحققة لإضافتها.$ref$,$ref$الاعتماد الخارجي المتبقي: تأكيد أن نقطة استقبال Dafter المعروفة متاحة وتقبل الغلاف الموقّع، وتطابق سر التوقيع، واتصال OAuth مخوّل. عنوان استقبال افتراضي موجود في الكود؛ لا يُطلب عنوان بديل إلا عند تغيير الخدمة. إعداد نشر Vercel وCRON_SECRET مسؤولية نشر داخلية وليست طلباً من Dafter.$ref$,$ref$وفّر Modrator مسار إرسال خارجي مضموناً يرسل الأحداث بهيكل مغلف وموقع ويدعم التراجع الزمني ومنع التكرار وكبح الصدى.

هذه إفادة بما يوفره Modrator داخلياً وفق الاختبارات، وليست إثبات قبول Dafter الحي. الطلبات الأصلية محفوظة أدناه دون حذف أو تغيير معناها.$ref$),
(13,$ref$tested_ready_for_work$ref$,$ref$مسار الاستقبال مكتمل ومحصن أمنياً وذرياً:
1. نقاط النهاية: مساران مستقلان "POST /api/public/integrations/dafter/webhook" لتحديثات الطلبات و"POST /api/public/integrations/dafter/delivery-catalog-webhook" لكتالوج الشحن.
2. التحقق الأمني: رفض تحديثات الطلبات التي يتجاوز طول نصها 1_000_000، والكتالوج الذي يتجاوز 256_000، والتحقق التشفيري الإلزامي من ترويسة "x-modrator-signature" باستخدام سر الويب هوك المعتمد.
3. الذرية التامة: استدعاء الدالة المدمجة "apply_dafter_order_status_update_v2" في قاعدة البيانات مع قفل استشاري "pg_advisory_xact_lock".
4. منع التكرار: فحص وتخزين بصمة "payload_hash" ومعرف الحدث "event_id" ومفتاح "idempotency_key"، وإرجاع رد نجاح مباشر عند التكرار دون تكرار التعديل.
5. حماية الترتيب الزمني: إذا كان التحديث أقدم من الحالة المسجلة في الطلب ("status_updated_at >= occurred_at")، يتم تسجيل الحدث وتجاوز تعديل الطلب مع تسجيل السبب "stale_event".
6. ربط التثبيت ومساحة العمل: اشتراط وجود تثبيت نشط ("dafter_workspace_installations") مرتبط بمساحة عمل الطلب وبحساب مالك/مدير متصل بـ OAuth.

توضيح الفحص المثبت — 2026-12-11:
تصحيح حدود الاستقبال: حد تحديثات الطلبات هو rawBody.length > 1_000_000، وحد كتالوج التوصيل rawBody.length > 256_000؛ القياس طول النص وليس عدد بايتات الحمولة. مسار الكتالوج مغلق ما لم يكن DAFTER_DELIVERY_CATALOG_WEBHOOK_ENABLED=true، ويتحقق من delivery_catalog:read ومن مفتاح منع التكرار، ويرجع 409 مع accepted=true عند stale_version. هوية التثبيت في تحديثات الطلبات اختيارية للتوافق؛ عند توفيرها يجب أن تطابق تثبيتاً نشطاً لمساحة الطلب، والإجراء الذري يراجع صلاحية المالك/المدير واتصال OAuth. توقيع HMAC يستخدم crypto.subtle.verify. لا يوجد محرك استقبال عام لكل أنواع الكيانات.
الحالة تعني الجاهزية الداخلية فقط؛ لم نثبت Production Live.$ref$,$ref$معلومات الطرف الآخر محفوظة من المرجعية السابقة أدناه؛ لم يُفحص كود Dafter أو تشغيله الحي في هذا التحديث، فلا تُعد شهادة تشغيل جديدة. إذا كانت الخانة الأصلية فارغة فلا توجد معلومات متحققة لإضافتها.$ref$,$ref$الاعتماد الخارجي المتبقي: إرسال Dafter حمولات صحيحة موقّعة بسر مشترك متطابق، مع event_id/idempotency_key وoccurred_at؛ وللكتالوج installation_id وإصدار صحيح مع تفويض delivery_catalog:read. هوية التثبيت في تحديثات الطلبات اختيارية حالياً وليست شرطاً إلزامياً لكل الرسائل. تفعيل مسار الكتالوج إعداد داخلي بعد تأكيد العقد المشترك.$ref$,$ref$وفّر Modrator مسار استقبال يستجيب بأكواد HTTP القياسية (200 للنجاح والتكرار، 400 للحمولات الخاطئة، 401 للتوقيع غير الصالح، 403 لمخالفة التثبيت، 404 لعدم وجود الطلب).

هذه إفادة بما يوفره Modrator داخلياً وفق الاختبارات، وليست إثبات قبول Dafter الحي. الطلبات الأصلية محفوظة أدناه دون حذف أو تغيير معناها.$ref$),
(14,$ref$tested_ready_for_work$ref$,$ref$صندوق الصادر منفذ ومحصن تحت اسم "public.dafter_outbox_events":
1. بنية الجدول: يحتوي على "id", "workspace_id", "order_id", "event_type", "status", "attempts", "next_attempt_at", "locked_until", "payload", "last_error", "response_status", "sent_at", "event_payload_version", "idempotency_key", "installation_id", "capture_transaction".
2. منع التكرار المتزامن: فهرس فريد جزئي "dafter_outbox_transaction_idx" على مستوى "(order_id, capture_transaction)" يمنع تكرار إنشاء أكثر من حدث لنفس الطلب في ذات معاملة قاعدة البيانات.
3. إدارة الحجز والعمال: إجراء "claim_dafter_outbox_batch_v2" لحجز الأحداث المستحقة فقط باستخدام "FOR UPDATE SKIP LOCKED" لمنع التنافس بين المعالجات المتوازية.
4. سلامة البيانات: الجدول محمي بسياسات RLS، ولا يمكن الوصول إليه أو تعديله إلا عبر "service_role" والإجراءات المعتمدة.

توضيح الفحص المثبت — 2026-12-11:
تصحيح ضمانات الصندوق: عدم التكرار على (order_id,capture_transaction) يعني معاملة قاعدة البيانات، وليس معاملة مالية. الصندوق معزول عن المتصفح ويتاح للخدمة والإجراءات المعتمدة فقط. يحتفظ باللقطات والأغلفة ومعرف الحدث الثابت، لكن لا يضمن وصولاً حياً ما دام المستقبل أو الاتصال غير متاح. يوجد استرجاع للحجز المنتهي وتراجع زمني للمحاولات؛ الأحداث القديمة بلا لقطة لا يعاد اختلاقها.
الحالة تعني الجاهزية الداخلية فقط؛ لم نثبت Production Live.$ref$,$ref$معلومات الطرف الآخر محفوظة من المرجعية السابقة أدناه؛ لم يُفحص كود Dafter أو تشغيله الحي في هذا التحديث، فلا تُعد شهادة تشغيل جديدة. إذا كانت الخانة الأصلية فارغة فلا توجد معلومات متحققة لإضافتها.$ref$,$ref$لا يحتاج إنشاء الصندوق أو حجز أحداثه أو اختبار منع التكرار إلى معلومة من Dafter. التسليم الحي فقط يتوقف على توافر المستقبل وتفويض الحساب وتطابق سر التوقيع؛ تبقى الأحداث الفاشلة محفوظة للمحاولة اللاحقة.$ref$,$ref$وفّر Modrator آلية لحفظ أحداث تغييرات الطلبات التي تلتقطها المشغلات في المعاملة نفسها، مع حفظ لقطة متكاملة للبيانات لحظة وقوع الحدث.

هذه إفادة بما يوفره Modrator داخلياً وفق الاختبارات، وليست إثبات قبول Dafter الحي. الطلبات الأصلية محفوظة أدناه دون حذف أو تغيير معناها.$ref$),
(15,$ref$tested_ready_for_work$ref$,$ref$منظومة التقاط التغييرات الآلية منفذة بقوة داخل قاعدة البيانات:
1. مشغلات الطلبات: مشغل "dafter_capture_order_event" على جدول "orders" مؤجل التنفيذ لنهاية المعاملة ("DEFERRABLE INITIALLY DEFERRED") لالتقاط الحالة بعد استقرار كافة التعديلات.
2. مشغلات البنود: مشغل "dafter_capture_order_item_event" على جدول "order_items" مؤجل التنفيذ يلتقط عمليات الإضافة والتعديل والحذف لبنود الطلب ويرسل حدث "order.updated".
3. بناء اللقطة الذرية: الدالة "enqueue_dafter_order_event" تجمع بيانات المتجر، والطلب، والعميل، ومنطقة التوصيل، وبنود المنتجات مع مطابقة معرّفات Dafter من جدول "dafter_item_mappings" داخل كائن JSON موحد بنسخة "snapshot_version: 1".
4. تتبع الإصدارات: تتبع تاريخ التحديث وحماية الترتيب عبر "status_updated_at" و"dafter_occurred_at" على مستوى الطلبات، ومقارنة إصدارات الكتالوج في "dafter_governorates" و"dafter_delivery_zones".

توضيح الفحص المثبت — 2026-12-11:
تصحيح نطاق المشغلات: ثبت في pg_trigger أن مشغلي orders وorder_items مؤجلان إلى نهاية المعاملة، واختبارات SQL تغطي اكتمال البنود وتعديلها وحذفها وثبات اللقطات وكبح الصدى. هذا ليس التقاطاً عاماً لكل جداول التطبيق ولا نظام زيادة إصدارات عام؛ version خاص بالكتالوج الوارد وoccurred_at/status_updated_at لحماية ترتيب تحديثات الطلبات.
الحالة تعني الجاهزية الداخلية فقط؛ لم نثبت Production Live.$ref$,$ref$معلومات الطرف الآخر محفوظة من المرجعية السابقة أدناه؛ لم يُفحص كود Dafter أو تشغيله الحي في هذا التحديث، فلا تُعد شهادة تشغيل جديدة. إذا كانت الخانة الأصلية فارغة فلا توجد معلومات متحققة لإضافتها.$ref$,$ref$الاعتماد الخارجي المتبقي: إرسال Dafter occurred_at لتحديثات الطلبات وversion لأحداث الكتالوج بالقيم الصحيحة لاختبار الترتيب الحي. التقاط لقطات طلبات Modrator وبنودها لا يتوقف على الطرف الآخر؛ لا نطلب نظام إصدار عام غير موجود في العقد.$ref$,$ref$وفّر Modrator مشغلات تلتقط تلقائياً أي تغيير في الطلب أو بنوده دون الحاجة لاستدعاء يدوي من واجهة التطبيق، مع تزويد الحدث ببيانات الربط الكتالوجي المحدثة.

هذه إفادة بما يوفره Modrator داخلياً وفق الاختبارات، وليست إثبات قبول Dafter الحي. الطلبات الأصلية محفوظة أدناه دون حذف أو تغيير معناها.$ref$)
  )
  UPDATE public.data_transfer_reference_items AS r SET
    ours = '[reference-audit-11-15-v1]' || E'\nتحديث مثبت: 2026-12-11؛ السبب: مطابقة المرجعية مع العامل الذري واللقطات والمشغلات الحالية، مع تصحيح حدود التشغيل. نجح 102 اختبار في 12 ملفاً للتكامل والخادم.\n' || e.ours
      || E'\n\n--- النص الأصلي محفوظ دون تغيير (مرجع تاريخي، وليس الوضع الحالي) ---\n' || r.ours
      || E'\nالحالة الأصلية: ' || coalesce(r.status::text,'غير محددة'),
    other = e.other || CASE WHEN r.other='' THEN '' ELSE E'\n\n--- النص الأصلي للطرف الآخر محفوظ ---\n' || r.other END,
    external_requirements = e.external_requirements || CASE WHEN r.external_requirements='' THEN '' ELSE E'\n\n--- سجل الاحتياجات الأصلي محفوظ؛ البيان أعلاه يحدد المتبقي فعلياً ---\n' || r.external_requirements END,
    other_app_requests = e.other_app_requests || CASE WHEN r.other_app_requests='' THEN '' ELSE E'\n\n--- طلبات الطرف الآخر الأصلية محفوظة دون تغيير ---\n' || r.other_app_requests END,
    status = e.status::public.data_transfer_reference_status
  FROM evidence AS e
  WHERE r.section='ours' AND r.item_number=e.item_number
    AND position('[reference-audit-11-15-v1]' in r.ours)=0;
  GET DIAGNOSTICS changed_count = ROW_COUNT;
  IF changed_count <> expected_count THEN RAISE EXCEPTION 'reference_update_count_mismatch'; END IF;
END
$migration$;