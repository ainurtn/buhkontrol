-- Минимальная имитация Supabase для тестов миграций на чистом Postgres:
set client_min_messages = warning;
-- роли, схема auth, auth.uid() из request.jwt.claim.sub — как в Supabase.
do $$ begin
  create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin
  create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin
  create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema if not exists auth;
grant usage on schema auth to authenticated, anon, service_role;
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table if not exists auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
grant usage on schema public to authenticated, anon, service_role;
alter default privileges in schema public grant all on tables to authenticated, service_role;
alter default privileges in schema public grant usage on sequences to authenticated, service_role;
