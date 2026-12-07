-- =============================================================================
-- البو عمر — ٦: الأخبار، الدردشة، الإشعارات، رموز الأجهزة
-- آمن لإعادة التشغيل.
-- =============================================================================

-- ---------------------------------------------------------------- الأخبار
-- p_input بأسماء النموذج: kind, title, body, place, startsAt, endsAt, eventId, pinned
create or replace function public.create_post(p_input jsonb) returns public.posts
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  po public.posts;
  t uuid;
begin
  if btrim(coalesce(p_input ->> 'title', '')) = '' then perform private.fail('invalid', 'اكتب العنوان'); end if;
  insert into public.posts (kind, title, body, place, starts_at, ends_at, event_id, pinned, created_by)
  values (coalesce(nullif(p_input ->> 'kind', ''), 'announcement')::public.post_kind, btrim(p_input ->> 'title'),
    btrim(coalesce(p_input ->> 'body', '')), nullif(p_input ->> 'place', ''), nullif(p_input ->> 'startsAt', '')::timestamptz,
    nullif(p_input ->> 'endsAt', '')::timestamptz, nullif(p_input ->> 'eventId', '')::uuid,
    coalesce((p_input ->> 'pinned')::boolean, false), me.id)
  returning * into po;
  for t in select id from public.profiles where status = 'approved' and id <> me.id loop
    perform private.notify(t, 'post', po.title, left(po.body, 80), '/news');
  end loop;
  perform private.audit('post.create',
    'نشر ' || case when po.kind = 'obituary' then 'نعي' else 'إعلاناً' end || ': «' || po.title || '»', po.id::text);
  return po;
end $$;

create or replace function public.delete_post(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.staff();
  po public.posts;
begin
  delete from public.posts where id = p_id returning * into po;
  if not found then perform private.fail('not_found', 'غير موجود'); end if;
  perform private.audit('post.delete', 'حذف «' || po.title || '»', p_id::text);
end $$;

-- ---------------------------------------------------------------- الدردشة
create or replace function private.reactions_of(p_message uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.emoji, x.ids), '{}'::jsonb)
  from (select emoji, jsonb_agg(profile_id order by created_at) as ids from public.message_reactions
        where message_id = p_message group by emoji) x
$$;

create or replace function private.message_json(m public.messages) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(m) || jsonb_build_object('reactions', private.reactions_of(m.id))
$$;

create or replace function private.conversation_of(p_conv uuid) returns public.conversations
language plpgsql stable security definer set search_path = '' as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = p_conv;
  if not found or not public.can_see_conversation(p_conv) then perform private.fail('not_found', 'المحادثة غير موجودة'); end if;
  return c;
end $$;

