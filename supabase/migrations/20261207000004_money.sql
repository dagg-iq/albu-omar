-- =============================================================================
-- البو عمر — ٤: المال — المناسبات، النشر، الدفعات، القيد العكسي، «دفعتُ»، المصروفات، الكشوف
-- نفس قواعد MockBackend (packages/shared/src/mock.ts) ونفس رسائل الخطأ ورموزها.
-- آمن لإعادة التشغيل.
-- =============================================================================

-- رقم صحيح موجب آمن من JSON (مثل Number.isSafeInteger && > 0)
create or replace function private.json_amount(p jsonb, p_key text, p_message text) returns bigint
language plpgsql immutable set search_path = '' as $$
declare v numeric;
begin
  if jsonb_typeof(p -> p_key) <> 'number' then perform private.fail('invalid', p_message); end if;
  v := (p ->> p_key)::numeric;
  if v <> trunc(v) or v <= 0 or v > 9007199254740991 then perform private.fail('invalid', p_message); end if;
  return v::bigint;
end $$;

create or replace function private.check_amount(p bigint, p_message text default 'المبلغ غير صحيح') returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p <= 0 or p > 9007199254740991 then perform private.fail('invalid', p_message); end if;
end $$;

-- ---------------------------------------------------------------- المناسبات
-- ما يراه هذا الشخص: المسؤول كل شيء؛ غيره بلا مسودات، والسرية بلا نص ولا مستفيد
create or replace function private.visible_events(p_staff boolean) returns setof public.events
language sql stable security definer set search_path = '' as $$
  select e.id, e.title,
    case when e.confidential and not p_staff then 'تفاصيل هذه المناسبة عند الشيخ.' else e.body end,
    e.mode, e.method, e.amount, e.step, e.deadline, e.status,
    case when e.confidential and not p_staff then null else e.beneficiary end,
    e.confidential, e.created_by, e.created_at, e.published_at, e.surplus
  from public.events e
  where p_staff or e.status <> 'draft'
$$;

create or replace function public.list_events() returns setof public.events
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles := private.approved();
begin
  return query select * from private.visible_events(me.role in ('owner', 'admin', 'treasurer')) e
    order by coalesce(e.published_at, e.created_at) desc, e.created_at desc;
end $$;

