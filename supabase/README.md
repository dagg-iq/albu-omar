# الخادم — Supabase

كل ما يخص قاعدة البيانات والصلاحيات ودوال الخادم. **لا يوجد مشروع Supabase حقيقي بعد**: كل شيء هنا مختبر محلياً على Postgres 16،
ويُنشأ المشروع في المرحلة الأخيرة بالخطوات أدناه.

```
supabase/
  migrations/   ٩ ملفات مرقّمة، كلها آمنة لإعادة التشغيل (مختبرة بتشغيلها مرتين)
  seed.sql      قائمة البالغين (١٧٤) — مولَّد من data/roster.tsv بـ scripts/gen-seed.mjs
  functions/    دوال Deno: push · id-read · admin-users (+ _shared)
  tests/        run.sh + auth_stub.sql + rls_test.sql
  config.toml   إعدادات Supabase CLI
```

## كيف صُمّم (باختصار)

- **الدخول برقم الهاتف + رمز من ٦ أرقام** بلا رسائل SMS: حساب Supabase Auth عادي ببريد اصطناعي
  `07XXXXXXXXX@albuomar.local` وكلمة سر = `albuomar-pin:` + الرمز (البادئة تتجاوز حد الطول وفحص «كلمات السر المسرّبة»؛
  الحماية الحقيقية من التخمين هي حدّ المحاولات في Auth). مشغّل على `auth.users` يُنشئ الحساب «بانتظار الموافقة»
  ويرفض أي بريد آخر. نسي الرمز ← المسؤول يعيد تعيينه (دالة `admin-users`).
- **كل جدول عليه RLS، ولا كتابة مباشرة أبداً**: التطبيق يقرأ بالسياسات، ويكتب فقط عبر دوال RPC (`security definer`)
  تتحقق من الدور والحالة وتسجّل في `audit_log` — بنفس قواعد `MockBackend` ونفس رسائل الخطأ (الرموز `AO401…AO423`
  تتحول في `SupabaseBackend` إلى `BackendError` بنفس الرمز).
- **الفرد لا يرى دفعات غيره أبداً**: `payments` و`event_dues` و`payment_claims` تُقرأ فقط لصاحبها أو لمن هو في نطاقه
  (مسؤول الأسرة لفروعه، والمسؤولون للكل). جدول `events` نفسه للمسؤولين فقط، والأفراد يقرؤون `list_events()`
  التي تخفي المسودات ونص المناسبة السرية ومستفيدها. نسبة الجمع `event_progress()` أرقام مجمّعة فقط (وتختفي إن أُطفئ الإعداد).
  ملاحظات المسؤول في جدول منفصل `member_notes`. أرقام الهواتف في `profiles` لا يقرؤها إلا صاحبها والمسؤولون
  (الدليل العام `directory()` بلا هواتف). Realtime لا يبث الجداول المالية: يبث «نبضة» موضوع فقط (`change_ticks`).
- **المال لا يُعدّل**: `payments` و`event_dues` و`audit_log` للإضافة فقط — مشغّل يمنع التعديل والحذف والتفريغ حتى بصلاحية
  الخادم. التصحيح بقيد عكسي (`reverse_payment`): مرة واحدة لكل دفعة (`unique`)، ولا عكس للعكس، ويطابق الأصل.
  أرقام الوصولات متتالية بلا فجوات (عداد مقفول)، و`client_id` يمنع التكرار من صندوق الصادر.
- **نفس الخوارزميات**: `publish_event` يحسب الحصص بنسخة SQL من `allocate()` (هاميلتون بأعداد صحيحة)، والكشف
  `my_dues()`/`event_progress()` بنسخة من `ledger.ts`، والتسجيل بنسخة من `verifyRegistration` (`match.ts` + `arabic.ts`).
  التطابق مختبر على آلاف الحالات العشوائية (`packages/shared/src/sql-parity.test.ts`).
