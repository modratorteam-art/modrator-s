# حالة التحقق الفني لتكامل Dafter ↔ Modrator

**التاريخ:** 5–6 ديسمبر 2026
**الحالة:** سجل تطبيق Dafter نشط في Supabase، واعتمادات Dafter الحالية لاتجاه Modrator → Dafter محفوظة في Supabase Vault. دالة القراءة مقيدة بـ`service_role`، واجتاز الكود الاختبارات والبناء ورُفع إلى GitHub في commit `cedac48`. أكد GitHub اكتمال نشر Vercel لهذا الـcommit؛ لم يكتمل اختبار E2E بحسابين حقيقيين.

## التسجيل والاعتماد

سُجل Dafter في قاعدة Modrator بالبيانات التالية:

- **Client ID:** `modrator_061UPX5bqNCGr8TFqsCes1sw`
- **Redirect URI المسجل حرفياً:** `https://makhzan-shahn-asaasy.vercel.app/oauth/callback`
- **Scope:** `user:profile`
- **الحالة:** نشط
- **تخزين السر:** مخزن كـhash مملح فقط في Supabase. السر الصريح غير موجود في قاعدة البيانات ولا في هذا التقرير؛ وُضع في [ملف الاعتمادات المنفصل](/tmp/modrator-dafter-client-credentials.txt) بصلاحية ملف `0600`. لم يُضمّن هذا الملف في Git.

## نتائج الاختبار الحي

| الاختبار | النتيجة | ما الذي تثبته |
|---|---|---|
| Dafter Metadata | `GET /api/public/oauth/metadata` أعاد 200 JSON؛ تطابقت قيمة issuer وجميع عناوين authorize/token/userinfo/revoke مع المطلوب [1]. | بيانات Dafter المنشورة متسقة مع العناوين المقدمة. |
| Metadata: البروتوكول | يعلن Dafter `authorization_code` و`refresh_token`، وPKCE `S256`، والنطاق `user:profile`، ومصادقة `client_secret_basic` و`client_secret_post` [1]. | التوافق المعلن يطابق احتياجات Modrator كمزوّد. |
| Dafter token وuserinfo وrevoke | الطلبات التجريبية بلا اعتماد أعادت على التوالي `401 invalid_client` و`401 invalid_token` و`401 invalid_client` [2][3][4]. | المسارات تعالج طلبات OAuth، لكن لا تثبت وحدها تبادلاً ناجحاً أو revoke لرمز صالح. |
| Modrator endpoints | على `https://modrator.vercel.app` [6] أعاد userinfo غير المصادق `401 invalid_token`، وأعاد token وrevoke `401 invalid_client`. | نقاط API العامة متاحة وتصدر ردود OAuth المتوقعة عند غياب اعتماد صالح. |
| مصادقة العميل المُصدر | أُرسل طلب grant تجريبي غير مدعوم إلى Modrator بطريقتي `client_secret_basic` و`client_secret_post`. أعاد كل منهما `400 unsupported_grant_type`، لا `invalid_client`. | قبول بيانات الاعتماد المُصدرة بالطريقتين؛ لم يُطلب ولا يُصدر أي token من الاختبار. |
| شاشة التفويض في Modrator | فتح رابط authorize حوّل إلى صفحة تسجيل الدخول مع إبقاء طلب OAuth في `returnTo`. | حماية التفويض بتسجيل الدخول تعمل؛ لم يتم تسجيل الدخول أو الموافقة ولم يصدر authorization code. |
| Supabase Vault | حُفظت إعدادات Dafter بأسماء `modrator_dafter_client_id`, `modrator_dafter_client_secret`, `modrator_dafter_authorize_url`, `modrator_dafter_token_url`, `modrator_dafter_userinfo_url`, `modrator_dafter_revoke_url`, و`modrator_public_base_url`. فُحصت نقاط النهاية وعلامة وجود السر فقط، ولم تُرجع قيمة السر في نتيجة التحقق. | امتداد Vault مفعّل، وRPC `get_dafter_oauth_config` يعيد الإعدادات للخادم فقط؛ فشل `anon` و`authenticated` في صلاحية التنفيذ، ونجح `service_role`. |
| تحقق الشيفرة والنشر | `pnpm test`: 343 اختباراً ناجحاً؛ `pnpm build`: ناجح؛ ESLint المركّز على ملفات OAuth: ناجح. أظهر GitHub status للـcommit `cedac48` أن Vercel أكمل النشر. | الشيفرة منشورة؛ لكن حالة إعداد الخدمة من Vault واختبار OAuth بحساب حقيقي لم يُتحققا بعد. |

