#!/usr/bin/env bash
# Тесты базы: применяет миграции supabase/migrations/ по порядку к чистому Postgres
# и запускает tests/db/*.test.ts. Аргументы передаются в node --test
# (например: --test-name-pattern 'П-9').
#
#   TEST_DATABASE_URL — пустая база для тестов; если не задана, поднимается временный
#                       кластер Postgres (нужны initdb/pg_ctl, путь — PGBIN).
#   MIGRATIONS_DIR    — откуда брать миграции (по умолчанию supabase/migrations;
#                       scripts/break-rules.mjs подставляет копию с нарочно сломанным правилом).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIGRATIONS_DIR="${MIGRATIONS_DIR:-$ROOT/supabase/migrations}"
cleanup() { :; }
trap 'cleanup' EXIT

if [ -z "${TEST_DATABASE_URL:-}" ]; then
  PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
  [ -x "$PGBIN/initdb" ] || { echo "Нет initdb: задайте PGBIN или TEST_DATABASE_URL" >&2; exit 2; }
  RUN_AS=(); [ "$(id -u)" = 0 ] && RUN_AS=(su postgres -c)
  TMP="$(mktemp -d /var/tmp/buhtest.XXXXXX)"; chmod 777 "$TMP"
  PORT=$((20000 + RANDOM % 20000))
  run() { if [ ${#RUN_AS[@]} -gt 0 ]; then "${RUN_AS[@]}" "$*"; else bash -c "$*"; fi; }
  run "$PGBIN/initdb --no-sync -D $TMP/data -A trust -U postgres >/dev/null"
  run "$PGBIN/pg_ctl -D $TMP/data -o '-k $TMP -p $PORT -c listen_addresses= -c fsync=off' -l $TMP/log -w start >/dev/null"
  cleanup() { run "$PGBIN/pg_ctl -D $TMP/data -m immediate stop >/dev/null" || true; rm -rf "$TMP"; }
  export TEST_DATABASE_URL="postgresql://postgres@/postgres?host=$TMP&port=$PORT"
fi

SQL="$(mktemp /var/tmp/buhtest-sql.XXXXXX)"
{ cat "$ROOT/tests/db/supabase-stub.sql"; for f in "$MIGRATIONS_DIR"/*.sql; do cat "$f"; echo; done; } > "$SQL"
if ! psql "$TEST_DATABASE_URL" -q -v ON_ERROR_STOP=1 -o /dev/null -f "$SQL"; then
  rm -f "$SQL"; echo "Миграции не применились" >&2; exit 3
fi
rm -f "$SQL"

cd "$ROOT"
DATABASE_URL="$TEST_DATABASE_URL" node --test --test-reporter=spec --experimental-strip-types --no-warnings --test-concurrency=1 "$@" tests/db/*.test.ts
