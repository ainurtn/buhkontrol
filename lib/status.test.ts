import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taskPhase, dueHint, daysBetween, todayAlmaty, ruDate} from './status.ts';

const today = '2026-12-17';

test('А-1: «Новая» → «Срок близко» ровно за 10 дней до срока (за 11 — ещё «Новая»)', () => {
  assert.equal(taskPhase({due_on: '2026-12-28'}, today), 'new');
  assert.equal(taskPhase({due_on: '2026-12-27'}, today), 'soon');
  assert.equal(taskPhase({due_on: '2026-12-18'}, today), 'soon');
});

test('А-2: «Срок близко» → «Срок наступил» в день срока и после', () => {
  assert.equal(taskPhase({due_on: '2026-12-18'}, today), 'soon');
  assert.equal(taskPhase({due_on: '2026-12-17'}, today), 'late');
  assert.equal(taskPhase({due_on: '2026-12-16'}, today), 'late');
});

test('А-3: квитанция или статус «Готово» — сдано, даже если срок прошёл; цвет по дате не меняется', () => {
  assert.equal(taskPhase({due_on: '2026-11-15', receipt_no: '100123'}, today), 'done');
  assert.equal(taskPhase({due_on: '2026-11-15', status: 'Готово'}, today), 'done');
  assert.equal(taskPhase({due_on: '2026-11-15', status: 'В работе'}, today), 'late');
});

test('подписи к сроку', () => {
  assert.equal(dueHint({due_on: '2026-12-25'}, today), 'через 8 дн.');
  assert.equal(dueHint({due_on: '2026-12-17'}, today), 'сегодня');
  assert.equal(dueHint({due_on: '2026-11-25'}, today), 'просрочено 22 дн.');
  assert.equal(dueHint({due_on: '2027-02-15'}, today), '');
});

test('дни через смену года', () => {
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
});

test('сегодня считается по Алматы (UTC+5)', () => {
  // 20:00 UTC 31 декабря — в Алматы уже 1 января
  assert.equal(todayAlmaty(new Date('2026-12-31T20:00:00Z')), '2027-01-01');
  assert.equal(todayAlmaty(new Date('2026-12-31T18:00:00Z')), '2026-12-31');
});

test('ruDate', () => assert.equal(ruDate('2026-12-25'), '25.12.2026'));
