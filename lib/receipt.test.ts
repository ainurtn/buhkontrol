import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkReceipt, closePatch, reopenPatch, RECEIPT_REQUIRED} from './receipt.ts';
import {taskPhase} from './status.ts';

test('пустой номер или пробелы не принимаются (T19)', () => {
  assert.deepEqual(checkReceipt(''), {ok: false, error: RECEIPT_REQUIRED});
  assert.deepEqual(checkReceipt('   '), {ok: false, error: RECEIPT_REQUIRED});
});

test('номер обрезается по краям; 64 символа можно, 65 — нет', () => {
  assert.deepEqual(checkReceipt('  KZ-123 '), {ok: true, value: 'KZ-123'});
  assert.equal(checkReceipt('1'.repeat(64)).ok, true);
  assert.equal(checkReceipt('1'.repeat(65)).ok, false);
});

test('закрытая задача — «Сдано» даже после срока; возврат пересчитывает по сроку', () => {
  const today = '2026-12-17';
  const task = {due_on: '2026-12-10', status: 'Новая', receipt_no: null as string | null};
  const closed = {...task, ...closePatch('KZ-1')};
  assert.equal(taskPhase(closed, today), 'done');
  const reopened = {...closed, ...reopenPatch()};
  assert.equal(reopened.receipt_no, null);
  assert.equal(taskPhase(reopened, today), 'late');
});
