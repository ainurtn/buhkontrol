-- 0001_baseline.sql — базовая схема БухКонтроля.
-- Восстановлена по коду приложения (app/, components/, lib/): на 2026-11-29 база
-- проекта была пустой, хотя код уже обращался к этим таблицам.
-- Правила CLAUDE.md: схема меняется только миграциями (урок 2);
-- права проверяются на сервере и через RLS, а не скрытием кнопок (урок 3).

-- ---------- profiles: роль пользователя ----------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

-- Профиль создаётся автоматически при регистрации.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Профили для пользователей, которые зарегистрировались до этой миграции.
insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

-- Проверка роли без рекурсии в политиках RLS.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles
  for select using (id = auth.uid());

drop policy if exists "profiles: admin reads all" on public.profiles;
create policy "profiles: admin reads all" on public.profiles
  for select using (public.is_admin());
-- Политик insert/update/delete нет намеренно: роль нельзя выдать себе из браузера.
-- Администратора назначают в SQL Editor:
--   update public.profiles set role = 'admin' where id = '<uuid пользователя>';

-- ---------- periods: отчётные периоды ----------
create table if not exists public.periods (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null,
  year       int  not null check (year between 2000 and 2100),
  is_active  boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists periods_owner_idx on public.periods (owner_id);

alter table public.periods enable row level security;

drop policy if exists "periods: owner all" on public.periods;
create policy "periods: owner all" on public.periods
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ---------- tasks: реестр задач ----------
create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- restrict: период с задачами удалить нельзя (так ведёт себя removePeriod в dashboard.tsx)
  period_id    uuid not null references public.periods (id) on delete restrict,
  title        text not null,
  due_on       date not null,
  status       text not null default 'Новая' check (status in ('Новая', 'В работе', 'Готово')),
  organization text not null default 'ТОО',
  kind         text not null default 'Налоги',
  created_at   timestamptz not null default now()
);

create index if not exists tasks_owner_idx  on public.tasks (owner_id);
create index if not exists tasks_period_idx on public.tasks (period_id);
create index if not exists tasks_due_idx    on public.tasks (due_on);

alter table public.tasks enable row level security;

drop policy if exists "tasks: owner all" on public.tasks;
create policy "tasks: owner all" on public.tasks
  for all using (owner_id = auth.uid()) with check (
    owner_id = auth.uid()
    and exists (select 1 from public.periods p where p.id = period_id and p.owner_id = auth.uid())
  );
