// Фича-флаги. Правило: новая функция в продакшне выключена, пока её не включили явно.
//   превью Vercel и локальная разработка → включено;
//   продакшн (и всё неизвестное) → выключено.
// Явное переопределение переменной окружения: FLAG_<ИМЯ>=on | off (например FLAG_TELEGRAM_TEASER=on).
export type FlagName = 'telegram_teaser';

type Env = Record<string, string | undefined>;

export function isEnabled(name: FlagName, env: Env = process.env): boolean {
  const override = env[`FLAG_${name.toUpperCase()}`];
  if (override === 'on') return true;
  if (override === 'off') return false;
  // VERCEL_ENV: production | preview | development. Не задан и не локальная разработка → считаем продакшном.
  const where = env.VERCEL_ENV ?? (env.NODE_ENV === 'development' ? 'development' : 'production');
  return where === 'preview' || where === 'development';
}
