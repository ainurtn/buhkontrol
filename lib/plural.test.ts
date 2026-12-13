import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plural, OBLIGATION} from './plural.ts';

test('обязательство / обязательства / обязательств', () => {
  const got = (n: number) => `${n} ${plural(n, OBLIGATION)}`;
  assert.equal(got(1), '1 обязательство');
  assert.equal(got(2), '2 обязательства');
  assert.equal(got(4), '4 обязательства');
  assert.equal(got(5), '5 обязательств');
  assert.equal(got(0), '0 обязательств');
  assert.equal(got(11), '11 обязательств');
  assert.equal(got(12), '12 обязательств');
  assert.equal(got(21), '21 обязательство');
  assert.equal(got(22), '22 обязательства');
  assert.equal(got(111), '111 обязательств');
});
