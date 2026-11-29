import {test} from 'node:test';
import assert from 'node:assert/strict';
import {match, type ClientProfile} from './match.ts';

const codes = (p: ClientProfile, from?: string) => match(p, 2026, {from}).map((o) => o.code);

// Профили клиентов автора (docs/problem.md).
const tooGeneralVat: ClientProfile = {kind: 'TOO', regime: 'general', hasStaff: true, vatPayer: 'yes', astanaHub: false};
const ipSimplified: ClientProfile = {kind: 'IP', regime: 'simplified', hasStaff: false, vatPayer: 'no', astanaHub: false};
const tooHub: ClientProfile = {kind: 'TOO', regime: 'general', hasStaff: true, vatPayer: 'unknown', astanaHub: true};

test('ТОО на ОУР с НДС и работниками: КПН, 200.00, 300.00, 700.00, соцплатежи', () => {
  const c = codes(tooGeneralVat);
  for (const want of ['FNO100-2026', 'PAY-KPN-2026', 'FNO700-2026', 'STAT-1T-2026']) assert.ok(c.includes(want), want);
  for (let q = 1; q <= 4; q++) {
    assert.ok(c.includes(`FNO200-2026-Q${q}`));
    assert.ok(c.includes(`FNO300-2026-Q${q}`));
    assert.ok(c.includes(`PAY-VAT-2026-Q${q}`));
  }
  assert.equal(c.filter((x) => x.startsWith('PAY-SOC-2026-')).length, 12);
  assert.ok(!c.some((x) => x.startsWith('FNO910')), 'нет упрощёнки');
  assert.ok(!c.some((x) => x.startsWith('PAY-SELF')), 'нет соцплатежей ИП за себя');
});

test('ИП на упрощёнке без работников и без НДС: 910.00 дважды и соцплатежи за себя', () => {
  const c = codes(ipSimplified);
  assert.deepEqual(c.filter((x) => x.startsWith('FNO')).sort(), ['FNO910-2026-H1', 'FNO910-2026-H2']);
  assert.equal(c.filter((x) => x.startsWith('PAY-SELF-2026-')).length, 12);
  assert.ok(!c.some((x) => x.startsWith('FNO300') || x.startsWith('FNO200') || x.startsWith('FNO100')));
  assert.ok(!c.includes('STAT-1T-2026'), 'без работников 1-Т не предлагаем');
});

test('ТОО — участник Astana Hub: те же формы, платежи с пометкой льготы', () => {
  const hub = match(tooHub, 2026);
  const plain = match({...tooHub, astanaHub: false}, 2026);
  assert.deepEqual(hub.map((o) => o.code), plain.map((o) => o.code), 'набор форм не меняется');
  for (const o of hub) {
    if (o.kind === 'Налоги') assert.equal(o.hubBenefit, false, o.code);
  }
  assert.ok(hub.find((o) => o.code === 'PAY-KPN-2026')!.hubBenefit);
  assert.ok(hub.find((o) => o.code === 'PAY-SOC-2026-11')!.hubBenefit);
});

test('НДС «Не знаю» даёт пункты НДС с пометкой «Проверьте»', () => {
  const vat = match(tooHub, 2026).filter((o) => o.code.startsWith('FNO300') || o.code.startsWith('PAY-VAT'));
  assert.equal(vat.length, 8);
  assert.ok(vat.every((o) => o.verify));
});

test('режим «Не знаю»: обе основные декларации, все с «Проверьте»', () => {
  const p: ClientProfile = {kind: 'TOO', regime: 'unknown', hasStaff: false, vatPayer: 'no', astanaHub: false};
  const r = match(p, 2026);
  for (const code of ['FNO100-2026', 'FNO910-2026-H1']) {
    const o = r.find((x) => x.code === code);
    assert.ok(o, code);
    assert.ok(o!.verify, code);
  }
});

test('сроки: квартальные 15-го и 25-го второго месяца, ежемесячные 25-го следующего', () => {
  const r = match(tooGeneralVat, 2026);
  const due = (code: string) => r.find((o) => o.code === code)!.due;
  assert.equal(due('FNO200-2026-Q1'), '2026-05-15');
  assert.equal(due('FNO200-2026-Q4'), '2027-02-15');
  assert.equal(due('PAY-VAT-2026-Q3'), '2026-11-25');
  assert.equal(due('PAY-SOC-2026-11'), '2026-12-25');
  assert.equal(due('PAY-SOC-2026-12'), '2027-01-25');
  assert.equal(due('FNO100-2026'), '2027-03-31');
  assert.equal(due('PAY-KPN-2026'), '2027-04-10');
  assert.equal(match(ipSimplified, 2026).find((o) => o.code === 'FNO910-2026-H1')!.due, '2026-08-15');
});

test('from отбрасывает прошедшие сроки, но оставляет «по графику»; сортировка по сроку', () => {
  const r = match(tooGeneralVat, 2026, {from: '2026-11-29'});
  assert.ok(r.every((o) => o.due === null || o.due >= '2026-11-29'));
  assert.ok(r.some((o) => o.code === 'STAT-1T-2026'));
  assert.equal(r[r.length - 1].due, null, 'пункт без срока в конце');
  const dated = r.filter((o) => o.due).map((o) => o.due!);
  assert.deepEqual(dated, [...dated].sort());
});

test('коды уникальны в пределах клиента и года', () => {
  for (const p of [tooGeneralVat, ipSimplified, tooHub]) {
    const c = codes(p);
    assert.equal(new Set(c).size, c.length);
  }
});