- **التسجيل بالهوية**: `id-read` (قبل إنشاء الحساب) يقرأ الصورة بـ Gemini إن وُجد المفتاح، ويحفظ الاسم/الأب/الجد/اللقب فقط
  في الخادم ويعيد «رمز قراءة». `register_profile` يقرر **من القراءة المحفوظة لا مما يرسله التطبيق** — فلا يستطيع أحد ادعاء
  هوية غيره بتعديل الطلب. مطابق تماماً + القبول التلقائي مفعّل ← يُعتمد فوراً؛ غير ذلك ← مراجعة المسؤول.
  بلا مفتاح Gemini: كل التسجيلات تذهب للمراجعة اليدوية (يرى المسؤول صورة الهوية). **الرقم الوطني لا يُقرأ ولا يُحفظ**
  (قيد في الجدولين يرفض أي حقل غير الأربعة، وتنظيف يحذف كل رقم).

## الاختبار محلياً (بلا Supabase)

يحتاج Postgres 16 (`psql` و`initdb`) و Node:

```bash
# مرة واحدة: عنقود اختبار (مستخدم postgres بلا كلمة سر)
initdb -D /tmp/pg -U postgres -A trust && pg_ctl -D /tmp/pg -o "-p 54329 -k /tmp" start
# كل مرة:
PGHOST=/tmp PGPORT=54329 supabase/tests/run.sh
```

`run.sh` يُنشئ قاعدة جديدة، ويشغّل كل الـ migrations (عدا التخزين) و`seed.sql` **مرتين**، ثم `rls_test.sql`
(الصلاحيات بين فرد ومسؤول أسرة من فرع آخر والمسؤولين، المال للإضافة فقط، القيد العكسي، منع التكرار، تسلسل الوصولات،
النشر، التسجيل، الدردشة…)، ثم اختبار التطابق مع `packages/shared` (`SKIP_PARITY=1` لتخطيه). يدوياً:

```bash
cd packages/shared && PG_PARITY=1 PGHOST=/tmp PGPORT=54329 PGUSER=postgres PGDATABASE=albuomar_test npx vitest run src/sql-parity.test.ts
npx -y deno test supabase/functions/_shared/id-card_test.ts      # تحقق ناتج قراءة الهوية
```

بعد أي تعديل على `data/roster.tsv`: `node supabase/scripts/gen-seed.mjs` (و`run.sh` يفشل إن نُسي).

## إنشاء المشروع الحقيقي (المالك — مرة واحدة)

1. **المشروع**: supabase.com ← New project (المنطقة الأقرب: Frankfurt `eu-central-1`). احفظ: Project ref، كلمة سر قاعدة البيانات،
   ومن Settings → API: `Project URL` و`anon key` و`service_role key` (السري — لا يوضع في أي تطبيق أبداً).
2. **الدخول** (Authentication → Sign In / Providers → Email): Email مفعّل، **Confirm email مطفأ**، الحد الأدنى لكلمة السر ٦،
   Phone مطفأ. (أو من الطرفية: `supabase config push` يطبّق `config.toml`.)
