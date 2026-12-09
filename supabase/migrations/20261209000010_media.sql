-- =============================================================================
-- البو عمر — ١٠: الوسائط والمساحة على خطة Supabase المجانية (قرار محمد ٢٠٢٦-١٢-٠٩)
--   • list_messages: جلب الرسائل الأحدث من لحظة (p_after) أو رسائل محددة (p_ids) — بدل إعادة تحميل المحادثة مع كل رسالة.
--   • زر طوارئ: إيقاف إرسال الصور (chat_images).
--   • حذف وسائط الدردشة الأقدم من كذا شهراً (chat_media_months، ٠ = تبقى) — النص يبقى دائماً.
--   • ملفات الرسائل المحذوفة تُجمع في سلة وتُحذف من التخزين بالمهمة اليومية (لا تبقى تشغل المساحة).
--   • storage_usage: استهلاك القاعدة والملفات مقابل حدود الخطة المجانية (للشيخ والمدير)،
--     وstorage_alert_check: إشعار للشيخ والمدير عند ٧٠٪ و٩٠٪ (تستدعيه المهمة اليومية).
-- آمن لإعادة التشغيل.
-- =============================================================================

alter table public.app_settings add column if not exists chat_images boolean not null default true;
alter table public.app_settings add column if not exists chat_media_months int not null default 0;
alter table public.app_settings add column if not exists storage_alert int not null default 0;
do $$ begin
  alter table public.app_settings add constraint app_settings_chat_media_months_check check (chat_media_months between 0 and 120);
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- الإعدادات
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
  if p_patch ? 'chatMediaMonths' and coalesce((p_patch ->> 'chatMediaMonths')::numeric, -1) not between 0 and 120 then
    perform private.fail('invalid', 'المدة غير صحيحة');
  end if;
  update public.app_settings set
    default_step = coalesce((p_patch ->> 'defaultStep')::bigint, default_step),
    auto_approve_exact = coalesce((p_patch ->> 'autoApproveExact')::boolean, auto_approve_exact),
    id_retention_days = coalesce((p_patch ->> 'idRetentionDays')::int, id_retention_days),
    reminder_every_days = coalesce((p_patch ->> 'reminderEveryDays')::int, reminder_every_days),
    show_collected_percent = coalesce((p_patch ->> 'showCollectedPercent')::boolean, show_collected_percent),
    contact_phone = coalesce(p_patch ->> 'contactPhone', contact_phone),
    chat_images = coalesce((p_patch ->> 'chatImages')::boolean, chat_images),
    chat_media_months = coalesce((p_patch ->> 'chatMediaMonths')::int, chat_media_months),
    updated_at = now(), updated_by = me.id
  where id = 1 returning * into s;
  perform private.audit('settings.update', 'عدّل الإعدادات', null, p_patch);
  return s;
end $$;

-- ---------------------------------------------------------------- الرسائل
drop function if exists public.list_messages(uuid, timestamptz);
-- آخر ٦٠ رسالة قبل لحظة (الأقدم أولاً)؛ أو الأحدث من p_after (حتى ٢٠٠)؛ أو رسائل محددة p_ids (حتى ١٠٠). المحذوفة بلا نص ولا وسائط
create or replace function public.list_messages(p_conv uuid, p_before timestamptz default null, p_after timestamptz default null,
  p_ids uuid[] default null)
returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.approved();
  perform private.conversation_of(p_conv);
  if p_ids is not null then
    return query
      select private.message_json(m) from public.messages m
      where m.conversation_id = p_conv and m.id = any (p_ids[1:100])
      order by m.created_at;
  elsif p_after is not null then
    return query
      select private.message_json(x.m) from (
        select m, m.created_at as at from public.messages m where m.conversation_id = p_conv and m.created_at > p_after
        order by m.created_at limit 200
      ) x order by x.at;
  else
    return query
      select private.message_json(x.m) from (
        select m, m.created_at as at from public.messages m where m.conversation_id = p_conv and (p_before is null or m.created_at < p_before)
        order by m.created_at desc limit 60
      ) x order by x.at;
  end if;
end $$;

