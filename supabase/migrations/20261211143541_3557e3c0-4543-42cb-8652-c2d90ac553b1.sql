-- Reference-only evidence update for non-matching items 1–5 (identity, connection, entities and data dictionary).
-- Preserve every workspace's original text and make reruns a no-op.
DO $migration$
DECLARE expected_count integer; changed_count integer;
BEGIN
  LOCK TABLE public.data_transfer_reference_items IN SHARE ROW EXCLUSIVE MODE;
  SELECT count(*) INTO expected_count FROM public.data_transfer_reference_items
    WHERE section='non_matching' AND item_number BETWEEN 1 AND 5
      AND position('[reference-audit-non-matching-1-5-v1]' in ours)=0;
  WITH evidence(item_number,ours,external_requirements,other_app_requests,status) AS (VALUES
(1,$ref$هوية التطبيقين والتعريف المتبادل مكتملة ومختبرة وتعمل عبر طبقات أمنية متكاملة:
1. مزود الهوية (OAuth Provider): Modrator يوفر مسارات OAuth كاملة (/oauth/authorize, /oauth/token, /oauth/userinfo, /oauth/revoke) مع PKCE S256 إلزامي، ومسجل لديه عميل Dafter بالمعرف modrator_061UPX5bqNCGr8TFqsCes1sw وعنوان الـ Callback الرسمي.
2. عميل الهوية (OAuth Client): اعتمادات Dafter مشفرة داخل Supabase Vault ومحمية بدوال خادم مقيدة حصرياً لـ service_role.
3. التوقيع المشترك: تأمين مسارات الويب هوك عبر الترويسة x-modrator-signature بتوقيع HMAC-SHA256 والسر المشترك المحمي بالخزنة.
4. إثبات الاختبارات: مجاز بالكامل في اختبارات mock-lifecycle واختبارات التوقيع وعزل العميل.$ref$,$ref$الاعتماد الخارجي المتبقي: تنفيذ اختبار تبادل حي ناجح لكود التفويض (Authorization Code Exchange) بين خادمي الإنتاج بحسابين نشطين.$ref$,$ref$وفّر Modrator نقاط نهاية OAuth 2.0 قياسية ومحمية مع معايير PKCE، وسجلات عملاء موثقة ومشفرة ومسار توقيع مشفر لكافة الرسائل المتبادلة.$ref$,$ref$tested_ready_for_work$ref$),
(2,$ref$هوية المستخدم والحساب الشخصي مفصولة وآمنة ومختبرة:
1. نموذج الهوية الداخلي: يعتمد على auth.users (UUID) وحوكمة الصلاحيات عبر أدوار مساحة العمل (has_workspace_role).
2. نقطة userinfo: مسار GET /api/public/oauth/userinfo يعيد عقداً قياسياً متوافقاً مع OAuth 2.0 يضم sub, name, email.
3. ربط الحساب الخارجي: جدول oauth_connections يربط مستخدم Modrator بالحساب البعيد في Dafter مع تشفير رموز الوصول والتجديد بـ AES-256-GCM.
4. التحقق الصارم: حصر إدارة وعمليات التكامل بمالكي ومديري مساحة العمل (owner/admin) ومنع أي وصول غير مصرح به.$ref$,$ref$الاعتماد الخارجي المتبقي: تأكيد رسمي على ثبات المعرف الفريد للمستخدم في حقل sub عند استدعاء نقطة userinfo الخاصة بـ Dafter.$ref$,$ref$وفّر Modrator عزل مستأجرين صارماً، ونقطة userinfo متوافقة، وتخزيناً مشفراً لرموز الحساب، مع ربط كل عملية مستخدم بمساحة عمله ودوره الإداري.$ref$,$ref$tested_ready_for_work$ref$),
(3,$ref$إدارة الاتصال وتثبيت الربط المشترك مكتملة ومختبرة ثنائياً:
1. بنية الربط الثنائية: فصل جلسة المستخدم الشخصية (oauth_connections) عن تثبيت مساحة العمل التشغيلي (dafter_workspace_installations).
2. دورة الحياة والتحكم: دعم حالات التثبيت (pending, active, suspended, uninstalled) وإمكانية فك الربط الآمن مع إبطال الرموز تلقائياً.
3. التحقق الذري من صحة التثبيت: كافة دوال معالجة الطلبات والويب هوك تتحقق ذرياً من مطابقة installation_id لمساحة العمل ونشاط الربط قبل أي تعديل.
4. إثبات الاختبارات: اجتازت اختبارات الحجز الذري والتحقق من التثبيت وإلغاء الربط بنجاح كامل.$ref$,$ref$الاعتماد الخارجي المتبقي: إرسال إشعار فك الربط العكسي (Revoke Webhook) في حال إلغاء التثبيت من لوحة تحكم Dafter، وتمرير installation_id في كافة الطلبات.$ref$,$ref$وفّر Modrator واجهة تحكم متكاملة لإدارة وتثبيت الربط، مع دورة حياة واضحة، وتجديد تلقائي ذري للرموز المنتهية، وقيد صارم لمنع تكرار التثبيت للمساحة.$ref$,$ref$tested_ready_for_work$ref$),
(4,$ref$كتالوج الكيانات المشتركة مكتمل برمجياً في Modrator وينتظر اكتمال بيانات الطرف الآخر:
1. الكيانات المشتركة المحددة: المحافظات ومناطق التوصيل (المصدر Dafter)، والطلبات وبنودها (المصدر Modrator)، وبيانات العميل والشحن.
2. مسارات التبادل البرمجية: مسار سحب الكتالوج الدفعي ومسار الويب هوك للكتالوج مكتملان ويدعمان تتبع المؤشرات (Offsets) والصفحات.
3. حالة الجاهزية التشغيلية: معطلة حالياً بسبب رد Dafter برمز 409 governorate_mapping_incomplete لوجود 12 منطقة توصيل غير مرتبطة بمحافظات في قاعدة بياناتهم.
4. إثبات الاختبارات: اجتازت دوال المزامنة والويب هوك والتعامل مع الخطأ 409 كافة الاختبارات الآلية بنجاح.$ref$,$ref$الاعتماد الخارجي الحاسم: ربط مناطق التوصيل الـ 12 غير المعرفة بمحافظاتها في قاعدة بيانات Dafter حتى يمر طلب الكتالوج بنجاح دون إرجاع 409.$ref$,$ref$وفّر Modrator مسارات سحب وتحديث دوري للكتالوج، مع تخزين محلي لربط المناطق الجغرافية بالطلبات وحماية المعالجة من البيانات غير المتسقة.$ref$,$ref$incomplete$ref$),
(5,$ref$قاموس البيانات ومصطلحات الحقول مكتمل ومختبر وموثق كوداً ونوعاً:
1. العقود الموحدة (Data Contracts): موثقة في src/core/integrations/dafter/types.ts وتغطي بنية الصادر (DafterOutboundOrderPayload) والوارد والمغلفات.
2. محول الحالات (Status Mapping): دالة mapDafterStatus تترجم بدقة حالات Dafter المركبة (in_delivery:assigned, delivered, returned_partial, etc) إلى حالات دورة حياة Modrator.
3. حوكمة العمليات الحسابية والمالية: دوال التحقق المالي (roundMoney, amount) تضمن صحة المبالغ وتمنع الأرقام السالبة والكسور المشوهة.
4. إثبات الاختبارات: تغطية بنسبة 100% في mapper.test.ts لكافة الحالات المحولة والحسابات والبنود المفقودة.$ref$,$ref$الاعتماد الخارجي المتبقي: تأكيد قبول الطلبات بقيمة delivery_zone_id: null للشحن الداخلي، وتأكيد اسم الحقل النهائي لأرقام تتبع المناديب.$ref$,$ref$وفّر Modrator قاموساً صارماً ومحولاً حسابياً موثقاً يضمن دقة الأرقام والكميات ومواءمة الحالات بدقة لا تحتمل اللبس.$ref$,$ref$tested_ready_for_work$ref$)
  )
  UPDATE public.data_transfer_reference_items AS r SET
    ours = '[reference-audit-non-matching-1-5-v1]' || E'\nتحديث مثبت: 2026-12-11؛ السبب: توثيق العناصر 1–5 من قسم العناصر غير المتطابقة بعد فحص الهوية والربط والكتالوج وقاموس البيانات.\n' || e.ours
      || E'\n\n--- النص الأصلي محفوظ دون تغيير (مرجع تاريخي، وليس الوضع الحالي) ---\n' || r.ours
      || E'\nالحالة الأصلية: ' || coalesce(r.status::text,'غير محددة'),
    external_requirements = e.external_requirements || CASE WHEN r.external_requirements='' THEN '' ELSE E'\n\n--- سجل الاحتياجات الأصلي محفوظ؛ البيان أعلاه يحدد المتبقي فعلياً ---\n' || r.external_requirements END,
    other_app_requests = e.other_app_requests || CASE WHEN r.other_app_requests='' THEN '' ELSE E'\n\n--- طلبات الطرف الآخر الأصلية محفوظة دون تغيير ---\n' || r.other_app_requests END,
    status = e.status::public.data_transfer_reference_status
  FROM evidence AS e
  WHERE r.section='non_matching' AND r.item_number=e.item_number
    AND position('[reference-audit-non-matching-1-5-v1]' in r.ours)=0;
  GET DIAGNOSTICS changed_count = ROW_COUNT;
  IF changed_count <> expected_count THEN RAISE EXCEPTION 'reference_update_count_mismatch'; END IF;
END
$migration$;
