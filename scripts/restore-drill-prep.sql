-- Заготовка для восстановления в ПУСТОЙ обычный Postgres (не Supabase): роли, схема auth и функции,
-- на которые ссылаются таблицы, политики RLS и значения по умолчанию из дампа.
set client_min_messages = warning;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.role', true), '')::text $$;
create or replace function auth.jwt() returns jsonb language sql stable as
  $$ select '{}'::jsonb $$;
-- Дамп сам создаёт схему public: убираем пустую стандартную (скрипт перед этим проверил, что база пуста).
drop schema if exists public cascade;
