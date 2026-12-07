-- =============================================================================
-- البو عمر — ٢: دوال الصلاحيات، والأخطاء، والمنطق المشترك المنقول من packages/shared:
--   allocate()            ← dues.ts       (توزيع الحصص — هاميلتون بأعداد صحيحة)
--   ledger_lines/summary  ← ledger.ts     (كشف الحساب: المحدد أولاً ثم الأقدم، والرصيد)
--   name_tokens/verify    ← arabic.ts + match.ts (مطابقة الاسم والهوية والقائمة)
-- كل نقل له اختبار تطابق آلاف الحالات: packages/shared/src/sql-parity.test.ts
-- آمن لإعادة التشغيل.
-- =============================================================================

-- ---------------------------------------------------------------- الأخطاء
-- رموز ثابتة يقرؤها التطبيق (SupabaseBackend) ويحوّلها إلى BackendError بنفس الرمز:
--   AO401 unauthenticated · AO403 forbidden · AO404 not_found · AO422 invalid · AO409 conflict
--   AO423 pending · AO410 blocked
create or replace function private.fail(p_code text, p_message text, p_hint text default null) returns void
language plpgsql as $$
begin
  raise exception using
    errcode = case p_code
      when 'unauthenticated' then 'AO401' when 'forbidden' then 'AO403' when 'not_found' then 'AO404'
      when 'invalid' then 'AO422' when 'conflict' then 'AO409' when 'pending' then 'AO423' when 'blocked' then 'AO410'
      else 'AO400' end,
    message = p_message,
    hint = coalesce(p_hint, p_code);
end $$;

-- ---------------------------------------------------------------- من أنا؟ (للسياسات — security definer لتجنّب الحلقات مع RLS)
create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and status = 'approved'
$$;

create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'approved')
$$;

-- المسؤولون عن المال: الشيخ، المدير، أمين الصندوق
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() in ('owner', 'admin', 'treasurer'), false)
$$;

-- الشيخ والمدير
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() in ('owner', 'admin'), false)
$$;

create or replace function public.my_member_id() returns int
language sql stable security definer set search_path = '' as $$
  select member_id from public.profiles where id = auth.uid() and status = 'approved'
$$;

create or replace function public.my_branch() returns public.branch_key
language sql stable security definer set search_path = '' as $$
  select m.branch from public.profiles p join public.members m on m.id = p.member_id
  where p.id = auth.uid() and p.status = 'approved'
$$;

-- هل الفرد ضمن نطاقي؟ المسؤولون: الكل. مسؤول الأسرة: فروعه. غيرهم: لا.
create or replace function public.in_scope(p_member int) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when public.is_staff() then exists (select 1 from public.members where id = p_member)
    when public.my_role() = 'collector' then exists (
      select 1 from public.members m join public.collector_scopes s on s.branch = m.branch
      where m.id = p_member and s.profile_id = auth.uid())
    else false
  end
$$;

-- يرى مال هذا الفرد: نفسه، أو من في نطاقه
create or replace function public.can_see_member(p_member int) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_member = public.my_member_id() or public.in_scope(p_member)
$$;

