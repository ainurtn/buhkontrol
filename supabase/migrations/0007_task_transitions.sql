-- 0007_task_transitions.sql — переходы статусов задачи реестра (задание 24).
-- Таблица статусов и тесты на каждый переход: docs/task-status.md, tests/db/tasks.test.ts.
--
-- Заменяет правила 0005 одной функцией: все разрешённые и запрещённые переходы задачи
-- проверяет база, а страница только показывает её сообщение (CLAUDE.md, урок 5).
--
-- Что добавлено к 0005 (переходы, за которыми не было кода):
--   П-13  создать задачу сразу «Готово» нельзя;
--   П-8   «Готово» → «Новая»/«В работе», не очистив квитанцию, нельзя (только «Вернуть в работу»);
--   П-12  квитанция у незакрытой задачи невозможна;
--   П-9   закрытую задачу нельзя закрыть второй раз другим номером (вторая вкладка);
--   Э-5   закрытой задаче напоминания не пишутся (журнал отклоняет запись).

-- Перед применением: не должно быть задач с квитанцией, но не в статусе «Готово».
do $$
declare n int;
begin
  select count(*) into n from public.tasks where receipt_no is not null and status <> 'Готово';
  if n > 0 then
    raise exception 'Задач с квитанцией, но не в статусе «Готово»: %. Закройте или верните их в работу, затем примените миграцию снова.', n;
  end if;
end $$;

create or replace function public.tasks_status_rules()
returns trigger
language plpgsql
as $$
begin
  -- Номер квитанции без пробелов по краям; пустая строка — это «нет номера».
  if new.receipt_no is not null then
    new.receipt_no = nullif(trim(new.receipt_no), '');
  end if;

  -- П-13: новая задача начинается открытой (подбор, «+ Задача вручную», импорт).
  if tg_op = 'INSERT' and new.status = 'Готово' then
    raise exception 'Новую задачу нельзя создать сразу сданной' using errcode = 'check_violation';
  end if;

  -- П-6 (F3): закрыть можно только с номером квитанции.
  if new.status = 'Готово' and new.receipt_no is null
     and (tg_op = 'INSERT' or old.status is distinct from 'Готово') then
    raise exception 'Без номера квитанции задачу не закрыть' using errcode = 'check_violation';
  end if;

  -- П-8, П-12: квитанция бывает только у сданной задачи.
  if new.status <> 'Готово' and new.receipt_no is not null then
    raise exception 'Номер квитанции бывает только у сданной задачи: чтобы вернуть её в работу, нажмите «Вернуть в работу»'
      using errcode = 'check_violation';
  end if;

  -- П-9: закрыта с квитанцией — второй раз другим номером не закрыть.
  if tg_op = 'UPDATE' and old.status = 'Готово' and new.status = 'Готово'
     and old.receipt_no is not null and new.receipt_no is distinct from old.receipt_no then
    raise exception 'Задача уже закрыта с квитанцией № %', old.receipt_no using errcode = 'check_violation';
  end if;

  -- Э-5, Э-7: время закрытия ставит база — при появлении номера, очищает при возврате.
  if new.receipt_no is null then
    new.done_at = null;
  elsif tg_op = 'INSERT' or old.receipt_no is null then
    new.done_at = now();
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_receipt_rules on public.tasks;
drop function if exists public.tasks_receipt_rules();
drop trigger if exists tasks_status_rules on public.tasks;
create trigger tasks_status_rules
  before insert or update on public.tasks
  for each row execute function public.tasks_status_rules();

-- Э-5: напоминания по закрытой задаче прекращаются — журнал не примет запись.
create or replace function public.reminder_log_open_task_only()
returns trigger
language plpgsql
as $$
begin
  if exists (select 1 from public.tasks t
              where t.id = new.task_id and (t.receipt_no is not null or t.status = 'Готово')) then
    raise exception 'Задача закрыта — напоминание не отправляется' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists reminder_log_open_task_only on public.reminder_log;
create trigger reminder_log_open_task_only
  before insert on public.reminder_log
  for each row execute function public.reminder_log_open_task_only();
