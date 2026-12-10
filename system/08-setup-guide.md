# دليل الإعداد — من الكود إلى أيدي الناس

> كل شيء مبني ومختبر على البيانات التجريبية. ما بقي يحتاج **حساباتك أنت** (كلها مجانية)، ويتم من المتصفح بلا حاسوب ولا طرفية:
> تنشئ الحسابات، وتضع المفاتيح في GitHub، ثم تضغط «Run workflow». الترتيب مهم.
>
> **الخطة الكاملة بالترتيب** (القرارات، الدومين، الاختبار الشامل، الإطلاق، المخاطر): [`09-launch-plan.md`](09-launch-plan.md).
>
> **للتنفيذ بوكيل ذكاء اصطناعي على اللابتوب:** [`10-laptop-agent-prompt.md`](10-laptop-agent-prompt.md) (الأحدث والأدق عند أي اختلاف).

مكان المفاتيح في GitHub: المستودع ← **Settings ← Secrets and variables ← Actions**
- تبويب **Secrets**: الأسرار (لا تظهر لأحد بعد حفظها).
- تبويب **Variables**: قيم عامة غير سرية.

---

## ١. Supabase (قاعدة البيانات) — ١٥ دقيقة
1. supabase.com ← New project. الاسم `albu-omar`، المنطقة **Frankfurt**، واحفظ **كلمة سر قاعدة البيانات**.
2. Authentication ← Sign In / Providers ← Email: مفعّل، و**Confirm email مطفأ**. (Phone مطفأ.)
3. Database ← Extensions: فعّل `pg_net` و`pg_cron`.
4. خذ من المشروع وضَعها في GitHub:

| النوع | الاسم | من أين |
|---|---|---|
| Variable | `SUPABASE_PROJECT_REF` | الجزء قبل `.supabase.co` في رابط المشروع |
| Variable | `SUPABASE_URL` | Settings ← API ← Project URL |
| Secret | `SUPABASE_ANON_KEY` | Settings ← API Keys ← تبويب **Legacy API Keys** ← `anon` |
| Secret | `SUPABASE_SERVICE_ROLE_KEY` | Settings ← API Keys ← **Legacy API Keys** ← `service_role` |
| Secret | `SUPABASE_ACCESS_TOKEN` | supabase.com/dashboard/account/tokens ← Generate |
| Secret | `SUPABASE_DB_PASSWORD` | كلمة سر قاعدة البيانات (الخطوة ١) |
| Secret | `SUPABASE_DB_URL` | Connect ← **Session pooler** (ضع كلمة السر مكان `[YOUR-PASSWORD]`) |
| Secret | `PUSH_WEBHOOK_SECRET` | أي نص عشوائي طويل (٣٠ حرفاً فأكثر) |
| Secret | `FIRST_ADMIN_PHONE` | رقم هاتفك 07XXXXXXXXX |
| Secret | `FIRST_ADMIN_PIN` | رمز من ٦ أرقام (احذف السر بعد أول تشغيل) |
| Variable | `FIRST_ADMIN_NAME` | محمد حازم احمد |

5. Actions ← **Deploy Supabase** ← Run workflow. ينشئ الجداول والصلاحيات، يرفع الدوال، يحمّل الـ ١٧٤، يربط الإشعارات، وينشئ حسابك مديراً.
6. من لوحة التحكم بعدها: أعطِ الشيخ دور «المالك» بعد تسجيله (هو وحده يعطي هذا الدور أو يأخذه).

## ٢. Gemini (قراءة الهوية آلياً) — ٣ دقائق، اختياري
aistudio.google.com ← Get API key ← Create. ضعه Secret باسم `GEMINI_API_KEY` ثم أعد تشغيل **Deploy Supabase**.
بدونه يعمل كل شيء، لكن كل تسجيل يذهب لك لتقرأ الاسم بعينك وتقبل.

## ٣. Firebase (الموقع + اللوحة + إشعارات أندرويد) — ١٥ دقيقة
1. console.firebase.google.com ← Add project `albu-omar` (Analytics غير ضروري).
2. **الموقع**: Build ← Hosting ← Get started (لا تحتاج تثبيت شيء، اضغط التالي حتى النهاية).
3. **حساب الخدمة**: ⚙️ Project settings ← Service accounts ← Generate new private key ← ملف JSON.
   - انسخ محتواه كاملاً Secret باسم `FIREBASE_SERVICE_ACCOUNT` (للموقع)، **وأيضاً** باسم `FCM_SERVICE_ACCOUNT` (للإشعارات).
4. Variable `FIREBASE_PROJECT_ID` = معرّف المشروع (يظهر في Project settings).
5. **تطبيق أندرويد للإشعارات**: Project settings ← Add app ← Android، الحزمة `iq.albuomar.app` ← نزّل `google-services.json`
   وانسخ محتواه Secret باسم `GOOGLE_SERVICES_JSON`.
6. Variable `SITE_URL` = `https://<المعرّف>.web.app`
7. Actions ← **Deploy Site** ← Run workflow. الموقع على `SITE_URL`، ولوحة التحكم على `SITE_URL/admin`.
8. أعد تشغيل **Deploy Supabase** (ليصل `FCM_SERVICE_ACCOUNT` للخادم).

