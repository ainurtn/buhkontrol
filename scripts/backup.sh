#!/usr/bin/env bash
# Зашифрованный бэкап: данные (pg_dump) + код (git bundle) → tar → age → Cloudflare R2.
# Секреты берутся из переменных окружения (GitHub Secrets), в файлы и логи не пишутся:
#   DATABASE_URL, AGE_PUBLIC_KEY (открытый ключ шифрования), R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
#   R2_SECRET_ACCESS_KEY, R2_BUCKET.  Закрытый ключ age хранится ТОЛЬКО в менеджере паролей.
set -euo pipefail
: "${DATABASE_URL:?}" "${AGE_PUBLIC_KEY:?}" "${R2_ACCOUNT_ID:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}" "${R2_BUCKET:?}"
# При копировании в секрет легко попадает перенос строки или пробел: убираем их у всех значений.
for v in DATABASE_URL AGE_PUBLIC_KEY R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET; do
  export "$v=$(printf '%s' "${!v}" | tr -d '[:space:]')"
done
stamp="$(date -u +%Y%m%d-%H%M%SZ)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir "$work/pack"

echo "== 1/5 Данные: pg_dump (схема public целиком) и отдельно пользователи auth"
# Два отдельных дампа: ключи «-n public -t auth.users» в одном вызове оставляют ТОЛЬКО таблицы из -t
# (так первая версия бэкапа потеряла все данные public; найдено пробным восстановлением).
pg_dump "$DATABASE_URL" --no-owner --no-privileges -Fc -n public -f "$work/pack/db-public.dump"
pg_dump "$DATABASE_URL" --no-owner --no-privileges -Fc -t auth.users -t auth.identities -f "$work/pack/db-auth.dump"
# Страховка: в дампе public должны быть таблицы приложения, иначе бэкап считается неудачным.
n="$(pg_restore -l "$work/pack/db-public.dump" | grep -c ' TABLE DATA public ')"
[ "$n" -ge 5 ] || { echo "В дампе public всего $n таблиц с данными: бэкап неполный" >&2; exit 6; }
echo "   в дампе public таблиц с данными: $n"
echo "== 2/5 Код: git bundle"
git bundle create "$work/pack/code.bundle" --all
echo "== 3/5 Упаковка и шифрование (age, открытый ключ)"
tar -C "$work" -cf "$work/backup.tar" pack
age -r "$AGE_PUBLIC_KEY" -o "$work/backup.tar.age" "$work/backup.tar"
size="$(stat -c %s "$work/backup.tar.age")"
key="buhkontrol/$(date -u +%Y/%m)/buhkontrol-$stamp.tar.age"
echo "== 4/5 Загрузка во второе место (R2): $key, $size байт"
export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto
ep="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"
aws s3 cp "$work/backup.tar.age" "s3://$R2_BUCKET/$key" --endpoint-url "$ep" --no-progress
remote="$(aws s3api head-object --bucket "$R2_BUCKET" --key "$key" --endpoint-url "$ep" --query ContentLength --output text)"
[ "$remote" = "$size" ] || { echo "Размер в R2 ($remote) не совпал с локальным ($size)" >&2; exit 4; }
head -c 20 "$work/backup.tar.age" | head -n1 | grep -q '^age-encryption.org' || { echo "Файл не похож на age-шифрование" >&2; exit 5; }
echo "== 5/5 Записываю дату последней успешной копии в базу (показывается в админке)"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v key="$key" -v size="$size" <<'SQL'
insert into public.backup_status (id, last_success_at, object_key, size_bytes, updated_at)
values (1, now(), :'key', :size, now())
on conflict (id) do update
  set last_success_at = excluded.last_success_at, object_key = excluded.object_key,
      size_bytes = excluded.size_bytes, updated_at = excluded.updated_at;
select last_success_at, object_key, size_bytes from public.backup_status;
SQL
echo "== Бэкап готов: $key"
