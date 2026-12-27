import test from 'node:test';
import assert from 'node:assert/strict';
import { isEnabled } from './flags.ts';

test('в превью Vercel флаг включён', () => {
  assert.equal(isEnabled('telegram_teaser', { VERCEL_ENV: 'preview' }), true);
});

test('в продакшне Vercel флаг выключен', () => {
  assert.equal(isEnabled('telegram_teaser', { VERCEL_ENV: 'production' }), false);
});

test('в локальной разработке флаг включён', () => {
  assert.equal(isEnabled('telegram_teaser', { NODE_ENV: 'development' }), true);
});

test('если окружение неизвестно, флаг выключен (безопасное значение по умолчанию)', () => {
  assert.equal(isEnabled('telegram_teaser', {}), false);
  assert.equal(isEnabled('telegram_teaser', { NODE_ENV: 'production' }), false);
});

test('явное FLAG_TELEGRAM_TEASER=on включает флаг в продакшне, off выключает в превью', () => {
  assert.equal(isEnabled('telegram_teaser', { VERCEL_ENV: 'production', FLAG_TELEGRAM_TEASER: 'on' }), true);
  assert.equal(isEnabled('telegram_teaser', { VERCEL_ENV: 'preview', FLAG_TELEGRAM_TEASER: 'off' }), false);
});
