-- =============================================================================
-- البو عمر — ٣: RLS على كل جدول، ومنع تعديل المال، ونبضات التغيير، وإنشاء الحساب تلقائياً
-- القاعدة: القراءة بسياسات RLS؛ كل كتابة تمر بدوال RPC (security definer) تتحقق وتسجّل —
-- لا سياسة insert/update/delete لأي دور، وتُسحب صلاحيات الكتابة المباشرة في ملف الصلاحيات (٠٨).
-- آمن لإعادة التشغيل.
-- =============================================================================

-- ---------------------------------------------------------------- تفعيل RLS على كل الجداول
do $$
declare t text;
begin
  foreach t in array array[
    'members', 'member_notes', 'profiles', 'collector_scopes', 'id_verifications', 'events', 'event_dues', 'payments',
    'payment_claims', 'expenses', 'posts', 'conversations', 'conversation_members', 'conversation_reads', 'messages',
    'message_reactions', 'notifications', 'push_tokens', 'app_settings', 'audit_log', 'app_versions', 'change_ticks'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- سياسات القراءة
drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using ((select public.is_approved()));

-- ملاحظات المسؤول: المسؤولون، ومسؤول الأسرة لأسرته فقط
drop policy if exists member_notes_read on public.member_notes;
create policy member_notes_read on public.member_notes for select to authenticated
  using ((select public.is_staff()) or ((select public.my_role()) = 'collector' and public.in_scope(member_id)));

-- الحسابات: حسابي، والمسؤولون الكل (الدليل العام عبر directory() بلا أرقام الهواتف)
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists collector_scopes_read on public.collector_scopes;
create policy collector_scopes_read on public.collector_scopes for select to authenticated
  using (profile_id = (select auth.uid()) or (select public.is_staff()));

-- طلب التسجيل: صاحبه، والمسؤولون
drop policy if exists id_verifications_read on public.id_verifications;
create policy id_verifications_read on public.id_verifications for select to authenticated
  using (profile_id = (select auth.uid()) or (select public.is_staff()));

-- المناسبات: الجدول للمسؤولين فقط. الأفراد يقرؤونها عبر list_events() التي تخفي المسودات
-- وتفاصيل المناسبات السرية (النص والمستفيد).
drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated using ((select public.is_staff()));

-- المال: الفرد يرى ما عليه هو فقط؛ مسؤول الأسرة أسرته؛ المسؤولون الكل
drop policy if exists event_dues_read on public.event_dues;
create policy event_dues_read on public.event_dues for select to authenticated using (public.can_see_member(member_id));

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated using (public.can_see_member(member_id));

drop policy if exists payment_claims_read on public.payment_claims;
create policy payment_claims_read on public.payment_claims for select to authenticated using (public.can_see_member(member_id));

drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses for select to authenticated using ((select public.is_staff()));

drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts for select to authenticated using ((select public.is_approved()));

drop policy if exists conversations_read on public.conversations;
create policy conversations_read on public.conversations for select to authenticated using (public.can_see_conversation(id));

drop policy if exists conversation_members_read on public.conversation_members;
create policy conversation_members_read on public.conversation_members for select to authenticated
  using (public.can_see_conversation(conversation_id));

drop policy if exists conversation_reads_read on public.conversation_reads;
create policy conversation_reads_read on public.conversation_reads for select to authenticated
  using (profile_id = (select auth.uid()));

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated using (public.can_see_conversation(conversation_id));

drop policy if exists message_reactions_read on public.message_reactions;
create policy message_reactions_read on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.can_see_conversation(m.conversation_id)));

drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for select to authenticated using (profile_id = (select auth.uid()));

drop policy if exists push_tokens_read on public.push_tokens;
create policy push_tokens_read on public.push_tokens for select to authenticated using (profile_id = (select auth.uid()));

drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select to authenticated using ((select public.is_approved()));

drop policy if exists audit_log_read on public.audit_log;
create policy audit_log_read on public.audit_log for select to authenticated using ((select public.is_staff()));

drop policy if exists app_versions_read on public.app_versions;
create policy app_versions_read on public.app_versions for select to anon, authenticated using (true);

drop policy if exists change_ticks_read on public.change_ticks;
create policy change_ticks_read on public.change_ticks for select to authenticated using (auth.uid() is not null);

-- ---------------------------------------------------------------- المال لا يُعدّل ولا يُحذف (حتى بصلاحية الخادم)
create or replace function private.forbid_change() returns trigger
language plpgsql as $$
begin
  raise exception using errcode = 'AO409', message = 'السجل المالي لا يُعدّل ولا يُحذف — صحّح بقيد عكسي', hint = 'conflict';
