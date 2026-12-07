-- =============================================================================
-- البو عمر — ١: الأنواع والجداول والقيود والفهارس
-- آمن لإعادة التشغيل أكثر من مرة. المبالغ كلها bigint بالدينار (لا كسور أبداً).
-- الأسماء تطابق packages/shared/src/model.ts (snake_case هنا ↔ camelCase هناك).
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- مخطط داخلي: غير مكشوف للتطبيق (لا USAGE لـ anon/authenticated) — للدوال المساعدة والعدادات والأسرار
create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------- الأنواع
do $$ begin create type public.app_role as enum ('owner', 'admin', 'treasurer', 'collector', 'member'); exception when duplicate_object then null; end $$;
do $$ begin create type public.account_status as enum ('pending', 'approved', 'rejected', 'blocked'); exception when duplicate_object then null; end $$;
do $$ begin create type public.member_status as enum ('active', 'deceased', 'inactive'); exception when duplicate_object then null; end $$;
do $$ begin create type public.branch_key as enum ('khalil', 'qasim', 'sultan', 'khalaf'); exception when duplicate_object then null; end $$;
do $$ begin create type public.event_mode as enum ('per_person', 'total'); exception when duplicate_object then null; end $$;
do $$ begin create type public.event_method as enum ('exact', 'round_up'); exception when duplicate_object then null; end $$;
do $$ begin create type public.event_status as enum ('draft', 'published', 'closed', 'cancelled'); exception when duplicate_object then null; end $$;
do $$ begin create type public.payment_method as enum ('cash', 'transfer', 'other'); exception when duplicate_object then null; end $$;
do $$ begin create type public.claim_status as enum ('pending', 'confirmed', 'rejected'); exception when duplicate_object then null; end $$;
do $$ begin create type public.post_kind as enum ('announcement', 'obituary', 'happy'); exception when duplicate_object then null; end $$;
do $$ begin create type public.conversation_kind as enum ('announcements', 'tribe', 'branch', 'group', 'direct'); exception when duplicate_object then null; end $$;
do $$ begin create type public.message_kind as enum ('text', 'image', 'voice', 'system'); exception when duplicate_object then null; end $$;
do $$ begin create type public.notification_kind as enum ('due', 'payment', 'reminder', 'post', 'chat', 'account', 'claim'); exception when duplicate_object then null; end $$;
do $$ begin create type public.verification_decision as enum ('approve', 'review', 'reject'); exception when duplicate_object then null; end $$;
do $$ begin create type public.verification_outcome as enum ('pending', 'approved', 'rejected'); exception when duplicate_object then null; end $$;
do $$ begin create type public.push_kind as enum ('fcm', 'webpush', 'expo'); exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- الأفراد والحسابات
-- قائمة البالغين. id = رقم القائمة الأصلية (والجديد يأخذ التالي)
create table if not exists public.members (
  id int primary key check (id > 0),
  full_name text not null check (length(btrim(full_name)) > 0),
  father_id int references public.members (id) on delete set null,
  branch public.branch_key not null,
  status public.member_status not null default 'active',
  -- ١ حصة كاملة، ٠٫٥ نصف، ٠ معفى دائماً (منزلتان عشريتان كحد أقصى — مثل dues.ts)
  default_weight numeric(5, 2) not null default 1 check (default_weight >= 0 and default_weight <= 100),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  check (father_id is null or father_id <> id)
);
create index if not exists members_father_idx on public.members (father_id);
create index if not exists members_branch_idx on public.members (branch);

-- ملاحظات المسؤول على الفرد: جدول منفصل حتى لا تصل للفرد العادي أبداً (RLS على الصف كله)
create table if not exists public.member_notes (
  member_id int primary key references public.members (id) on delete cascade,
  notes text not null,
  updated_at timestamptz not null default now()
);

-- حساب التطبيق (يُنشأ تلقائياً عند إنشاء مستخدم في auth.users — انظر handle_new_user)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  member_id int references public.members (id) on delete restrict,
  role public.app_role not null default 'member',
  display_name text not null default '',
  phone text not null unique check (phone ~ '^07[3-9][0-9]{8}$'),
  avatar_url text,
  status public.account_status not null default 'pending',
  prefs jsonb not null default '{}'::jsonb,
  app_version text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
-- فرد واحد = حساب واحد (المعتمد أو الموقوف يحجز الفرد)
create unique index if not exists profiles_member_once on public.profiles (member_id)
  where member_id is not null and status in ('approved', 'blocked');
create index if not exists profiles_status_idx on public.profiles (status);
create index if not exists profiles_role_idx on public.profiles (role);

-- نطاق مسؤول الأسرة (فروع)
create table if not exists public.collector_scopes (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  branch public.branch_key not null,
  primary key (profile_id, branch)
);

