# تقرير مراجعة وإصلاح OAuth في Modrator

التاريخ: 2026-12-03

## نطاق الفحص

تمت مراجعة دورة OAuth كاملة في Modrator: تسجيل العميل، authorization request، PKCE S256، إصدار authorization code، token exchange، Access Token وRefresh Token، التدوير ومنع replay، revoke، introspection، outbound OAuth، تحليل Basic Auth و`client_secret_post`، صفحات OAuth، وظائف الإدارة، migration والجداول وسياسات RLS. كما تم التحقق من عدم وجود `supabase/functions` أو Edge Functions خاصة بـ OAuth في المستودع.

## الأخطاء المؤكدة التي عولجت

1. **تخزين سر العميل بصيغة قابلة للفك.** كان `oauth_server_clients` يخزن `secret_hash` و`secret_ciphertext` معًا، وكانت وظيفة إدارية تفك السر وتعيده. تم إيقاف الاسترجاع، وتعديل الإنشاء والتدوير والاستيراد ليحفظ hash فقط ويعيد السر مرة واحدة من نتيجة الإنشاء/التدوير. تم تطبيق migration على Supabase لترحيل العميلين الحاليين: بقي العميلان و`secret_hash`، وأصبح عدد الأسرار القابلة للفك صفرًا.

2. **استهلاك authorization code قبل التحقق من الارتباط وPKCE.** كان redirect أو client أو verifier الخاطئ يستهلك الكود. أصبح الكود يُقرأ ويُتحقق من client binding وredirect ووقت الانتهاء وPKCE أولًا، ثم يُستهلك بتحديث ذري مشروط بـ`consumed_at IS NULL`.

3. **إخفاء فشل كتابة سجل التدقيق.** كانت أخطاء إدخال `oauth_audit_events` تُبتلع. أصبحت الكتابة ترجع خطأً واضحًا (`oauth_audit_write_failed`) بدل الاستمرار بصمت.

4. **السماح بخلط Basic Auth مع بيانات client في body.** أصبح محلل الطلب يرفض Authorization Basic غير الصالح، ويرفض وجود Basic مع `client_id` أو `client_secret` في body، مع إبقاء دعم `application/x-www-form-urlencoded` ودعم JSON الخلفي الموجود حاليًا.

5. **غياب واجهة إدارة OAuth المستهلكة لوظائف الإدارة.** أُضيفت صفحة `/admin/oauth` داخل layout الإدارة المحمي، وتعرض issuer وmetadata وحالة إعداد runtime وقائمة العملاء دون أسرار أو رموز. أُضيف تبويبها إلى لوحة الإدارة، وتم تحديث route tree تلقائيًا.

## ما تم التحقق منه ولم يحتج تعديلًا

- redirect URI يُقارن exact بعد التطبيع والتحقق من allowlist.
- الصلاحيات المطلوبة تُقاطع مع الصلاحيات المسجلة للعميل.
- الرموز والأكواد المخزنة في الجداول هي hashes، والبيانات السرية outbound مشفرة.
- تدوير Refresh Token ومنع replay وإبطال عائلة token يعملان في الاختبارات.
- revoke يعيد نجاحًا حتى للرمز المجهول بما يتوافق مع RFC 7009.
- public clients لا تحتاج سرًا، لكنها تستخدم PKCE S256؛ confidential clients تستخدم Basic أو `client_secret_post` مع التحقق من hash. سياسة النظام الحالية تفرض PKCE S256 على تدفق authorization-code لجميع العملاء كسياسة أمان موحدة.
- RLS مفعّل على جداول OAuth، وعمليات الخادم تستخدم service role. لا توجد Edge Functions OAuth في المستودع.

## نقاط لم تثبت كأخطاء نهائية أو تحتاج تشغيلًا خارجيًا

- **CORS وrate limiting:** المسارات الحالية تستخدم `Access-Control-Allow-Origin: *` ولا يوجد rate limiting داخل هذا المستودع. لم يمكن إثبات وجود أو غياب WAF/proxy limits دون بيئة النشر؛ يلزم اختبار إنتاجي بمعدلات عالية ومراقبة 429.
- **scopes القادمة من مزود outbound:** يلزم مزود OAuth تجريبي/خارجي يعيد scope زائدًا لإثبات أن مزودًا غير ملتزم قد يسبب تخزين scope غير متوقع؛ لم يتم تعديل سلوك لم يثبت أثره في النظام الحالي.
- **اختيار workspace:** `ensureUserWorkspace` يختار أول عضوية نشطة عند تعدد المساحات. لم يتم تغيير ذلك لأن اختيار workspace المقصود يحتاج قرارًا في تجربة المستخدم ومخاطر تغيير الربط الحالي؛ يلزم اختبار مستخدم متعدد المساحات ثم إضافة selector متوافق.
- **تنظيف الصفوف المنتهية:** لم يظهر job داخل المستودع لتنظيف الأكواد والحالات المنتهية. هذا خطر تشغيلي يحتاج قرار retention وcron قبل إضافة حذف تلقائي.
- **تسجيل كل محاولات الفشل:** تم إصلاح فشل سجل التدقيق نفسه، وتوجد أحداث نجاح/replay، لكن الطلبات الفاشلة قبل معرفة workspace أو client لا تُسجل كلها في `oauth_audit_events`. يلزم جدول أحداث أمني عام أو قناة logging تشغيلية إذا كان المطلوب forensic كاملًا لكل محاولة.
- لم يُنفذ Browser E2E مع مزود خارجي حقيقي، ولا اختبار عميل خارجي فعلي عبر شبكة الإنتاج، لعدم توفر runtime secrets ومزود OAuth خارجي في هذه البيئة.