create or replace function private.validate_draft(p jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p ? 'title' and btrim(coalesce(p ->> 'title', '')) = '' then perform private.fail('invalid', 'اكتب عنوان المناسبة'); end if;
  if p ? 'amount' then perform private.json_amount(p, 'amount', 'المبلغ غير صحيح'); end if;
  if p ? 'step' then perform private.json_amount(p, 'step', 'فئة التقريب غير صحيحة'); end if;
  if p ? 'mode' and coalesce(p ->> 'mode', '') not in ('per_person', 'total') then perform private.fail('invalid', 'طريقة التوزيع غير صحيحة'); end if;
  if p ? 'method' and coalesce(p ->> 'method', '') not in ('exact', 'round_up') then perform private.fail('invalid', 'طريقة التقريب غير صحيحة'); end if;
end $$;

-- p_draft: EventDraft بأسماء النموذج (title, body, mode, method, amount, step, deadline, beneficiary, confidential)
create or replace function public.create_event(p_draft jsonb) returns public.events
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  e public.events;
begin
  if not (p_draft ? 'title' and p_draft ? 'amount' and p_draft ? 'mode') then perform private.fail('invalid', 'بيانات المناسبة ناقصة'); end if;
  perform private.validate_draft(p_draft);
  insert into public.events (title, body, mode, method, amount, step, deadline, beneficiary, confidential, created_by)
  values (
    btrim(p_draft ->> 'title'), coalesce(p_draft ->> 'body', ''), (p_draft ->> 'mode')::public.event_mode,
    coalesce(p_draft ->> 'method', 'exact')::public.event_method, (p_draft ->> 'amount')::bigint,
    coalesce((p_draft ->> 'step')::bigint, (select default_step from public.app_settings where id = 1), 250),
    nullif(p_draft ->> 'deadline', '')::timestamptz, nullif(p_draft ->> 'beneficiary', ''), coalesce((p_draft ->> 'confidential')::boolean, false), me.id)
  returning * into e;
  perform private.audit('event.create', 'أنشأ مسودة «' || e.title || '»', e.id::text);
  return e;
end $$;

create or replace function public.update_event(p_id uuid, p_patch jsonb) returns public.events
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  e public.events;
  k text;
begin
  select * into e from public.events where id = p_id for update;
  if not found then perform private.fail('not_found', 'المناسبة غير موجودة'); end if;
  -- بعد النشر: النص والموعد فقط (المبالغ ثابتة — تُلغى وتُنشأ من جديد إن لزم)
  if e.status <> 'draft' then
    foreach k in array array['amount', 'mode', 'method', 'step'] loop
      if p_patch ? k and p_patch ->> k is distinct from (to_jsonb(e) ->> k) then
        perform private.fail('conflict', 'لا يمكن تغيير المبلغ بعد النشر. ألغِ المناسبة وأنشئ غيرها.');
      end if;
    end loop;
  end if;
  perform private.validate_draft(p_patch);
  update public.events set
    title = case when p_patch ? 'title' then btrim(p_patch ->> 'title') else title end,
    body = case when p_patch ? 'body' then coalesce(p_patch ->> 'body', '') else body end,
    mode = case when p_patch ? 'mode' then (p_patch ->> 'mode')::public.event_mode else mode end,
    method = case when p_patch ? 'method' then (p_patch ->> 'method')::public.event_method else method end,
    amount = case when p_patch ? 'amount' then (p_patch ->> 'amount')::bigint else amount end,
    step = case when p_patch ? 'step' then (p_patch ->> 'step')::bigint else step end,
    deadline = case when p_patch ? 'deadline' then nullif(p_patch ->> 'deadline', '')::timestamptz else deadline end,
    beneficiary = case when p_patch ? 'beneficiary' then nullif(p_patch ->> 'beneficiary', '') else beneficiary end,
    confidential = case when p_patch ? 'confidential' then coalesce((p_patch ->> 'confidential')::boolean, false) else confidential end
  where id = p_id
  returning * into e;
  perform private.audit('event.update', 'عدّل «' || e.title || '»', e.id::text);
  return e;
end $$;

-- النشر: يحسب الحصص بنفس allocate() ويكتبها، ويغيّر الحالة، ويُشعر كل مشترك — كله في معاملة واحدة.
-- p_participants: [{memberId, weight, exemptReason}] (الوزن الغائب = ١)
create or replace function public.publish_event(p_id uuid, p_participants jsonb) returns public.events
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  e public.events;
  ids int[] := '{}';
  weights numeric[] := '{}';
  reasons text[] := '{}';
  el jsonb;
  mid int;
  alloc jsonb;
  amt bigint;
  prof uuid;
  i int;
begin
  select * into e from public.events where id = p_id for update;
  if not found then perform private.fail('not_found', 'المناسبة غير موجودة'); end if;
  if e.status <> 'draft' then perform private.fail('conflict', 'المناسبة منشورة مسبقاً'); end if;
  if jsonb_typeof(p_participants) <> 'array' then perform private.fail('invalid', 'قائمة المشاركين غير صحيحة'); end if;

  for el in select * from jsonb_array_elements(p_participants) loop
    begin
      mid := coalesce(el ->> 'memberId', el ->> 'member_id')::int;
    exception when others then
      perform private.fail('invalid', 'فرد غير صحيح');
    end;
    if mid is null or not exists (select 1 from public.members where id = mid and status = 'active') then
      perform private.fail('invalid', 'فرد غير فعّال: ' || coalesce(mid::text, '؟'));
    end if;
    ids := ids || mid;
    if el ? 'weight' and jsonb_typeof(el -> 'weight') <> 'null' then
      if jsonb_typeof(el -> 'weight') <> 'number' then perform private.fail('invalid', 'وزن غير صالح: ' || (el ->> 'weight'), 'dues:bad_weight'); end if;
      weights := weights || (el ->> 'weight')::numeric;
    else
      weights := weights || null::numeric;
    end if;
    reasons := reasons || nullif(btrim(coalesce(el ->> 'exemptReason', el ->> 'exempt_reason', '')), '');
  end loop;

  alloc := private.allocate(e.mode::text, e.method::text, e.amount, e.step, ids, weights);

  for i in 1..coalesce(array_length(ids, 1), 0) loop
    amt := (alloc -> 'shares' ->> (i - 1))::bigint;
    insert into public.event_dues (event_id, member_id, weight, amount, exempt_reason, position)
    values (e.id, ids[i], round(coalesce(weights[i], 1) * 100) / 100, amt, reasons[i], i);
    prof := private.profile_of_member(ids[i]);
    if prof is not null then
      perform private.notify(prof, 'due', 'مناسبة جديدة: ' || e.title,
        case when amt > 0 then 'عليك ' || private.format_iqd(amt) else 'أنت معفى من هذه المناسبة' end, '/event/' || e.id);
    end if;
  end loop;

  update public.events set status = 'published', published_at = clock_timestamp(), surplus = (alloc ->> 'surplus')::bigint
  where id = e.id returning * into e;
  perform private.audit('event.publish',
    'نشر «' || e.title || '» على ' || (alloc ->> 'payers') || ' فرداً بمجموع ' || private.format_iqd((alloc ->> 'total')::bigint), e.id::text,
    jsonb_build_object('total', alloc -> 'total', 'surplus', alloc -> 'surplus', 'payers', alloc -> 'payers'));
  return e;
end $$;

create or replace function public.set_event_status(p_id uuid, p_status public.event_status) returns public.events
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  e public.events;
begin
  if p_status not in ('closed', 'cancelled', 'published') then perform private.fail('invalid', 'حالة غير صحيحة'); end if;
  select * into e from public.events where id = p_id for update;
  if not found then perform private.fail('not_found', 'المناسبة غير موجودة'); end if;
  if e.status = 'draft' and p_status <> 'cancelled' then perform private.fail('conflict', 'انشر المسودة أولاً'); end if;
  if e.status = 'cancelled' then perform private.fail('conflict', 'المناسبة ملغاة'); end if;
  update public.events set status = p_status where id = p_id returning * into e;
  perform private.audit('event.' || p_status::text,
    case p_status when 'closed' then 'أغلق' when 'cancelled' then 'ألغى' else 'أعاد فتح' end || ' «' || e.title || '»', e.id::text);
  return e;
end $$;

-- نسبة الجمع لكل مناسبة: أرقام فقط بلا أسماء. للفرد فقط إن سمح الإعداد.
create or replace function public.event_progress()
returns table (event_id uuid, members int, paid_count int, total_due bigint, collected bigint, percent int)
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles := private.approved();
begin
  if me.role not in ('owner', 'admin', 'treasurer')
     and not coalesce((select show_collected_percent from public.app_settings where id = 1), true) then
    return;
  end if;
  return query
    select le.id,
      (count(l.event_id) filter (where l.status <> 'exempt'))::int,
      (count(l.event_id) filter (where l.status = 'paid'))::int,
      coalesce(sum(l.due), 0)::bigint,
      coalesce(sum(l.paid), 0)::bigint,
      case when coalesce(sum(l.due), 0) > 0 then floor(sum(l.paid) * 100 / sum(l.due))::int else 0 end
    from private.live_events le
    left join private.ledger_lines(null) l on l.event_id = le.id
    group by le.id, le.ord
    order by le.ord;
end $$;

-- ---------------------------------------------------------------- حسابي
-- كشف حسابي: السطور (الأحدث أولاً) مع المناسبة كما يحق لي رؤيتها، والمتبقي والرصيد ومجموع ما دفعت
create or replace function public.my_dues() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  v_lines jsonb;
  s record;
begin
  if me.member_id is null then
    return jsonb_build_object('lines', '[]'::jsonb, 'outstanding', 0, 'credit', 0, 'total_paid', 0);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'event', to_jsonb(ev), 'due', l.due, 'paid', l.paid, 'remaining', l.remaining, 'status', l.status,
      'weight', d.weight, 'exempt_reason', d.exempt_reason) order by l.ord desc), '[]'::jsonb)
    into v_lines
  from private.ledger_lines(me.member_id) l
  join public.event_dues d on d.event_id = l.event_id and d.member_id = l.member_id
  join private.visible_events(me.role in ('owner', 'admin', 'treasurer')) ev on ev.id = l.event_id;
  select * into s from private.ledger_summary(me.member_id);
  return jsonb_build_object('lines', v_lines, 'outstanding', coalesce(s.outstanding, 0), 'credit', coalesce(s.credit, 0),
    'total_paid', coalesce(s.total_paid, 0));
