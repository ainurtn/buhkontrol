import {obligationsFor, type ClientProfile, type Obligation} from './rules.ts';

export type {ClientProfile, Obligation} from './rules.ts';

export type MatchOptions = {
  /** YYYY-MM-DD: пропустить обязательства со сроком раньше этой даты (уже прошедшие). */
  from?: string;
};

/**
 * Подбор обязательств клиента на отчётный год (спека, F4).
 * Пункты без срока («по графику») остаются всегда; остальные — по возрастанию срока.
 */
export function match(profile: ClientProfile, year: number, opts: MatchOptions = {}): Obligation[] {
  const all = obligationsFor(profile, year);
  const kept = opts.from ? all.filter((o) => o.due === null || o.due >= opts.from!) : all;
  return kept.sort((a, b) => {
    if (a.due === b.due) return a.code.localeCompare(b.code);
    if (a.due === null) return 1;
    if (b.due === null) return -1;
    return a.due.localeCompare(b.due);
  });
}

/** Ключ периода для задач из справочника: год подбора. */
export const periodKey = (year: number) => String(year);
