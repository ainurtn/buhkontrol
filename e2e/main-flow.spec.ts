// Путь, который прокликал Claude in Chrome (docs/click-test-report.md, часть 2):
// профиль клиента → подбор обязательств → «Добавить в реестр» → перезагрузка;
// ручная задача → «Сохранить» → перезагрузка.
// Тест падает, если запрос на сохранение вернул ошибку или после перезагрузки
// сохранённого значения нет на странице.
import {test, expect, type Page, type Response} from '@playwright/test';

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

/** Ждёт запрос на сохранение и падает с телом ответа, если база его не приняла. */
async function saved(page: Page, table: string, action: () => Promise<void>): Promise<Response> {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(`/rest/v1/${table}`) && ['POST', 'PATCH'].includes(r.request().method())),
    action(),
  ]);
  const why = resp.ok() ? '' : await resp.text().catch(() => '(тело ответа недоступно)');
  expect(resp.ok(), `сохранение в ${table} не прошло: HTTP ${resp.status()} ${why}`).toBe(true);
  return resp;
}

test('подбор обязательств: клиент → «Добавить в реестр» → после перезагрузки задачи на месте', async ({page}) => {
  const name = `ТОО E2E ${Date.now()}`;
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', {name: 'Мои сроки и задачи'})).toBeVisible();

  await page.getByRole('link', {name: 'Подобрать обязательства'}).click();
  await page.getByRole('button', {name: '+ Новый клиент'}).click();
  await page.getByPlaceholder(/например/).fill(name);
  for (const [legend, option] of [['Тип организации', 'ТОО'], ['Режим налогообложения', 'Общеустановленный'], ['Есть наёмные работники?', 'Да'], ['Плательщик НДС?', 'Да']])
    await page.getByRole('group', {name: legend}).getByRole('button', {name: option, exact: true}).click();
  await saved(page, 'clients', () => page.getByRole('button', {name: 'Сохранить профиль'}).click());
  await expect(page.getByRole('status')).toContainText('Профиль сохранён');

  await page.getByRole('button', {name: 'Подобрать обязательства →'}).click();
  const addButton = page.getByRole('button', {name: /^Добавить \d+ в реестр$/});
  const count = Number((await addButton.textContent())!.match(/\d+/)![0]);
  expect(count).toBeGreaterThan(0);
  await saved(page, 'tasks', () => addButton.click());
  await expect(page.getByRole('status')).toContainText(`для ${name}`);

  await page.reload();
  await expect(page.getByRole('heading', {name: 'Мои сроки и задачи'})).toBeVisible();
  await expect(page.locator('tbody tr', {hasText: name})).toHaveCount(count);
});

test('ручная задача: «Сохранить» → после перезагрузки название и срок на месте', async ({page}) => {
  const title = `Сдать форму 1-Т · e2e ${Date.now()}`;
  // Период для задачи: создаём через интерфейс, как пользователь.
  await page.goto('/dashboard');
  await page.getByPlaceholder('2026', {exact: true}).fill('2026');
  await saved(page, 'periods', () => page.getByRole('button', {name: '+ Создать период'}).click());

  await page.getByRole('button', {name: '+ Задача вручную'}).click();
  const dialog = page.locator('.dialog');
  await dialog.getByPlaceholder('Сдать декларацию 200.00').fill(title);
  await dialog.locator('label', {hasText: 'Период'}).locator('select').selectOption({label: 'Отчётный 2026'});
  await dialog.locator('input[type=date]').fill('2027-01-25');
  await saved(page, 'tasks', () => dialog.getByRole('button', {name: 'Сохранить'}).click());
  await expect(dialog).toBeHidden();

  await page.reload();
  const row = page.locator('tbody tr', {hasText: title});
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('25.01.2027');
});

test('больше 1000 задач у одного аккаунта: пользователь видит предупреждение, а не молча урезанный список', async ({page}) => {
  await fetch(`${SUPABASE}/__seed/1250`, {method: 'POST'});
  await page.goto('/dashboard');
  await expect(page.getByRole('alert').filter({hasText: 'Показаны первые 1000 из 1250 задач'})).toBeVisible();
});

test('до 1000 задач предупреждения нет', async ({page}) => {
  await fetch(`${SUPABASE}/__seed/30`, {method: 'POST'});
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', {name: 'Мои сроки и задачи'})).toBeVisible();
  await expect(page.getByText(/Показаны первые/)).toHaveCount(0);
});
