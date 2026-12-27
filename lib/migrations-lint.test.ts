// Урок 10: каждая миграция с номером 0008 и выше начинается с лимита блокировки
// и сообщает свой тип (аддитивная или разрушающая).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.cwd(), 'supabase/migrations');
const files = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const checked = files.filter((f) => Number(f.slice(0, 4)) >= 8);

test('есть миграции для проверки', () => {
  assert.ok(checked.length >= 1);
});

for (const f of checked) {
  const text = readFileSync(join(dir, f), 'utf8');

  test(`${f}: первая строка — SET lock_timeout = '5s';`, () => {
    assert.equal(text.split(/\r?\n/)[0].trim(), "SET lock_timeout = '5s';");
  });

  test(`${f}: тип указан (АДДИТИВНАЯ или РАЗРУШАЮЩАЯ)`, () => {
    assert.match(text, /ТИП:\s*(АДДИТИВНАЯ|РАЗРУШАЮЩАЯ)/);
  });

  test(`${f}: аддитивная миграция не содержит разрушающих команд`, () => {
    if (!/ТИП:\s*АДДИТИВНАЯ/.test(text)) return;
    const sql = text.split(/\r?\n/).filter((l) => !l.trim().startsWith('--')).join('\n');
    assert.doesNotMatch(sql, /\b(drop\s+(table|column|schema)|truncate|alter\s+column\s+\w+\s+(type|set\s+not\s+null))\b/i);
  });
}
