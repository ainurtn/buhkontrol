// Сбой сохранения (урок 6, задание 30): когда база не приняла запись, пользователь
// видит понятную ошибку, введённое не пропадает, а после починки повторное
// «Сохранить» проходит. Тест падает, если сохранение молчит.
import {test, expect, type Page} from '@playwright/test';
import {NETWORK} from '../lib/save-error';

const SUPABASE = 'http://localhost:54321';
const SESSION = {
  access_token: 'e2e-access', refresh_token: 'e2e-refresh', token_type: 'bearer', expires_in: 86_400,
  expires_at: Math.floor(Date.now() / 1000) + 86_400,
  user: {id: '11111111-1111-4111-8111-111111111111', email: 'e2e.buh@example.com', aud: 'authenticated', role: 'authenticated'},
};

test.beforeEach(async ({context, baseURL}) => {
  await fetch(`${SUPABASE}/__reset`, {method: 'POST'});
  await context.addCookies([{
    name: 'sb-localhost-auth-token',
    value: 'base64-' + Buffer.from(JSON.stringify(SESSION)).toString('base64url'),
    url: baseURL!,
  }]);
});

async function openManualTask(page: Page, title: string) {
  await page.goto('/dashboard');
  await page.getByPlaceholder('2026', {exact: true}).fill('2026');
  await page.getByRole('button', {name: '+ Создать период'}).click();
  await expect(page.getByRole('status').or(page.locator('select option', {hasText: 'Отчётный 2026'}).first())).toBeAttached();
  await page.getByRole('button', {name: '+ Задача вручную'}).click();
  const dialog = page.locator('.dialog');
  await dialog.getByPlaceholder('Сдать декларацию 200.00').fill(title);
  await dialog.locator('label', {hasText: 'Период'}).locator('select').selectOption({label: 'Отчётный 2026'});
  await dialog.locator('input[type=date]').fill('2027-01-25');
  return dialog;
}

test('сервер ответил 500 на сохранение задачи → ошибка на экране, окно и ввод на месте, после починки сохраняется', async ({page}) => {
  const title = `Сбой 500 · ${Date.now()}`;
  const dialog = await openManualTask(page, title);

  let failing = true;
  await page.route('**/rest/v1/tasks*', (route) =>
    failing && route.request().method() === 'POST'
      ? route.fulfill({status: 500, contentType: 'application/json', body: JSON.stringify({message: 'internal error'})})
      : route.continue());

  await dialog.getByRole('button', {name: 'Сохранить'}).click();
  await expect(page.getByText(/Не удалось сохранить/).first()).toBeVisible();
  await expect(dialog).toBeVisible();                       // окно не закрылось «как будто сохранили»
  await expect(dialog.getByPlaceholder('Сдать декларацию 200.00')).toHaveValue(title); // ввод не потерян
  await page.reload();
  await expect(page.locator('tbody tr', {hasText: title})).toHaveCount(0); // и в базе ничего нет

  failing = false;                                          // «починили» — повторяем как пользователь
  const dialog2 = await openManualTask(page, title);
  await dialog2.getByRole('button', {name: 'Сохранить'}).click();
  await expect(dialog2).toBeHidden();
  await page.reload();
  await expect(page.locator('tbody tr', {hasText: title})).toHaveCount(1);
});

test('нет связи при сохранении задачи → ошибка про связь, а не тишина', async ({page}) => {
  const title = `Сбой сети · ${Date.now()}`;
  const dialog = await openManualTask(page, title);
  await page.route('**/rest/v1/tasks*', (route) => (route.request().method() === 'POST' ? route.abort('connectionfailed') : route.continue()));

  await dialog.getByRole('button', {name: 'Сохранить'}).click();
  await expect(page.getByText(NETWORK).first()).toBeVisible();
  await expect(dialog).toBeVisible();
});

test('база остановлена по-настоящему (заглушка отдаёт 503) → ошибка при сохранении, после запуска — сохраняется', async ({page}) => {
  const title = `База остановлена · ${Date.now()}`;
  const dialog = await openManualTask(page, title);
  await fetch(`${SUPABASE}/__down-db`, {method: 'POST'});
  try {
    await dialog.getByRole('button', {name: 'Сохранить'}).click();
    await expect(page.getByText(/Не удалось сохранить/).first()).toBeVisible();
    await expect(dialog).toBeVisible();
  } finally {
    await fetch(`${SUPABASE}/__up`, {method: 'POST'});
  }
  await dialog.getByRole('button', {name: 'Сохранить'}).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.locator('tbody tr', {hasText: title})).toHaveCount(1);
});