## التغييرات والملفات الرئيسية

- `src/lib/oauth/admin.server.ts`: hash-only secrets ومنع reveal.
- `src/lib/oauth/http.server.ts`: منع خلط طرق مصادقة العميل.
- `src/lib/oauth/server.server.ts`: تحقق كامل قبل استهلاك code.
- `src/lib/oauth/workspace.server.ts`: عدم ابتلاع فشل audit.
- `src/lib/oauth/oauth.test.ts`: اختبار عدم حرق code عند PKCE خاطئ، واختبار mixed authentication.
- `src/routes/_authenticated/admin/oauth.tsx`: واجهة تشخيص وإدارة OAuth للمدير.
- `src/routes/_authenticated/admin.tsx`: تبويب إدارة OAuth.
- `supabase/migrations/20261202120000_oauth_secret_hash_only.sql`: ترحيل client secrets إلى hash-only.
- `src/routeTree.gen.ts`: route tree محدث بواسطة build.

## النتائج الفعلية

- اختبارات OAuth: **14/14 ناجحة**، وتشمل Vault status، hash-only client creation، PKCE، Basic Auth، العملاء المدارين، Dafter legacy compatibility، ومزودي OAuth اليدويين.
- اختبارات API الجديدة: **5/5 ناجحة**، وتشمل OAuth مع `orders.read`، رفض غياب scope، رفض token غير فعال، منع عبور workspace، واستمرار API Key القديم.
- اختبارات المشروع الكاملة: **57 ملف اختبار، 440 اختبارًا ناجحًا**.
- TypeScript: **ناجح** (`pnpm exec tsc --noEmit`).
- Production build: **ناجح** (`pnpm build`).
- ESLint الكامل: **غير ناجح** بسبب 8,817 أخطاء تنسيق/قواعد موجودة على مستوى المستودع، منها ملفات قديمة كثيرة؛ لم يُنفذ `--fix` الشامل حتى لا يُنتج diff غير متعلق بالمشكلة. لذلك لا أدعي نجاح lint في هذه الجولة.
- Supabase بعد migration: **2 عملاء، 2 hashes، 0 أسرار ciphertext**.

## التحقيق في اتصال «مخزن شحن أساسي»

- العميل `partner_7c0a81b988f14f48` فعّال، وهو confidential client، وله `secret_hash` وRedirect URI المطابق للتقرير والنطاقات المطلوبة.
- الكودان الصادران في 21:58 و22:05 UTC موجودان في قاعدة البيانات، كلاهما PKCE `S256`، وكلاهما بقي `consumed_at = NULL` حتى انتهاء الصلاحية. هذا يثبت نجاح authorization داخل Modrator وإصدار الكود، ولا يثبت أن التطبيق الخارجي أرسل أو لم يرسل طلب token.
- لا يوجد سجل `tokens_issued` مقابل هذين الكودين. وبسبب عدم تسجيل كل محاولات token الفاشلة كأحداث مستقلة، لا يمكن من Modrator وحده التمييز بين عدم إرسال الطلب وفشله قبل استهلاك الكود.

## الإصلاح الجديد لمسارات API

- `src/lib/api-public.server.ts` يقبل الآن OAuth Bearer Access Tokens إلى جانب `mk_` و`x-api-key` القديمين، دون تعطيل التوافق الخلفي.
- يتم التحقق من صلاحية token وحالته، ومطابقة `workspaceId` المأخوذ من token مع المسار، ثم تقاطع OAuth scopes مع صلاحيات API المفعلة في مساحة العمل. الربط هو: `orders.read` إلى `orders_read`، و`orders.write` إلى `orders_write`، و`products.read` إلى `catalog_read`، و`customers.read` إلى `customers_read`.
- وجود Authorization و`x-api-key` معًا يُرفض كـ`ambiguous_credentials` لتجنب التباس مصدر الصلاحية.
- أضيفت اختبارات `src/lib/api-public.server.test.ts` وتحديث توثيق صفحة API. لم تُغيّر مفاتيح API القديمة أو بيانات العملاء.

دُفعت التغييرات السابقة إلى GitHub في commit `6ad0c59`. تغييرات ربط API الحالية لم تُدفع بعد في لحظة إنشاء هذا التقرير؛ يجب الدفع بعد اعتماد diff الحالي. لم يُنفذ deploy مباشر إلى Vercel لأن Vercel CLI غير مسجل الدخول؛ النشر يعتمد على GitHub integration إن كان مفعّلًا.