end $$;

-- ---------------------------------------------------------------- الدفعات
create or replace function private.record_payment(
  p_actor public.profiles, p_member_id int, p_event_id uuid, p_amount bigint, p_method public.payment_method,
  p_note text, p_client_id text
) returns public.payments
language plpgsql security definer set search_path = '' as $$
declare
  r public.payments;
  m public.members;
  ev public.events;
  v_no bigint;
  prof uuid;
begin
  -- قفل العداد: يرتّب الدفعات المتزامنة فيصبح فحص التكرار والرقم التسلسلي آمنين
  perform 1 from private.counters where name = 'receipt' for update;
  if p_client_id is not null then
    select * into r from public.payments where client_id = p_client_id;
    if found then
      if r.received_by = p_actor.id or public.in_scope(r.member_id) then return r; end if;
      perform private.fail('conflict', 'معرّف العملية مستعمل');
    end if;
  end if;
  if not public.in_scope(p_member_id) then perform private.fail('forbidden', 'لا تملك صلاحية التسجيل لهذا الفرد'); end if;
  perform private.check_amount(p_amount);
  select * into m from public.members where id = p_member_id;
  if not found then perform private.fail('not_found', 'الفرد غير موجود'); end if;
  if p_event_id is not null then
    select * into ev from public.events where id = p_event_id;
    if not found or ev.status in ('draft', 'cancelled') then perform private.fail('invalid', 'المناسبة غير متاحة للدفع'); end if;
  end if;
  update private.counters set value = value + 1 where name = 'receipt' returning value into v_no;
  insert into public.payments (member_id, event_id, amount, method, received_by, receipt_no, note, client_id)
  values (p_member_id, p_event_id, p_amount, coalesce(p_method, 'cash'), p_actor.id, v_no, nullif(btrim(coalesce(p_note, '')), ''), p_client_id)
  returning * into r;
  prof := private.profile_of_member(m.id);
  if prof is not null then
    perform private.notify(prof, 'payment', 'وصلت دفعتك',
      private.format_iqd(p_amount) || case when ev.id is not null then ' لمناسبة «' || ev.title || '»' else '' end
        || ' — وصل رقم ' || v_no, '/receipt/' || r.id);
  end if;
  perform private.audit('payment.record',
    'سجّل ' || private.format_iqd(p_amount) || ' من ' || m.full_name
      || case when ev.id is not null then ' لـ«' || ev.title || '»' else ' (دفعة عامة)' end, r.id::text);
  return r;
