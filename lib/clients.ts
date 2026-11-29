// Клиент бухгалтера: строка таблицы public.clients и подписи для интерфейса.
import type {ClientProfile} from './obligations/rules.ts';

export type Client = {
  id: string;
  name: string;
  kind: 'TOO' | 'IP';
  regime: 'general' | 'simplified' | 'unknown';
  has_staff: boolean;
  vat_payer: 'yes' | 'no' | 'unknown';
  astana_hub: boolean;
};

export type ClientDraft = Omit<Client, 'id'>;

export const CLIENT_COLUMNS = 'id,name,kind,regime,has_staff,vat_payer,astana_hub';

export const emptyDraft = (): ClientDraft => ({
  name: '', kind: 'TOO', regime: 'unknown', has_staff: false, vat_payer: 'unknown', astana_hub: false,
});

export const KIND_LABEL = {TOO: 'ТОО', IP: 'ИП'} as const;
export const REGIME_LABEL = {general: 'Общеустановленный', simplified: 'Упрощённая декларация', unknown: 'Не знаю'} as const;
export const VAT_LABEL = {yes: 'Да', no: 'Нет', unknown: 'Не знаю'} as const;

/** Профиль клиента в формате справочника обязательств. */
export function toProfile(c: ClientDraft): ClientProfile {
  return {kind: c.kind, regime: c.regime, hasStaff: c.has_staff, vatPayer: c.vat_payer, astanaHub: c.astana_hub};
}

/** Короткая подпись профиля: «ТОО · ОУР · НДС · работники · Astana Hub». */
export function profileSummary(c: ClientDraft): string {
  const parts: string[] = [KIND_LABEL[c.kind]];
  parts.push(c.regime === 'general' ? 'ОУР' : c.regime === 'simplified' ? 'упрощёнка' : 'режим ?');
  parts.push(c.vat_payer === 'yes' ? 'НДС' : c.vat_payer === 'unknown' ? 'НДС ?' : 'без НДС');
  parts.push(c.has_staff ? 'есть работники' : 'без работников');
  if (c.astana_hub) parts.push('Astana Hub');
  return parts.join(' · ');
}
