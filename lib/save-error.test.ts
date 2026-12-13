import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveError, userError, NETWORK, SESSION} from './save-error.ts';

test('обрыв сети в Chrome, Firefox, Safari — про связь', () => {
  for (const message of ['TypeError: Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed'])
    assert.equal(saveError({message}), NETWORK);
  assert.equal(saveError({message: '', status: 0}), NETWORK);
});

test('истёкшая сессия и RLS не показывают сырой английский текст', () => {
  assert.equal(saveError({code: 'PGRST301', message: 'JWT expired'}), SESSION);
  assert.match(saveError({code: '42501', message: 'new row violates row-level security policy for table "tasks"'}), /Нет прав/);
});

test('дубль — контекстный текст, иначе общий', () => {
  assert.equal(saveError({code: '23505'}, {duplicate: 'Клиент с таким названием уже есть'}), 'Клиент с таким названием уже есть');
  assert.match(saveError({code: '23505'}), /уже есть/);
});

test('неизвестная ошибка — с текстом базы и призывом повторить', () => {
  assert.match(saveError({message: 'boom'}), /^Не удалось сохранить: boom/);
  assert.match(saveError(null), /Не удалось сохранить/);
});

test('нет пользователя: без сети — про связь, иначе — про сессию', () => {
  assert.equal(userError({message: 'Failed to fetch', status: 0}), NETWORK);
  assert.equal(userError(null), SESSION);
  assert.equal(userError({message: 'Auth session missing!', status: 400}), SESSION);
});
