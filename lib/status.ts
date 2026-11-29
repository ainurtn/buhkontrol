// Статус задачи с цветом (спека, F2). Считается по часовому поясу Asia/Almaty.
//   done — сдано (есть квитанция или статус «Готово»)        → зелёный
//   late — срок сегодня или прошёл, не сдано                   → красный
//   soon — до срока 1–10 дней                                  → оранжевый
//   new  — до срока больше 10 дней                             → голубой

export type Phase = 'new' | 'soon' | 'late' | 'done';

export const SOON_DAYS = 10;

export const PHASE_LABEL: Record<Phase, string> = {
  new: 'Новая',
  soon: 'Срок близко',
  late: 'Срок наступил',
  done: 'Сдано',
};

/** Сегодняшняя дата YYYY-MM-DD в Алматы. */
export function todayAlmaty(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
}

/** Сколько календарных дней от today до due (обе даты YYYY-MM-DD). */
export function daysBetween(today: string, due: string): number {
  return Math.round((Date.parse(due + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000);
}

export type StatusInput = {due_on: string; status?: string | null; receipt_no?: string | null};

export function taskPhase(t: StatusInput, today: string = todayAlmaty()): Phase {
  if (t.receipt_no || t.status === 'Готово') return 'done';
  const left = daysBetween(today, t.due_on);
  if (left <= 0) return 'late';
  if (left <= SOON_DAYS) return 'soon';
  return 'new';
}

/** Подпись к сроку: «через 8 дн.», «сегодня», «просрочено 3 дн.» или пусто. */
export function dueHint(t: StatusInput, today: string = todayAlmaty()): string {
  const phase = taskPhase(t, today);
  const left = daysBetween(today, t.due_on);
  if (phase === 'soon') return `через ${left} дн.`;
  if (phase === 'late') return left === 0 ? 'сегодня' : `просрочено ${-left} дн.`;
  return '';
}

/** 2026-12-25 → 25.12.2026 */
export const ruDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
