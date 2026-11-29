// Подготовка задач из подобранных обязательств (спека, F4–F7).
import {match, periodKey, type Obligation} from './obligations/match.ts';
import type {ClientDraft} from './clients.ts';
import {toProfile, KIND_LABEL} from './clients.ts';

export type PickItem = Obligation & {
  /** Уже есть в реестре этого клиента за этот год — не добавляем повторно (F5). */
  exists: boolean;
  /** Можно ли добавить: есть срок и ещё нет в реестре. */
  addable: boolean;
};

/** Список для превью S4: обязательства клиента с пометкой, что уже есть в реестре. */
export function buildPicks(client: ClientDraft, year: number, existingCodes: Set<string>, today: string): PickItem[] {
  return match(toProfile(client), year, {from: today}).map((o) => {
    const exists = existingCodes.has(o.code);
    return {...o, exists, addable: !exists && o.due !== null};
  });
}

export type TaskInsert = {
  title: string;
  due_on: string;
  status: 'Новая';
  organization: string;
  kind: string;
  period_id: string;
  owner_id: string;
  client_id: string;
  catalog_code: string;
  period_key: string;
  hub_benefit: boolean;
};

/** Строки для вставки в tasks: только выбранные и добавляемые пункты. */
export function toTaskRows(
  items: PickItem[], chosen: Set<string>,
  ctx: {client: ClientDraft & {id: string}; year: number; periodId: string; ownerId: string},
): TaskInsert[] {
  return items
    .filter((i) => i.addable && chosen.has(i.code))
    .map((i) => ({
      title: i.title,
      due_on: i.due!,
      status: 'Новая',
      organization: KIND_LABEL[ctx.client.kind],
      kind: i.kind,
      period_id: ctx.periodId,
      owner_id: ctx.ownerId,
      client_id: ctx.client.id,
      catalog_code: i.code,
      period_key: periodKey(ctx.year),
      hub_benefit: i.hubBenefit,
    }));
}

export const GROUPS: {kind: Obligation['kind']; title: string}[] = [
  {kind: 'Налоги', title: 'Налоговые формы'},
  {kind: 'Статистика', title: 'Статистика'},
  {kind: 'Платёж', title: 'Обязательные платежи'},
];
