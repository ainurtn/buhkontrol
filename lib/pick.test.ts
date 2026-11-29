import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildPicks, toTaskRows} from './pick.ts';
import type {ClientDraft} from './clients.ts';

const too: ClientDraft & {id: string} = {
  id: 'c1', name: 'ТОО «Алтын Сауда»', kind: 'TOO', regime: 'general', has_staff: true, vat_payer: 'yes', astana_hub: false,
};

test('уже существующие в реестре пункты помечаются и не добавляются (F5)', () => {
  const items = buildPicks(too, 2026, new Set(['FNO100-2026']), '2026-11-29');
  const kpn = items.find((i) => i.code === 'FNO100-2026')!;
  assert.equal(kpn.exists, true);
  assert.equal(kpn.addable, false);
  const rows = toTaskRows(items, new Set(items.map((i) => i.code)), {client: too, year: 2026, periodId: 'p1', ownerId: 'u1'});
  assert.ok(!rows.some((r) => r.catalog_code === 'FNO100-2026'));
});

test('пункты без срока (статистика «по графику») не добавляются автоматически', () => {
  const items = buildPicks(too, 2026, new Set(), '2026-11-29');
  const stat = items.find((i) => i.code === 'STAT-1T-2026')!;
  assert.equal(stat.addable, false);
});

test('снятые галочки не попадают в реестр; поля задачи заполнены', () => {
  const items = buildPicks(too, 2026, new Set(), '2026-11-29');
  const chosen = new Set(['FNO100-2026', 'PAY-SOC-2026-11']);
  const rows = toTaskRows(items, chosen, {client: too, year: 2026, periodId: 'p1', ownerId: 'u1'});
  assert.deepEqual(rows.map((r) => r.catalog_code).sort(), ['FNO100-2026', 'PAY-SOC-2026-11']);
  const soc = rows.find((r) => r.catalog_code === 'PAY-SOC-2026-11')!;
  assert.equal(soc.due_on, '2026-12-25');
  assert.equal(soc.organization, 'ТОО');
  assert.equal(soc.client_id, 'c1');
  assert.equal(soc.period_key, '2026');
});

test('прошедшие сроки в подбор не попадают', () => {
  const items = buildPicks(too, 2026, new Set(), '2026-11-29');
  assert.ok(items.every((i) => i.due === null || i.due >= '2026-11-29'));
  assert.ok(!items.some((i) => i.code === 'FNO200-2026-Q1'));
});

test('Astana Hub переносит пометку льготы в задачи-платежи', () => {
  const hub = {...too, astana_hub: true};
  const items = buildPicks(hub, 2026, new Set(), '2026-11-29');
  const rows = toTaskRows(items, new Set(items.map((i) => i.code)), {client: hub, year: 2026, periodId: 'p1', ownerId: 'u1'});
  assert.ok(rows.find((r) => r.catalog_code === 'PAY-KPN-2026')!.hub_benefit);
  assert.ok(!rows.find((r) => r.catalog_code === 'FNO100-2026')!.hub_benefit);
});
