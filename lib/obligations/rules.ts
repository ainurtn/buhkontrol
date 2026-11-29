// Справочник обязательств: правила «профиль клиента → формы и платежи со сроками».
//
// ВАЖНО: это справочные данные для v1, покрывающие профили клиентов автора
// (ТОО на ОУР с НДС, ИП на упрощённой декларации, ТОО — участник Astana Hub).
// Сроки взяты по общему правилу Налогового кодекса РК и должны сверяться автором
// с kgd.gov.kz при каждом изменении кодекса (спека, раздел 8). Сервис не даёт
// налоговых консультаций. Статистика БНС — всегда «Проверьте»: мы не знаем,
// попал ли клиент в выборку респондентов.

export type ClientKind = 'TOO' | 'IP';
export type Regime = 'general' | 'simplified' | 'unknown';
export type YesNoUnknown = 'yes' | 'no' | 'unknown';

export type ClientProfile = {
  kind: ClientKind;
  regime: Regime;
  hasStaff: boolean;
  vatPayer: YesNoUnknown;
  astanaHub: boolean;
};

export type ObligationKind = 'Налоги' | 'Платёж' | 'Статистика';

export type Obligation = {
  /** Уникален в пределах клиента и года: по нему ищутся дубли в реестре. */
  code: string;
  title: string;
  kind: ObligationKind;
  /** Срок в формате YYYY-MM-DD; null — «по графику», пользователь вносит сам. */
  due: string | null;
  why: string;
  /** Пункт зависит от ответа «Не знаю» или от данных, которых у сервиса нет. */
  verify: boolean;
  /** Повторяется каждый месяц. */
  monthly: boolean;
  /** На платеже стоит пометка «льгота Astana Hub». */
  hubBenefit: boolean;
  source: string;
};

const KGD = 'kgd.gov.kz — налоговый календарь';
const STAT = 'stat.gov.kz — график представления статотчётности';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Месяц и год «через k месяцев после месяца m года y». */
function addMonths(y: number, m: number, k: number) {
  const idx = y * 12 + (m - 1) + k;
  return {y: Math.floor(idx / 12), m: (idx % 12) + 1};
}

const QUARTER_END = [3, 6, 9, 12];

/** Квартальная декларация: не позднее 15 числа второго месяца после квартала. */
function quarterlyFiling(year: number, q: number) {
  const {y, m} = addMonths(year, QUARTER_END[q - 1], 2);
  return iso(y, m, 15);
}

/** Квартальная уплата: не позднее 25 числа второго месяца после квартала. */
function quarterlyPayment(year: number, q: number) {
  const {y, m} = addMonths(year, QUARTER_END[q - 1], 2);
  return iso(y, m, 25);
}

/** Ежемесячный платёж за месяц m: не позднее 25 числа следующего месяца. */
function monthlyPayment(year: number, m: number) {
  const next = addMonths(year, m, 1);
  return iso(next.y, next.m, 25);
}

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

function base(o: Partial<Obligation> & Pick<Obligation, 'code' | 'title' | 'kind' | 'due' | 'why'>): Obligation {
  return {verify: false, monthly: false, hubBenefit: false, source: KGD, ...o};
}

