# Runbook: восстановление БухКонтроля из бэкапа

Для человека, который видит этот репозиторий впервые. Два сценария:
- **А. Пробное восстановление** (раз в квартал и после изменений бэкапа): ничего не ломается, продакшн только читается.
- **Б. Настоящее восстановление**: продакшн-база потеряна или испорчена.

## 0. Что где лежит
| Что | Где | Кто имеет доступ |
|---|---|---|
| Зашифрованные копии (данные + код) | Cloudflare R2, бакет `buhkontrol-backups`, файлы `buhkontrol/ГГГГ/ММ/buhkontrol-ГГГГММДД-ЧЧММССZ.tar.age` | владелец Cloudflare-аккаунта |
| **Закрытый ключ расшифровки (age)** | **менеджер паролей владельца**, заметка «БухКонтроль: ключ расшифровки бэкапа», файл `age-key.txt` (3 строки, последняя `AGE-SECRET-KEY-…`) | только владелец |
| Открытый ключ (им шифруют) | секрет GitHub `AGE_PUBLIC_KEY` | GitHub Actions |
| Доступ к R2 для копий | секреты GitHub `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | GitHub Actions |
| Адреса баз | секреты GitHub `PROD_DATABASE_URL`, `COPY_DATABASE_URL` | GitHub Actions |
| Код | репозиторий `ainurtn/buhkontrol` и копия внутри каждого бэкапа (`code.bundle`) | владелец |

**Без закрытого ключа копии не прочитать никому: ни владельцу, ни GitHub, ни Cloudflare.** Если ключ потерян, сразу создать новую пару (`age-keygen -o age-key.txt`), заменить секрет `AGE_PUBLIC_KEY` и сделать новый бэкап (старые копии станут нечитаемыми).

Внутри бэкапа три файла: `db-public.dump` (схема `public` целиком: таблицы, данные, функции, политики RLS, триггеры), `db-auth.dump` (таблицы `auth.users` и `auth.identities`) и `code.bundle` (весь код, все ветки).

## Сценарий А. Пробное восстановление (по кнопке, на одноразовой базе)
Что нужно: доступ к GitHub-репозиторию (права admin) и к менеджеру паролей.
1. Откройте менеджер паролей, скопируйте **весь** текст заметки с `age-key.txt`.
2. GitHub → Settings → Secrets and variables → Actions → New repository secret: имя `AGE_PRIVATE_KEY`, значение: весь скопированный текст. Сохраните.
3. GitHub → Actions → **Restore drill** → Run workflow.
4. Через 3–5 минут откройте запуск, вкладка Summary: там таблица «число строк: копия и продакшн» и таблица времени шагов. В логе шаг «Восстановление и сверка» должен закончиться строкой `Готово: восстановление проверено, продакшн не изменялся`.
5. **Сразу удалите секрет `AGE_PRIVATE_KEY`** (Settings → Secrets → корзина). Пока он есть, тот, у кого есть доступ к GitHub-репозиторию, мог бы прочитать копии.
6. Запишите результат (дата, время шагов, расхождения) в таблицу в конце этого файла.

Как скрипт защищается от ошибки адреса (`scripts/restore-drill.sh`): дважды проверяет адрес цели (до подключения: хост локальный и не Supabase, не совпадает с продакшном; после подключения: имя базы и «в public 0 таблиц»); продакшн открывается только с `default_transaction_read_only=on` и выполняет только `select count(*)`.

## Сценарий Б. Продакшн потерян: настоящее восстановление
Время: около 1–2 часов, если ключ и доступы под рукой. Потеря данных: всё, что записано после последней копии (копия каждую ночь в 02:30 по Алматы, то есть до суток; дату последней копии показывает `/admin`, если сайт жив, или имя файла в R2).

1. **Подготовить доступы:** ключ `age-key.txt` из менеджера паролей, токен R2 (Cloudflare → R2 → Manage API tokens, при потере создать новый), Supabase-аккаунт, Vercel-проект. Установить на рабочий компьютер: `psql` и `pg_restore` версии 17, `age` версии 1.3 или новее (`age --version`), `aws` CLI, `git`.
2. **Скачать последнюю копию** (подставьте значения; в бакете выберите файл с самой свежей датой в имени):
   ```bash
   export AWS_ACCESS_KEY_ID=...  AWS_SECRET_ACCESS_KEY=...  AWS_DEFAULT_REGION=auto
   EP=https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com
   aws s3 ls s3://buhkontrol-backups/buhkontrol/ --recursive --endpoint-url $EP | sort | tail -3
   aws s3 cp s3://buhkontrol-backups/<ключ-файла> backup.tar.age --endpoint-url $EP
   ```
3. **Расшифровать и распаковать:**
   ```bash
   age -d -i age-key.txt -o backup.tar backup.tar.age
   tar -xf backup.tar          # появится папка pack/: db-public.dump, db-auth.dump, code.bundle
   git clone pack/code.bundle buhkontrol-restored && cd buhkontrol-restored
   ```
4. **Создать НОВЫЙ проект Supabase** (не трогать старый, пока не уверены, что он потерян). Регион тот же (West EU Ireland). Сохранить пароль базы. Connect → Direct → Session pooler → скопировать строку, подставить пароль. Далее она называется `NEW_URL`.
5. **Прочитать адрес `NEW_URL` дважды** и убедиться, что это новый проект, а не продукция: `psql "$NEW_URL" -c "select count(*) from public.tasks"` должно дать ошибку «relation does not exist» (в новом проекте таблиц ещё нет).
6. **Создать схему миграциями** (из восстановленного кода, по порядку номеров):
   ```bash
   for f in supabase/migrations/*.sql; do psql "$NEW_URL" -v ON_ERROR_STOP=1 -f "$f"; done
   ```
7. **Залить данные** (триггеры на время загрузки выключаются, чтобы не создавались лишние профили):
   ```bash
   export PGOPTIONS='-c session_replication_role=replica'
   pg_restore --data-only --no-owner -d "$NEW_URL" --exit-on-error ../pack/db-auth.dump
   pg_restore --data-only --no-owner -d "$NEW_URL" --exit-on-error ../pack/db-public.dump
   unset PGOPTIONS
   ```
8. **Сверить:** `select count(*)` по таблицам `public.profiles, clients, periods, tasks, reminder_settings, reminder_log, auth.users` с последним известным числом (скриншот или запись в таблице ниже). Открыть одну настоящую запись: `select * from public.tasks order by created_at desc limit 1`.
9. **Подключить сайт:** Supabase нового проекта → Project Settings → API: URL и anon key. Vercel → проект → Settings → Environment Variables: заменить `NEXT_PUBLIC_SUPABASE_URL` и `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Production и Preview), затем Redeploy. Настройки входа **не входят в бэкап** и настраиваются заново в новом проекте: Authentication → URL Configuration (Site URL `https://taxtime-ainur.vercel.app` и Redirect URLs), провайдер Google (Client ID и Secret из Google Cloud), при необходимости SMTP.
10. **Вернуть бэкап и миграции:** GitHub → Secrets: обновить `PROD_DATABASE_URL` (новая строка Session pooler). Actions → Backup → Run workflow, затем проверить `/admin` (дата копии) и `/api/health` (должен быть 200).
11. **Проверить вход и данные** обычным пользователем (войти, открыть реестр, создать и сохранить задачу, перезагрузить страницу).

Границы метода: после пункта 7 пароли пользователей (хэши) сохраняются, но сессии входа нужно открыть заново. Данные между последней копией и аварией потеряны. Файлы пользователей не копируются: в проекте их нет. Шаги 6–7 проверены на обычном Postgres (локально); на новом проекте Supabase они проверяются при первом настоящем восстановлении.

## Замеры пробного восстановления
| Дата | Файл копии | Скачать | Расшифровать | Восстановить | Сверить | Итого | Расхождения |
|---|---|---|---|---|---|---|---|
| (заполняется после запуска) | | | | | | | |
