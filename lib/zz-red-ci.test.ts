// ТЕСТОВЫЙ коммит для проверки защиты main: этот тест падает нарочно. Не сливать!
import test from 'node:test';
import assert from 'node:assert/strict';

test('нарочно падающий тест (проверка защиты main)', () => {
  assert.equal(1 + 1, 3, 'CI должен стать красным, слияние должно быть заблокировано');
});
