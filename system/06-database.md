# تصميم قاعدة البيانات — Supabase (مسودة، تُنفَّذ في المرحلة ٥)

## المبادئ
- المبالغ `bigint` بالدينار، بقيد `check (amount >= 0)`. لا `numeric` عشري ولا `float` أبداً.
- الدفعات **للإضافة فقط** (لا update ولا delete — مشغّل يمنع ذلك). التصحيح بقيد عكسي (`reverses_id`) بسبب مكتوب.
- كل حساب مالي يتم في الخادم بدالة واحدة داخل معاملة، بنفس خوارزمية `packages/shared` (نسخة مزامنة + اختبار تطابق).
- RLS على كل جدول + اختبارات صلاحيات على Postgres محلي (مثل «سعي»). كل migration آمن لإعادة التشغيل.
- سجل العمليات `audit_log` بمشغّل تلقائي لكل جدول حساس.

## الجداول
### الأفراد والحسابات
- **`members`** — قائمة البالغين: `id` (= رقم القائمة)، `full_name`، `father_id`، `branch`، `status` (active/deceased/inactive)،
  `default_weight` (١ افتراضياً)، `sort_order`، `notes` (للمسؤول).
- **`profiles`** — حساب التطبيق (`auth.users`): `member_id unique` (فرد واحد = حساب واحد)، `role` (owner/admin/treasurer/collector/member)،
  `phone`، `avatar_key`، `status` (pending/approved/rejected/blocked)، `prefs jsonb`، `app_version`، `last_seen_at`.
- **`collector_scopes`** — نطاق مسؤول الأسرة: (`profile_id`, `branch` أو `member_id` جذر الأسرة).
- **`id_verifications`** — `profile_id`، `typed_name`، `card_fields jsonb` (الاسم/الأب/الجد/اللقب فقط)، `decision`، `reasons[]`،
  `candidate_ids[]`، `card_key` (يُحذف بعد المدة)، `face_key`، `reviewed_by`، `reviewed_at`.

### المال
- **`events`** — المناسبة (بلا أنواع ثابتة): `title`، `body`، `mode` (per_person/total)، `method` (exact/round_up)، `amount`، `step`،
  `deadline`، `status` (draft/published/closed/cancelled)، `beneficiary`، `confidential bool`، `created_by`، `published_at`.
- **`event_dues`** — (`event_id`, `member_id`) مفتاح، `weight`، `amount`، `exempt_reason`. تُكتب عند النشر فقط.
- **`payments`** — `id uuid`، `member_id`، `event_id null`، `amount`، `method` (cash/transfer/…)، `received_by`، `receipt_no` (تسلسلي فريد)،
  `note`، `reverses_id`، `created_at`. للإضافة فقط.
- **`payment_claims`** — «دفعتُ» من الفرد: `member_id`، `event_id`، `amount`، `to_collector`، `status` (pending/confirmed/rejected)،
  التأكيد يُنشئ دفعة.
- **`expenses`** — مصروفات الصندوق: `amount`، `event_id null`، `description`، `spent_by`، `attachment_key`.
- **عروض (views)**: `member_balances`، `event_progress` (بنفس قواعد `ledger.ts`)، `fund_balance`.

### التواصل (نفس «سعي» migration ٣٥ مع تعديل الأسماء)
- `conversations` (tribe/branch/family/group/direct/announcements)، `conversation_members` (role، last_read_at، last_delivered_at)،
  `messages` (text/voice/image/file/system، reply_to، forwarded)، `message_reactions`، `user_presence`.
- `posts` (الإعلانات والوفيات: `kind` = announcement/obituary/happy، المكان، الموعد، `event_id`).
- `polls`، `poll_options`، `poll_votes` (الشورى — إن وافق الشيخ).

### الإشعارات والنظام
- `push_tokens` (fcm/webpush/expo، الجهاز، المنصة)، `notifications` (سجل داخل التطبيق)، مشغّلات pg_net ← دالة `push`.
- `app_settings` (التقريب الافتراضي، القبول التلقائي، مدة حذف الهويات، التذكير…)، `audit_log`، `app_versions`.

## الصلاحيات (ملخص)
| الجدول | الفرد | مسؤول الأسرة | أمين الصندوق / المدير / الشيخ |
|---|---|---|---|
| members | الأسماء والفروع | + ملاحظات أسرته | كل شيء |
| event_dues | ما عليه فقط | أسرته | الكل |
| payments | دفعاته فقط | يضيف لأسرته ويقرأها | يضيف ويقرأ الكل |
| events السرية | العنوان والمبلغ فقط | نفس الفرد | التفاصيل |
| id_verifications | طلبه فقط (بلا صورة الهوية) | — | المدير والشيخ فقط |
| expenses | الرصيد فقط (حسب الإعداد) | — | الكل |

## التخزين
- `id-cards` (خاصة، مدير/شيخ فقط، حذف تلقائي) · `avatars` (للأعضاء المعتمدين) · `chat` (لأعضاء المحادثة) · `receipts`.
