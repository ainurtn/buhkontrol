#!/usr/bin/env bash
# Пробное восстановление бэкапа в НОВУЮ ПУСТУЮ базу (никогда не в продакшн) с замером времени.
# Шаги: 0 проверка адреса (дважды) → 1 скачать → 2 расшифровать → 3 восстановить → 4 сверить с продакшном.
# Переменные окружения:
#   TARGET_URL        адрес новой пустой базы (обязательно)
#   AGE_KEY_FILE      файл с закрытым ключом age (обязательно)
#   BACKUP_LOCAL      путь к .tar.age (для проверки без R2); иначе берётся последний файл из R2:
#   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
#   PROD_DATABASE_URL адрес продакшна: используется ТОЛЬКО для чтения (select count(*)); необязателен
#   SUMMARY_FILE      куда дописать таблицу результатов (в Actions: $GITHUB_STEP_SUMMARY)
set -euo pipefail
: "${TARGET_URL:?}" "${AGE_KEY_FILE:?}"
trim() { printf '%s' "$1" | tr -d '[:space:]'; }
TARGET_URL="$(trim "$TARGET_URL")"; PROD_DATABASE_URL="$(trim "${PROD_DATABASE_URL:-}")"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
host_of() { printf '%s' "$1" | sed -E 's#^[a-z]+://[^@]*@##; s#[:/?].*$##'; }
db_of()   { printf '%s' "$1" | sed -E 's#^.*/([^/?]+)(\?.*)?$#\1#'; }
T=(); step() { T+=("$1|$(( $(date +%s) - $2 ))"); echo "== время шага «$1»: $(( $(date +%s) - $2 )) с"; }

echo "== 0/4 Проверка адреса цели, чтение первое (до подключения)"
th="$(host_of "$TARGET_URL")"; td="$(db_of "$TARGET_URL")"
echo "   цель: хост=$th, база=$td"
case "$th" in localhost|127.0.0.1|::1|postgres) ;; *) echo "ОСТАНОВ: цель не локальная новая база ($th)" >&2; exit 10;; esac
case "$TARGET_URL" in *supabase*|*pooler*) echo "ОСТАНОВ: адрес похож на Supabase" >&2; exit 10;; esac
if [ -n "$PROD_DATABASE_URL" ] && [ "$th/$td" = "$(host_of "$PROD_DATABASE_URL")/$(db_of "$PROD_DATABASE_URL")" ]; then echo "ОСТАНОВ: цель совпадает с продакшном (хост и база)" >&2; exit 10; fi
echo "== 0/4 Проверка адреса цели, чтение второе (после подключения)"
psql "$TARGET_URL" -Atc "select 'сервер='||coalesce(inet_server_addr()::text,'unix-socket')||', база='||current_database()||', своих таблиц в public='||(select count(*) from information_schema.tables where table_schema='public')"
[ "$(psql "$TARGET_URL" -Atc "select count(*) from information_schema.tables where table_schema='public'")" = "0" ] || { echo "ОСТАНОВ: база не пустая" >&2; exit 11; }
[ "$(psql "$TARGET_URL" -Atc "select current_database()")" = "$td" ] || { echo "ОСТАНОВ: имя базы не совпало" >&2; exit 11; }
echo "   OK: цель пустая и это не продакшн"

echo "== 1/4 Скачать бэкап"; s=$(date +%s)
if [ -n "${BACKUP_LOCAL:-}" ]; then cp "$BACKUP_LOCAL" "$work/b.age"; key="$BACKUP_LOCAL"
else
  : "${R2_ACCOUNT_ID:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}" "${R2_BUCKET:?}"
  export AWS_ACCESS_KEY_ID="$(trim "$R2_ACCESS_KEY_ID")" AWS_SECRET_ACCESS_KEY="$(trim "$R2_SECRET_ACCESS_KEY")" AWS_DEFAULT_REGION=auto
  ep="https://$(trim "$R2_ACCOUNT_ID").r2.cloudflarestorage.com"; bucket="$(trim "$R2_BUCKET")"
  key="$(aws s3api list-objects-v2 --bucket "$bucket" --prefix buhkontrol/ --endpoint-url "$ep" --query 'sort_by(Contents,&LastModified)[-1].Key' --output text)"
  [ -n "$key" ] && [ "$key" != None ] || { echo "В R2 нет копий" >&2; exit 12; }
  aws s3 cp "s3://$bucket/$key" "$work/b.age" --endpoint-url "$ep" --no-progress