end $$;

do $$
declare t text;
begin
  foreach t in array array['payments', 'event_dues', 'audit_log'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_append_only', t);
    execute format('create trigger %I before update or delete on public.%I for each row execute function private.forbid_change()', t || '_append_only', t);
    execute format('drop trigger if exists %I on public.%I', t || '_no_truncate', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function private.forbid_change()', t || '_no_truncate', t);
  end loop;
end $$;

-- القيد العكسي: يطابق الأصل تماماً، والأصل ليس قيداً عكسياً (لا عكس للعكس). الإلغاء مرة واحدة يضمنه unique(reverses_id)
create or replace function private.check_reversal() returns trigger
language plpgsql as $$
declare o public.payments;
begin
  if new.reverses_id is null then return new; end if;
  select * into o from public.payments where id = new.reverses_id;
  if not found then
    raise exception using errcode = 'AO404', message = 'الدفعة غير موجودة', hint = 'not_found';
  end if;
  if o.reverses_id is not null then
    raise exception using errcode = 'AO409', message = 'هذا قيد عكسي أصلاً', hint = 'conflict';
  end if;
  if o.member_id <> new.member_id or o.event_id is distinct from new.event_id or o.amount <> new.amount then
    raise exception using errcode = 'AO422', message = 'القيد العكسي يجب أن يطابق الدفعة الأصلية', hint = 'invalid';
  end if;
  return new;
end $$;
drop trigger if exists payments_check_reversal on public.payments;
create trigger payments_check_reversal before insert on public.payments for each row execute function private.check_reversal();

-- الحصص تُكتب لمناسبة منشورة للتو فقط (من publish_event)
create or replace function private.check_due_insert() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from public.events where id = new.event_id and status = 'draft') then
    raise exception using errcode = 'AO409', message = 'الحصص تُكتب عند النشر فقط', hint = 'conflict';
  end if;
  return new;
end $$;
drop trigger if exists event_dues_on_publish on public.event_dues;
create trigger event_dues_on_publish before insert on public.event_dues for each row execute function private.check_due_insert();

-- ---------------------------------------------------------------- نبضات التغيير
create or replace function private.tick() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.change_ticks (topic, at, n) values (tg_argv[0], clock_timestamp(), 1)
  on conflict (topic) do update set at = clock_timestamp(), n = public.change_ticks.n + 1;
  return null;
end $$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('members', 'members', 'insert or update or delete'),
    ('member_notes', 'members', 'insert or update or delete'),
    -- آخر ظهور ونسخة التطبيق لا تُطلق إعادة تحميل عند الجميع
    ('profiles', 'profiles', 'insert or delete or update of role, status, member_id, display_name, avatar_url, phone'),
    ('collector_scopes', 'profiles', 'insert or update or delete'),
    ('events', 'events', 'insert or update or delete'),
    ('event_dues', 'events', 'insert'),
    ('payments', 'payments', 'insert'),
    ('payment_claims', 'claims', 'insert or update or delete'),
    ('posts', 'posts', 'insert or update or delete'),
    ('id_verifications', 'verifications', 'insert or update or delete'),
    ('app_settings', 'settings', 'insert or update'),
    ('expenses', 'expenses', 'insert or update or delete')
  ) as t(tbl, topic, ev) loop
    execute format('drop trigger if exists %I on public.%I', 'tick_' || r.tbl, r.tbl);
    execute format('create trigger %I after %s on public.%I for each statement execute function private.tick(%L)',
      'tick_' || r.tbl, r.ev, r.tbl, r.topic);
  end loop;
end $$;

-- ---------------------------------------------------------------- إنشاء الحساب عند التسجيل في Auth
-- الدخول برقم الهاتف + الرمز: البريد الاصطناعي <07XXXXXXXXX>@albuomar.local وكلمة السر مشتقة من الرمز.
-- أي بريد آخر يُرفض (لا تسجيل من خارج التطبيق).
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := lower(split_part(coalesce(new.email, ''), '@', 1));
begin
  if lower(coalesce(new.email, '')) not like '%@albuomar.local' or v_phone !~ '^07[3-9][0-9]{8}$' then
    raise exception using errcode = 'AO422', message = 'التسجيل برقم الهاتف من التطبيق فقط', hint = 'invalid';
  end if;
  insert into public.profiles (id, phone, display_name)
  values (new.id, v_phone, left(btrim(coalesce(new.raw_user_meta_data ->> 'typed_name', '')), 120))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();
