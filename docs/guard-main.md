# Защита main: как устроена и как проверена

Цель: изменение нельзя случайно выкатить людям. `main` деплоится в продакшн Vercel сразу.

## Три уровня
| Уровень | Где | Что делает |
|---|---|---|
| Локально | `.githooks/pre-push` (подключён `core.hooksPath`) | Останавливает пуш в `main`, показывает коммиты, которые ушли бы |
| Pull request | `.github/workflows/ci.yml`, задание `check` | `npm run typecheck` и `npm test` на каждый PR в `main` |
| GitHub | Settings → Branches → правило для `main` | Только через PR, обязательная проверка `check`, правило действует и на администраторов |

## Подключение хука
`npm install` выполняет `prepare` (`git config core.hooksPath .githooks`). Вручную: `git config core.hooksPath .githooks`.

## Путь изменения
1. `git switch -c короткая-ветка`
2. Коммит явными путями: `git add путь/к/файлу` (не `git add -A`, не `git add .`)
3. `git push -u origin короткая-ветка` → Vercel собирает превью ветки
4. Pull request в `main` → CI `check` должен стать зелёным → слияние
5. Деплой `main` в продакшн → проверка по критериям готовности (CLAUDE.md, «Урок 9»)

## Фича-флаг
`lib/flags.ts`, флаг `telegram_teaser`: в превью и локально включён, в продакшне выключен. Переопределение: `FLAG_TELEGRAM_TEASER=on|off`.

## Проверка защиты
Записана в `docs/task31/evidence.md` (результаты команд и ответы GitHub API).
