-- محاكاة بسيطة لبيئة Supabase لاختبار الـ migrations محلياً على Postgres عادي (ليست جزءاً من المشروع الحقيقي)
create schema if not exists auth;
create schema if not exists extensions;
create table if not exists auth.users (
  id uuid primary key,
  email text unique,
  raw_user_meta_data jsonb default '{}',
  encrypted_password text,
  created_at timestamptz default now()
);
-- مثل Supabase: request.jwt.claim.sub (قديم) أو request.jwt.claims ->> 'sub'
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public, auth, extensions to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;
-- صلاحيات Supabase الافتراضية: كل شيء في public للأدوار الثلاثة (والـ migrations تسحب ما لا يلزم)
alter default privileges in schema public grant all on tables to authenticated, anon, service_role;
alter default privileges in schema public grant all on sequences to authenticated, anon, service_role;
alter default privileges in schema public grant execute on functions to authenticated, anon, service_role;
