-- =============================================================================
-- البو عمر — ٥: الجلسة، التسجيل بالهوية، الأفراد، الحسابات والأدوار، الإعدادات، السجل
-- آمن لإعادة التشغيل.
-- =============================================================================

-- ---------------------------------------------------------------- الجلسة
-- {profile, member, scope}: scope = 'all' للمسؤولين، فروع لمسؤول الأسرة، null للفرد. null إن لم يُسجَّل الدخول
create or replace function public.my_session() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
  m jsonb;
  staff boolean;
begin
  if auth.uid() is null then return null; end if;
  select * into p from public.profiles where id = auth.uid();
  if not found then return null; end if;
  staff := p.status = 'approved' and p.role in ('owner', 'admin', 'treasurer');
  select to_jsonb(x) || jsonb_build_object('notes', case when staff then (select notes from public.member_notes where member_id = x.id) end)
    into m from public.members x where x.id = p.member_id;
  return jsonb_build_object(
    'profile', to_jsonb(p),
    'member', m,
    'scope', case
      when p.status <> 'approved' then null
      when staff then to_jsonb('all'::text)
      when p.role = 'collector' then coalesce((select jsonb_agg(branch order by branch) from public.collector_scopes where profile_id = p.id), '[]'::jsonb)
      else null end);
end $$;

