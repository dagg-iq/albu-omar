-- =============================================================================
-- البو عمر — ٧: الإشعارات الفورية (pg_net ← دالة push)، البث اللحظي (Realtime)، التذكير التلقائي (pg_cron)
-- كل ما يحتاج إضافات Supabase محمي: يُتجاوز بهدوء في الاختبار المحلي. آمن لإعادة التشغيل.
-- =============================================================================

do $$
begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net غير متاح هنا (طبيعي في الاختبار المحلي): %', sqlerrm;
end $$;

-- أسرار الخادم (رابط دالة push وسرها) — غير مكشوفة للتطبيق. تُملأ مرة واحدة (انظر supabase/README.md):
--   insert into private.settings values ('push_url', 'https://<ref>.supabase.co/functions/v1/push'), ('push_secret', '<سر>')
--   on conflict (key) do update set value = excluded.value;
create table if not exists private.settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
revoke all on private.settings from public;

create or replace function private.push_hook() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  hook_url text;
  hook_secret text;
begin
  select value into hook_url from private.settings where key = 'push_url';
  select value into hook_secret from private.settings where key = 'push_secret';
  if hook_url is null or hook_secret is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using hook_url,
      jsonb_build_object('type', 'INSERT', 'table', tg_table_name, 'schema', tg_table_schema, 'record', to_jsonb(new)),
      jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', hook_secret);
  return new;
exception when others then
  -- الإشعار لا يمنع حفظ العملية أبداً
  return new;
end $$;

drop trigger if exists push_notifications on public.notifications;
create trigger push_notifications after insert on public.notifications
  for each row execute function private.push_hook();

drop trigger if exists push_messages on public.messages;
create trigger push_messages after insert on public.messages
  for each row when (new.kind <> 'system') execute function private.push_hook();

-- ---------------------------------------------------------------- Realtime
-- الجداول المالية لا تُبث أبداً: يُبث «نبض» الموضوع فقط (change_ticks)، والإشعارات والرسائل
-- (التي تحميها RLS لكل مشترك).
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['change_ticks', 'notifications', 'messages', 'message_reactions', 'conversation_members'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------- التذكير التلقائي
-- لكل من بقي عليه شيء في مناسبة جارية: تذكير كل reminder_every_days يوماً (٠ = لا تذكير)
create or replace function private.send_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare
  every_days int := coalesce((select reminder_every_days from public.app_settings where id = 1), 0);
  r record;
  n int := 0;
begin
  if every_days <= 0 then return 0; end if;
  for r in
    select l.event_id, l.remaining, e.title, p.id as profile_id
    from private.ledger_lines(null) l
    join public.events e on e.id = l.event_id and e.status = 'published'
    join public.profiles p on p.member_id = l.member_id and p.status = 'approved'
    where l.remaining > 0
      and not exists (
        select 1 from public.notifications x
        where x.profile_id = p.id and x.kind in ('reminder', 'due') and x.link = '/event/' || l.event_id
          and x.created_at > now() - make_interval(days => every_days))
  loop
    perform private.notify(r.profile_id, 'reminder', 'تذكير: ' || r.title, 'بقي عليك ' || private.format_iqd(r.remaining), '/event/' || r.event_id);
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
begin
  create extension if not exists pg_cron;
  -- يومياً الساعة ٥ مساءً بتوقيت بغداد (١٤:٠٠ UTC)
  perform cron.schedule('albuomar-reminders', '7 14 * * *', 'select private.send_reminders()');
exception when others then
  raise notice 'pg_cron غير متاح هنا (طبيعي في الاختبار المحلي): %', sqlerrm;
end $$;