end $$;

-- يسجّلها المسؤولون للكل، ومسؤول الأسرة لأسرته. p_client_id يمنع التكرار عند إعادة الإرسال
create or replace function public.record_payment(
  p_member_id int, p_event_id uuid, p_amount bigint, p_method public.payment_method default 'cash',
  p_note text default null, p_client_id text default null
) returns public.payments
language plpgsql security definer set search_path = '' as $$
begin
  return private.record_payment(private.approved(), p_member_id, p_event_id, p_amount, p_method, p_note, p_client_id);
end $$;

-- إلغاء دفعة بقيد عكسي (للمسؤولين). مرة واحدة، ولا يُلغى القيد العكسي نفسه
create or replace function public.reverse_payment(p_id uuid, p_reason text) returns public.payments
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  o public.payments;
  r public.payments;
  v_no bigint;
  m public.members;
begin
  perform 1 from private.counters where name = 'receipt' for update;
  select * into o from public.payments where id = p_id;
  if not found then perform private.fail('not_found', 'الدفعة غير موجودة'); end if;
  if o.reverses_id is not null then perform private.fail('conflict', 'هذا قيد عكسي أصلاً'); end if;
  if exists (select 1 from public.payments where reverses_id = p_id) then perform private.fail('conflict', 'أُلغيت هذه الدفعة مسبقاً'); end if;
  if btrim(coalesce(p_reason, '')) = '' then perform private.fail('invalid', 'اكتب سبب الإلغاء'); end if;
  update private.counters set value = value + 1 where name = 'receipt' returning value into v_no;
  insert into public.payments (member_id, event_id, amount, method, received_by, receipt_no, note, reverses_id)
  values (o.member_id, o.event_id, o.amount, o.method, me.id, v_no, btrim(p_reason), o.id)
  returning * into r;
  select * into m from public.members where id = o.member_id;
  perform private.audit('payment.reverse', 'ألغى الوصل ' || o.receipt_no || ' (' || m.full_name || '): ' || btrim(p_reason), o.id::text);
  return r;
end $$;

-- ---------------------------------------------------------------- «دفعتُ»
create or replace function public.create_claim(p_event_id uuid, p_amount bigint, p_to_profile_id uuid default null, p_note text default null)
returns public.payment_claims
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  c public.payment_claims;
  t uuid;
