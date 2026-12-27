# Бэкап БухКонтроля

## Что копируется и куда
| Что | Как | Куда |
|---|---|---|
| Данные: схема `public` + пользователи (`auth.users`, `auth.identities`) | `pg_dump -Fc` | в один файл |
| Код: все ветки и теги | `git bundle --all` | в тот же файл |
| Загруженные файлы | в проекте не используются (Supabase Storage нет) | — |

Всё упаковывается в `tar`, шифруется **age** (открытым ключом) и отправляется в **Cloudflare R2**, то есть не к провайдеру базы (Supabase). Имя объекта: `buhkontrol/ГГГГ/ММ/buhkontrol-ГГГГММДД-ЧЧММССZ.tar.age`.
Запуск: каждую ночь в 02:30 по Алматы (`.github/workflows/backup.yml`) и вручную: Actions → Backup → Run workflow.
Дата последней успешной копии пишется в таблицу `public.backup_status` и видна на странице `/admin`; старше 36 часов показывается красным.

## Где хранятся секреты (значения нигде в репозитории не записаны)
| Секрет | Где лежит | Зачем |
|---|---|---|
| `PROD_DATABASE_URL` | GitHub → Settings → Secrets and variables → Actions | подключение к продакшн-базе (Session pooler) |
| `COPY_DATABASE_URL` | GitHub Secrets | подключение к копии базы (для проверки миграций) |
| `AGE_PUBLIC_KEY` | GitHub Secrets | открытый ключ: им только шифруют, расшифровать нельзя |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | GitHub Secrets | доступ только к одному бакету (право «Object Read & Write») |
| **Закрытый ключ age** (расшифровка) | **только менеджер паролей владельца** + бумажная копия | нужен только при восстановлении |

Закрытый ключ не лежит ни в GitHub, ни в R2, ни в Vercel, ни внутри бэкапа: тот, кто получит доступ к GitHub или R2, не сможет прочитать копии.
Секреты никогда не записываются в код, `.env.example`, CLAUDE.md и бэкап (CLAUDE.md, урок 0).

## Восстановление (проверять раз в квартал)
```bash
aws s3 cp s3://<бакет>/<ключ-объекта> backup.tar.age --endpoint-url https://<account>.r2.cloudflarestorage.com
age -d -i ключ.txt backup.tar.age | tar -x          # папка pack/: db-public.dump, db-auth.dump, code.bundle
# полный порядок восстановления с проверкой адреса базы: docs/runbook.md (сценарий Б)
git clone pack/code.bundle восстановленный-код
```
