-- 0003_tasks_calendar.sql — поля задач для календаря обязательств (спека, раздел 5).

alter table public.tasks
  add column if not exists client_id       uuid references public.clients (id) on delete set null,
  add column if not exists catalog_code    text,
  add column if not exists period_key      text,
  add column if not exists receipt_no      text check (receipt_no is null or char_length(trim(receipt_no)) between 1 and 64),
  add column if not exists done_at         timestamptz,
  add column if not exists amount          numeric(14, 2) check (amount is null or amount >= 0),
  add column if not exists manually_edited boolean not null default false,
  add column if not exists hub_benefit     boolean not null default false;

create index if not exists tasks_client_idx on public.tasks (client_id);

-- F5: одно обязательство справочника — одна задача на клиента и период, без дублей.
create unique index if not exists tasks_catalog_uidx
  on public.tasks (client_id, catalog_code, period_key)
  where catalog_code is not null;

-- F6: если пользователь сам поменял срок или название задачи из справочника,
-- помечаем её, чтобы повторный подбор её не трогал (CLAUDE.md, урок 2).
create or replace function public.tasks_mark_manual_edit()
returns trigger
language plpgsql
as $$
begin
  if new.catalog_code is not null
     and (new.due_on is distinct from old.due_on or new.title is distinct from old.title) then
    new.manually_edited = true;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_mark_manual_edit on public.tasks;
create trigger tasks_mark_manual_edit
  before update on public.tasks
  for each row execute function public.tasks_mark_manual_edit();

-- RLS: задачу можно привязать только к своему периоду и своему клиенту.
drop policy if exists "tasks: owner all" on public.tasks;
create policy "tasks: owner all" on public.tasks
  for all using (owner_id = auth.uid()) with check (
    owner_id = auth.uid()
    and exists (select 1 from public.periods p where p.id = period_id and p.owner_id = auth.uid())
    and (client_id is null or exists (select 1 from public.clients c where c.id = client_id and c.owner_id = auth.uid()))
  );
