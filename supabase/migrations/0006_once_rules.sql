-- 0006_once_rules.sql — правила «только один / только один раз», которые держались
-- только на странице, переносим в базу (задание 23, CLAUDE.md урок 5).
-- Полный список правил и где каждое обеспечено: docs/once-rules.md.
--
-- Перед применением миграция проверяет данные и при конфликте останавливается
-- с понятным сообщением — ничего не удаляет и не перезаписывает сама (урок 2).

-- ---------- П6. Один период на год у пользователя ----------
-- Раньше: подбор (components/calendar-flow.tsx) искал период года и создавал его,
-- если не нашёл; «+ Создать период» не проверял ничего. Двойной клик или две вкладки
-- давали два «Отчётный 2026».
do $$
declare dup text;
begin
  select string_agg(format('владелец %s, год %s — %s периода', owner_id, year, n), '; ')
    into dup
    from (select owner_id, year, count(*) n from public.periods group by 1, 2 having count(*) > 1) d;
  if dup is not null then
    raise exception 'Есть повторяющиеся периоды: %. Перенесите задачи в один период и удалите лишние, затем примените миграцию снова.', dup;
  end if;
end $$;

create unique index if not exists periods_owner_year_uidx on public.periods (owner_id, year);

-- ---------- П7. Только один активный период ----------
-- Раньше: «Сделать активным» на странице делал два отдельных запроса
-- (снять у всех, поставить одному); между ними или при сбое активных могло стать два или ноль.
do $$
declare dup text;
begin
  select string_agg(format('владелец %s — %s активных', owner_id, n), '; ')
    into dup
    from (select owner_id, count(*) n from public.periods where is_active group by 1 having count(*) > 1) d;
  if dup is not null then
    raise exception 'У пользователя несколько активных периодов: %. Оставьте один активный, затем примените миграцию снова.', dup;
  end if;
end $$;

create unique index if not exists periods_one_active_uidx on public.periods (owner_id) where is_active;

-- Переключение одним запросом в одной транзакции: снять старый, поставить новый.
create or replace function public.activate_period(p_id uuid)
returns void
language plpgsql
security invoker            -- работает под RLS вызывающего: чужой период не найдётся
set search_path = public
as $$
begin
  if not exists (select 1 from public.periods where id = p_id) then
    raise exception 'Период не найден';
  end if;
  update public.periods set is_active = false where owner_id = auth.uid() and is_active and id <> p_id;
  update public.periods set is_active = true  where id = p_id;
end;
$$;

revoke all on function public.activate_period(uuid) from public, anon;
grant execute on function public.activate_period(uuid) to authenticated;

-- ---------- П8. Ссылка привязки Telegram срабатывает один раз и 15 минут ----------
-- Раньше: в базе была только уникальность кода; погасить код после использования
-- должен был будущий обработчик бота. Теперь код гасит сама база одним UPDATE:
-- второй вызов с тем же кодом или после 15 минут ничего не найдёт.
alter table public.reminder_settings
  drop constraint if exists reminder_settings_link_pair_chk;
alter table public.reminder_settings
  add constraint reminder_settings_link_pair_chk
  check ((telegram_link_code is null) = (telegram_link_expires_at is null));

create or replace function public.consume_telegram_link(p_code text, p_chat_id bigint, p_username text default null)
returns uuid
language sql
security definer
set search_path = public
as $$
  update public.reminder_settings
     set telegram_chat_id = p_chat_id,
         telegram_username = p_username,
         telegram_link_code = null,
         telegram_link_expires_at = null
   where telegram_link_code = p_code
     and telegram_link_expires_at > now()
  returning owner_id;
$$;

-- Вызывает только сервер (webhook бота с сервисным ключом), не браузер.
revoke all on function public.consume_telegram_link(text, bigint, text) from public, anon, authenticated;
grant execute on function public.consume_telegram_link(text, bigint, text) to service_role;
