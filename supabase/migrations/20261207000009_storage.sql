-- =============================================================================
-- البو عمر — ٩: التخزين (يحتاج Supabase Storage — لا يُشغَّل في الاختبار المحلي، مثل «سعي»)
--   id-cards : خاصة. يرفع كل شخص في مجلده <uid>/… أثناء التسجيل، ولا يقرؤها إلا المسؤولون (برابط مؤقت).
--   avatars  : عامة القراءة بالرابط (مسارات بمعرّفات عشوائية)، كل شخص يكتب في مجلده فقط.
--   chat     : خاصة. <conversation_id>/<uid>/… — يقرؤها ويكتبها أعضاء المحادثة فقط.
--   receipts : خاصة. مرفقات المصروفات — للمسؤولين فقط.
-- آمن لإعادة التشغيل.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('id-cards', 'id-cards', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('avatars', 'avatars', true, 524288, array['image/jpeg', 'image/png', 'image/webp']),
  ('chat', 'chat', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'audio/mp4', 'audio/m4a', 'audio/aac', 'audio/mpeg', 'audio/ogg', 'audio/webm']),
  ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- محوّل آمن: اسم المجلد الأول إلى uuid (أو null)
create or replace function public.try_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;
revoke execute on function public.try_uuid(text) from public, anon;
grant execute on function public.try_uuid(text) to authenticated;

-- ---------------------------------------------------------------- id-cards
drop policy if exists "id-cards upload own" on storage.objects;
create policy "id-cards upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'id-cards' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "id-cards staff read" on storage.objects;
create policy "id-cards staff read" on storage.objects for select to authenticated
  using (bucket_id = 'id-cards' and public.is_staff());
drop policy if exists "id-cards staff delete" on storage.objects;
create policy "id-cards staff delete" on storage.objects for delete to authenticated
  using (bucket_id = 'id-cards' and public.is_manager());

-- ---------------------------------------------------------------- avatars
drop policy if exists "avatars read" on storage.objects;
create policy "avatars read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.is_approved());
drop policy if exists "avatars upload own" on storage.objects;
create policy "avatars upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars update own" on storage.objects;
create policy "avatars update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars delete own" on storage.objects;
create policy "avatars delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_manager()));

-- ---------------------------------------------------------------- chat
drop policy if exists "chat read members" on storage.objects;
create policy "chat read members" on storage.objects for select to authenticated
  using (bucket_id = 'chat' and public.can_see_conversation(public.try_uuid((storage.foldername(name))[1])));
drop policy if exists "chat upload members" on storage.objects;
create policy "chat upload members" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (storage.foldername(name))[2] = auth.uid()::text
    and public.can_see_conversation(public.try_uuid((storage.foldername(name))[1])));

-- ---------------------------------------------------------------- receipts
drop policy if exists "receipts staff" on storage.objects;
create policy "receipts staff" on storage.objects for all to authenticated
  using (bucket_id = 'receipts' and public.is_staff())
  with check (bucket_id = 'receipts' and public.is_staff());
