\set ON_ERROR_STOP 1
-- اختبارات الصلاحيات والمال على Postgres محلي (يُشغّله tests/run.sh بعد الـ migrations والـ seed).
-- كل مستخدم يُنتحل بـ role authenticated + request.jwt.claims كما يفعل Supabase.

-- ---------------------------------------------------------------- أدوات
create temp table ctx (k text primary key, v text);
grant all on ctx to public;
create or replace function pg_temp.put(k text, v text) returns void language sql as $$
  insert into pg_temp.ctx values (k, v) on conflict (k) do update set v = excluded.v $$;
create or replace function pg_temp.get(k text) returns text language sql as $$ select v from pg_temp.ctx where ctx.k = $1 $$;
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false);
end $$;
-- يتوقع خطأ برمز SQLSTATE محدد
create or replace function pg_temp.expect(p_sql text, p_state text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then return; end if;
    raise exception '[%] توقعت الخطأ % وجاء % (%)', p_label, p_state, sqlstate, sqlerrm;
  end;
  raise exception '[%] توقعت الخطأ % لكن العملية نجحت!', p_label, p_state;
end $$;

-- ---------------------------------------------------------------- المستخدمون
-- a1 صانع التطبيق (مدير بلا فرد) · a2 الشيخ (١٢) · a3 أمين الصندوق (٣٠) · a4 مسؤول أسرة قاسم (١٤٤)
-- a5 فرد (٢٣، خليل) · a6 فرد (٢، خليل) · a7 فرد (١٥٠، قاسم) · a8 مسؤول أسرة سلطان (٨٦)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', '07700000001@albuomar.local'),
  ('00000000-0000-0000-0000-0000000000a2', '07700000002@albuomar.local'),
  ('00000000-0000-0000-0000-0000000000a3', '07700000003@albuomar.local'),
  ('00000000-0000-0000-0000-0000000000a4', '07700000004@albuomar.local'),
  ('00000000-0000-0000-0000-0000000000a5', '07700000005@albuomar.local'),
  ('00000000-0000-0000-0000-0000000000a6', '07700000006@albuomar.local'),
  ('00000000-0000-0000-0000-0000000000a7', '07700000007@albuomar.local'),
  ('00000000-0000-0000-0000-0000000000a8', '07700000008@albuomar.local');
do $$ begin
  assert (select count(*) from public.profiles where status = 'pending') = 8, 'لم تُنشأ الحسابات تلقائياً';
  assert (select phone from public.profiles where id = '00000000-0000-0000-0000-0000000000a5') = '07700000005', 'رقم الهاتف من البريد';
end $$;
select pg_temp.expect($$insert into auth.users (id, email) values (gen_random_uuid(), 'x@gmail.com')$$, 'AO422', 'بريد من خارج التطبيق');
select pg_temp.expect($$insert into auth.users (id, email) values (gen_random_uuid(), '12345@albuomar.local')$$, 'AO422', 'رقم غير عراقي');

update public.profiles p set status = 'approved', role = x.role::public.app_role, member_id = x.mid,
  display_name = coalesce((select full_name from public.members where id = x.mid), 'محمد حازم احمد')
from (values
  ('00000000-0000-0000-0000-0000000000a1', 'admin', null::int), ('00000000-0000-0000-0000-0000000000a2', 'owner', 12),
  ('00000000-0000-0000-0000-0000000000a3', 'treasurer', 30), ('00000000-0000-0000-0000-0000000000a4', 'collector', 144),
  ('00000000-0000-0000-0000-0000000000a5', 'member', 23), ('00000000-0000-0000-0000-0000000000a6', 'member', 2),
  ('00000000-0000-0000-0000-0000000000a7', 'member', 150), ('00000000-0000-0000-0000-0000000000a8', 'collector', 86)
) as x(id, role, mid) where p.id = x.id::uuid;
insert into public.collector_scopes values ('00000000-0000-0000-0000-0000000000a4', 'qasim'), ('00000000-0000-0000-0000-0000000000a8', 'sultan');
insert into public.member_notes values (150, 'ملاحظة على فرد من قاسم'), (2, 'ملاحظة على فرد من خليل');

-- ---------------------------------------------------------------- ١. أمين الصندوق ينشئ وينشر المناسبات
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$
declare
  e1 public.events; e2 public.events; e3 public.events; e4 public.events;
  everyone jsonb := (select jsonb_agg(jsonb_build_object('memberId', id, 'weight', default_weight) order by sort_order) from public.members where status = 'active');
  seven jsonb := (select jsonb_agg(jsonb_build_object('memberId', x.id, 'weight', case when x.rn = 1 then 0 else 1 end) order by x.rn)
                  from (select id, row_number() over (order by sort_order) rn from public.members order by sort_order limit 7) x);
  halves jsonb := (select jsonb_agg(jsonb_build_object('memberId', id, 'weight', case when id % 9 = 4 then 0.5 else 1 end,
                     'exemptReason', case when id % 9 = 4 then 'نصف حصة (طالب)' end) order by sort_order) from public.members where status = 'active');
begin
  e1 := public.create_event('{"title":"فاتحة المرحوم","body":"نص","mode":"per_person","method":"exact","amount":10000,"step":250,"deadline":null,"beneficiary":"أهل المرحوم","confidential":false}');
  assert e1.status = 'draft' and e1.created_by = auth.uid();
  e1 := public.publish_event(e1.id, everyone);
  assert e1.status = 'published' and e1.published_at is not null and e1.surplus = 0;
  assert (select count(*) from public.event_dues where event_id = e1.id) = 174, 'عدد الحصص';
  assert (select bool_and(amount = 10000) from public.event_dues where event_id = e1.id), 'حصة الفرد';
  perform pg_temp.put('e1', e1.id::text);

  -- مثال mock.test.ts: مليون على ٧ (الأول معفى) تقريباً للأعلى لأقرب ألف
  e2 := public.create_event('{"title":"اختبار","body":"","mode":"total","method":"round_up","amount":1000000,"step":1000,"deadline":null,"beneficiary":null,"confidential":false}');
  e2 := public.publish_event(e2.id, seven);
  assert (select array_agg(d.amount order by m.sort_order) from public.event_dues d join public.members m on m.id = d.member_id where d.event_id = e2.id)
    = array[0, 167000, 167000, 167000, 167000, 167000, 167000]::bigint[], 'حصص التقريب للأعلى';
  assert e2.surplus = 2000, 'الفائض';
  perform pg_temp.put('e2', e2.id::text);

  -- سرية، بالضبط، بأوزان نصف حصة: المجموع = المطلوب تماماً
  e3 := public.create_event('{"title":"فصل عشائري","body":"تفاصيل القضية","mode":"total","method":"exact","amount":6000000,"step":250,"deadline":null,"beneficiary":"لجنة","confidential":true}');
  e3 := public.publish_event(e3.id, halves);
  assert (select sum(amount) from public.event_dues where event_id = e3.id) = 6000000, 'مجموع الحصص بالضبط';
  assert (select count(*) from public.event_dues where event_id = e3.id and weight = 0.5 and exempt_reason is not null) > 0, 'الأوزان والأسباب';
  perform pg_temp.put('e3', e3.id::text);

  e4 := public.create_event('{"title":"مسودة علاج","body":"سري","mode":"per_person","amount":15000}');
  perform pg_temp.put('e4', e4.id::text);

  assert (select count(*) from public.audit_log where action = 'event.publish') = 3, 'سجل النشر';
end $$;
select pg_temp.expect(format('select public.publish_event(%L, %L)', pg_temp.get('e2'), '[{"memberId":1}]'), 'AO409', 'نشر مرتين');
select pg_temp.expect(format('select public.update_event(%L, %L)', pg_temp.get('e2'), '{"amount":5}'), 'AO409', 'تغيير المبلغ بعد النشر');
select pg_temp.expect(format('select public.publish_event(%L, %L)', pg_temp.get('e4'), '[]'), 'AO422', 'لا دافعين');
select pg_temp.expect(format('select public.publish_event(%L, %L)', pg_temp.get('e4'), '[{"memberId":1},{"memberId":1}]'), 'AO422', 'مشارك مكرر');
select pg_temp.expect(format('select public.publish_event(%L, %L)', pg_temp.get('e4'), '[{"memberId":1,"weight":0.333}]'), 'AO422', 'وزن بثلاث منازل');
select pg_temp.expect(format('select public.publish_event(%L, %L)', pg_temp.get('e4'), '[{"memberId":9999}]'), 'AO422', 'فرد غير موجود');
select pg_temp.expect($$select public.create_event('{"title":" ","mode":"total","amount":5}')$$, 'AO422', 'عنوان فارغ');
select pg_temp.expect($$select public.create_event('{"title":"x","mode":"total","amount":1.5}')$$, 'AO422', 'مبلغ بكسر');
select pg_temp.expect(format('select public.set_event_status(%L, %L)', pg_temp.get('e4'), 'closed'), 'AO409', 'إغلاق مسودة');
do $$ begin
  assert (public.update_event(pg_temp.get('e2')::uuid, '{"title":"اختبار معدّل","amount":1000000}')).title = 'اختبار معدّل', 'تعديل النص بعد النشر';
end $$;
reset role;
-- الحصص لا تُعدّل ولا تُحذف ولا تُضاف بعد النشر (حتى بصلاحية الخادم)
select pg_temp.expect(format('update public.event_dues set amount = 1 where event_id = %L', pg_temp.get('e1')), 'AO409', 'تعديل الحصص');
select pg_temp.expect(format('delete from public.event_dues where event_id = %L', pg_temp.get('e1')), 'AO409', 'حذف الحصص');
select pg_temp.expect(format('insert into public.event_dues values (%L, 1, 1, 5, null)', pg_temp.get('e1')), 'AO409', 'إضافة حصة بعد النشر');

-- ---------------------------------------------------------------- ٢. الفرد العادي: يرى ما عليه هو فقط
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
do $$
declare d jsonb; e3 public.events;
begin
  assert (select count(*) from public.events) = 0, 'الفرد يقرأ جدول المناسبات مباشرة';
  assert not exists (select 1 from public.list_events() where status = 'draft'), 'الفرد يرى المسودة';
  select * into e3 from public.list_events() where id = pg_temp.get('e3')::uuid;
  assert e3.body = 'تفاصيل هذه المناسبة عند الشيخ.' and e3.beneficiary is null, 'تفاصيل السرية ظاهرة';
  assert (select beneficiary from public.list_events() where id = pg_temp.get('e1')::uuid) = 'أهل المرحوم', 'العادية تظهر كاملة';
  assert (select count(*) from public.event_dues) = 2 and (select bool_and(member_id = 23) from public.event_dues), 'يرى حصص غيره';
  assert (select count(*) from public.profiles) = 1, 'يرى حسابات غيره';
  assert (select count(*) from public.member_notes) = 0, 'يرى ملاحظات المسؤول';
  assert (select count(*) from public.list_members() where notes is not null) = 0, 'list_members يكشف الملاحظات';
  assert (select count(*) from public.members) = 174, 'لا يرى قائمة الأسماء';
  assert (select count(*) from public.notifications where kind = 'due') = 2, 'إشعارات المستحقات';
  assert (select count(*) from public.notifications where profile_id <> auth.uid()) = 0, 'يرى إشعارات غيره';
  d := public.my_dues();
  assert jsonb_array_length(d -> 'lines') = 2, 'سطور الكشف';
  assert d -> 'lines' -> 0 -> 'event' ->> 'id' = pg_temp.get('e3'), 'الأحدث أولاً';
  assert d -> 'lines' -> 0 -> 'event' ->> 'body' = 'تفاصيل هذه المناسبة عند الشيخ.', 'الكشف يكشف السرية';
  assert d -> 'lines' -> 1 ->> 'status' = 'unpaid' and (d ->> 'outstanding')::bigint > 10000, 'المتبقي';
  -- النسبة: أرقام فقط
  assert (select count(*) from public.event_progress()) = 3, 'نسبة الجمع';
  assert (select members from public.event_progress() where event_id = pg_temp.get('e2')::uuid) = 6, 'المعفى لا يُحسب';
end $$;
select pg_temp.expect('select public.record_payment(23, null, 1000)', 'AO403', 'الفرد يسجل دفعة');
select pg_temp.expect($$insert into public.payments (member_id, amount, received_by, receipt_no) values (23, 1, auth.uid(), 999)$$, '42501', 'إدراج مباشر في الدفعات');
select pg_temp.expect($$update public.events set title = 'x'$$, '42501', 'تعديل مباشر للمناسبات');
select pg_temp.expect($$update public.profiles set role = 'admin' where id = auth.uid()$$, '42501', 'رفع دوره بنفسه');
select pg_temp.expect('select * from public.fund_summary()', 'AO403', 'الصندوق');
select pg_temp.expect('select * from public.list_profiles()', 'AO403', 'الحسابات');
select pg_temp.expect('select * from public.list_verifications()', 'AO403', 'الطلبات');
select pg_temp.expect('select * from public.list_audit()', 'AO403', 'السجل');
select pg_temp.expect('select * from public.list_expenses()', 'AO403', 'المصروفات');
select pg_temp.expect($$select public.create_event('{"title":"x","mode":"total","amount":5}')$$, 'AO403', 'الفرد ينشئ مناسبة');
select pg_temp.expect($$select public.save_id_read('{}')$$, '42501', 'الفرد يكتب قراءة هوية');
select pg_temp.expect($$select public.hit_rate_limit('x', 1, 1)$$, '42501', 'الفرد وحد الطلبات');
select pg_temp.expect($$select public.log_service_action(auth.uid(), 'x', 'y')$$, '42501', 'الفرد يكتب في السجل');
select pg_temp.expect($$select private.allocate('total', 'exact', 1, 1, '{1}', '{1}')$$, '42501', 'المخطط الداخلي مكشوف');
reset role;

-- ---------------------------------------------------------------- ٣. الدفعات: وصل تسلسلي، منع التكرار، القيد العكسي
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$
declare p1 public.payments; again public.payments; p2 public.payments; p3 public.payments; rev public.payments; f record;
begin
  p1 := public.record_payment(23, pg_temp.get('e1')::uuid, 10000, 'cash', 'نقداً باليد', 'client-x1');
  assert p1.receipt_no = 1 and p1.received_by = auth.uid(), 'الوصل الأول';
  again := public.record_payment(23, pg_temp.get('e1')::uuid, 10000, 'cash', null, 'client-x1');
  assert again.id = p1.id and (select count(*) from public.payments) = 1, 'التكرار من صندوق الصادر';
  p2 := public.record_payment(23, null, 5000, 'transfer');
  p3 := public.record_payment(2, pg_temp.get('e1')::uuid, 10000);
  assert p2.receipt_no = 2 and p3.receipt_no = 3, 'تسلسل الوصولات';
  rev := public.reverse_payment(p3.id, 'سُجّلت لغير صاحبها');
  assert rev.reverses_id = p3.id and rev.receipt_no = 4 and rev.amount = p3.amount and rev.note = 'سُجّلت لغير صاحبها', 'القيد العكسي';
  select * into f from public.fund_summary();
  assert f.income = 15000, 'الدفعة الملغاة لا تُحسب';
  perform pg_temp.put('p2', p2.id::text);
  perform pg_temp.put('p3', p3.id::text);
  perform pg_temp.put('rev', rev.id::text);
  assert (select count(*) from public.notifications where profile_id <> auth.uid()) = 0, 'أمين الصندوق يرى إشعارات غيره';
  perform public.add_expense(3000, pg_temp.get('e1')::uuid, 'قهوة الفاتحة');
  select * into f from public.fund_summary();
  assert f.expenses = 3000 and f.balance = 12000, 'رصيد الصندوق';
end $$;
select pg_temp.expect(format('select public.reverse_payment(%L, %L)', pg_temp.get('p3'), 'مرة ثانية'), 'AO409', 'إلغاء مرتين');
select pg_temp.expect(format('select public.reverse_payment(%L, %L)', pg_temp.get('rev'), 'x'), 'AO409', 'إلغاء القيد العكسي');
select pg_temp.expect(format('select public.reverse_payment(%L, %L)', pg_temp.get('p2'), '  '), 'AO422', 'إلغاء بلا سبب');
select pg_temp.expect(format('select public.record_payment(23, %L, 1000)', pg_temp.get('e4')), 'AO422', 'دفع لمسودة');
select pg_temp.expect('select public.record_payment(23, null, 0)', 'AO422', 'مبلغ صفر');
select pg_temp.expect('select public.record_payment(9999, null, 10)', 'AO403', 'فرد غير موجود');
select pg_temp.expect($$update public.payments set amount = 1$$, '42501', 'تعديل دفعة (التطبيق)');
reset role;
-- حتى بصلاحية الخادم أو المالك: لا تعديل ولا حذف ولا تفريغ
set role service_role;
select pg_temp.expect($$update public.payments set amount = 1$$, 'AO409', 'تعديل دفعة (الخادم)');
select pg_temp.expect($$delete from public.payments$$, 'AO409', 'حذف دفعة (الخادم)');
reset role;
select pg_temp.expect($$truncate public.payments cascade$$, 'AO409', 'تفريغ الدفعات');
select pg_temp.expect($$delete from public.audit_log$$, 'AO409', 'حذف السجل');
select pg_temp.expect(format($$insert into public.payments (member_id, amount, received_by, receipt_no, reverses_id)
  values (2, 10000, '00000000-0000-0000-0000-0000000000a3', 900, %L)$$, pg_temp.get('rev')), 'AO409', 'عكس العكس مباشرة');
select pg_temp.expect(format($$insert into public.payments (member_id, event_id, amount, received_by, receipt_no, reverses_id)
  values (2, %L, 10000, '00000000-0000-0000-0000-0000000000a3', 901, %L)$$, pg_temp.get('e1'), pg_temp.get('p3')), '23505', 'إلغاء ثانٍ مباشرة');
select pg_temp.expect(format($$insert into public.payments (member_id, amount, received_by, receipt_no, reverses_id)
  values (2, 5, '00000000-0000-0000-0000-0000000000a3', 902, %L)$$, pg_temp.get('p2')), 'AO422', 'قيد عكسي لا يطابق الأصل');

-- ---------------------------------------------------------------- ٤. كشف الفرد بعد الدفع (قواعد ledger.ts)
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
do $$
declare d jsonb; due3 bigint := (select amount from public.event_dues where member_id = 23 and event_id = pg_temp.get('e3')::uuid);
begin
  d := public.my_dues();
  -- المحددة سددت الفاتحة، والعامة (٥٠٠٠) ذهبت لأقدم ما بقي: الفصل
  assert d -> 'lines' -> 1 ->> 'status' = 'paid', 'الفاتحة واصلة';
  assert (d -> 'lines' -> 0 ->> 'paid')::bigint = 5000 and d -> 'lines' -> 0 ->> 'status' = 'partial', 'العامة للأقدم';
  assert (d ->> 'outstanding')::bigint = due3 - 5000 and (d ->> 'credit')::bigint = 0 and (d ->> 'total_paid')::bigint = 15000, 'المجاميع';
  assert (select count(*) from public.payments) = 2 and (select bool_and(member_id = 23) from public.payments), 'يرى دفعات غيره';
  assert not exists (select 1 from public.payments where id = pg_temp.get('p3')::uuid), 'يقرأ دفعة غيره بالمعرّف';
  assert (select collected from public.event_progress() where event_id = pg_temp.get('e1')::uuid) = 10000, 'المجموع في النسبة';
  assert (select paid_count from public.event_progress() where event_id = pg_temp.get('e1')::uuid) = 1, 'عدد الواصلين';
end $$;
reset role;

-- ---------------------------------------------------------------- ٥. مسؤول الأسرة: أسرته فقط
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
do $$
declare p public.payments; s jsonb := public.my_session();
begin
  assert s -> 'scope' = '["qasim"]'::jsonb, 'نطاق مسؤول الأسرة';
  p := public.record_payment(150, pg_temp.get('e1')::uuid, 10000);
  assert p.received_by = auth.uid(), 'المستلم';
  perform pg_temp.put('pq', p.id::text);
  assert (select count(*) from public.payments) = 1, 'يرى دفعات غير أسرته';
  assert (select count(*) from public.event_dues where event_id = pg_temp.get('e1')::uuid) = 28, 'حصص أسرته';
  assert (select count(*) from public.member_notes) = 1 and (select member_id from public.member_notes) = 150, 'ملاحظات أسرته فقط';
  assert (select notes from public.list_members() where id = 150) is not null and (select notes from public.list_members() where id = 2) is null, 'list_members';
  assert (select count(*) from public.events) = 0, 'مسؤول الأسرة ليس مسؤولاً مالياً';
end $$;
select pg_temp.expect(format('select public.record_payment(2, %L, 1000)', pg_temp.get('e1')), 'AO403', 'يسجل لغير أسرته');
select pg_temp.expect('select * from public.fund_summary()', 'AO403', 'مسؤول الأسرة والصندوق');
select pg_temp.expect(format('select public.reverse_payment(%L, %L)', pg_temp.get('pq'), 'x'), 'AO403', 'مسؤول الأسرة يلغي');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a8');
do $$ begin
  assert (select count(*) from public.payments) = 0, 'مسؤول سلطان يرى دفعات قاسم';
  assert not exists (select 1 from public.payments where id = pg_temp.get('pq')::uuid);
  assert (select count(*) from public.event_dues where member_id = 150) = 0;
end $$;
-- معرّف العملية لا يكشف دفعة سجلها غيره لفرد خارج نطاقه
select pg_temp.expect('select public.record_payment(86, null, 1000, ''cash'', null, ''client-x1'')', 'AO409', 'معرّف عملية لغيره');
reset role;

-- ---------------------------------------------------------------- ٦. «دفعتُ» ← تأكيد ← دفعة
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a7');
do $$ declare c public.payment_claims;
begin
  c := public.create_claim(pg_temp.get('e3')::uuid, 3000, null, 'سلّمته بعد الجمعة');
  assert c.status = 'pending' and c.member_id = 150;
  perform pg_temp.put('c1', c.id::text);
end $$;
select pg_temp.expect(format('select public.create_claim(%L, 3000)', pg_temp.get('e3')), 'AO409', 'تبليغ مكرر');
select pg_temp.expect(format('select public.resolve_claim(%L, true)', pg_temp.get('c1')), 'AO403', 'الفرد يؤكد تبليغه');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a8');
select pg_temp.expect(format('select public.resolve_claim(%L, true)', pg_temp.get('c1')), 'AO403', 'مسؤول فرع آخر يؤكد');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
do $$ begin
  assert (select count(*) from public.notifications where kind = 'claim') = 1, 'إشعار أمين الصندوق';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
do $$ declare c public.payment_claims;
begin
  c := public.resolve_claim(pg_temp.get('c1')::uuid, true);
  assert c.status = 'confirmed' and c.payment_id is not null and c.resolved_by = auth.uid();
  assert (select amount from public.payments where id = c.payment_id) = 3000 and (select note from public.payments where id = c.payment_id) = 'سلّمته بعد الجمعة';
end $$;
select pg_temp.expect(format('select public.resolve_claim(%L, false)', pg_temp.get('c1')), 'AO409', 'معالجة مرتين');
reset role;

-- ---------------------------------------------------------------- ٧. التسجيل بالهوية
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', '07811112222@albuomar.local', '{"typed_name":"سعدي مهدي صالح"}'),
  ('00000000-0000-0000-0000-0000000000b2', '07811113333@albuomar.local', '{}'),
  ('00000000-0000-0000-0000-0000000000b3', '07811114444@albuomar.local', '{}'),
  ('00000000-0000-0000-0000-0000000000b4', '07811115555@albuomar.local', '{}'),
  ('00000000-0000-0000-0000-0000000000b5', '07811116666@albuomar.local', '{}');
-- قراءة الهوية تكتبها دالة id-read بصلاحية الخادم (قبل إنشاء الحساب) وتعيد رمز قراءة للتطبيق
set role service_role;
select pg_temp.put('t1', public.save_id_read('{"first":"سعدي","father":"مهدي","grandfather":"صالح","surname":"البو عمر"}')::text);
select pg_temp.put('t5', public.save_id_read('{"first":"محمد","father":"مهدي","grandfather":"صالح"}')::text);
select pg_temp.put('t4', public.save_id_read('{"first":"خليل","father":"مهدي","grandfather":"صالح"}')::text);
do $$ begin
  assert public.hit_rate_limit('id-read:1.2.3.4', 2, 60) and public.hit_rate_limit('id-read:1.2.3.4', 2, 60), 'حد الطلبات';
  assert not public.hit_rate_limit('id-read:1.2.3.4', 2, 60), 'تجاوز حد الطلبات';
  assert public.hit_rate_limit('id-read:5.6.7.8', 2, 60), 'حد لكل عنوان';
end $$;
reset role;
select pg_temp.expect($$select public.save_id_read('{"first":"x","father":"y","grandfather":"z","nationalId":"1999"}')$$, '23514', 'حفظ الرقم الوطني');
select pg_temp.expect($$insert into public.id_verifications (profile_id, typed_name, decision, card_fields)
  values ('00000000-0000-0000-0000-0000000000b4', 'x', 'review', '{"first":"x","number":"123"}')$$, '23514', 'حقل غير مسموح في الهوية');

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
do $$ declare r jsonb;
begin
  r := public.register_profile('سعدي مهدي صالح', 'https://x/avatars/b1/face.jpg', '00000000-0000-0000-0000-0000000000b1/card.jpg', pg_temp.get('t1')::uuid);
  assert r -> 'profile' ->> 'status' = 'approved' and (r -> 'profile' ->> 'member_id')::int = 3, 'القبول التلقائي';
  assert r -> 'verification' ->> 'outcome' = 'approved' and r -> 'verification' ->> 'decision' = 'approve';
  assert (public.my_session() -> 'member' ->> 'id')::int = 3;
  assert (select count(*) from public.notifications where kind = 'account') = 1, 'إشعار الترحيب';
  assert jsonb_array_length(public.my_dues() -> 'lines') >= 1, 'يرى مستحقاته فور القبول';
end $$;
select pg_temp.expect($$select public.register_profile('سعدي مهدي صالح')$$, 'AO409', 'تسجيل مرتين');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
do $$ declare r jsonb; v public.id_verifications;
begin
  -- بلا قراءة هوية (لا مفتاح Gemini) ← مراجعة المسؤول دائماً
  r := public.register_profile('سعد كريم ناصر');
  assert r -> 'profile' ->> 'status' = 'pending' and r -> 'profile' ->> 'member_id' is null, 'بانتظار المراجعة';
  select * into v from public.my_verification();
  assert v.reasons = array['card_unreadable'] and v.decision = 'review' and v.card_key is null, 'سبب المراجعة';
  perform pg_temp.put('v2', v.id::text);
  assert (select count(*) from public.members) = 0, 'المنتظر يرى الأسماء';
end $$;
select pg_temp.expect('select public.my_dues()', 'AO423', 'المنتظر وكشفه');
select pg_temp.expect('select * from public.list_events()', 'AO423', 'المنتظر والمناسبات');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
select pg_temp.expect($$select public.register_profile('علي')$$, 'AO422', 'اسم غير ثلاثي');
select pg_temp.expect($$select public.register_profile('علي حسن كاظم', null, 'someone-else/card.jpg')$$, 'AO422', 'صورة في مجلد غيره');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b5');
do $$ declare r jsonb;
begin
  -- المكتوب لا يطابق الهوية ← رفض آلي (ينتظر المسؤول ليراه)
  r := public.register_profile('سعدي مهدي صالح', null, null, pg_temp.get('t5')::uuid);
  assert r -> 'verification' ->> 'decision' = 'reject' and r -> 'verification' -> 'reasons' = '["typed_card_mismatch"]'::jsonb, 'عدم التطابق';
  assert r -> 'profile' ->> 'status' = 'pending';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
do $$ declare v public.id_verifications;
begin
  assert (select count(*) from public.notifications where kind = 'account' and title = 'طلب تسجيل جديد') = 2, 'إشعار المسؤول بالطلب';
  v := public.decide_verification(pg_temp.get('v2')::uuid, true, 4);
  assert v.outcome = 'approved' and v.member_id = 4 and v.reviewed_by = auth.uid();
  assert (select status from public.profiles where id = '00000000-0000-0000-0000-0000000000b2') = 'approved';
  assert (select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000b2') = 'خليل مهدي صالح';
end $$;
select pg_temp.expect(format('select public.decide_verification(%L, true)', pg_temp.get('v2')), 'AO409', 'قرار مرتين');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b4');
set role authenticated;
-- رمز القراءة يُستعمل مرة واحدة: رمز b1 المستهلك لا يعطي هوية ← مراجعة
do $$ declare r jsonb;
begin
  r := public.register_profile('خليل مهدي صالح', null, null, pg_temp.get('t1')::uuid);
  assert r -> 'verification' -> 'reasons' = '["card_unreadable"]'::jsonb, 'رمز قراءة مستعمل مرتين';
  perform pg_temp.put('v4', r -> 'verification' ->> 'id');
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect(format('select public.decide_verification(%L, true, 4)', pg_temp.get('v4')), 'AO409', 'فرد واحد لحسابين');
do $$ begin
  assert (public.decide_verification(pg_temp.get('v4')::uuid, false, null, 'الهوية غير واضحة')).outcome = 'rejected';
  assert (select status from public.profiles where id = '00000000-0000-0000-0000-0000000000b4') = 'rejected';
end $$;
reset role;
-- قيد قاعدة البيانات نفسه: فرد واحد = حساب معتمد واحد
select pg_temp.expect($$update public.profiles set member_id = 3, status = 'approved' where id = '00000000-0000-0000-0000-0000000000b4'$$, '23505', 'قيد الفرد الواحد');

-- ---------------------------------------------------------------- ٨. الدردشة
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
do $$
declare cs record; d uuid; m jsonb; n int;
begin
  assert (select kind from public.list_conversations() limit 1) = 'announcements', 'الإعلانات أولاً';
  assert (select count(*) from public.list_conversations() where kind = 'branch') = 1, 'فرعه فقط';
  assert (select branch from public.list_conversations() where kind = 'branch') = 'khalil';
  assert (select count(*) from public.conversations where kind = 'branch') = 1, 'RLS المحادثات';
  m := public.send_message((select id from public.conversations where slug = 'tribe'), 'السلام عليكم');
  assert (select (last ->> 'id') from public.list_conversations() where kind = 'tribe') = m ->> 'id', 'آخر رسالة';
  d := public.open_direct('00000000-0000-0000-0000-0000000000a1');
  assert public.open_direct('00000000-0000-0000-0000-0000000000a1') = d, 'محادثة خاصة واحدة';
  assert (select title from public.list_conversations() where id = d) = 'محمد حازم احمد', 'عنوان الخاص باسم الآخر';
  m := public.send_message(d, 'مرحبا');
  perform pg_temp.put('dm', d::text);
  perform pg_temp.put('dm_msg', m ->> 'id');
  perform public.react((m ->> 'id')::uuid, '👍');
  assert (select (x ->> 'reactions')::jsonb -> '👍' ->> 0 from public.list_messages(d) x) = auth.uid()::text, 'التفاعل';
  perform public.react((m ->> 'id')::uuid, '👍');
  assert (select (x -> 'reactions') from public.list_messages(d) x) = '{}'::jsonb, 'إزالة التفاعل';
end $$;
select pg_temp.expect($$select public.send_message((select id from public.conversations where slug = 'announcements'), 'مرحبا')$$, 'AO403', 'يكتب في الإعلانات');
select pg_temp.expect($$select public.list_messages((select id from public.conversations where slug = 'branch:qasim'))$$, 'AO404', 'محادثة فرع آخر');
select pg_temp.expect($$select public.send_message((select id from public.conversations where slug = 'tribe'), '  ')$$, 'AO422', 'رسالة فارغة');
select pg_temp.expect($$select public.open_direct(auth.uid())$$, 'AO422', 'يراسل نفسه');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a7');
do $$ begin
  assert (select count(*) from public.messages where conversation_id = pg_temp.get('dm')::uuid) = 0, 'يقرأ خاص غيره';
  assert (select count(*) from public.list_conversations() where id = pg_temp.get('dm')::uuid) = 0;
  assert (select count(*) from public.list_conversations() where kind = 'tribe' and unread = 1) = 1, 'غير المقروء';
  perform public.mark_read((select id from public.conversations where slug = 'tribe'));
  assert (select unread from public.list_conversations() where kind = 'tribe') = 0, 'بعد القراءة';
end $$;
select pg_temp.expect(format('select public.list_messages(%L)', pg_temp.get('dm')), 'AO404', 'يفتح خاص غيره');
select pg_temp.expect(format('select public.delete_message(%L)', pg_temp.get('dm_msg')), 'AO404', 'يحذف رسالة لا يراها');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.send_message((select id from public.conversations where slug = 'announcements'), 'إعلان');
  assert (select count(*) from public.list_conversations() where kind = 'branch') = 4, 'المسؤول يرى كل الفروع';
  perform public.delete_message(pg_temp.get('dm_msg')::uuid);
  assert (select body from public.messages where id = pg_temp.get('dm_msg')::uuid) = '', 'الحذف يمسح النص';
end $$;
reset role;

-- ---------------------------------------------------------------- ٨ب. الوسائط والمساحة (الخطة المجانية)
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$
declare t uuid := (select id from public.conversations where slug = 'tribe'); m jsonb;
begin
  m := public.send_message(t, '', 'image', 'chat:' || t || '/a1/pic.jpg');
  perform pg_temp.put('img', m ->> 'id');
  assert (select count(*) from public.list_messages(t, null, now() - interval '1 hour')) >= 1, 'الأحدث من لحظة';
  assert (select count(*) from public.list_messages(t, null, now() + interval '1 hour')) = 0, 'لا جديد بعد لحظة مستقبلية';
  assert (select count(*) from public.list_messages(t, null, null, array[(m ->> 'id')::uuid])) = 1, 'رسالة محددة';
  assert (select x ->> 'id' from public.list_messages(t, null, null, array[(m ->> 'id')::uuid]) x) = m ->> 'id';
  perform public.delete_message((m ->> 'id')::uuid);
  assert (select x ->> 'media_url' from public.list_messages(t, null, null, array[(m ->> 'id')::uuid]) x) is null, 'المحذوفة بلا ملف';
  assert (public.storage_usage() ->> 'percent')::numeric >= 0, 'المدير يرى المساحة';
  assert (public.storage_usage() ->> 'dbLimit')::bigint = 500 * 1024 * 1024, 'حد القاعدة';
  perform public.update_settings('{"chatImages":false}');
  assert not (select chat_images from public.app_settings), 'إيقاف الصور';
end $$;
select pg_temp.expect($$select public.update_settings('{"chatMediaMonths":200}')$$, 'AO422', 'مدة حفظ الوسائط خارج الحد');
select pg_temp.expect($$select public.expire_chat_media()$$, '42501', 'التطبيق يحذف الوسائط');
select pg_temp.expect($$select public.media_trash_take(10)$$, '42501', 'التطبيق يقرأ السلة');
select pg_temp.expect($$select public.storage_alert_check()$$, '42501', 'التطبيق يطلق تنبيه المساحة');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select pg_temp.expect($$select public.storage_usage()$$, 'AO403', 'الفرد والمساحة');
select pg_temp.expect($$select public.send_message((select id from public.conversations where slug = 'tribe'), '', 'image', 'chat:x/a5/p.jpg')$$, 'AO403', 'صورة والصور متوقفة');
do $$ begin
  perform public.send_message((select id from public.conversations where slug = 'tribe'), 'النص يبقى مسموحاً');
  perform public.send_message((select id from public.conversations where slug = 'tribe'), '', 'voice', 'chat:x/a5/v.m4a', 4000);
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin perform public.update_settings('{"chatImages":true}'); end $$;
reset role;
do $$
declare t uuid := (select id from public.conversations where slug = 'tribe'); n int; before int;
begin
  assert exists (select 1 from private.media_trash where path = t || '/a1/pic.jpg' and is_image), 'ملف الرسالة المحذوفة في السلة';
  -- انتهاء مدة الحفظ: رسالة صوتية عمرها ١٣ شهراً
  insert into public.messages (conversation_id, sender_id, kind, body, media_url, created_at)
  values (t, '00000000-0000-0000-0000-0000000000a5', 'voice', '', 'chat:' || t || '/a5/old.m4a', now() - interval '13 months');
  assert public.expire_chat_media() = 0, 'لا حذف والمدة صفر';
  update public.app_settings set chat_media_months = 12;
  assert public.expire_chat_media() = 1, 'تُفصل الوسائط الأقدم من ١٢ شهراً فقط';
  assert exists (select 1 from private.media_trash where path = t || '/a5/old.m4a' and not is_image), 'الصوت القديم في السلة';
  assert (select count(*) from public.messages where media_url = 'chat:' || t || '/a5/old.m4a') = 0;
  assert (select count(*) from public.media_trash_take(500)) = 2;
  perform public.media_trash_done(array[t || '/a1/pic.jpg', t || '/a5/old.m4a']);
  assert (select count(*) from private.media_trash) = 0, 'السلة فارغة بعد الحذف';
  update public.app_settings set chat_media_months = 0;
  -- التنبيه: مرة عند ٧٠ ومرة عند ٩٠، ويُصفَّر تحت ٦٠
  before := (select count(*) from public.notifications where kind = 'account');
  assert private.storage_alert_apply(50) = 0;
  assert (select count(*) from public.notifications where kind = 'account') = before, 'لا تنبيه تحت ٧٠';
  assert private.storage_alert_apply(72) = 70;
  n := (select count(*) from public.notifications where kind = 'account') - before;
  assert n = (select count(*) from public.profiles where role in ('owner', 'admin') and status = 'approved') and n > 0, 'تنبيه للشيخ والمدير';
  perform private.storage_alert_apply(80);
  assert (select count(*) from public.notifications where kind = 'account') - before = n, 'لا تكرار في نفس المستوى';
  perform private.storage_alert_apply(93);
  assert (select count(*) from public.notifications where kind = 'account') - before = 2 * n, 'تنبيه ثانٍ عند ٩٠';
  assert (select title from public.notifications where kind = 'account' order by created_at desc limit 1) like '%٩٣٪%', 'النسبة بالأرقام العربية';
  perform private.storage_alert_apply(40);
  assert (select storage_alert from public.app_settings) = 0, 'يُصفَّر تحت ٦٠';
  assert (public.storage_alert_check() ->> 'level')::int = 0, 'الفحص اليومي محلياً';
end $$;

-- ---------------------------------------------------------------- ٩. الأخبار والإعدادات والأدوار والحالة
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select pg_temp.expect($$select public.create_post('{"title":"x"}')$$, 'AO403', 'الفرد ينشر خبراً');
select pg_temp.expect($$select public.update_settings('{"showCollectedPercent":false}')$$, 'AO403', 'الفرد والإعدادات');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect($$select public.update_settings('{"showCollectedPercent":false}')$$, 'AO403', 'أمين الصندوق والإعدادات');
select pg_temp.expect($$select public.set_role('00000000-0000-0000-0000-0000000000a5', 'owner')$$, 'AO403', 'تعيين شيخ');
select pg_temp.expect($$select public.set_role('00000000-0000-0000-0000-0000000000a5', 'admin')$$, 'AO403', 'أمين الصندوق يعيّن مديراً');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
do $$ begin
  perform public.create_post('{"kind":"obituary","title":"وفاة الحاج","body":"الفاتحة في المضيف","place":"المضيف"}');
  perform public.update_settings('{"showCollectedPercent":false,"defaultStep":500}');
  assert (select default_step from public.app_settings) = 500;
  assert (select count(*) from public.event_progress()) = 3, 'المسؤول يرى النسبة دائماً';
end $$;
select pg_temp.expect($$select public.update_settings('{"defaultStep":0}')$$, 'AO422', 'فئة صفر');
select pg_temp.expect($$select public.set_account_status(auth.uid(), 'blocked')$$, 'AO403', 'يوقف نفسه');
select pg_temp.expect($$select public.set_role(auth.uid(), 'member')$$, 'AO403', 'يغيّر دوره بنفسه');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
do $$ begin
  assert (select count(*) from public.event_progress()) = 0, 'النسبة تختفي بإطفاء الإعداد';
  assert (select count(*) from public.posts) = 1 and (select count(*) from public.notifications where kind = 'post') = 1, 'الخبر وإشعاره';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  perform public.set_role('00000000-0000-0000-0000-0000000000a6', 'collector', array['khalil']::public.branch_key[]);
  perform public.set_account_status('00000000-0000-0000-0000-0000000000a5', 'blocked');
  assert (select count(*) from public.audit_log where action in ('profile.role', 'profile.status')) = 2, 'سجل الأدوار';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
do $$ begin
  assert (select count(*) from public.payments) = 4, 'مسؤول خليل يرى دفعات خليل';
  assert public.my_session() -> 'scope' = '["khalil"]'::jsonb;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select pg_temp.expect('select public.my_dues()', 'AO410', 'الموقوف');
do $$ begin
  assert (select count(*) from public.members) = 0 and (select count(*) from public.payments) = 0, 'الموقوف يقرأ';
end $$;
reset role;

-- ---------------------------------------------------------------- ١٠. قبل الدخول (anon)
set role anon;
select pg_temp.expect('select count(*) from public.members', '42501', 'anon والأفراد');
select pg_temp.expect('select public.my_dues()', '42501', 'anon والدوال');
do $$ begin assert (select count(*) from public.app_versions) = 0; end $$;
reset role;

-- ---------------------------------------------------------------- ١١. سلامة الأرقام
do $$ begin
  assert (select bool_and(receipt_no = rn) from (select receipt_no, row_number() over (order by receipt_no) rn from public.payments) x), 'وصولات متتالية بلا فجوات';
  assert (select value from private.counters where name = 'receipt') = (select max(receipt_no) from public.payments), 'العداد';
  -- النسبة = كشوف الأفراد مجمّعة
  assert (select sum(total_due) from private.ledger_summary()) = (select sum(d.amount) from public.event_dues d), 'مجموع المستحقات';
  assert (select sum(total_paid) from private.ledger_summary()) = (select sum(amount) from private.effective_payments), 'مجموع المدفوع';
  assert (select count(*) from public.change_ticks where topic in ('events', 'payments', 'claims', 'profiles', 'verifications', 'settings', 'posts', 'expenses', 'members')) = 9, 'نبضات التغيير';
  assert private.send_reminders() > 0, 'التذكير';
  assert private.send_reminders() = 0, 'لا تذكير مكرر قبل المدة';
end $$;

\echo 'rls_test: كل الاختبارات نجحت'