create or replace function public.can_see_conversation(p_conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_approved() and exists (
    select 1 from public.conversations c where c.id = p_conv and (
      c.kind in ('announcements', 'tribe')
      or (c.kind = 'branch' and (public.is_staff() or c.branch = public.my_branch()))
      or (c.kind in ('group', 'direct') and exists (
        select 1 from public.conversation_members cm where cm.conversation_id = c.id and cm.profile_id = auth.uid()))
    ))
$$;

-- الحساب الحالي مع التحقق (للدوال): يرفع الخطأ المناسب
create or replace function private.me() returns public.profiles
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  if auth.uid() is null then perform private.fail('unauthenticated', 'سجّل الدخول أولاً'); end if;
  select * into p from public.profiles where id = auth.uid();
  if not found then perform private.fail('unauthenticated', 'سجّل الدخول أولاً'); end if;
  if p.status = 'blocked' then perform private.fail('blocked', 'الحساب موقوف'); end if;
  return p;
end $$;

create or replace function private.approved() returns public.profiles
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles := private.me();
begin
  if p.status <> 'approved' then perform private.fail('pending', 'الحساب بانتظار الموافقة'); end if;
  return p;
end $$;

create or replace function private.staff() returns public.profiles
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles := private.approved();
begin
  if p.role not in ('owner', 'admin', 'treasurer') then perform private.fail('forbidden', 'هذه العملية للمسؤولين فقط'); end if;
  return p;
end $$;

-- ---------------------------------------------------------------- السجل والإشعارات
create or replace function private.audit(p_action text, p_summary text, p_target text default null, p_details jsonb default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, action, summary, target, details)
  values ((select id from public.profiles where id = auth.uid()), p_action, p_summary, p_target, p_details)
$$;

create or replace function private.notify(p_profile uuid, p_kind public.notification_kind, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (profile_id, kind, title, body, link) values (p_profile, p_kind, p_title, p_body, p_link)
$$;

-- الحساب المعتمد لفرد (إن وجد)
create or replace function private.profile_of_member(p_member int) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.profiles where member_id = p_member and status = 'approved' limit 1
$$;

-- ---------------------------------------------------------------- التنسيق (format.ts)
-- ٢٥٠٠٠ ← «٢٥٬٠٠٠ د.ع»
create or replace function private.format_iqd(n bigint) returns text
language sql immutable set search_path = '' as $$
  select case when n < 0 then '−' else '' end
    || translate(regexp_replace(abs(n)::text, '(\d)(?=(\d{3})+$)', '\1٬', 'g'), '0123456789', '٠١٢٣٤٥٦٧٨٩')
    || ' د.ع'
$$;

-- ---------------------------------------------------------------- الأسماء العربية (arabic.ts)
-- نفس normalizeArabic حرفاً بحرف. \s في JavaScript = هذه المجموعة بالضبط (لا تعتمد على لغة النظام)
create or replace function private.normalize_arabic(p text) returns text
language sql immutable strict set search_path = '' as $$
  select btrim(
    regexp_replace(
      regexp_replace(
        translate(
          replace(
            regexp_replace(normalize(p, NFC), '[ؐ-ًؚ-ٰٟۖ-ۭ]', '', 'g'),
            'ـ', ''),
          'إأآٱىیۍةؤئک', 'اااايييهويك'),
        '[^ء-ي\u0009-\u000D    -     　﻿]', ' ', 'g'),
      '[\u0009-\u000D    -     　﻿]+', ' ', 'g'),
    ' ')
$$;

-- كلمات الاسم بعد التوحيد ودمج المركب: «عبد الرحمن» ← «عبدالرحمن»، «نور الدين» ← «نورالدين»
create or replace function private.name_tokens(p text) returns text[]
language plpgsql immutable strict set search_path = '' as $$
declare
  raw text[];
  out_ text[] := '{}';
  i int := 1;
  n int;
  w text;
  nxt text;
  norm text := private.normalize_arabic(p);
begin
  if norm = '' then return out_; end if;
  raw := string_to_array(norm, ' ');
  n := coalesce(array_length(raw, 1), 0);
  while i <= n loop
    w := raw[i];
    nxt := case when i < n then raw[i + 1] end;
    if (w = 'عبد' or w = 'ابو') and nxt is not null and left(nxt, 2) = 'ال' then
      out_ := out_ || (w || nxt);
      i := i + 2;
      continue;
    end if;
    if (w = 'الدين' or w = 'الله') and coalesce(array_length(out_, 1), 0) > 0 then
      out_[array_length(out_, 1)] := out_[array_length(out_, 1)] || w;
      i := i + 1;
      continue;
    end if;
    out_ := out_ || w;
    i := i + 1;
  end loop;
  return out_;
end $$;

-- مسافة Damerau-Levenshtein (المحاذاة المثلى — التبديل المتجاور خطأ واحد) كما في editDistance
create or replace function private.edit_distance(a text, b text) returns int
language plpgsql immutable strict set search_path = '' as $$
declare
  la int := length(a);
  lb int := length(b);
  w int := lb + 1;
  d int[];
  i int; j int; cost int; v int;
  ca text[] := regexp_split_to_array(a, '');
  cb text[] := regexp_split_to_array(b, '');
begin
  if la = 0 then return lb; end if;
  if lb = 0 then return la; end if;
  d := array_fill(0, array[(la + 1) * w]);
  -- d[i][j] ← d[i*w + j + 1]
  for i in 0..la loop d[i * w + 1] := i; end loop;
  for j in 0..lb loop d[j + 1] := j; end loop;
  for i in 1..la loop
    for j in 1..lb loop
      cost := case when ca[i] = cb[j] then 0 else 1 end;
      v := least(d[(i - 1) * w + j + 1] + 1, d[i * w + j] + 1, d[(i - 1) * w + j] + cost);
      if i > 1 and j > 1 and ca[i] = cb[j - 1] and ca[i - 1] = cb[j] then
        v := least(v, d[(i - 2) * w + j - 1] + 1);
      end if;
      d[i * w + j + 1] := v;
    end loop;
  end loop;
  return d[la * w + lb + 1];
end $$;

create or replace function private.word_similarity(a text, b text) returns float8
language sql immutable strict set search_path = '' as $$
  select case
    when a = b then 1::float8
    when greatest(length(a), length(b)) = 0 then 0::float8
    else 1::float8 - private.edit_distance(a, b)::float8 / greatest(length(a), length(b))::float8
  end
$$;

-- compareTriples: المستوى والدرجة (نفس حساب الأعداد العشرية المزدوجة في JavaScript)
create or replace function private.compare_triples(a text[], b text[], out level text, out score float8)
language plpgsql immutable set search_path = '' as $$
declare
  la int := least(coalesce(array_length(a, 1), 0), 3);
  lb int := least(coalesce(array_length(b, 1), 0), 3);
  w float8[] := array[0, 0, 0]::float8[];
  i int;
  exact_count int := 0;
  k int;
  lim int;
begin
  for i in 1..3 loop
    if i <= la and i <= lb then w[i] := private.word_similarity(a[i], b[i]); end if;
  end loop;
  score := floor((w[1] * 0.4::float8 + w[2] * 0.35::float8 + w[3] * 0.25::float8) * 1000::float8 + 0.5::float8) / 1000::float8;
  if la < 3 or lb < 3 then
    level := case when score >= 0.75::float8 then 'weak' else 'none' end;
    return;
  end if;
  for i in 1..3 loop if w[i] = 1 then exact_count := exact_count + 1; end if; end loop;
  if exact_count = 3 then level := 'exact'; return; end if;
  if exact_count = 2 then
    k := case when w[1] <> 1 then 1 when w[2] <> 1 then 2 else 3 end;
    lim := case when length(a[k]) >= 6 and length(b[k]) >= 6 then 2 else 1 end;
    if private.edit_distance(a[k], b[k]) <= lim then level := 'strong'; return; end if;
  end if;
  level := case when score >= 0.75::float8 then 'weak' else 'none' end;
end $$;

-- findMatches: أقرب أسماء القائمة (الفعّالين) — الأفضل أولاً، بلا «none»
create or replace function private.find_matches(p_tokens text[], p_limit int default 5)
returns table (no int, name text, level text, score float8)
language sql stable security definer set search_path = '' as $$
  select x.id, x.full_name, (x.c).level, (x.c).score
  from (
    select m.id, m.full_name, private.compare_triples(p_tokens, private.name_tokens(m.full_name)) as c
    from public.members m where m.status = 'active'
  ) x
  where (x.c).level <> 'none'
  order by case (x.c).level when 'exact' then 3 when 'strong' then 2 when 'weak' then 1 else 0 end desc, (x.c).score desc, x.id
  limit p_limit
$$;

-- verifyRegistration بالخادم: الاسم المكتوب = الهوية = القائمة؟ (المرجع: match.ts)
create or replace function private.verify_registration(p_typed text, p_card jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  typed text[] := private.name_tokens(coalesce(p_typed, ''));
  card_tokens text[] := '{}';
  reasons text[] := '{}';
  tvc record;
  cands jsonb;
  best record;
  ties int;
begin
  if coalesce(array_length(typed, 1), 0) < 3 then
    return jsonb_build_object('decision', 'reject', 'member_no', null, 'reasons', jsonb_build_array('typed_incomplete'), 'candidates', '[]'::jsonb);
  end if;
  if p_card is not null and jsonb_typeof(p_card) = 'object' then
    card_tokens := private.name_tokens(concat_ws(' ', coalesce(p_card ->> 'first', ''), coalesce(p_card ->> 'father', ''), coalesce(p_card ->> 'grandfather', '')));
  end if;
  if coalesce(array_length(card_tokens, 1), 0) < 3 then
    select coalesce(jsonb_agg(jsonb_build_object('no', f.no, 'name', f.name, 'level', f.level, 'score', f.score)), '[]'::jsonb)
      into cands from private.find_matches(typed) f;
    return jsonb_build_object('decision', 'review', 'member_no', cands -> 0 -> 'no', 'reasons', jsonb_build_array('card_unreadable'), 'candidates', cands);
  end if;

  select * into tvc from private.compare_triples(typed, card_tokens);
  if tvc.level in ('none', 'weak') then
    return jsonb_build_object('decision', 'reject', 'member_no', null, 'reasons', jsonb_build_array('typed_card_mismatch'), 'candidates', '[]'::jsonb);
  end if;
  if tvc.level = 'strong' then reasons := array_append(reasons, 'typed_card_minor_diff'); end if;

  -- الهوية هي المرجع (لا المكتوب)
  select coalesce(jsonb_agg(jsonb_build_object('no', f.no, 'name', f.name, 'level', f.level, 'score', f.score)), '[]'::jsonb)
    into cands from private.find_matches(card_tokens) f;
  select (cands -> 0 ->> 'no')::int as no, cands -> 0 ->> 'level' as level, (cands -> 0 ->> 'score')::float8 as score into best;
  if best.no is null or best.level = 'weak' then
    return jsonb_build_object('decision', 'reject', 'member_no', null, 'reasons', to_jsonb(array_append(reasons, 'not_in_roster')), 'candidates', cands);
  end if;
  select count(*) into ties from jsonb_array_elements(cands) c
    where c ->> 'level' = best.level and (c ->> 'score')::float8 = best.score;
  if ties > 1 then reasons := array_append(reasons, 'ambiguous'); end if;
  if best.level = 'strong' then reasons := array_append(reasons, 'roster_fuzzy'); end if;
  if exists (select 1 from public.profiles p where p.member_id = best.no and p.status <> 'rejected') then
    reasons := array_append(reasons, 'already_claimed');
  end if;
  return jsonb_build_object(
    'decision', case when coalesce(array_length(reasons, 1), 0) > 0 then 'review' else 'approve' end,
    'member_no', best.no, 'reasons', to_jsonb(reasons), 'candidates', cands);
end $$;

-- ---------------------------------------------------------------- التوزيع (dues.ts → allocate)
-- p_mode: per_person | total · p_method: exact | round_up · الأوزان numeric (منزلتان) أو null = ١
-- يعيد {shares:[…بنفس ترتيب الإدخال], total, surplus, payers}. الأخطاء AO422 والتلميح «dues:<الرمز>» كرموز DuesError.
create or replace function private.allocate(p_mode text, p_method text, p_amount numeric, p_step numeric, p_ids int[], p_weights numeric[])
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  max_safe constant numeric := 9007199254740991;
  n int := coalesce(array_length(p_ids, 1), 0);
  w numeric[] := '{}';
  big_w numeric := 0;
  payers int := 0;
  x numeric;
  scaled numeric;
  amounts numeric[] := '{}';
  floors numeric[];
  rema numeric[];
  units numeric;
  left_ numeric;
  total numeric := 0;
  i int;
  is_per boolean := p_mode in ('per_person', 'perPerson');
begin
  if p_step is null or p_step <> trunc(p_step) or p_step <= 0 or p_step > max_safe then
    perform private.fail('invalid', 'فئة التقريب غير صالحة: ' || coalesce(p_step::text, 'null'), 'dues:bad_step');
  end if;
  if p_amount is null or p_amount <> trunc(p_amount) or p_amount <= 0 or p_amount > max_safe then
    perform private.fail('invalid', 'المبلغ يجب أن يكون عدداً صحيحاً موجباً: ' || coalesce(p_amount::text, 'null'), 'dues:bad_amount');
  end if;
  for i in 1..n loop
    if p_ids[i] = any (p_ids[1:i - 1]) then
      perform private.fail('invalid', 'مشارك مكرر: ' || p_ids[i], 'dues:duplicate');
    end if;
  end loop;
  for i in 1..n loop
    x := coalesce(p_weights[i], 1);
    if x < 0 or x > 100 then perform private.fail('invalid', 'وزن غير صالح: ' || x, 'dues:bad_weight'); end if;
    scaled := round(x * 100);
    if abs(scaled - x * 100) > 0.000001 then
      perform private.fail('invalid', 'الوزن يقبل منزلتين عشريتين فقط: ' || x, 'dues:bad_weight');
    end if;
    w := w || scaled;
    big_w := big_w + scaled;
    if scaled > 0 then payers := payers + 1; end if;
  end loop;
  if payers = 0 then perform private.fail('invalid', 'لا يوجد أي دافع (الكل معفى)', 'dues:no_payers'); end if;

  if is_per then
    for i in 1..n loop
      amounts := amounts || (div(p_amount * w[i] + 100 * p_step - 1, 100 * p_step) * p_step);
    end loop;
  elsif p_method in ('round_up', 'roundUp') then
    for i in 1..n loop
      amounts := amounts || (case when w[i] = 0 then 0 else div(p_amount * w[i] + big_w * p_step - 1, big_w * p_step) * p_step end);
    end loop;
  else
    if mod(p_amount, p_step) <> 0 then
      perform private.fail('invalid', 'المبلغ ' || p_amount || ' ليس من مضاعفات ' || p_step, 'dues:not_multiple');
    end if;
    units := div(p_amount, p_step);
    floors := '{}'; rema := '{}';
    for i in 1..n loop
      floors := floors || div(units * w[i], big_w);
      rema := rema || mod(units * w[i], big_w);
    end loop;
    left_ := units - (select sum(f) from unnest(floors) f);
    -- أكبر الباقي أولاً، والتعادل لمن ترتيبه أسبق
    for i in
      select t.i from unnest(w, rema) with ordinality as t(wi, ri, i)
      where t.wi > 0 order by t.ri desc, t.i limit left_::bigint
    loop
      floors[i] := floors[i] + 1;
    end loop;
    for i in 1..n loop amounts := amounts || (floors[i] * p_step); end loop;
  end if;

  total := coalesce((select sum(a) from unnest(amounts) a), 0);
  if total > max_safe then perform private.fail('invalid', 'المبلغ كبير جداً', 'dues:bad_amount'); end if;
  return jsonb_build_object(
    'shares', to_jsonb(amounts),
    'total', total,
    'surplus', total - case when is_per then total else p_amount end,
    'payers', payers);
end $$;

-- ---------------------------------------------------------------- كشف الحساب (ledger.ts)
-- الدفعات الفعّالة: تُسقط كل دفعة أُلغيت وقيدها العكسي (effectivePayments)
create or replace view private.effective_payments as
  select p.* from public.payments p
  where p.reverses_id is null
    and not exists (select 1 from public.payments r where r.reverses_id = p.id);

-- ترتيب المناسبات المنشورة/المغلقة من الأقدم (eventOrder)
create or replace view private.live_events as
  select e.id, row_number() over (order by coalesce(e.published_at, e.created_at), e.created_at, e.id) as ord
  from public.events e where e.status in ('published', 'closed');

-- سطور الكشف لكل (فرد، مناسبة) — نسخة جماعية من memberStatement تعطي نفس النتيجة:
-- ١) دفعات المناسبة تسدد مناسبتها (حتى حصتها) ٢) الباقي + العامة = «مجمّع» يسدد الأقدم فالأحدث
-- p_member = null ← كل الأفراد
create or replace function private.ledger_lines(p_member int default null)
returns table (member_id int, event_id uuid, ord bigint, due bigint, paid bigint, remaining bigint, status text)
language sql stable security definer set search_path = '' as $$
  with dues as (
    select d.member_id, d.event_id, l.ord, d.amount as due
    from public.event_dues d join private.live_events l on l.id = d.event_id
    where p_member is null or d.member_id = p_member
  ),
  eff as (
    select e.member_id, e.event_id, e.amount from private.effective_payments e
    where p_member is null or e.member_id = p_member
  ),
  direct as (
    select e.member_id, e.event_id, sum(e.amount) as s from eff e where e.event_id is not null group by 1, 2
  ),
  base as (
    select d.member_id, d.event_id, d.ord, d.due, least(d.due, coalesce(x.s, 0)) as base_paid
    from dues d left join direct x on x.member_id = d.member_id and x.event_id = d.event_id
  ),
  absorbed as (
    select b.member_id, sum(b.base_paid) as a from base b group by 1
  ),
  pool as (
    select t.member_id, t.total - coalesce(ab.a, 0) as pool
    from (select e.member_id, sum(e.amount) as total from eff e group by 1) t
    left join absorbed ab on ab.member_id = t.member_id
  ),
  ranked as (
    select b.*, b.due - b.base_paid as room,
      coalesce(sum(b.due - b.base_paid) over (partition by b.member_id order by b.ord rows between unbounded preceding and 1 preceding), 0) as prior_room
    from base b
  ),
  final as (
    select r.member_id, r.event_id, r.ord, r.due,
      r.base_paid + greatest(0, least(r.room, coalesce(p.pool, 0) - r.prior_room)) as paid
    from ranked r left join pool p on p.member_id = r.member_id
  )
  select f.member_id, f.event_id, f.ord, f.due::bigint, f.paid::bigint, (f.due - f.paid)::bigint,
    case when f.due = 0 then 'exempt' when f.paid <= 0 then 'unpaid' when f.paid < f.due then 'partial' else 'paid' end
  from final f
$$;

-- ملخص الكشف: مجموع المستحق والمدفوع والمتبقي والرصيد الدائن
create or replace function private.ledger_summary(p_member int default null)
returns table (member_id int, total_due bigint, total_paid bigint, outstanding bigint, credit bigint)
language sql stable security definer set search_path = '' as $$
  with l as (
    select x.member_id, sum(x.due) as due, sum(x.paid) as paid, sum(x.remaining) as remaining
    from private.ledger_lines(p_member) x group by 1
  ),
  t as (
    select e.member_id, sum(e.amount) as total from private.effective_payments e
    where p_member is null or e.member_id = p_member group by 1
  ),
  ids as (select l.member_id from l union select t.member_id from t)
  select i.member_id, coalesce(l.due, 0)::bigint, coalesce(t.total, 0)::bigint, coalesce(l.remaining, 0)::bigint,
    (coalesce(t.total, 0) - coalesce(l.paid, 0))::bigint
  from ids i left join l on l.member_id = i.member_id left join t on t.member_id = i.member_id
$$;