## ٤. التطبيق (APK) — مرة واحدة ثم تلقائي
1. Secret `SIGNING_PASSPHRASE`: جملة سرية طويلة **تحفظها عندك للأبد** (ضياعها = كل الناس يحذفون التطبيق ويثبّتونه من جديد).
2. Actions ← **Create Signing Key** ← Run workflow (مرة واحدة في العمر).
3. أنشئ مستودعاً **عاماً** فارغاً للنسخ مثل `albuomar-releases`، وضع اسمه Variable `RELEASES_REPO` = `dagg-iq/albuomar-releases`.
4. Secret `RELEASES_TOKEN`: github.com/settings/personal-access-tokens ← Fine-grained ← على مستودع النسخ فقط ← Contents: Read and write.
5. Actions ← **Build APK** ← Run workflow (حوالي ٢٥ دقيقة). بعدها زر التنزيل في الموقع يعمل،
   وكل نسخة جديدة (كل دفع إلى `main`) تصل للهواتف المثبتة وحدها: تنزل في الخلفية ويظهر «تحديث جاهز».

## ٥. التحديثات الصغيرة الفورية (OTA) — اختياري
حساب expo.dev مجاني ← Create a project بالـ slug `albuomar` بالضبط ← انسخ Project ID. ثم Access tokens ← Secret `EXPO_TOKEN`،
وVariable `UPDATES_URL` = `https://u.expo.dev/<Project ID>`. اضبطها **قبل** أول APK حقيقي. بعدها أي تعديل في الواجهة يصل للناس بـ **OTA update** خلال دقائق بلا APK.
(بدون هذه الخطوة: كل تحديث عبر APK جديد، وهو تلقائي أيضاً.)

## ٦. الآيفون (متى ما أردت)
نسخة الويب من التطبيق تُنشر وحدها مع الموقع على `https://<الموقع>/app/` (بعد ضبط `SUPABASE_URL`)، بنفس الحسابات والبيانات.
تُثبَّت من Safari ← مشاركة ← «إضافة إلى الشاشة الرئيسية»، وتفتح حتى بلا إنترنت، والتطبيق نفسه يرشد صاحب الآيفون لهذه الخطوة.
1. **الإشعارات**: من حاسوبك `npx web-push generate-vapid-keys` ← Secrets `VAPID_PUBLIC_KEY` و`VAPID_PRIVATE_KEY`،
   وVariable `VAPID_SUBJECT` = `mailto:<بريدك>`. ثم شغّل **Deploy Supabase** و**Deploy Site** مرة.
   (الآيفون يحتاج iOS 16.4 أو أحدث، والإشعارات تعمل فقط من الأيقونة المثبّتة، ويفعّلها الشخص من «الإعدادات» داخل التطبيق.)
2. **الإعلان عنها**: Variable `IPHONE_APP` = `on` ← تتحول «قريباً» في صفحة التنزيل إلى «متاحة» مع زر الفتح.

## ٧. الحماية والصيانة (تعمل وحدها)
- **نسخة احتياطية أسبوعية مشفّرة**: Secret `BACKUP_PASSPHRASE` (جملة سرية أخرى تحفظها). تُحفظ ٩٠ يوماً في Actions.
- **صيانة يومية** (يحتاج Secret `CRON_SECRET`): تبقي Supabase المجاني نشطاً، وتحذف ملفات الدردشة المحذوفة أو المنتهية، وتنبّهك عند ٧٠٪ و٩٠٪ من المساحة.
- **نسخة شهرية مشفّرة لصور الهويات والوجوه** (نفس `BACKUP_PASSPHRASE`).
- **CI**: كل دفع يُختبر (المنطق، الأنواع، اللوحة، اختبار دخان للتطبيق واللوحة، الصلاحيات على Postgres، الدوال).

---

## قبل الإطلاق للـ ١٧٤
1. جرّب التسجيل بهويتين أو ثلاث حقيقية (من الأهل) ← تأكد من القراءة والقص وصورة الوجه.
2. أنشئ مناسبة تجريبية صغيرة، سجّل دفعة، ألغِها بقيد عكسي، اطبع التقرير.
3. جرّب على هاتف قديم (أندرويد ٧–٩) وهاتف بخط كبير.
4. احذف المناسبة التجريبية (أغلقها كـ«ملغاة»؛ السجل المالي لا يُحذف أبداً).

## أوامر التحقق للمطوّر
```bash
npm ci
npm test                 # المنطق المشترك (١١٨ اختباراً، منها آلاف الحالات العشوائية)
npm run typecheck
PGHOST=… supabase/tests/run.sh          # الصلاحيات والمال على Postgres 16 (انظر supabase/README.md)
cd apps/mobile && npx expo export -p web --output-dir dist && node e2e/serve.cjs dist 8091 & node e2e/smoke.cjs http://localhost:8091
cd apps/admin && npx vite build && node e2e/smoke.mjs
```
