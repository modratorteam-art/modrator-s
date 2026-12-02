# OAuth integration in Modrator

تم دمج منظومة OAuth داخل Modrator مع الحفاظ على TanStack Start وSupabase وRLS ونظام workspaces الحالي.

## المسارات

- `GET /oauth/authorize`: صفحة التفويض مع التحقق من client وredirect وscope وPKCE.
- `GET /oauth/callback`: إكمال الربط الخارجي والتحقق من state وCSRF.
- `POST /api/public/oauth/token`: إصدار access/refresh tokens وتدوير refresh tokens.
- `POST /api/public/oauth/revoke`: إبطال token.
- `POST /api/public/oauth/introspect`: فحص token للمصادقة المسموح بها.
- `GET /api/public/oauth/metadata`: OAuth server metadata.
- `/settings/integrations`: ربط وفصل التطبيقات الخارجية.
- `/settings/oauth`: إدارة عملاء OAuth المدارين للمدير.

## التطبيقات المعتمدة

السجل يدعم التطبيقات التالية دون نقل أي أسرار من الحزمة المصدرية:

- `modrator`
- `dafter`
- `kassebni`

يتم تحميل client secrets وredirect URIs من متغيرات البيئة أو من سجل العملاء المدار في قاعدة البيانات، ولا توجد قيم إنتاجية داخل المستودع.

## متغيرات البيئة المطلوبة في النشر

يجب إعداد القيم المناسبة لكل بيئة نشر، مع عدم وضعها في Git:

- `OAUTH_ISSUER_URL`
- `OAUTH_TOKEN_ENCRYPTION_KEY` (مفتاح قوي عشوائي بطول كافٍ)
- إعدادات Modrator: `OAUTH_MODRATOR_*` و`OAUTH_APP_MODRATOR_*`
- إعدادات Dafter: `OAUTH_DAFTER_*` و`OAUTH_APP_DAFTER_*`
- إعدادات Kassebni: `OAUTH_KASSEBNI_*` و`OAUTH_APP_KASSEBNI_*`

يعرض `/settings/oauth` رابط OAuth Client Callback الفعلي ويستخدم المصدر المركزي نفسه عند بدء الربط؛ مساره هو `/oauth/callback`. يعتمد النطاق أولًا على `OAUTH_CLIENT_CALLBACK_BASE_URL`، ثم `CANONICAL_PUBLIC_BASE_URL` أو `PUBLIC_BASE_URL`، ثم `OAUTH_ISSUER_URL` أو عنوان مزود الاستضافة. إذا كانت واجهة التطبيق على نطاق مختلف عن OAuth issuer أو عن نطاق نشر المزود، اضبط `OAUTH_CLIENT_CALLBACK_BASE_URL` إلى أصل الواجهة العام الموثوق لكل بيئة. لا يُشتق الرابط في الإنتاج من `Host` أو `Forwarded` headers.

يجب أن تطابق redirect URIs المسجلة حرفيًا، وأن تستخدم HTTPS في الإنتاج.

## قاعدة البيانات

تم التحقق من مشروع Supabase `jfrxxqdkkfcdmzhxbybw`:

- جداول OAuth السبعة موجودة بالفعل.
- `public.workspaces(owner_id)` هو مرجع workspace المستخدم في Modrator.
- جميع جداول OAuth كانت خالية وقت التحقق؛ لم تُنقل بيانات أو tokens أو أسرار.
- صلاحية الإدارة الموجودة هي `public.is_platform_admin()`، وقد تم تكييف وظائف الإدارة معها.

لذلك لم تُطبق migrations المصدرية حرفيًا ولم تُنشأ جداول موازية.

## التحقق المنفذ

- TypeScript: ناجح (`tsc --noEmit`).
- lint للملفات المضافة والمعدلة: ناجح.
- الاختبارات: `56` ملفًا و`429` اختبارًا ناجحة.
- Build الإنتاج: ناجح، مع تحذيرات حجم chunks وتحذيرات deprecation موجودة مسبقًا حول `inputValidator()`.
- اختبارات OAuth المعزولة: `9/9` ناجحة، وتشمل PKCE، AES-GCM، redirect/scopes، العملاء المدارين، code replay، refresh rotation، revocation، CSRF، والتخزين المشفر.

## حدود التحقق الخارجي المتبقية

لا يمكن إثبات الربط الحي مع Dafter أو Kassebni دون endpoints وclient credentials وredirect registrations الفعلية. يجب بعد إعدادها إجراء smoke test لكل طرف: metadata، authorize، callback، token، refresh، revoke، وintrospect. لم يتم نقل أي بيانات مستخدمين أو secrets من Google Drive.

مسار webhook المصدر الخاص بـ `modulator-inbound.server.ts` لم يُسجل كمسار مكرر داخل Modrator لأن الوحدة غير موجودة في الهدف ولأن Modrator يملك أصلًا مسار API العام المصادق عليه؛ تركه كان سيضيف import مكسورًا، لذلك تم الحفاظ على endpoint العام الحالي بدل إنشاء endpoint وظيفي زائف.

## مزودات OAuth الخارجية المُدارة يدويًا

تتيح لوحة OAuth Client إضافة مزودات مستقلة من الواجهة باستخدام Base URL/Issuer اختياري، Discovery URL اختياري، Authorization/Token/Revocation URLs، Client ID وClient Secret وScopes وطريقة مصادقة Token Endpoint. Metadata تُقرأ عبر الخادم بصيغة JSON، ويجب مراجعة القيم الناتجة يدويًا. اختبار النقاط يثبت قابلية الوصول HTTP فقط، ولا يثبت صحة التفويض أو إصدار الرموز.

تُحفظ الإعدادات في صفوف `oauth_connections` الموجودة (`direction='outbound'` ومعرّف `custom_<uuid>`)، ويُحفظ السر في `oauth_connection_secrets.client_secret_ciphertext` مشفرًا بمفتاح OAuth الخادمي. واجهة القراءة تعيد مؤشر وجود السر فقط، ولا تعيد السر أو الرموز. عند تغيير إعدادات مزود متصل تُمسح الرموز القديمة ويصبح الاتصال بحاجة إلى إعادة تفويض؛ الفصل يمسح access/refresh tokens لكنه يحافظ على إعداد المزود والسر المشفر لإعادة الاتصال لاحقًا.

يدعم التنفيذ Authorization Code مع PKCE S256 وResponse Type `code` وGrant Types `authorization_code` و`refresh_token` وطرق مصادقة الرمز `client_secret_basic` و`client_secret_post` و`none`. لا تُستورد أنواع تدفق أو طرق مصادقة أخرى من Metadata على أنها مدعومة. روابط Metadata ونقاط النهاية تُقيّد إلى HTTPS (مع استثناء localhost في بيئات التطوير) وتُفحص DNS لمنع العناوين غير العامة، وتُمنع التحويلات التلقائية وتُحد أحجام الردود.

رابط Callback الخاص بعميل Modrator هو `/oauth/callback` على الأصل العام الموثوق المشتق من إعدادات النشر. انسخه من واجهة OAuth Client وسجّله يدويًا لدى كل OAuth Server مزود. صفحة OAuth Server نفسها وإدارة العملاء الحاليين لم تتغير.
