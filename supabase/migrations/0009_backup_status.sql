SET lock_timeout = '5s';
-- 0009_backup_status.sql — дата последней успешной копии для админки (задание 32).
-- ТИП: АДДИТИВНАЯ. Только создаёт новую таблицу из одной строки; существующее не трогает.
-- Пишет в неё только бэкап (владелец базы, в обход RLS); читает только администратор.
-- Порядок: сначала миграция (копия базы → продакшн), потом код админки (CLAUDE.md, урок 10).

create table if not exists public.backup_status (
  id              int primary key default 1 check (id = 1),   -- «только одна строка» держит база (урок 5)
  last_success_at timestamptz,
  object_key      text,
  size_bytes      bigint,
  updated_at      timestamptz not null default now()
);

alter table public.backup_status enable row level security;

drop policy if exists "backup_status: admin reads" on public.backup_status;
create policy "backup_status: admin reads" on public.backup_status
  for select using (public.is_admin());
