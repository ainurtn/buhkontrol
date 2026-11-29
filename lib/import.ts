// Импорт задач: заполняем только пустые поля, ничего, что уже ввёл пользователь, не перезаписываем.
// Правило из CLAUDE.md, «Урок 2».

export type TaskFields = {
  title: string;
  due_on?: string | null;
  status?: string | null;
  organization?: string | null;
  kind?: string | null;
};

const MERGEABLE = ['due_on', 'status', 'organization', 'kind'] as const;

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

export function fillEmptyFields(existing: TaskFields, incoming: TaskFields): Partial<TaskFields> {
  const patch: Partial<TaskFields> = {};
  for (const key of MERGEABLE) {
    if (isEmpty(existing[key]) && !isEmpty(incoming[key])) {
      patch[key] = incoming[key];
    }
  }
  return patch;
}

export function planImport(existing: TaskFields[], incoming: TaskFields[]) {
  const byTitle = new Map(existing.map((t) => [t.title.trim().toLowerCase(), t]));
  const inserts: TaskFields[] = [];
  const updates: {title: string; patch: Partial<TaskFields>}[] = [];
  for (const row of incoming) {
    const current = byTitle.get(row.title.trim().toLowerCase());
    if (!current) {
      inserts.push(row);
      continue;
    }
    const patch = fillEmptyFields(current, row);
    if (Object.keys(patch).length > 0) updates.push({title: current.title, patch});
  }
  return {inserts, updates};
}