-- طلبات التسجيل بالهوية. card_fields: الاسم/الأب/الجد/اللقب فقط — القيد يمنع حفظ أي حقل آخر (كالرقم الوطني)
create table if not exists public.id_verifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  typed_name text not null,
  card_fields jsonb check (
    card_fields is null or (
      jsonb_typeof(card_fields) = 'object'
      and (card_fields - array['first', 'father', 'grandfather', 'surname']) = '{}'::jsonb
    )
  ),
  decision public.verification_decision not null,
  reasons text[] not null default '{}',
  candidate_ids int[] not null default '{}',
  member_id int references public.members (id) on delete set null,
  card_key text,
  face_url text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  outcome public.verification_outcome not null default 'pending',
  reject_note text,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists id_verifications_profile_idx on public.id_verifications (profile_id);
create index if not exists id_verifications_outcome_idx on public.id_verifications (outcome, created_at desc);

-- قراءات الهوية التي كتبتها دالة id-read (بصلاحية الخادم) — يعود للتطبيق «رمز قراءة» عشوائي يرسله مع التسجيل.
-- register_profile يعتمد على هذه القراءة وحدها — لا على الحقول التي يرسلها التطبيق — فلا يستطيع أحد
-- ادعاء هوية غيره بتعديل الطلب. الرمز يُستعمل مرة واحدة وينتهي بعد ساعتين.
create table if not exists private.id_reads (
  token uuid primary key default gen_random_uuid(),
  card jsonb check (
    card is null or (jsonb_typeof(card) = 'object' and (card - array['first', 'father', 'grandfather', 'surname']) = '{}'::jsonb)
  ),
  created_at timestamptz not null default now()
);

-- حدّ الطلبات للدوال المفتوحة قبل الدخول (مثل id-read): مفتاح (عنوان IP) ← عدد في نافذة زمنية
create table if not exists private.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits int not null default 0
);

-- ---------------------------------------------------------------- المال
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  body text not null default '',
  mode public.event_mode not null,
  method public.event_method not null default 'exact',
  amount bigint not null check (amount > 0 and amount <= 9007199254740991),
  step bigint not null default 250 check (step > 0 and step <= 9007199254740991),
  deadline timestamptz,
  status public.event_status not null default 'draft',
  beneficiary text,
  confidential boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  published_at timestamptz,
  surplus bigint not null default 0 check (surplus >= 0),
  check ((status = 'draft') = (published_at is null) or status = 'cancelled')
);
create index if not exists events_status_idx on public.events (status, published_at);

-- الحصص: تُكتب عند النشر فقط (publish_event)، ولا تُعدّل ولا تُحذف (مشغّل)
create table if not exists public.event_dues (
  event_id uuid not null references public.events (id) on delete restrict,
  member_id int not null references public.members (id) on delete restrict,
  weight numeric(5, 2) not null check (weight >= 0 and weight <= 100),
  amount bigint not null check (amount >= 0),
  exempt_reason text,
  -- ترتيب المشارك كما أُرسل للنشر (التعادل في التوزيع لمن ترتيبه أسبق)
  position int not null default 0,
  primary key (event_id, member_id)
);
create index if not exists event_dues_member_idx on public.event_dues (member_id);

-- الدفعات: للإضافة فقط. التصحيح بقيد عكسي (reverses_id) — قيد عكسي واحد لكل دفعة (unique)
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  member_id int not null references public.members (id) on delete restrict,
  event_id uuid references public.events (id) on delete restrict,
  amount bigint not null check (amount > 0 and amount <= 9007199254740991),
  method public.payment_method not null default 'cash',
  received_by uuid not null references public.profiles (id) on delete restrict,
  receipt_no bigint not null unique check (receipt_no > 0),
  note text,
  reverses_id uuid unique references public.payments (id) on delete restrict,
  -- معرّف محلي من صندوق الصادر في التطبيق (يمنع التكرار عند إعادة الإرسال)
  client_id text unique check (client_id is null or length(client_id) between 1 and 100),
  created_at timestamptz not null default clock_timestamp(),
  check (reverses_id is null or reverses_id <> id)
);
create index if not exists payments_member_idx on public.payments (member_id, created_at desc);
create index if not exists payments_event_idx on public.payments (event_id);

-- عداد الوصولات: صف واحد يُقفل عند كل دفعة ← أرقام متتالية بلا فجوات (التسلسل sequence قد يترك فجوات)
create table if not exists private.counters (
  name text primary key,
  value bigint not null default 0 check (value >= 0)
);
insert into private.counters (name, value) values ('receipt', 0) on conflict (name) do nothing;

