// Проверяет хук .githooks/pre-push в одноразовом репозитории: пуш в main останавливается, пуш в ветку проходит.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const hook = resolve(process.cwd(), '.githooks/pre-push');
const ZERO = '0'.repeat(40);

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'prepush-'));
  const git = (...a: string[]) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'первый');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'второй коммит для продакшна');
  const sha = git('rev-parse', 'HEAD').stdout.trim();
  return { dir, sha };
}

function run(dir: string, line: string) {
  return spawnSync('bash', [hook], { cwd: dir, input: line + '\n', encoding: 'utf8' });
}

test('пуш в main останавливается и показывает коммиты', () => {
  const { dir, sha } = repo();
  const r = run(dir, `refs/heads/main ${sha} refs/heads/main ${ZERO}`);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Пуш в main остановлен/);
  assert.match(r.stderr, /второй коммит для продакшна/);
});

test('пуш HEAD:main тоже останавливается', () => {
  const { dir, sha } = repo();
  const r = run(dir, `HEAD ${sha} refs/heads/main ${ZERO}`);
  assert.equal(r.status, 1);
});

test('пуш в короткую ветку проходит', () => {
  const { dir, sha } = repo();
  const r = run(dir, `refs/heads/feature ${sha} refs/heads/feature ${ZERO}`);
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
});