create or replace function public.list_conversations()
returns table (id uuid, kind public.conversation_kind, title text, branch public.branch_key, member_ids uuid[],
  read_only boolean, created_at timestamptz, last jsonb, unread int, size int)
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles := private.approved();
begin
  return query
    with v as (
      select c.*,
        (select m from public.messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as lastm,
        (select r.last_read_at from public.conversation_reads r where r.conversation_id = c.id and r.profile_id = me.id) as read_at
      from public.conversations c
      where public.can_see_conversation(c.id)
    )
    select v.id, v.kind,
      case when v.kind = 'direct' then coalesce((
        select p.display_name from public.conversation_members cm join public.profiles p on p.id = cm.profile_id
        where cm.conversation_id = v.id and cm.profile_id <> me.id limit 1), v.title) else v.title end,
      v.branch,
      case when v.kind in ('group', 'direct') then
        (select array_agg(cm.profile_id order by cm.joined_at, cm.profile_id) from public.conversation_members cm where cm.conversation_id = v.id) end,
      v.read_only, v.created_at,
      case when (v.lastm).id is null then null else private.message_json(v.lastm) end,
      (select count(*) from public.messages m where m.conversation_id = v.id and m.created_at > coalesce(v.read_at, '-infinity'::timestamptz)
         and m.sender_id <> me.id and m.deleted_at is null)::int,
      (case
        when v.kind in ('group', 'direct') then (select count(*) from public.conversation_members cm where cm.conversation_id = v.id)
        when v.kind = 'branch' then (select count(*) from public.profiles p left join public.members mm on mm.id = p.member_id
          where p.status = 'approved' and (p.role in ('owner', 'admin', 'treasurer') or mm.branch = v.branch))
        else (select count(*) from public.profiles p where p.status = 'approved') end)::int
    from v
    order by case v.kind when 'announcements' then 0 when 'tribe' then 1 else 2 end,
      coalesce((v.lastm).created_at, v.created_at) desc;
end $$;

-- آخر ٦٠ رسالة قبل لحظة معيّنة (الأقدم أولاً). المحذوفة بلا نص ولا وسائط
create or replace function public.list_messages(p_conv uuid, p_before timestamptz default null)
returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.approved();
  perform private.conversation_of(p_conv);
  return query
    select private.message_json(x.m) from (
      select m, m.created_at as at from public.messages m where m.conversation_id = p_conv and (p_before is null or m.created_at < p_before)
      order by m.created_at desc limit 60
    ) x order by x.at;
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

create or replace function public.delete_message(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  m public.messages;
begin
  select * into m from public.messages where id = p_id;
  if not found or not public.can_see_conversation(m.conversation_id) then perform private.fail('not_found', 'الرسالة غير موجودة'); end if;
  if m.sender_id <> me.id and me.role not in ('owner', 'admin', 'treasurer') then perform private.fail('forbidden', 'لا يمكنك حذف رسالة غيرك'); end if;
  update public.messages set deleted_at = clock_timestamp(), body = '', media_url = null where id = p_id;
  if m.sender_id <> me.id then perform private.audit('message.delete', 'حذف رسالة في المحادثة', p_id::text); end if;
end $$;

-- تفاعل واحد لكل شخص: نفس الرمز مرة ثانية يزيله، ورمز آخر يستبدله
create or replace function public.react(p_message uuid, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  m public.messages;
  had text;
begin
  select * into m from public.messages where id = p_message;
  if not found or not public.can_see_conversation(m.conversation_id) then perform private.fail('not_found', 'الرسالة غير موجودة'); end if;
  if length(coalesce(p_emoji, '')) not between 1 and 16 then perform private.fail('invalid', 'تفاعل غير صحيح'); end if;
  select emoji into had from public.message_reactions where message_id = p_message and profile_id = me.id;
  if had = p_emoji then
    delete from public.message_reactions where message_id = p_message and profile_id = me.id;
  else
    insert into public.message_reactions (message_id, profile_id, emoji) values (p_message, me.id, p_emoji)
    on conflict (message_id, profile_id) do update set emoji = excluded.emoji, created_at = clock_timestamp();
  end if;
end $$;

create or replace function public.mark_read(p_conv uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := private.approved();
begin
  perform private.conversation_of(p_conv);
  insert into public.conversation_reads (conversation_id, profile_id, last_read_at) values (p_conv, me.id, clock_timestamp())
  on conflict (conversation_id, profile_id) do update set last_read_at = excluded.last_read_at;
end $$;

-- محادثة خاصة واحدة لكل شخصين
create or replace function public.open_direct(p_profile uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := private.approved();
  other public.profiles;
  v_key text;
  v_id uuid;
begin
  if p_profile = me.id then perform private.fail('invalid', 'لا يمكن مراسلة نفسك'); end if;
  select * into other from public.profiles where id = p_profile and status = 'approved';
  if not found then perform private.fail('not_found', 'الحساب غير موجود'); end if;
  v_key := least(me.id::text, p_profile::text) || ':' || greatest(me.id::text, p_profile::text);
  insert into public.conversations (kind, title, direct_key, created_by) values ('direct', other.display_name, v_key, me.id)
  on conflict (direct_key) do nothing;
  select id into v_id from public.conversations where direct_key = v_key;
  insert into public.conversation_members (conversation_id, profile_id) values (v_id, me.id), (v_id, p_profile)
  on conflict do nothing;
  return v_id;
end $$;

-- ---------------------------------------------------------------- الإشعارات ورموز الأجهزة
create or replace function public.mark_notifications_read() returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := private.me();
begin
  update public.notifications set read_at = clock_timestamp() where profile_id = me.id and read_at is null;
end $$;

create or replace function public.register_push_token(p_kind public.push_kind, p_token text, p_platform text default null, p_device text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := private.me();
begin
  if length(coalesce(p_token, '')) not between 1 and 4000 then perform private.fail('invalid', 'رمز الجهاز غير صحيح'); end if;
  insert into public.push_tokens (profile_id, kind, token, platform, device) values (me.id, p_kind, p_token, left(p_platform, 40), left(p_device, 120))
  on conflict (token) do update set profile_id = me.id, kind = excluded.kind, platform = excluded.platform,
    device = excluded.device, last_seen_at = now();
end $$;

create or replace function public.unregister_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := private.me();
begin
  delete from public.push_tokens where token = p_token and profile_id = me.id;
end $$;