create or replace function public.send_message(p_conv uuid, p_body text, p_kind public.message_kind default 'text',
  p_media_url text default null, p_duration_ms int default null, p_reply_to uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  c public.conversations := private.conversation_of(p_conv);
  m public.messages;
  v_kind public.message_kind := coalesce(p_kind, 'text');
begin
  if c.read_only and me.role not in ('owner', 'admin', 'treasurer') then perform private.fail('forbidden', 'هذه القناة للإعلانات فقط'); end if;
  if v_kind = 'system' and me.role not in ('owner', 'admin', 'treasurer') then perform private.fail('forbidden', 'نوع رسالة غير مسموح'); end if;
  if v_kind = 'text' and btrim(coalesce(p_body, '')) = '' then perform private.fail('invalid', 'الرسالة فارغة'); end if;
  if length(coalesce(p_body, '')) > 4000 then perform private.fail('invalid', 'الرسالة طويلة جداً'); end if;
  if v_kind in ('image', 'voice') and nullif(p_media_url, '') is null then perform private.fail('invalid', 'المرفق مفقود'); end if;
  if v_kind = 'image' and not (select chat_images from public.app_settings where id = 1) then
    perform private.fail('forbidden', 'إرسال الصور متوقف مؤقتاً');
  end if;
  if p_reply_to is not null and not exists (select 1 from public.messages where id = p_reply_to and conversation_id = p_conv) then
    perform private.fail('invalid', 'الرسالة المردود عليها غير موجودة');
  end if;
  insert into public.messages (conversation_id, sender_id, kind, body, media_url, duration_ms, reply_to_id)
  values (p_conv, me.id, v_kind, btrim(coalesce(p_body, '')), nullif(p_media_url, ''), p_duration_ms, p_reply_to)
  returning * into m;
  insert into public.conversation_reads (conversation_id, profile_id, last_read_at) values (p_conv, me.id, m.created_at)
  on conflict (conversation_id, profile_id) do update set last_read_at = excluded.last_read_at;
  return private.message_json(m);
end $$;

-- ---------------------------------------------------------------- سلة الملفات
-- كل ملف دردشة يفقد رسالته (حذف الرسالة، أو انتهاء مدة الحفظ) يدخل السلة، والمهمة اليومية تحذفه من التخزين
create table if not exists private.media_trash (
  path text primary key,
  is_image boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function private.trash_chat_media() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.media_url like 'chat:%' and new.media_url is distinct from old.media_url then
    insert into private.media_trash (path, is_image) values (substr(old.media_url, 6), old.kind = 'image')
    on conflict (path) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists messages_trash_media on public.messages;
create trigger messages_trash_media after update of media_url on public.messages
  for each row execute function private.trash_chat_media();

-- وسائط أقدم من chat_media_months شهراً تُفصل عن رسائلها (فتدخل السلة). يعيد عددها
create or replace function public.expire_chat_media() returns int
language plpgsql security definer set search_path = '' as $$
declare v_months int; v_n int;
begin
  select chat_media_months into v_months from public.app_settings where id = 1;
  if coalesce(v_months, 0) <= 0 then return 0; end if;
  update public.messages set media_url = null
  where media_url like 'chat:%' and kind in ('image', 'voice') and deleted_at is null
    and created_at < now() - make_interval(months => v_months);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function public.media_trash_take(p_limit int default 500)
returns table (path text, is_image boolean)
language sql stable security definer set search_path = '' as $$
  select t.path, t.is_image from private.media_trash t order by t.created_at limit greatest(1, least(coalesce(p_limit, 500), 1000))
$$;

create or replace function public.media_trash_done(p_paths text[]) returns void
language sql security definer set search_path = '' as $$
  delete from private.media_trash where path = any (p_paths)
$$;

-- ---------------------------------------------------------------- المساحة
-- حدود خطة Supabase المجانية: القاعدة ٥٠٠ م.ب، الملفات ١ غ.ب (التنزيل الشهري ٥ غ.ب لا يُقرأ من داخل القاعدة)
create or replace function private.usage_json() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_db bigint := pg_database_size(current_database());
  v_db_limit bigint := 500::bigint * 1024 * 1024;
  v_files_limit bigint := 1024::bigint * 1024 * 1024;
  v_buckets jsonb := '[]'::jsonb;
  v_files bigint := 0;
begin
  if to_regclass('storage.objects') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('bucket', t.bucket_id, 'bytes', t.bytes, 'count', t.n) order by t.bytes desc), '[]'::jsonb),
             coalesce(sum(t.bytes), 0)::bigint
      from (select o.bucket_id, sum(coalesce((o.metadata ->> 'size')::bigint, 0))::bigint as bytes, count(*) as n
            from storage.objects o group by o.bucket_id) t
    $q$ into v_buckets, v_files;
  end if;
  return jsonb_build_object(
    'dbBytes', v_db, 'dbLimit', v_db_limit, 'filesBytes', v_files, 'filesLimit', v_files_limit, 'buckets', v_buckets,
    'percent', round(greatest(v_db::numeric / v_db_limit, v_files::numeric / v_files_limit) * 1000) / 10);
