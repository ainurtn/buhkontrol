#!/usr/bin/env bash
# Применяет ОДНУ миграцию к базе, адрес которой в переменной DATABASE_URL (секрет, в логи не печатается).
# Использование: DATABASE_URL=... scripts/apply-migration.sh supabase/migrations/0008_task_note.sql
set -euo pipefail
f="${1:?укажите файл миграции}"
[[ "$f" =~ ^supabase/migrations/[0-9]{4}_[a-z0-9_]+\.sql$ ]] || { echo "Недопустимое имя файла: $f" >&2; exit 2; }
[ -f "$f" ] || { echo "Нет файла: $f" >&2; exit 2; }
# Урок 10: первая строка — лимит блокировки.
[ "$(head -n1 "$f" | tr -d '\r')" = "SET lock_timeout = '5s';" ] || { echo "Первая строка миграции должна быть: SET lock_timeout = '5s';" >&2; exit 3; }
kind="$(grep -m1 'ТИП:' "$f" | sed -E 's/^.*ТИП: *([^.[:space:]]+).*$/\1/' || true)"
echo "== Тип миграции: ${kind:-НЕ УКАЗАН}"
echo "== Применяю $f"
date -u +"== Время (UTC): %Y-%m-%d %H:%M:%S"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f "$f"
echo "== Готово: $f применена"