الطلبات السلبية أُجريت باستخدام بيانات تجريبية غير صالحة، من دون حسابات مستخدمين أو tokens حقيقية. لذلك لم يُنفذ حتى الآن تبادل authorization code فعلي أو userinfo لمستخدم مفوض أو refresh rotation أو إبطال لرمز صالح.

## نقاط النهاية الرسمية لـModrator

تم تحديد `https://modrator.vercel.app` من قيمة النطاق العامة المسجلة في إعدادات Modrator، ثم اختُبرت نقاط OAuth عليه مباشرة. زال عائق حماية Vercel الذي ظهر عند استخدام عنوان النشر المؤقت.

- **Issuer:** `https://modrator.vercel.app`
- **Authorization:** `https://modrator.vercel.app/oauth/authorize`
- **Token:** `https://modrator.vercel.app/api/public/oauth/token`
- **Userinfo:** `https://modrator.vercel.app/api/public/oauth/userinfo`
- **Revocation:** `https://modrator.vercel.app/api/public/oauth/revoke`
- **Discovery Metadata:** غير مدعوم حالياً؛ لا تضبط `MODRATOR_METADATA_URL`.
- **Redirect URI الخاص بتطبيق Dafter إلى Modrator:** `https://makhzan-shahn-asaasy.vercel.app/oauth/callback`، وهو مسجل أعلاه.
- **Callback الخاص بتدفق Modrator → Dafter:** `https://modrator.vercel.app/oauth/callback/dafter`.

## مواصفات Modrator ذات الصلة

يدعم Modrator Authorization Code مع PKCE S256 إلزامي، ومطابقة Redirect URI حرفياً، ومصادقة العميل `client_secret_basic` و`client_secret_post`. النطاق الحالي `user:profile` فقط. userinfo يعيد `sub` من معرّف حساب Modrator الثابت، و`name` و`email` عند توفرهما. صلاحية Access Token ثلاثون دقيقة، وصلاحية Refresh Token ثلاثون يوماً؛ يجري تدوير refresh token ذرّياً وتُبطل عائلته عند اكتشاف إعادة استخدامه. الرموز والأكواد الصادرة مخزنة كـhashes، وتُخزن أسرار العملاء كـhashes مملحة.

في تدفق **Dafter → Modrator**، يقبل Modrator قيمة `state` ويرجعها كما أرسلها العميل؛ على Dafter إنشاؤها وحفظها والتحقق منها عند callback. وفي تدفق **Modrator → Dafter**، يخزن Modrator state ويربطها بالمستخدم ويتحقق منها عند callback.

## إعداد Vault وما بقي قبل وصف الربط الثنائي بأنه مكتمل

1. **Dafter → Modrator:** أصبح تسجيل العميل وعناوين الخدمة جاهزاً. على فريق Dafter إضافة Client ID والسر إلى أسرار الخادم فقط، ثم إجراء authorization code وPKCE وuserinfo بحساب اختبار. يجب التحقق من `state` في Dafter.
2. **Modrator → Dafter:** زوّد المستخدم Modrator بمعرّف العميل والسر الحاليين، وحُفظا في Vault مع عناوين Dafter. ترحيل Supabase مطبّق، والكود يقرأ الإعدادات من RPC خادمية محمية. رُفع التحديث إلى `main` بالـcommit `cedac48`، وأكد GitHub اكتمال نشر Vercel لهذا الـcommit.
3. لم نتحقق من أن وظيفة الإنتاج تسترجع إعداد Vault فعلياً عبر `SUPABASE_SERVICE_ROLE_KEY`؛ يلزم اختبار حالة الربط من حساب مسجل الدخول، ثم اختبار التفويض والـcallback وتبادل authorization code وuserinfo والتجديد والإبطال بحسابات مخصصة.
4. لم يُختبر حتى الآن ربط حسابين فعليين أو refresh/revocation end-to-end. لا تعتبر الردود السلبية وحدها اكتمالاً للتكامل.

## المراجع

[1]: https://makhzan-shahn-asaasy.vercel.app/api/public/oauth/metadata "Dafter OAuth metadata"
[2]: https://makhzan-shahn-asaasy.vercel.app/api/public/oauth/token "Dafter OAuth token endpoint"
[3]: https://makhzan-shahn-asaasy.vercel.app/api/public/oauth/userinfo "Dafter OAuth userinfo endpoint"
[4]: https://makhzan-shahn-asaasy.vercel.app/api/public/oauth/revoke "Dafter OAuth revoke endpoint"
[5]: https://makhzan-shahn-asaasy.vercel.app/oauth/authorize "Dafter OAuth authorization endpoint"
[6]: https://modrator.vercel.app "Modrator public OAuth issuer"
[7]: https://github.com/modratorteam-art/modrator-s/commit/ebe09bd329da9d6cac03113624dbcd55a1e5230f "Modrator OAuth implementation commit"