/** Все обязательства клиента за отчётный год. */
export function obligationsFor(p: ClientProfile, year: number): Obligation[] {
  const out: Obligation[] = [];
  const hub = p.astanaHub;
  const regimeUnknown = p.regime === 'unknown';
  const general = p.regime === 'general' || regimeUnknown;
  const simplified = p.regime === 'simplified' || regimeUnknown;
  const unknownNote = regimeUnknown ? ' Режим не указан — проверьте.' : '';

  // --- Основная декларация по режиму ---
  if (general && p.kind === 'TOO') {
    out.push(base({
      code: `FNO100-${year}`, title: `ФНО 100.00 — КПН за ${year} год`, kind: 'Налоги',
      due: iso(year + 1, 3, 31), why: 'ТОО на общеустановленном режиме.' + unknownNote, verify: regimeUnknown,
    }));
    out.push(base({
      code: `PAY-KPN-${year}`, title: `Уплата КПН за ${year} год`, kind: 'Платёж',
      due: iso(year + 1, 4, 10), why: 'ТОО на общеустановленном режиме: КПН по декларации.' + unknownNote,
      verify: regimeUnknown, hubBenefit: hub,
    }));
  }
  if (general && p.kind === 'IP') {
    out.push(base({
      code: `FNO220-${year}`, title: `ФНО 220.00 — ИПН ИП за ${year} год`, kind: 'Налоги',
      due: iso(year + 1, 3, 31), why: 'ИП на общеустановленном режиме.' + unknownNote, verify: regimeUnknown,
    }));
  }
  if (simplified) {
    out.push(base({
      code: `FNO910-${year}-H1`, title: `ФНО 910.00, 1 полугодие ${year}`, kind: 'Налоги',
      due: iso(year, 8, 15), why: 'Упрощённая декларация сдаётся раз в полугодие.' + unknownNote, verify: regimeUnknown,
    }));
    out.push(base({
      code: `PAY-910-${year}-H1`, title: `Уплата налогов по 910.00, 1 полугодие ${year}`, kind: 'Платёж',
      due: iso(year, 8, 25), why: 'Налог по упрощённой декларации.' + unknownNote, verify: regimeUnknown, hubBenefit: hub,
    }));
    out.push(base({
      code: `FNO910-${year}-H2`, title: `ФНО 910.00, 2 полугодие ${year}`, kind: 'Налоги',
      due: iso(year + 1, 2, 15), why: 'Упрощённая декларация сдаётся раз в полугодие.' + unknownNote, verify: regimeUnknown,
    }));
    out.push(base({
      code: `PAY-910-${year}-H2`, title: `Уплата налогов по 910.00, 2 полугодие ${year}`, kind: 'Платёж',
      due: iso(year + 1, 2, 25), why: 'Налог по упрощённой декларации.' + unknownNote, verify: regimeUnknown, hubBenefit: hub,
    }));
  }

  // --- Работники: ФНО 200.00 и ежемесячные платежи (на ОУР; на упрощёнке сведения входят в 910.00) ---
  if (p.hasStaff && general) {
    for (let q = 1; q <= 4; q++) {
      out.push(base({
        code: `FNO200-${year}-Q${q}`, title: `ФНО 200.00 — ИПН и соцплатежи за работников, ${q} кв. ${year}`, kind: 'Налоги',
        due: quarterlyFiling(year, q), why: 'Есть наёмные работники: работодатель — налоговый агент.' + unknownNote,
        verify: regimeUnknown,
      }));
    }
  }
  if (p.hasStaff) {
    for (let m = 1; m <= 12; m++) {
      out.push(base({
        code: `PAY-SOC-${year}-${pad(m)}`, title: `ИПН и соцплатежи за работников, ${MONTHS[m - 1]} ${year}`, kind: 'Платёж',
        due: monthlyPayment(year, m), why: 'Есть наёмные работники: удержания и взносы платятся каждый месяц.',
        monthly: true, hubBenefit: hub,
      }));
    }
  }

  // --- ИП платит соцплатежи за себя каждый месяц ---
  if (p.kind === 'IP') {
    for (let m = 1; m <= 12; m++) {
      out.push(base({
        code: `PAY-SELF-${year}-${pad(m)}`, title: `Соцплатежи ИП за себя, ${MONTHS[m - 1]} ${year}`, kind: 'Платёж',
        due: monthlyPayment(year, m), why: 'ИП платит пенсионные и соцотчисления за себя ежемесячно.', monthly: true,
      }));
    }
  }

  // --- НДС ---
  if (p.vatPayer !== 'no') {
    const vatVerify = p.vatPayer === 'unknown';
    const vatWhy = vatVerify
      ? 'Нужна, только если клиент на учёте по НДС — вы ответили «Не знаю».'
      : 'Клиент — плательщик НДС.';
    for (let q = 1; q <= 4; q++) {
      out.push(base({
        code: `FNO300-${year}-Q${q}`, title: `ФНО 300.00 — НДС, ${q} кв. ${year}`, kind: 'Налоги',
        due: quarterlyFiling(year, q), why: vatWhy, verify: vatVerify,
      }));
      out.push(base({
        code: `PAY-VAT-${year}-Q${q}`, title: `Уплата НДС за ${q} кв. ${year}`, kind: 'Платёж',
        due: quarterlyPayment(year, q), why: vatWhy, verify: vatVerify,
      }));
    }
  }

  // --- Имущество, транспорт, земля (зависит от данных, которых у сервиса нет) ---
  if (p.kind === 'TOO' && general) {
    out.push(base({
      code: `FNO700-${year}`, title: `ФНО 700.00 — имущество, транспорт, земля за ${year} год`, kind: 'Налоги',
      due: iso(year + 1, 3, 31), why: 'Нужна, если на балансе есть имущество, транспорт или земля.', verify: true,
    }));
  }

  // --- Статистика: всегда «Проверьте», срок по графику ---
  if (p.hasStaff) {
    out.push(base({
      code: `STAT-1T-${year}`, title: '1-Т «Отчёт по труду»', kind: 'Статистика', due: null,
      why: 'Сдают организации из списка респондентов — проверьте клиента на stat.gov.kz.', verify: true, source: STAT,
    }));
  }

  return out;
}
