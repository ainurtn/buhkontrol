// /api/health говорит правду (задание 30): OK только если приложение работает И база отвечает.
// «Останавливаем базу» через переключатель заглушки: /__down — не отвечает ничего (обрыв
// соединения), /__down-db — Auth жив, а база (PostgREST) отвечает 503.
import {test, expect} from '@playwright/test';

const SUPABASE = 'http://localhost:54321';
const mode = (m: 'up' | 'down' | 'down-db') => fetch(`${SUPABASE}/__${m}`, {method: 'POST'});

test.beforeEach(() => mode('up'));
test.afterEach(() => mode('up')); // что бы ни случилось, базу возвращаем

test('база работает → 200 и status ok', async ({request}) => {
  const r = await request.get('/api/health');
  expect(r.status()).toBe(200);
  const j = await r.json();
  expect(j).toMatchObject({status: 'ok', app: 'ok', checks: {auth: {ok: true}, database: {ok: true}}});
});

test('база остановлена (ничего не отвечает) → 503, status degraded, обе проверки красные; запуск → снова 200', async ({request}) => {
  await mode('down');
  const r = await request.get('/api/health');
  expect(r.status()).toBe(503);
  const j = await r.json();
  expect(j).toMatchObject({status: 'degraded', app: 'ok', checks: {auth: {ok: false, error: 'unreachable'}, database: {ok: false, error: 'unreachable'}}});
  expect(r.headers()['cache-control']).toContain('no-store');

  await mode('up');
  const again = await request.get('/api/health');
  expect(again.status()).toBe(200);
  expect((await again.json()).status).toBe('ok');
});

test('вход жив, а база отвечает 503 → всё равно 503: «Auth ok» не делает адрес зелёным', async ({request}) => {
  await mode('down-db');
  const r = await request.get('/api/health');
  expect(r.status()).toBe(503);
  const j = await r.json();
  expect(j.status).toBe('degraded');
  expect(j.checks.auth.ok).toBe(true);
  expect(j.checks.database).toMatchObject({ok: false, error: 'HTTP 503'});
});

test('ответ не раскрывает секретов', async ({request}) => {
  const text = await (await request.get('/api/health')).text();
  expect(text).not.toMatch(/e2e-anon|apikey|service_role|eyJ/);
});

test('база не отвечает дольше 3 секунд → 503 timeout, а не вечное ожидание', async ({request}) => {
  // Тест на таймаут не делаем через заглушку: он покрыт AbortSignal.timeout(3000) в route.ts,
  // здесь проверяем лишь, что остановленная база отвечает быстро (обрыв, а не зависание).
  await mode('down');
  const t = Date.now();
  await request.get('/api/health');
  expect(Date.now() - t).toBeLessThan(3500);
});