-- آخر ظهور ونسخة التطبيق (عند فتح التطبيق)
create or replace function public.touch_profile(p_app_version text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := private.me();
begin
  update public.profiles set last_seen_at = now(), app_version = coalesce(left(p_app_version, 40), app_version) where id = me.id;
end $$;

create or replace function public.update_my_avatar(p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := private.approved();
begin
  update public.profiles set avatar_url = nullif(btrim(coalesce(p_url, '')), '') where id = me.id;
end $$;

-- ---------------------------------------------------------------- التسجيل بالهوية
-- يُستدعى بعد auth.signUp مباشرة (الحساب أُنشئ «بانتظار الموافقة» بالمشغّل). القرار يُحسب هنا في الخادم:
-- الهوية المعتمدة هي ما قرأته دالة id-read وحفظته في private.id_reads (p_read_token) — لا ما يرسله التطبيق.
-- مطابق تماماً + القبول التلقائي مفعّل ← يُعتمد ويُربط بالفرد فوراً؛ وإلا ← مراجعة المسؤول.
create or replace function public.register_profile(p_typed_name text, p_face_url text default null, p_card_key text default null,
  p_read_token uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.me();
  v_card jsonb;
  v jsonb;
  v_auto boolean;
  v_member public.members;
  v_ver public.id_verifications;
  t uuid;
  v_typed text := regexp_replace(btrim(coalesce(p_typed_name, '')), '\s+', ' ', 'g');
begin
  if me.status <> 'pending' or exists (select 1 from public.id_verifications where profile_id = me.id) then
    perform private.fail('conflict', 'هذا الرقم مسجّل مسبقاً. استعمل «لدي حساب».');
  end if;
  if p_card_key is not null and p_card_key not like me.id::text || '/%' then
    perform private.fail('invalid', 'مسار صورة الهوية غير صحيح');
  end if;
  if p_read_token is not null then
    delete from private.id_reads where token = p_read_token and created_at > now() - interval '2 hours' returning card into v_card;
  end if;
  v := private.verify_registration(v_typed, v_card);
  if v -> 'reasons' ? 'typed_incomplete' then perform private.fail('invalid', 'اكتب اسمك الثلاثي كاملاً'); end if;
  v_auto := v ->> 'decision' = 'approve' and coalesce((select auto_approve_exact from public.app_settings where id = 1), false);
  if v_auto then
    select * into v_member from public.members where id = (v ->> 'member_no')::int;
    update public.profiles set member_id = v_member.id, display_name = v_member.full_name, status = 'approved',
      avatar_url = nullif(p_face_url, ''), last_seen_at = now()
    where id = me.id returning * into me;
  else
    update public.profiles set display_name = v_typed, last_seen_at = now() where id = me.id returning * into me;
  end if;
  insert into public.id_verifications (profile_id, typed_name, card_fields, decision, reasons, candidate_ids, member_id,
    card_key, face_url, reviewed_at, outcome)
  values (me.id, v_typed, v_card, (v ->> 'decision')::public.verification_decision,
    array(select jsonb_array_elements_text(v -> 'reasons')),
    array(select (c ->> 'no')::int from jsonb_array_elements(v -> 'candidates') c),
    (v ->> 'member_no')::int, p_card_key, nullif(p_face_url, ''),
    case when v_auto then clock_timestamp() end, case when v_auto then 'approved' else 'pending' end::public.verification_outcome)
  returning * into v_ver;
  if v_auto then
    perform private.notify(me.id, 'account', 'أهلاً بك في البو عمر', 'تم التحقق من هويتك وتفعيل حسابك.', '/');
  else
    for t in select id from public.profiles where role in ('owner', 'admin', 'treasurer') and status = 'approved' loop
      perform private.notify(t, 'account', 'طلب تسجيل جديد', me.display_name || ' ينتظر المراجعة', '/requests');
    end loop;
  end if;
  perform private.audit('account.register',
    case when v_auto then 'سجّل وقُبل تلقائياً' else 'طلب تسجيل' end || ': ' || me.display_name, me.id::text);
  return jsonb_build_object('profile', to_jsonb(me), 'verification', to_jsonb(v_ver));
end $$;

-- طلبي الأخير (بلا مسار صورة الهوية)
-- (setof: صف واحد أو لا شيء — أوضح لـ PostgREST من صف null)
create or replace function public.my_verification() returns setof public.id_verifications
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles := private.me();
  v public.id_verifications;
begin
  select * into v from public.id_verifications where profile_id = me.id order by created_at desc limit 1;
  if not found then return; end if;
  v.card_key := null;
  return next v;
end $$;

create or replace function public.list_verifications() returns setof public.id_verifications
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.staff();
  return query select * from public.id_verifications order by (outcome <> 'pending'), created_at desc;
end $$;

create or replace function public.decide_verification(p_id uuid, p_approve boolean, p_member_id int default null, p_note text default null)
returns public.id_verifications
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  v public.id_verifications;
  p public.profiles;
  m public.members;
begin
  select * into v from public.id_verifications where id = p_id for update;
  if not found then perform private.fail('not_found', 'الطلب غير موجود'); end if;
  if v.outcome <> 'pending' then perform private.fail('conflict', 'عولج هذا الطلب مسبقاً'); end if;
  select * into p from public.profiles where id = v.profile_id for update;
  if p_approve then
    select * into m from public.members where id = coalesce(p_member_id, v.member_id);
    if not found then perform private.fail('invalid', 'اختر الفرد من القائمة'); end if;
    if exists (select 1 from public.profiles x where x.member_id = m.id and x.status in ('approved', 'blocked') and x.id <> p.id) then
      perform private.fail('conflict', m.full_name || ' مرتبط بحساب آخر');
    end if;
    update public.profiles set member_id = m.id, display_name = m.full_name, status = 'approved', avatar_url = v.face_url where id = p.id;
    update public.id_verifications set member_id = m.id, outcome = 'approved', reviewed_by = me.id, reviewed_at = clock_timestamp()
      where id = v.id returning * into v;
    perform private.notify(p.id, 'account', 'تم قبول حسابك', 'أهلاً بك في تطبيق البو عمر.', '/');
  else
    update public.profiles set status = 'rejected' where id = p.id;
    update public.id_verifications set outcome = 'rejected', reject_note = nullif(btrim(coalesce(p_note, '')), ''),
      reviewed_by = me.id, reviewed_at = clock_timestamp()
      where id = v.id returning * into v;
    perform private.notify(p.id, 'account', 'لم يُقبل طلبك', coalesce(v.reject_note, 'تواصل مع المسؤول.'), null);
  end if;
  perform private.audit('verification.decide', case when p_approve then 'قبل' else 'رفض' end || ' طلب ' || v.typed_name, v.id::text);
  return v;
end $$;

-- ---------------------------------------------------------------- الأفراد
-- الكل يرى الاسم والفرع والأب. الملاحظات: المسؤولون، ومسؤول الأسرة لأسرته فقط
create or replace function public.list_members()
returns table (id int, full_name text, father_id int, branch public.branch_key, status public.member_status,
  default_weight numeric, sort_order int, notes text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  staff boolean := me.role in ('owner', 'admin', 'treasurer');
begin
  return query
    select m.id, m.full_name, m.father_id, m.branch, m.status, m.default_weight, m.sort_order,
      case when staff or (me.role = 'collector' and exists (select 1 from public.collector_scopes s where s.profile_id = me.id and s.branch = m.branch))
        then n.notes end,
      m.created_at
    from public.members m left join public.member_notes n on n.member_id = m.id
    order by m.sort_order, m.id;
end $$;

create or replace function private.clean_name(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')
$$;

create or replace function private.check_weight(p numeric) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p < 0 or p > 100 or p * 100 <> trunc(p * 100) then perform private.fail('invalid', 'الوزن غير صحيح'); end if;
  return p;
end $$;

create or replace function public.add_member(p_full_name text, p_father_id int, p_branch public.branch_key,
  p_default_weight numeric default 1, p_notes text default null)
returns setof public.members
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  v_name text := private.clean_name(p_full_name);
  v_after int;
  m public.members;
begin
  lock table public.members in share row exclusive mode;
  if coalesce(array_length(private.name_tokens(v_name), 1), 0) < 3 then perform private.fail('invalid', 'اكتب الاسم الثلاثي كاملاً'); end if;
  if exists (select 1 from public.members where full_name = v_name and status <> 'inactive') then perform private.fail('conflict', 'هذا الاسم موجود مسبقاً'); end if;
  if p_father_id is not null and not exists (select 1 from public.members where id = p_father_id) then perform private.fail('invalid', 'الأب غير موجود في القائمة'); end if;
  if p_branch is null then perform private.fail('invalid', 'اختر الفرع'); end if;
  -- يوضع بعد آخر فرد من أسرته (أو آخر فرعه) ليبقى ترتيب الأسر
  select max(sort_order) into v_after from public.members
    where case when p_father_id is not null then father_id = p_father_id or id = p_father_id else branch = p_branch end;
  if v_after is null then select coalesce(max(sort_order), 0) into v_after from public.members; end if;
  update public.members set sort_order = sort_order + 1 where sort_order > v_after;
  insert into public.members (id, full_name, father_id, branch, default_weight, sort_order)
  values ((select coalesce(max(id), 0) + 1 from public.members), v_name, p_father_id, p_branch,
    private.check_weight(coalesce(p_default_weight, 1)), v_after + 1)
  returning * into m;
  if nullif(btrim(coalesce(p_notes, '')), '') is not null then
    insert into public.member_notes (member_id, notes) values (m.id, btrim(p_notes));
  end if;
  perform private.audit('member.add', 'أضاف بالغاً جديداً: ' || v_name, m.id::text);
  return next m;
end $$;

-- p_patch بأسماء النموذج: fullName, fatherId, branch, defaultWeight, notes, status (المفتاح الغائب = بلا تغيير)
create or replace function public.update_member(p_id int, p_patch jsonb) returns setof public.members
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  m public.members;
  v_name text;
begin
  select * into m from public.members where id = p_id for update;
  if not found then perform private.fail('not_found', 'الفرد غير موجود'); end if;
  if p_patch ? 'fatherId' and (p_patch ->> 'fatherId')::int = p_id then perform private.fail('invalid', 'لا يكون الفرد أباً لنفسه'); end if;
  if p_patch ? 'fatherId' and p_patch ->> 'fatherId' is not null
     and not exists (select 1 from public.members where id = (p_patch ->> 'fatherId')::int) then
    perform private.fail('invalid', 'الأب غير موجود في القائمة');
  end if;
  if p_patch ? 'fullName' then
    v_name := private.clean_name(p_patch ->> 'fullName');
    if coalesce(array_length(private.name_tokens(v_name), 1), 0) < 3 then perform private.fail('invalid', 'اكتب الاسم الثلاثي كاملاً'); end if;
  end if;
  update public.members set
    full_name = coalesce(v_name, full_name),
    father_id = case when p_patch ? 'fatherId' then (p_patch ->> 'fatherId')::int else father_id end,
    branch = coalesce(nullif(p_patch ->> 'branch', '')::public.branch_key, branch),
    default_weight = case when p_patch ? 'defaultWeight' then private.check_weight((p_patch ->> 'defaultWeight')::numeric) else default_weight end,
    status = coalesce(nullif(p_patch ->> 'status', '')::public.member_status, status)
  where id = p_id returning * into m;
  if p_patch ? 'notes' then
    if nullif(btrim(coalesce(p_patch ->> 'notes', '')), '') is null then
      delete from public.member_notes where member_id = p_id;
    else
      insert into public.member_notes (member_id, notes) values (p_id, btrim(p_patch ->> 'notes'))
      on conflict (member_id) do update set notes = excluded.notes, updated_at = now();
    end if;
  end if;
  perform private.audit('member.update', 'عدّل بيانات ' || m.full_name, p_id::text);
  return next m;
end $$;

-- صورة الوجه لكل فرد مسجّل معتمد
create or replace function public.member_avatars() returns table (member_id int, avatar_url text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.approved();
  return query select p.member_id, p.avatar_url from public.profiles p
    where p.member_id is not null and p.avatar_url is not null and p.status = 'approved';
end $$;

-- ---------------------------------------------------------------- الحسابات والأدوار
create or replace function public.list_profiles() returns setof public.profiles
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.staff();
  return query select * from public.profiles order by created_at;
end $$;

-- دليل الدردشة: الأسماء والصور فقط (بلا أرقام هواتف)
create or replace function public.directory()
returns table (id uuid, member_id int, display_name text, avatar_url text, role public.app_role)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.approved();
  return query select p.id, p.member_id, p.display_name, p.avatar_url, p.role from public.profiles p
    where p.status = 'approved' order by p.display_name;
end $$;

create or replace function public.set_role(p_profile uuid, p_role public.app_role, p_branches public.branch_key[] default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  p public.profiles;
begin
  select * into p from public.profiles where id = p_profile for update;
  if not found then perform private.fail('not_found', 'الحساب غير موجود'); end if;
  if (p_role = 'owner' or p.role = 'owner') and me.role <> 'owner' then perform private.fail('forbidden', 'دور الشيخ يغيّره الشيخ فقط'); end if;
  if (p_role = 'admin' or p.role = 'admin') and me.role not in ('owner', 'admin') then perform private.fail('forbidden', 'دور المدير يغيّره الشيخ أو مدير'); end if;
  if p.id = me.id and p_role <> me.role then perform private.fail('forbidden', 'لا يمكنك تغيير دورك بنفسك'); end if;
  update public.profiles set role = p_role where id = p.id;
  if p_role = 'collector' then
    if p_branches is not null then
      delete from public.collector_scopes where profile_id = p.id;
      insert into public.collector_scopes (profile_id, branch) select p.id, b from unnest(p_branches) b on conflict do nothing;
    end if;
  else
    delete from public.collector_scopes where profile_id = p.id;
  end if;
  perform private.audit('profile.role', 'جعل ' || p.display_name || ': ' || p_role::text, p.id::text,
    jsonb_build_object('role', p_role, 'branches', p_branches));
end $$;

create or replace function public.set_account_status(p_profile uuid, p_status public.account_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  p public.profiles;
begin
  select * into p from public.profiles where id = p_profile for update;
  if not found then perform private.fail('not_found', 'الحساب غير موجود'); end if;
  if p.id = me.id then perform private.fail('forbidden', 'لا يمكنك تغيير حالة حسابك'); end if;
  if p.role = 'owner' and me.role <> 'owner' then perform private.fail('forbidden', 'لا يمكن إيقاف حساب الشيخ'); end if;
  update public.profiles set status = p_status where id = p.id;
  perform private.audit('profile.status',
    case when p_status = 'blocked' then 'أوقف' else 'غيّر حالة' end || ' حساب ' || p.display_name, p.id::text,
    jsonb_build_object('status', p_status));
end $$;

-- ---------------------------------------------------------------- الإعدادات والسجل
-- p_patch بأسماء النموذج: defaultStep, autoApproveExact, idRetentionDays, reminderEveryDays, showCollectedPercent, contactPhone
create or replace function public.update_settings(p_patch jsonb) returns public.app_settings
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  s public.app_settings;
begin
  if me.role not in ('owner', 'admin') then
    if me.role = 'treasurer' then perform private.fail('forbidden', 'الإعدادات للشيخ والمدير'); end if;
    perform private.fail('forbidden', 'هذه العملية للمسؤولين فقط');
  end if;
  if p_patch ? 'defaultStep' then perform private.json_amount(p_patch, 'defaultStep', 'فئة التقريب غير صحيحة'); end if;
  if p_patch ? 'idRetentionDays' and coalesce((p_patch ->> 'idRetentionDays')::numeric, -1) < 0 then perform private.fail('invalid', 'المدة غير صحيحة'); end if;
  if p_patch ? 'reminderEveryDays' and coalesce((p_patch ->> 'reminderEveryDays')::numeric, -1) < 0 then perform private.fail('invalid', 'المدة غير صحيحة'); end if;
  update public.app_settings set
    default_step = coalesce((p_patch ->> 'defaultStep')::bigint, default_step),
    auto_approve_exact = coalesce((p_patch ->> 'autoApproveExact')::boolean, auto_approve_exact),
    id_retention_days = coalesce((p_patch ->> 'idRetentionDays')::int, id_retention_days),
    reminder_every_days = coalesce((p_patch ->> 'reminderEveryDays')::int, reminder_every_days),
    show_collected_percent = coalesce((p_patch ->> 'showCollectedPercent')::boolean, show_collected_percent),
    contact_phone = coalesce(p_patch ->> 'contactPhone', contact_phone),
    updated_at = now(), updated_by = me.id
  where id = 1 returning * into s;
  perform private.audit('settings.update', 'عدّل الإعدادات', null, p_patch);
  return s;
end $$;

create or replace function public.list_audit(p_limit int default 500) returns setof public.audit_log
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.staff();
  return query select * from public.audit_log order by at desc limit least(greatest(coalesce(p_limit, 500), 1), 5000);
end $$;

-- ---------------------------------------------------------------- دوال لصلاحية الخادم فقط (service_role — تُسحب من authenticated في ٠٨)
-- id-read يحفظ قراءة الهوية هنا (الاسم/الأب/الجد/اللقب فقط — القيد يرفض غيرها) ويعيد رمز القراءة للتطبيق
create or replace function public.save_id_read(p_card jsonb) returns uuid
language sql security definer set search_path = '' as $$
  delete from private.id_reads where created_at < now() - interval '1 day';
  insert into private.id_reads (card) values (p_card) returning token
$$;

-- حدّ الطلبات: true = مسموح. (p_limit طلباً كل p_window_seconds ثانية لكل مفتاح)
create or replace function public.hit_rate_limit(p_key text, p_limit int, p_window_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into private.rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into n;
  return n <= p_limit;
end $$;

-- سجل عملية قامت بها دالة خادم نيابة عن مسؤول (إعادة تعيين الرمز، إنشاء حساب…)
create or replace function public.log_service_action(p_actor uuid, p_action text, p_summary text, p_target text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, action, summary, target) values (p_actor, p_action, p_summary, p_target)
$$;

-- صور الهويات التي تجاوزت مدة الحفظ (id_retention_days > 0) بعد معالجة طلبها
create or replace function public.expired_id_cards() returns table (id uuid, card_key text)
language sql stable security definer set search_path = '' as $$
  select v.id, v.card_key from public.id_verifications v, public.app_settings s
  where s.id = 1 and s.id_retention_days > 0 and v.card_key is not null and v.outcome <> 'pending'
    and coalesce(v.reviewed_at, v.created_at) < now() - make_interval(days => s.id_retention_days)
$$;

create or replace function public.forget_card_keys(p_ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  update public.id_verifications set card_key = null where id = any (p_ids)
$$;