end $$;

create or replace function public.storage_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles := private.approved();
begin
  if me.role not in ('owner', 'admin') then perform private.fail('forbidden', 'للشيخ والمدير فقط'); end if;
  return private.usage_json();
end $$;

-- منطق التنبيه منفصلاً (يُختبر بنسبة معطاة): إشعار للشيخ والمدير مرة عند تجاوز ٧٠٪ ومرة عند ٩٠٪،
-- ويُصفَّر التنبيه إذا نزل الاستهلاك تحت ٦٠٪. يعيد المستوى الحالي (٠ أو ٧٠ أو ٩٠)
create or replace function private.storage_alert_apply(p_pct numeric) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_prev int;
  v_level int := case when p_pct >= 90 then 90 when p_pct >= 70 then 70 else 0 end;
  v_txt text := translate(round(p_pct)::text, '0123456789', '٠١٢٣٤٥٦٧٨٩');
begin
  select storage_alert into v_prev from public.app_settings where id = 1;
  if v_level > coalesce(v_prev, 0) then
    insert into public.notifications (profile_id, kind, title, body, link)
    select p.id, 'account', 'المساحة: ' || v_txt || '٪ من الخطة المجانية',
      case when v_level >= 90
        then 'اقتربت المساحة من الامتلاء. من لوحة التحكم ← الإعدادات: أوقف الصور مؤقتاً أو احذف صور الدردشة القديمة. وحان وقت الانتقال إلى Cloudflare.'
        else 'استُعمل جزء كبير من المساحة المجانية. راجع «المساحة» في لوحة التحكم، وخطّط للانتقال إلى Cloudflare.' end,
      null
    from public.profiles p where p.role in ('owner', 'admin') and p.status = 'approved';
    update public.app_settings set storage_alert = v_level where id = 1;
  elsif p_pct < 60 and coalesce(v_prev, 0) > 0 then
    update public.app_settings set storage_alert = 0 where id = 1;
  end if;
  return v_level;
end $$;

-- تُستدعى من المهمة اليومية (دالة admin-users)
create or replace function public.storage_alert_check() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u jsonb := private.usage_json();
begin
  return u || jsonb_build_object('level', private.storage_alert_apply((u ->> 'percent')::numeric));
end $$;

-- ---------------------------------------------------------------- الصلاحيات (هذا الملف يأتي بعد ٨_grants)
revoke execute on function public.list_messages(uuid, timestamptz, timestamptz, uuid[]) from public, anon;
grant execute on function public.list_messages(uuid, timestamptz, timestamptz, uuid[]) to authenticated;
revoke execute on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;
revoke execute on function public.update_settings(jsonb) from public, anon;
grant execute on function public.update_settings(jsonb) to authenticated;
revoke execute on function public.send_message(uuid, text, public.message_kind, text, int, uuid) from public, anon;
grant execute on function public.send_message(uuid, text, public.message_kind, text, int, uuid) to authenticated;
-- دوال المهمة اليومية فقط (دالة الخادم admin-users بمفتاح الخدمة)
do $$
declare f text;
begin
  foreach f in array array[
    'public.expire_chat_media()', 'public.media_trash_take(int)', 'public.media_trash_done(text[])', 'public.storage_alert_check()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
revoke all on function private.usage_json() from public;
revoke all on function private.storage_alert_apply(numeric) from public;
revoke all on function private.trash_chat_media() from public;
do $$
begin
  execute 'grant execute on all functions in schema public to service_role';
  execute 'grant usage on schema private to service_role';
exception when undefined_object then null;
end $$;