-- «دفعتُ» من الفرد — ينتظر تأكيد المستلم. تبليغ واحد معلّق لكل (فرد، مناسبة)
create table if not exists public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  member_id int not null references public.members (id) on delete restrict,
  event_id uuid references public.events (id) on delete restrict,
  amount bigint not null check (amount > 0 and amount <= 9007199254740991),
  to_profile_id uuid references public.profiles (id) on delete set null,
  note text,
  status public.claim_status not null default 'pending',
  created_at timestamptz not null default clock_timestamp(),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  payment_id uuid references public.payments (id) on delete restrict
);
create unique index if not exists payment_claims_one_pending on public.payment_claims
  (member_id, coalesce(event_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'pending';
create index if not exists payment_claims_status_idx on public.payment_claims (status, created_at desc);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  amount bigint not null check (amount > 0 and amount <= 9007199254740991),
  event_id uuid references public.events (id) on delete restrict,
  description text not null check (length(btrim(description)) > 0),
  spent_by uuid not null references public.profiles (id) on delete restrict,
  attachment_key text,
  created_at timestamptz not null default clock_timestamp()
);

-- ---------------------------------------------------------------- الأخبار والتواصل
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  kind public.post_kind not null default 'announcement',
  title text not null check (length(btrim(title)) > 0),
  body text not null default '',
  place text,
  starts_at timestamptz,
  ends_at timestamptz,
  event_id uuid references public.events (id) on delete set null,
  pinned boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists posts_order_idx on public.posts (pinned desc, created_at desc);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind public.conversation_kind not null,
  title text not null default '',
  branch public.branch_key,
  read_only boolean not null default false,
  -- محادثات النظام الثابتة: announcements, tribe, branch:<key>
  slug text unique,
  -- محادثة خاصة واحدة لكل شخصين: «أصغر:أكبر»
  direct_key text unique,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  check ((kind = 'branch') = (branch is not null)),
  check ((kind = 'direct') = (direct_key is not null))
);

-- أعضاء المجموعات والخاص (العشيرة والفرع يُحسبون من الفرع)
create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('member', 'admin')),
  joined_at timestamptz not null default now(),
  primary key (conversation_id, profile_id)
);
create index if not exists conversation_members_profile_idx on public.conversation_members (profile_id);

-- آخر قراءة لكل شخص في كل محادثة (لكل الأنواع)
create table if not exists public.conversation_reads (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default clock_timestamp(),
  last_delivered_at timestamptz,
  primary key (conversation_id, profile_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  kind public.message_kind not null default 'text',
  body text not null default '' check (length(body) <= 4000),
  media_url text,
  duration_ms int check (duration_ms is null or duration_ms >= 0),
  reply_to_id uuid references public.messages (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index if not exists messages_conv_idx on public.messages (conversation_id, created_at desc);

-- تفاعل واحد لكل شخص على كل رسالة
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (length(emoji) between 1 and 16),
  created_at timestamptz not null default clock_timestamp(),
  primary key (message_id, profile_id)
);

-- ---------------------------------------------------------------- الإشعارات والنظام
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind public.notification_kind not null,
  title text not null,
  body text not null default '',
  link text,
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz
);
create index if not exists notifications_profile_idx on public.notifications (profile_id, created_at desc);

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind public.push_kind not null,
  -- fcm/expo: الرمز؛ webpush: اشتراك المتصفح بصيغة JSON
  token text not null unique check (length(token) between 1 and 4000),
  platform text,
  device text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_tokens_profile_idx on public.push_tokens (profile_id);

-- الإعدادات: صف واحد (id = 1)
create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  default_step bigint not null default 250 check (default_step > 0),
  auto_approve_exact boolean not null default true,
  id_retention_days int not null default 0 check (id_retention_days >= 0),
  reminder_every_days int not null default 7 check (reminder_every_days >= 0),
  show_collected_percent boolean not null default true,
  contact_phone text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- سجل العمليات: للإضافة فقط (مشغّل)
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  summary text not null,
  target text,
  details jsonb,
  at timestamptz not null default clock_timestamp()
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);

-- نسخ التطبيق المنشورة (يكتبها سير عمل النشر بصلاحية الخادم)
create table if not exists public.app_versions (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('android', 'ios', 'web')),
  version text not null,
  runtime_version text,
  url text,
  notes text,
  mandatory boolean not null default false,
  created_at timestamptz not null default now(),
  unique (platform, version)
);

-- نبضات التغيير (بديل آمن لبث الجداول الحساسة عبر Realtime): صف لكل موضوع يتحدث عند أي تغيير،
-- فيعيد التطبيق التحميل دون أن يمر أي سطر من بيانات غيره عبر القناة.
create table if not exists public.change_ticks (
  topic text primary key,
  at timestamptz not null default clock_timestamp(),
  n bigint not null default 0
);

-- محادثات النظام الثابتة: الإعلانات، العشيرة، والفروع الأربعة (القرار ١١)
insert into public.conversations (kind, title, branch, read_only, slug) values
  ('announcements', 'إعلانات الشيخ', null, true, 'announcements'),
  ('tribe', 'البو عمر', null, false, 'tribe'),
  ('branch', 'ذرية الحاج خليل', 'khalil', false, 'branch:khalil'),
  ('branch', 'ذرية الحاج قاسم', 'qasim', false, 'branch:qasim'),
  ('branch', 'ذرية سلطان', 'sultan', false, 'branch:sultan'),
  ('branch', 'ذرية خلف', 'khalaf', false, 'branch:khalaf')
on conflict (slug) do nothing;
