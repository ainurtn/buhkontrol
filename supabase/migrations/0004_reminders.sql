-- 0004_reminders.sql — настройки напоминаний и журнал отправок (спека, F8–F10).

create table if not exists public.reminder_settings (
  owner_id                 uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  telegram_chat_id         bigint,
  telegram_username        text,
  telegram_link_code       text unique,
  telegram_link_expires_at timestamptz,
  email_enabled            boolean not null default true,
  offsets                  int[]   not null default '{10,5,3,1,0}' check (10 = any (offsets)),
  after_due_daily          boolean not null default true,
  send_hour                int     not null default 9 check (send_hour between 0 and 23),
  updated_at               timestamptz not null default now()
);

drop trigger if exists reminder_settings_touch on public.reminder_settings;
create trigger reminder_settings_touch
  before update on public.reminder_settings
  for each row execute function public.touch_updated_at();

alter table public.reminder_settings enable row level security;

drop policy if exists "reminder_settings: owner read" on public.reminder_settings;
create policy "reminder_settings: owner read" on public.reminder_settings
  for select using (owner_id = auth.uid());

drop policy if exists "reminder_settings: owner insert" on public.reminder_settings;
create policy "reminder_settings: owner insert" on public.reminder_settings
  for insert with check (owner_id = auth.uid());

drop policy if exists "reminder_settings: owner update" on public.reminder_settings;
create policy "reminder_settings: owner update" on public.reminder_settings
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Привязку Telegram пользователь не может подделать из браузера: chat_id и код
-- пишет только сервер (webhook бота, сервисный ключ) и функция ниже.
revoke insert, update on public.reminder_settings from anon, authenticated;
grant insert (owner_id, email_enabled, offsets, after_due_daily, send_hour) on public.reminder_settings to authenticated;
grant update (email_enabled, offsets, after_due_daily, send_hour) on public.reminder_settings to authenticated;

-- Одноразовый код для ссылки t.me/<бот>?start=<код>, живёт 15 минут (F10).
create or replace function public.create_telegram_link_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  code text := replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  insert into public.reminder_settings (owner_id, telegram_link_code, telegram_link_expires_at)
  values (auth.uid(), code, now() + interval '15 minutes')
  on conflict (owner_id) do update
    set telegram_link_code = excluded.telegram_link_code,
        telegram_link_expires_at = excluded.telegram_link_expires_at;
  return code;
end;
$$;

revoke all on function public.create_telegram_link_code() from public, anon;
grant execute on function public.create_telegram_link_code() to authenticated;

-- Отвязать Telegram пользователь может сам.
create or replace function public.unlink_telegram()
returns void
language sql
security definer
set search_path = public
as $$
  update public.reminder_settings
     set telegram_chat_id = null, telegram_username = null,
         telegram_link_code = null, telegram_link_expires_at = null
   where owner_id = auth.uid();
$$;

revoke all on function public.unlink_telegram() from public, anon;
grant execute on function public.unlink_telegram() to authenticated;

-- Журнал отправленных напоминаний: одна запись на (задача, канал, день до срока),
-- повторный запуск cron в тот же день ничего не отправит (F8).
create table if not exists public.reminder_log (
  id        bigint generated always as identity primary key,
  task_id   uuid not null references public.tasks (id) on delete cascade,
  channel   text not null check (channel in ('telegram', 'email')),
  days_left int  not null,
  sent_at   timestamptz not null default now(),
  unique (task_id, channel, days_left)
);

alter table public.reminder_log enable row level security;

drop policy if exists "reminder_log: owner read" on public.reminder_log;
create policy "reminder_log: owner read" on public.reminder_log
  for select using (exists (select 1 from public.tasks t where t.id = task_id and t.owner_id = auth.uid()));
-- Писать в журнал может только cron на сервере (сервисный ключ обходит RLS).
