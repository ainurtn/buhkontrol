// Связывание способов входа (Google, почта, телефон) с одной записью пользователя.
// Правило из CLAUDE.md, «Урок 3»: привязываем способ входа только после подтверждения владения им.

export type MethodKind = 'google' | 'email' | 'phone';
export type Method = {kind: MethodKind; value: string; verified: boolean};
export type Account = {id: string; methods: Method[]};
export type LinkResult = {ok: true} | {ok: false; reason: 'unverified' | 'taken_by_other_account' | 'no_account'};

export function normalizeDestination(value: string): string {
  const v = value.trim();
  if (v.includes('@')) return v.toLowerCase();
  const digits = v.replace(/[^\d]/g, '');
  return '+' + digits;
}

const key = (m: Pick<Method, 'kind' | 'value'>) => `${m.kind}:${normalizeDestination(m.value)}`;

export function findAccount(accounts: Account[], kind: MethodKind, value: string): Account | undefined {
  const k = key({kind, value});
  return accounts.find((a) => a.methods.some((m) => m.verified && key(m) === k));
}

export function linkMethod(accounts: Account[], accountId: string, method: Method): LinkResult {
  const account = accounts.find((a) => a.id === accountId);
  if (!account) return {ok: false, reason: 'no_account'};
  if (!method.verified) return {ok: false, reason: 'unverified'};
  const owner = findAccount(accounts, method.kind, method.value);
  if (owner && owner.id !== accountId) return {ok: false, reason: 'taken_by_other_account'};
  if (!owner) account.methods.push({...method, value: normalizeDestination(method.value)});
  return {ok: true};
}

export function isVerifiedLogin(user: {email?: string | null; email_confirmed_at?: string | null; phone?: string | null; phone_confirmed_at?: string | null}): boolean {
  return Boolean((user.email && user.email_confirmed_at) || (user.phone && user.phone_confirmed_at));
}
