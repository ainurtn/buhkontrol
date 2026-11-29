-- 0005_task_receipt.sql — закрытие задачи только с номером квитанции (спека, F3).
-- Проверка на сервере: интерфейс можно обойти прямым запросом (CLAUDE.md, урок 3).
-- Старые задачи со статусом «Готово» без квитанции не ломаются: правило срабатывает
-- только при переходе в «Готово».

create or replace function public.tasks_receipt_rules()
returns trigger
language plpgsql
as $$
begin
  if new.receipt_no is not null then
    new.receipt_no = trim(new.receipt_no);
    if new.receipt_no = '' then
      new.receipt_no = null;
    end if;
  end if;

  if new.status = 'Готово'
     and (tg_op = 'INSERT' or old.status is distinct from 'Готово')
     and new.receipt_no is null then
    raise exception 'Без номера квитанции задачу не закрыть' using errcode = 'check_violation';
  end if;

  -- Время закрытия ставит база: при появлении номера — сейчас, при снятии — пусто.
  if new.receipt_no is null then
    new.done_at = null;
  elsif tg_op = 'INSERT' or old.receipt_no is null then
    new.done_at = now();
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_receipt_rules on public.tasks;
create trigger tasks_receipt_rules
  before insert or update on public.tasks
  for each row execute function public.tasks_receipt_rules();
