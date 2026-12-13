// Понятный текст ошибки сохранения. Правило урока 6: неудачное сохранение всегда
// видно на экране — никакого «нажал и ничего не произошло».

export type DbError = {message?: string; code?: string; status?: number} | null | undefined;

export const NETWORK = 'Нет связи с сервером — изменения не сохранены. Проверьте интернет и нажмите ещё раз.';
export const SESSION = 'Сессия истекла — изменения не сохранены. Войдите заново и повторите.';

const isNetwork = (e: NonNullable<DbError>) =>
  /failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(e.message ?? '') ||
  (e.status === 0 && !e.code);

export function saveError(e: DbError, ctx: {duplicate?: string} = {}): string {
  if (!e) return 'Не удалось сохранить. Попробуйте ещё раз.';
  if (isNetwork(e)) return NETWORK;
  if (e.code === 'PGRST301' || e.code === 'PGRST303' || /jwt expired|invalid jwt/i.test(e.message ?? '')) return SESSION;
  if (e.code === '42501' || /row-level security/i.test(e.message ?? '')) return 'Нет прав на это действие — изменения не сохранены. Войдите заново и повторите.';
  if (e.code === '23505') return ctx.duplicate ?? 'Такая запись уже есть — изменения не сохранены.';
  if (e.code === '23503') return 'Запись связана с другими данными — сначала удалите или перенесите связанные задачи.';
  if (e.code === '23514' || e.code === '22P02' || e.code === '22007' || e.code === '22008' || e.code === '23502')
    return 'Проверьте значения полей — база не приняла их. Изменения не сохранены.';
  return `Не удалось сохранить: ${e.message || 'неизвестная ошибка'}. Попробуйте ещё раз.`;
}

/** Ошибка getUser(): без связи — про связь, иначе — про сессию (раньше было молчаливое return). */
export function userError(e: DbError): string {
  return e && isNetwork(e) ? NETWORK : SESSION;
}
