// Реестр по клиентам (спека, шаг 4 / экран S6, переход T16):
// фильтр «Все клиенты / клиент / Без клиента» + период, сортировка по сроку.

export const ALL = 'all';
export const NO_CLIENT = 'none';

export type RegistryTask = {due_on: string; title: string; period_id: string; client_id?: string | null};

/** Задачи под выбранные период и клиента, по сроку (раньше — выше), затем по названию. */
export function filterTasks<T extends RegistryTask>(tasks: T[], period: string, client: string): T[] {
  return tasks
    .filter((t) => period === ALL || t.period_id === period)
    .filter((t) => client === ALL || (client === NO_CLIENT ? !t.client_id : t.client_id === client))
    .sort((a, b) => a.due_on.localeCompare(b.due_on) || a.title.localeCompare(b.title, 'ru'));
}

/** Имя клиента для колонки «Клиент»; задачи, созданные вручную без клиента, — «—». */
export function clientName(clients: {id: string; name: string}[], id?: string | null): string {
  if (!id) return '—';
  return clients.find((c) => c.id === id)?.name ?? '—';
}

/** F7: метка «льгота Astana Hub» — на платеже из справочника с флагом и только пока клиент участник Hub. */
export function hasHubBenefit(
  t: {kind: string; hub_benefit?: boolean | null; client_id?: string | null},
  clients: {id: string; astana_hub?: boolean}[],
): boolean {
  if (!t.hub_benefit || t.kind !== 'Платёж' || !t.client_id) return false;
  return clients.some((c) => c.id === t.client_id && c.astana_hub === true);
}
