-- =============================================================================
-- البو عمر — ٨: الصلاحيات النهائية (يُشغَّل بعد كل ما سبق، ويُعاد تشغيله بعد أي migration جديد يضيف جداول أو دوال)
--   • لا كتابة مباشرة على أي جدول من التطبيق: كل كتابة عبر الدوال (RPC) التي تتحقق وتسجّل.
--   • anon (قبل الدخول) لا يرى إلا نسخ التطبيق.
--   • المخطط private مغلق تماماً أمام التطبيق.
-- آمن لإعادة التشغيل.
-- =============================================================================

revoke all on schema private from public;
do $$
begin
  execute 'revoke all on schema private from anon, authenticated';
  execute 'revoke all on all tables in schema private from anon, authenticated';
  execute 'revoke all on all functions in schema private from public, anon, authenticated';
exception when undefined_object then null;
end $$;

-- الجداول: قراءة فقط (والـ RLS تحدد الصفوف)
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
grant select on public.app_versions to anon;

-- الدوال: للمستخدم المسجّل فقط (كل دالة تتحقق بنفسها من الدور والحالة)
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- service_role (دوال الخادم) — كما في Supabase افتراضياً
do $$
begin
  execute 'grant all on all tables in schema public to service_role';
  execute 'grant execute on all functions in schema public to service_role';
  execute 'grant usage on schema private to service_role';
exception when undefined_object then null;
end $$;

-- دوال الخادم فقط
do $$
declare f text;
begin
  foreach f in array array[
    'public.save_id_read(jsonb)', 'public.hit_rate_limit(text, int, int)', 'public.log_service_action(uuid, text, text, text)',
    'public.expired_id_cards()', 'public.forget_card_keys(uuid[])'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