3. **قاعدة البيانات**:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push                                  # كل الـ migrations، ومنها التخزين (الحاويات وسياساتها)
   psql "postgresql://postgres:<كلمة السر>@db.<ref>.supabase.co:5432/postgres" -f supabase/seed.sql   # قائمة البالغين
   ```
   (أو الصق محتوى `seed.sql` في SQL Editor.) من Database → Extensions تأكد من تفعيل `pg_net` و`pg_cron`
   ثم أعد `npx supabase db push` إن فُعّلت بعد الدفع الأول (التذكير اليومي يُجدول تلقائياً).
4. **الأسرار** (كلها اختيارية عدا سر push):
   ```bash
   npx supabase secrets set PUSH_WEBHOOK_SECRET=<نص عشوائي طويل>
   npx supabase secrets set GEMINI_API_KEY=<مفتاح Google AI Studio>   # بلا مفتاح: مراجعة يدوية. النموذج افتراضياً gemini-flash-latest (يتبع أحدث Flash)، ويمكن تثبيت غيره بـ GEMINI_MODEL
   npx supabase secrets set FCM_SERVICE_ACCOUNT="$(cat firebase-service-account.json)"            # إشعارات أندرويد
   npx web-push generate-vapid-keys                                                                  # مرة واحدة
   npx supabase secrets set VAPID_PUBLIC_KEY=<…> VAPID_PRIVATE_KEY=<…> VAPID_SUBJECT=mailto:<بريد>  # إشعارات الآيفون (PWA)
   npx supabase secrets set CRON_SECRET=<نص عشوائي>                                                 # لحذف صور الهويات المجدول
   ```
5. **الدوال**: `npx supabase functions deploy push id-read admin-users`
6. **ربط الإشعارات بقاعدة البيانات** (SQL Editor، بنفس سر الخطوة ٤):
   ```sql
   insert into private.settings (key, value) values
     ('push_url', 'https://<ref>.supabase.co/functions/v1/push'), ('push_secret', '<PUSH_WEBHOOK_SECRET>')
   on conflict (key) do update set value = excluded.value;
   ```
   (لا تُنشئ Database Webhook يدوياً لنفس الجداول وإلا يتكرر الإشعار.)
7. **أول حساب مدير**: Authentication → Users → Add user: البريد `07XXXXXXXXX@albuomar.local`، كلمة السر
   `albuomar-pin:<رمز من ٦ أرقام>`، Auto confirm. ثم في SQL Editor:
   ```sql
   update public.profiles set role = 'admin', status = 'approved', display_name = 'محمد حازم احمد'
   where phone = '07XXXXXXXXX';
   ```
   بعدها تُنشأ بقية حسابات المسؤولين من لوحة التحكم (`admin-users` ← `create_staff`)، والشيخ يُعطى دور `owner`
   (الشيخ وحده يعطي هذا الدور أو يأخذه — فأول `owner` يُضبط بنفس سطر SQL أعلاه).
8. **متغيرات التطبيقات** (المفتاح العام فقط):
   - لوحة التحكم: `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY`
   - تطبيق الهاتف: `EXPO_PUBLIC_SUPABASE_URL` و`EXPO_PUBLIC_SUPABASE_ANON_KEY`
   ```ts
   import { createClient } from '@supabase/supabase-js';
   import { SupabaseBackend } from '@albuomar/shared';
   const backend = new SupabaseBackend(createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, storage } }), { appVersion });
   ```
9. **المهمة اليومية** (سير `keepalive.yml`): صور الهويات المنتهية (إن ضُبط `idRetentionDays`)، ووسائط الدردشة المنتهية (`chatMediaMonths`)
   وملفات الرسائل المحذوفة (سلة `private.media_trash`)، وتنبيه المساحة عند ٧٠٪ و٩٠٪ (`storage_alert_check`):
   `curl -X POST https://<ref>.supabase.co/functions/v1/admin-users -H "x-cron-secret: $CRON_SECRET" -H 'content-type: application/json' -d '{"action":"maintenance"}'`
   - **الخطة المجانية** (migration ١٠): صورة الدردشة تُرفع بجانبها معاينة `….t.jpg`، والصورة الشخصية نسخة صغيرة `….s.jpg`؛
     والتطبيق يجلب الرسائل الجديدة وحدها (`list_messages` بـ `p_after`/`p_ids`) ويفتح قناة Realtime واحدة.
10. **النسخ الاحتياطي**: `pg_dump` أسبوعي (`backup.yml`)، وصور الهويات والصور الشخصية شهرياً (`backup-files.yml`) — مشفّرة كلها بـ `BACKUP_PASSPHRASE`.

## تنبيهات للمستقبل

- كل migration جديد يضيف دالة في `public` يجب أن يسحب صلاحيتها من `anon` (أو أعد تشغيل محتوى `…_grants.sql` في آخره):
  Postgres يعطي `execute` للجميع افتراضياً.
- لا تحذف مستخدماً من Auth بعد أن سجّل دفعات أو عمليات: السجل المالي مرتبط به (الإيقاف `blocked` هو البديل).
- إن طال تأخير الإشعارات: سجلّ `net._http_response` يبيّن ردود دالة push.