fi
echo "   файл: $key, $(stat -c %s "$work/b.age") байт"; step "скачать" $s

echo "== 2/4 Расшифровать и распаковать"; s=$(date +%s)
age -d -i "$AGE_KEY_FILE" -o "$work/b.tar" "$work/b.age"
tar -C "$work" -xf "$work/b.tar"
ls -la "$work/pack" | sed 's/^/   /'; step "расшифровать" $s

echo "== 3/4 Восстановить в новую пустую базу"; s=$(date +%s)
psql "$TARGET_URL" -v ON_ERROR_STOP=1 -q -f "$(dirname "$0")/restore-drill-prep.sql"
[ -f "$work/pack/db-public.dump" ] && [ -f "$work/pack/db-auth.dump" ] || { echo "ОСТАНОВ: в бэкапе нет db-public.dump / db-auth.dump (бэкап старого формата или неполный)" >&2; exit 13; }
R() { pg_restore --no-owner --no-privileges -d "$TARGET_URL" --exit-on-error "$@"; }
# Порядок по секциям: таблицы auth → схема public → данные auth → данные public → ключи auth → ключи/политики/триггеры public
R --section=pre-data  "$work/pack/db-auth.dump"
R --section=pre-data  "$work/pack/db-public.dump"
R --section=data      "$work/pack/db-auth.dump"
R --section=data      "$work/pack/db-public.dump"
R --section=post-data "$work/pack/db-auth.dump"
R --section=post-data "$work/pack/db-public.dump"
git clone -q "$work/pack/code.bundle" "$work/code" && echo "   код из bundle: $(git -C "$work/code" log --oneline | wc -l) коммитов, последний: $(git -C "$work/code" log -1 --format='%h %s')"
step "восстановить" $s

echo "== 4/4 Сверка числа строк"; s=$(date +%s)
tables="public.profiles public.clients public.periods public.tasks public.reminder_settings public.reminder_log public.backup_status auth.users"
ro() { PGOPTIONS='-c default_transaction_read_only=on' psql "$PROD_DATABASE_URL" -Atc "$1"; }
printf '%s\n' "| Таблица | Копия (восстановлено) | Продакшн (только чтение) | Разница |" "|---|---|---|---|" > "$work/table.md"
for t in $tables; do
  c="$(psql "$TARGET_URL" -Atc "select count(*) from $t")"
  if [ -n "$PROD_DATABASE_URL" ]; then p="$(ro "select count(*) from $t")"; d=$(( p - c )); else p="-"; d="-"; fi
  printf '| %s | %s | %s | %s |\n' "$t" "$c" "$p" "$d" >> "$work/table.md"
done
cat "$work/table.md"
echo "== Одна настоящая запись из восстановленной копии (tasks):"
psql "$TARGET_URL" -x -c "select left(id::text,8) as id, title, status, due_on, receipt_no, note, created_at from public.tasks order by created_at desc limit 1" || true
step "сверить" $s

total=0; { echo; echo "| Шаг | Секунды |"; echo "|---|---|"; for r in "${T[@]}"; do echo "| ${r%%|*} | ${r##*|} |"; total=$(( total + ${r##*|} )); done; echo "| **Итого** | **$total** |"; } > "$work/times.md"
cat "$work/times.md"
[ -z "${SUMMARY_FILE:-}" ] || { echo "### Пробное восстановление: $key"; cat "$work/table.md" "$work/times.md"; } >> "$SUMMARY_FILE"
echo "== Готово: восстановление проверено, продакшн не изменялся"
