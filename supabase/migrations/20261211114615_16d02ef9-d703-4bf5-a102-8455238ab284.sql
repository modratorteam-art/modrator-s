-- Reference-only evidence update after 113 passing Dafter integration tests.
-- Preserve every workspace's original text and make reruns a no-op.
DO $migration$
DECLARE expected_count integer; changed_count integer;
BEGIN
  LOCK TABLE public.data_transfer_reference_items IN SHARE ROW EXCLUSIVE MODE;
  SELECT count(*) INTO expected_count FROM public.data_transfer_reference_items
    WHERE section='ours' AND item_number BETWEEN 16 AND 20
      AND position('[reference-audit-16-20-v1]' in ours)=0;
  WITH evidence(item_number,status,ours,external_requirements,other_app_requests) AS (VALUES
(16,$ref$tested_ready_for_work$ref$,$ref$منظومة الإرسال التلقائي ومجدول الخلفية مكتملة ومختبرة وتعمل عبر مسارين متكاملين:
1. المعالج الذري: الدالة "processDafterOutboxBatch" في "src/lib/dafter-sync.server.ts" تسحب دفعات الأحداث دورياً بواسطة "claim_dafter_outbox_batch_v2" مع قفل متزامن آمن "FOR UPDATE SKIP LOCKED" بحد أقصى 100 حدث في الدفعة.
2. الاستنزاف الحدثي: الدالة "runEventMaintenance" في "src/lib/maintenance.server.ts" تستدعي معالج الصندوق تلقائياً بعد كل عملية Webhook (واتساب، ماسنجر، وتحديثات Dafter) عبر "afterResponse" مع كبح التكرار الزمني (15 ثانية).
3. المجدول الخارجي: مهيأ في "vercel.json" بجدولة كل 10 دقائق نحو النقطة "POST /api/public/cron/workflow-timeouts" المحمية بالتحقق التشفيري الثابت من "CRON_SECRET".
4. إثبات الاختبارات: اجتازت اختبارات المعالج والحجز والجدولة بنجاح كامل في بيئة الاختبارات المدمجة.

توضيح الفحص المثبت — 2026-12-11:
تصحيح التشغيل: الجدولة المعتمدة في vercel.json تتطلب نشراً حياً على منصة Vercel وخطة تدعم المهام المجدولة مع ضبط متغير "CRON_SECRET". في بيئة التطوير والتشغيل المحلي يعتمد النظام على الاستنزاف الحدثي أو الاستدعاء البرمجي للنقطة. الحالة تعني الجاهزية الداخلية فقط.$ref$,$ref$الاعتماد الخارجي المتبقي: جاهزية نقطة استقبال Dafter لاستقبال الطلبات وتوافر اتصال OAuth صالح لصاحب التثبيت. تشغيل Vercel Cron وCRON_SECRET مسؤولية استضافة داخلية ولا يتوقف على Dafter.$ref$,$ref$وفّر Modrator معالج إرسال آلياً يعمل بشكل دوري وحدثي لسحب أحداث صندوق الصادر وتوجيهها للمستقبل مع حماية القفل المتزامن.$ref$),
(17,$ref$tested_ready_for_work$ref$,$ref$الذرية التامة والعمليات المتزامنة منفذة ومحمية على مستوى قاعدة البيانات:
1. الاستقبال الذري: RPC "apply_dafter_order_status_update_v2" ينفذ قفلاً استشارياً "pg_advisory_xact_lock" على الطلب، ويتحقق من صلاحية التثبيت، ويفحص التكرار، ويحدث الطلب ويسجل الحدث في جدول "dafter_inbound_events" داخل نفس المعاملة (All-or-Nothing).
2. التقاط الصادر الذري: مشغلات الطلبات وبنودها ("dafter_capture_order_event" و "dafter_capture_order_item_event") مؤجلة التنفيذ لنهاية المعاملة ("DEFERRABLE INITIALLY DEFERRED")، وتحفظ لقطة الحدث مع ربطها بمعرف معاملة PostgreSQL "capture_transaction = txid_current()" وتمنع التكرار بالفهرس الفريد الجزئي.
3. معالجة الصندوق المتزامنة: دالة "claim_dafter_outbox_batch_v2" تعتمد "FOR UPDATE SKIP LOCKED"، ودالة "settle_dafter_outbox_event_v2" تتحقق من سريان القفل قبل التسوية لمنع تعارض المعالجات المتوازية.
4. الذرية الإدارية: دوال "apply_dafter_delivery_catalog_event" و "save_dafter_item_mapping" و "backfill_dafter_order_events" تعمل جميعها داخل معاملات ذرية محصنة.

توضيح الفحص المثبت — 2026-12-11:
الحدود الهندسية: الاتصال الشبكي الخارجي عبر HTTP لا يمكن ضمه لمعاملة قاعدة البيانات وفق قواعد النظم الموزعة، لكن يتم حماية الاتساق عبر صندوق الصادر المضمون (Transactional Outbox) وإعادة المحاولة الإيدمبوتنت.$ref$,$ref$الاعتماد الخارجي المتبقي: تأكيد أن Dafter يعالج الحمولات الصادرة بإيدمبوتنت مماثل لمنع الآثار الجانبية المزدوجة عند إعادة الإرسال الشبكي.$ref$,$ref$وفّر Modrator عمليات RPC ذرية لكافة مسارات التحديث والالتقاط تضمن عدم حدوث تجزئة أو فقدان للاتساق بين حالة الطلبات وسجلات الأحداث.$ref$),
(18,$ref$tested_ready_for_work$ref$,$ref$آلية كبح الصدى الداخلي وتفادي حلقات التزامن المفرغة منفذة بـ 3 طبقات وقائية:
1. طبقة مشغل قاعدة البيانات: المشغل "capture_dafter_order_event" يفحص "NEW.status_source = 'dafter'" ويقارن البيانات التجارية للأصناف والأسعار قبل إنشاء الحدث الصادر؛ فإذا كان التحديث تحديث حالة قادماً من Dafter دون تغيير تجاري محلي، يتم التجاوز فوراً وإيقاف إصدار أي حدث صادر جديد.
2. طبقة حارس الإرسال بالخادم: دالة "sendEvent" في "src/lib/dafter-sync.server.ts" تفحص "snapshot.order.status_source === 'dafter'"؛ فإذا وُجد الحدث في الصندوق، تسويه فوراً كـ "sent" عبر "settle_dafter_outbox_event_v2" وتعيد "{ skipped: true, reason: 'loop_prevention' }" دون إجراء اتصال خارجي.
3. طبقة الإرسال المباشر والمزامنة التاريخية: دوال "dispatchOrderToDafter" و "backfill_dafter_order_events" تستثني صراحة الطلبات التي مصدر حالتها "dafter".

توضيح الفحص المثبت — 2026-12-11:
كبح الصدى يغطي الطلبات ثنائية الاتجاه، أما كتالوج التوصيل فهو مسار أحادي الاتجاه (وارد فقط) ولا يُنشئ أحداثاً صالحة للإرجاع نحو Dafter.$ref$,$ref$الاعتماد الخارجي المتبقي: التزام Dafter بوضع علامة المصدر (metadata.source = 'modrator') عند استقبال تحديثات من طرفنا لمنع توليد حلقات صدى معاكسة من جهته.$ref$,$ref$وفّر Modrator نظام كبح متعدد الطبقات يمنع إعادة إرسال تحديثات الحالات التي نشأت في الأصل لدى Dafter.$ref$),
(19,$ref$tested_ready_for_work$ref$,$ref$طابور المعالجة وسياسة إعادة المحاولة بالتراجع الزمني منفذة بدقة ومحمية بالاختبارات:
1. بنية الطابور: جدول "public.dafter_outbox_events" يدعم الحالات ('pending', 'processing', 'sent', 'failed') بقيد فحص مفعل وفهرس جزئي "dafter_outbox_ready_idx" على (next_attempt_at, created_at) للأحداث المستحقة فقط.
2. الحجز الآمن: دالة "claim_dafter_outbox_batch_v2" تحجز الأحداث مع قفل مدته ساعة وتزيد عداد المحاولات "attempts" ذرياً.
3. التراجع الزمني الأسي: الدالة "retryDelaySeconds" تطبق تراجعاً يبدأ من 30 ثانية ويتضاعف مع كل محاولة (30s, 60s, 120s, 240s, 480s, 960s, 1920s, 3600s) ويُسجل موعد الاستحقاق القادم في "next_attempt_at".
4. ثبات الغلاف: يحتفظ الحدث بالحجم الدقيق للغلاف الموقّع ومفتاح "idempotency_key" ذاته دون إعادة بناء لضمان تطابق البيانات عند إعادة المحاولة.$ref$,$ref$الاعتماد الخارجي المتبقي: تجاوب نقطة Dafter برموز HTTP المعيارية (مثل 503 للأخطاء العابرة، أو 200/202 للقبول) لتمكين خوارزمية التراجع من التمييز الدقيق.$ref$,$ref$وفّر Modrator طابور إعادة محاولة مدعوماً بتراجع زمني أسي يحمي خوادم الطرفين من الإغراق عند تعثر الاتصال المؤقت.$ref$),
(20,$ref$tested_ready_for_work$ref$,$ref$منظومة عزل الإخفاق النهائي وصندوق الرسائل الميتة (DLQ) منفذة ومحمية:
1. آلية العزل التلقائي (Automated Quarantine): تم ضبط سقف أقصى للمحاولات (DAFTER_OUTBOX_MAX_ATTEMPTS = 8) بالإضافة إلى استبعاد أخطاء العميل غير القابلة للمعالجة (Fatal Client Errors: 400, 401, 403, 404, 422).
2. استبعاد الحدث من دورة التشغيل: عند استنفاد المحاولات أو مواجهة خطأ دائم، تُثبت حالة الحدث كـ "failed" مع توثيق سبب العزل في "last_error" مسبوقاً بـ "Quarantined (DLQ)"، ويُضبط "next_attempt_at = 'infinity'::timestamptz"، مما يمنع استدعاءه مجدداً في استعلامات المعالجة التلقائية.
3. الاحتفاظ بالأدلة: لا تُحذف الرسائل الميتة بل تظل محفوظة في "dafter_outbox_events" متضمنة اللقطة الكاملة ورمز الاستجابة ورسالة الخطأ للمراجعة والتدقيق والتدخل الإداري اليدوي.
4. إثبات الاختبارات: نجح 113 اختباراً في 11 ملفاً لتكامل Dafter، بما فيها اختبارات الوحدة وقاعدة البيانات التي تؤكد انتقال الأحداث المستنفدة والأخطاء الحاسمة إلى العزل التام وتوقف إعادة محاولتها.$ref$,$ref$الاعتماد الخارجي المتبقي: توفير Dafter لرسائل خطأ واضحة ومفصلة في جسم الاستجابة عند رفض الحمولات لتسهيل تشخيص الرسائل المعزولة.$ref$,$ref$وفّر Modrator آلية عزل نهائي للأحداث المستنفدة تمنع تراكم المحاولات اللانهائية وتحتفظ بكامل سجلات الفشل للتدقيق.$ref$)
  )
  UPDATE public.data_transfer_reference_items AS r SET
    ours = '[reference-audit-16-20-v1]' || E'\nتحديث مثبت: 2026-12-11؛ السبب: توثيق العناصر 16–20 بعد إضافة عزل الرسائل الميتة ونجح 113 اختباراً في 11 ملفاً لتكامل Dafter.\n' || e.ours
      || E'\n\n--- النص الأصلي محفوظ دون تغيير (مرجع تاريخي، وليس الوضع الحالي) ---\n' || r.ours
      || E'\nالحالة الأصلية: ' || coalesce(r.status::text,'غير محددة'),
    external_requirements = e.external_requirements || CASE WHEN r.external_requirements='' THEN '' ELSE E'\n\n--- سجل الاحتياجات الأصلي محفوظ؛ البيان أعلاه يحدد المتبقي فعلياً ---\n' || r.external_requirements END,
    other_app_requests = e.other_app_requests || CASE WHEN r.other_app_requests='' THEN '' ELSE E'\n\n--- طلبات الطرف الآخر الأصلية محفوظة دون تغيير ---\n' || r.other_app_requests END,
    status = e.status::public.data_transfer_reference_status
  FROM evidence AS e
  WHERE r.section='ours' AND r.item_number=e.item_number
    AND position('[reference-audit-16-20-v1]' in r.ours)=0;
  GET DIAGNOSTICS changed_count = ROW_COUNT;
  IF changed_count <> expected_count THEN RAISE EXCEPTION 'reference_update_count_mismatch'; END IF;
END
$migration$;