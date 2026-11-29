#!/usr/bin/env node
// Проверка проверок: для каждого правила из tests/db/mutations.json нарочно ломает его
// (в копии миграций или, для unit-тестов, на время прогона в файле кода), запускает
// тесты этого правила — они обязаны УПАСТЬ; затем запускает их на исправленном коде —
// обязаны ПРОЙТИ. Логи прогонов: tests/db/evidence/<id>.broken.txt / .fixed.txt
//
//   node scripts/break-rules.mjs            — все правила
//   node scripts/break-rules.mjs П-9 О-1    — только указанные
import {readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, mkdtempSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'tests/db/evidence');
const only = process.argv.slice(2);
const mutations = JSON.parse(readFileSync(join(ROOT, 'tests/db/mutations.json'), 'utf8'))
  .filter((m) => only.length === 0 || only.some((id) => m.id.split(', ').includes(id)));
mkdirSync(OUT, {recursive: true});

const slug = (id) => id.replace(/, /g, '_');

function apply(text, m) {
  const n = text.split(m.find).length - 1;
  if (n !== 1) throw new Error(`${m.id}: строка для поломки найдена ${n} раз в ${m.file}`);
  return text.replace(m.find, m.replace);
}

function run(m, migrationsDir) {
  const env = {...process.env, FORCE_COLOR: '0', NO_COLOR: '1'};
  const res = m.kind === 'unit'
    ? spawnSync('node', ['--test', '--test-reporter=spec', '--experimental-strip-types', '--no-warnings',
        '--test-name-pattern', m.tests, 'lib/status.test.ts'], {cwd: ROOT, env, encoding: 'utf8', timeout: 180000})
    : spawnSync('bash', ['scripts/test-db.sh', '--test-name-pattern', m.tests],
        {cwd: ROOT, env: migrationsDir ? {...env, MIGRATIONS_DIR: migrationsDir} : env, encoding: 'utf8', timeout: 180000});
  const out = (res.stdout || '') + (res.stderr || '');
  // Ни один тест не подошёл под шаблон — это ошибка в mutations.json, а не «прошло».
  if (!/^ℹ tests [1-9]/m.test(out)) return {code: 99, noTests: true, out: out + '\n!!! ни один тест не подошёл под шаблон ' + m.tests};
  return {code: res.status, out};
}

let ok = true;
for (const m of mutations) {
  let broken;
  if (m.kind === 'unit') {
    const path = join(ROOT, m.file);
    const original = readFileSync(path, 'utf8');
    writeFileSync(path, apply(original, m));
    try { broken = run(m); } finally { writeFileSync(path, original); }
  } else {
    const tmp = mkdtempSync('/var/tmp/broken-migrations-');
    cpSync(join(ROOT, 'supabase/migrations'), tmp, {recursive: true});
    const target = join(tmp, m.file.split('/').pop());
    writeFileSync(target, apply(readFileSync(target, 'utf8'), m));
    try { broken = run(m, tmp); } finally { rmSync(tmp, {recursive: true, force: true}); }
  }
  const fixed = run(m);
  const head = (state) => `$ ${m.kind === 'unit' ? 'node --test lib/status.test.ts' : 'npm run test:db --'} --test-name-pattern '${m.tests}'\n` +
    `# ${m.id} — ${state}\n`;
  writeFileSync(join(OUT, `${slug(m.id)}.broken.txt`), head(`СЛОМАНО: ${m.what} (${m.file})`) + broken.out);
  writeFileSync(join(OUT, `${slug(m.id)}.fixed.txt`), head('ИСПРАВЛЕНО: код из репозитория') + fixed.out);
  const caught = broken.code !== 0 && !broken.noTests, passes = fixed.code === 0 && !fixed.noTests;
  ok &&= caught && passes;
  console.log(`${caught && passes ? '✔' : '✘'} ${m.id.padEnd(10)} сломано → ${caught ? 'падает' : 'НЕ ПАДАЕТ'}; исправлено → ${passes ? 'проходит' : 'НЕ ПРОХОДИТ'}   (${m.what})`);
}
process.exit(ok ? 0 : 1);