begin
  if me.member_id is null then perform private.fail('forbidden', 'حسابك غير مرتبط بفرد'); end if;
  perform private.check_amount(p_amount);
  if exists (select 1 from public.payment_claims where member_id = me.member_id and event_id is not distinct from p_event_id and status = 'pending') then
    perform private.fail('conflict', 'لديك تبليغ سابق بانتظار التأكيد لهذه المناسبة');
  end if;
  if p_event_id is not null and not exists (select 1 from public.events where id = p_event_id and status in ('published', 'closed')) then
    perform private.fail('invalid', 'المناسبة غير متاحة للدفع');
  end if;
  if p_to_profile_id is not null and not exists (select 1 from public.profiles where id = p_to_profile_id and status = 'approved') then
    perform private.fail('not_found', 'المستلم غير موجود');
  end if;
  insert into public.payment_claims (member_id, event_id, amount, to_profile_id, note)
  values (me.member_id, p_event_id, p_amount, p_to_profile_id, nullif(btrim(coalesce(p_note, '')), ''))
  returning * into c;
  for t in
    select id from public.profiles where id = p_to_profile_id
    union
    select id from public.profiles where p_to_profile_id is null and role = 'treasurer' and status = 'approved'
  loop
    perform private.notify(t, 'claim', 'تبليغ دفع', me.display_name || ' يقول إنه سلّم ' || private.format_iqd(p_amount), '/claims');
  end loop;
  return c;
end $$;

-- تأكيد التبليغ (← دفعة بوصل) أو رفضه — لمن الفرد في نطاقه
create or replace function public.resolve_claim(p_id uuid, p_confirm boolean) returns public.payment_claims
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  c public.payment_claims;
  pay public.payments;
  prof uuid;
begin
  select * into c from public.payment_claims where id = p_id for update;
  if not found then perform private.fail('not_found', 'التبليغ غير موجود'); end if;
  if not public.in_scope(c.member_id) then perform private.fail('forbidden', 'لا تملك صلاحية تأكيد هذا التبليغ'); end if;
  if c.status <> 'pending' then perform private.fail('conflict', 'عولج هذا التبليغ مسبقاً'); end if;
  if p_confirm then
    pay := private.record_payment(me, c.member_id, c.event_id, c.amount, 'cash', c.note, null);
  else
    prof := private.profile_of_member(c.member_id);
    if prof is not null then
      perform private.notify(prof, 'claim', 'لم يُؤكَّد تبليغك', 'لم يجد المستلم هذا المبلغ. تواصل معه.', '/dues');
    end if;
  end if;
  update public.payment_claims set
    status = case when p_confirm then 'confirmed' else 'rejected' end::public.claim_status,
    resolved_by = me.id, resolved_at = clock_timestamp(), payment_id = pay.id
  where id = p_id returning * into c;
  perform private.audit('claim.' || case when p_confirm then 'confirm' else 'reject' end,
    case when p_confirm then 'أكّد' else 'رفض' end || ' تبليغ دفع بمبلغ ' || private.format_iqd(c.amount), c.id::text);
  return c;
end $$;

-- ---------------------------------------------------------------- المصروفات والصندوق
create or replace function public.list_expenses() returns setof public.expenses
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.staff();
  return query select * from public.expenses order by created_at desc;
end $$;

create or replace function public.add_expense(p_amount bigint, p_event_id uuid, p_description text) returns public.expenses
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  x public.expenses;
begin
  perform private.check_amount(p_amount);
  if btrim(coalesce(p_description, '')) = '' then perform private.fail('invalid', 'اكتب وصف المصروف'); end if;
  if p_event_id is not null and not exists (select 1 from public.events where id = p_event_id) then
    perform private.fail('not_found', 'المناسبة غير موجودة');
  end if;
  insert into public.expenses (amount, event_id, description, spent_by)
  values (p_amount, p_event_id, btrim(p_description), me.id) returning * into x;
  perform private.audit('expense.add', 'صرف ' || private.format_iqd(p_amount) || ': ' || x.description, x.id::text);
  return x;
end $$;

-- رصيد الصندوق = الدفعات الفعّالة − المصروفات (للمسؤولين)
create or replace function public.fund_summary() returns table (income bigint, expenses bigint, balance bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.staff();
  return query
    with i as (select coalesce(sum(amount), 0) as v from private.effective_payments),
         x as (select coalesce(sum(amount), 0) as v from public.expenses)
    select i.v::bigint, x.v::bigint, (i.v - x.v)::bigint from i, x;
end $$;
