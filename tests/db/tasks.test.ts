// Тесты переходов статусов задачи реестра и правил «только один раз» — на настоящей базе.
// Таблица переходов: docs/task-status.md. Запуск: npm run test:db
// Имя каждого теста начинается с номера строки таблицы (П-…, Э-…, О-…).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const URL = process.env.DATABASE_URL;
if (!URL) throw new Error('DATABASE_URL не задан: запускайте через scripts/test-db.sh');

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const clients: pg.Client[] = [];
let admin: pg.Client;
let a: pg.Client;          // вкладка пользователя A
let a2: pg.Client;         // вторая вкладка того же пользователя
let periodA: string;
let clientA: string;
let seq = 0;

async function connect(): Promise<pg.Client> {
  const c = new pg.Client({connectionString: URL});
  await c.connect();
  clients.push(c);
  return c;
}

/** Соединение «как пользователь в браузере»: роль authenticated, auth.uid() = uid, работает RLS. */
async function asUser(uid: string): Promise<pg.Client> {
  const c = await connect();
  await c.query('set role authenticated');
  await c.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
  return c;
}

/** Соединение сервера (cron, webhook): service_role, мимо RLS. */
async function asServer(): Promise<pg.Client> {
  const c = await connect();
  await c.query('set role service_role');
  return c;
}

type Row = {id: string; status: string; receipt_no: string | null; done_at: Date | null};

async function newTask(c: pg.Client, extra: Record<string, unknown> = {}): Promise<Row> {
  const cols = {title: `Задача ${++seq}`, due_on: '2026-12-25', period_id: periodA, ...extra};
  const keys = Object.keys(cols);
  const {rows} = await c.query(
    `insert into tasks (${keys.join(',')}) values (${keys.map((_, i) => '$' + (i + 1)).join(',')})
     returning id, status, receipt_no, done_at`,
    Object.values(cols),
  );
  return rows[0];
}

async function get(c: pg.Client, id: string): Promise<Row | undefined> {
  const {rows} = await c.query('select id, status, receipt_no, done_at from tasks where id = $1', [id]);
  return rows[0];
}

const close = (c: pg.Client, id: string, receipt: string) =>
  c.query(`update tasks set status = 'Готово', receipt_no = $2 where id = $1`, [id, receipt]);
const reopen = (c: pg.Client, id: string) =>
  c.query(`update tasks set status = 'Новая', receipt_no = null where id = $1`, [id]);
const setStatus = (c: pg.Client, id: string, status: string) =>
  c.query('update tasks set status = $2 where id = $1', [id, status]);

before(async () => {
  admin = await connect();
  await admin.query('insert into auth.users (id) values ($1), ($2) on conflict do nothing', [A, B]);
  a = await asUser(A);
  a2 = await asUser(A);
  periodA = (await a.query(`insert into periods (title, year) values ('Отчётный 2026', 2026) returning id`)).rows[0].id;
  clientA = (await a.query(`insert into clients (name, kind, regime, vat_payer) values ('ТОО Тест', 'TOO', 'general', 'yes') returning id`)).rows[0].id;
});

after(async () => {
  await Promise.all(clients.map((c) => c.end()));
});

// ---------- Разрешённые переходы ----------

test('П-1: «Добавить в реестр» из подбора создаёт задачу «Новая» с клиентом и кодом справочника', async () => {
  const t = await newTask(a, {client_id: clientA, catalog_code: 'FNO100-2026', period_key: '2026', hub_benefit: true, kind: 'Платёж'});
  assert.equal(t.status, 'Новая');
  assert.equal(t.receipt_no, null);
  assert.equal(t.done_at, null);
});

test('П-2: «+ Задача вручную» и импорт без статуса создают задачу «Новая»', async () => {
  const t = await newTask(a);
  assert.equal(t.status, 'Новая');
});

test('П-3: «Новая» → «В работе» через «Изменить»', async () => {
  const t = await newTask(a);
  await setStatus(a, t.id, 'В работе');
  assert.equal((await get(a, t.id))!.status, 'В работе');
});

test('П-4: «В работе» → «Новая» через «Изменить»', async () => {
  const t = await newTask(a, {status: 'В работе'});
  await setStatus(a, t.id, 'Новая');
  assert.equal((await get(a, t.id))!.status, 'Новая');
});

test('П-5: «Отметить готовым» с номером: «Новая» и «В работе» → «Готово», время закрытия ставит база', async () => {
  for (const from of ['Новая', 'В работе']) {
    const t = await newTask(a, {status: from});
    await close(a, t.id, '  KZ-77 ');
    const r = (await get(a, t.id))!;
    assert.equal(r.status, 'Готово', from);
    assert.equal(r.receipt_no, 'KZ-77', 'номер без пробелов по краям');
    assert.ok(r.done_at instanceof Date, 'done_at заполнен');
  }
});

test('П-7: «Вернуть в работу»: «Готово» → «Новая», номер и время закрытия очищаются', async () => {
  const t = await newTask(a);
  await close(a, t.id, 'KZ-1');
  await reopen(a, t.id);
  const r = (await get(a, t.id))!;
  assert.deepEqual([r.status, r.receipt_no, r.done_at], ['Новая', null, null]);
});

test('П-10: «Удалить» / «Отменить добавление»: задача и её журнал напоминаний удаляются', async () => {
  const t = await newTask(a);
  const server = await asServer();
  await server.query(`insert into reminder_log (task_id, channel, days_left) values ($1, 'telegram', 10)`, [t.id]);
  await a.query('delete from tasks where id = $1', [t.id]);
  assert.equal(await get(a, t.id), undefined);
  const {rows} = await server.query('select count(*)::int n from reminder_log where task_id = $1', [t.id]);
  assert.equal(rows[0].n, 0);
});

test('П-14: старая задача «Готово» без квитанции (данные до фичи) правится, не ломаясь', async () => {
  // Такие строки создавались до 0005; вставляем как сервер, минуя правило П-13.
  const t = await newTask(a);
  await admin.query(`alter table tasks disable trigger tasks_status_rules`);
  await admin.query(`update tasks set status = 'Готово' where id = $1`, [t.id]);
  await admin.query(`alter table tasks enable trigger tasks_status_rules`);
  await a.query(`update tasks set title = 'ФНО 200.00 (старая)' where id = $1`, [t.id]);
  assert.equal((await get(a, t.id))!.status, 'Готово');
});

// ---------- Запрещённые переходы ----------

test('П-6: «Готово» без номера квитанции не принимается (пусто и пробелы)', async () => {
  const t = await newTask(a);
  await assert.rejects(setStatus(a, t.id, 'Готово'), /Без номера квитанции задачу не закрыть/);
  await assert.rejects(close(a, t.id, '   '), /Без номера квитанции задачу не закрыть/);
  assert.equal((await get(a, t.id))!.status, 'Новая');
});

test('П-8: «Готово» → «Новая»/«В работе», оставив квитанцию, нельзя — только «Вернуть в работу»', async () => {
  const t = await newTask(a);
  await close(a, t.id, 'KZ-2');
  for (const to of ['Новая', 'В работе']) {
    await assert.rejects(setStatus(a, t.id, to), /Номер квитанции бывает только у сданной задачи/, to);
  }
  assert.equal((await get(a, t.id))!.status, 'Готово');
});

test('П-9: закрытую задачу нельзя закрыть второй раз другим номером; тем же — ничего не меняется', async () => {
  const t = await newTask(a);
  await close(a, t.id, 'KZ-3');
  const first = (await get(a, t.id))!.done_at!.getTime();
  await assert.rejects(close(a, t.id, 'KZ-4'), /Задача уже закрыта с квитанцией № KZ-3/);
  await close(a, t.id, 'KZ-3'); // двойной клик тем же номером
  const r = (await get(a, t.id))!;
  assert.equal(r.receipt_no, 'KZ-3');
  assert.equal(r.done_at!.getTime(), first, 'время закрытия не сдвинулось');
});

test('П-11: удалённая задача — конечное состояние: её не изменить и не напомнить о ней', async () => {
  const t = await newTask(a);
  await a.query('delete from tasks where id = $1', [t.id]);
  const upd = await setStatus(a, t.id, 'В работе');
  assert.equal(upd.rowCount, 0, 'изменять нечего');
  const server = await asServer();
  await assert.rejects(
    server.query(`insert into reminder_log (task_id, channel, days_left) values ($1, 'telegram', 5)`, [t.id]),
    /violates foreign key constraint/,
  );
});

test('П-12: номер квитанции у незакрытой задачи невозможен', async () => {
  const t = await newTask(a);
  await assert.rejects(
    a.query(`update tasks set receipt_no = 'KZ-5' where id = $1`, [t.id]),
    /Номер квитанции бывает только у сданной задачи/,
  );
  await assert.rejects(newTask(a, {receipt_no: 'KZ-6'}), /Номер квитанции бывает только у сданной задачи/);
});

test('П-13: создать задачу сразу «Готово» нельзя — даже с номером', async () => {
  await assert.rejects(newTask(a, {status: 'Готово', receipt_no: 'KZ-7'}), /Новую задачу нельзя создать сразу сданной/);
});

test('П-15: чужую задачу не изменить и не удалить (RLS)', async () => {
  const t = await newTask(a);
  const b = await asUser(B);
  assert.equal((await close(b, t.id, 'KZ-8')).rowCount, 0);
  assert.equal((await b.query('delete from tasks where id = $1', [t.id])).rowCount, 0);
  assert.equal((await get(a, t.id))!.status, 'Новая');
});

// ---------- Что ещё происходит при переходе ----------

test('Э-5, Э-7: после закрытия напоминания по задаче прекращаются; после «Вернуть в работу» — снова идут', async () => {
  const t = await newTask(a);
  const server = await asServer();
  await close(a, t.id, 'KZ-9');
  await assert.rejects(
    server.query(`insert into reminder_log (task_id, channel, days_left) values ($1, 'telegram', 3)`, [t.id]),
    /Задача закрыта — напоминание не отправляется/,
  );
  await reopen(a, t.id);
  await server.query(`insert into reminder_log (task_id, channel, days_left) values ($1, 'telegram', 3)`, [t.id]);
});

// ---------- «Только один раз»: повтор отклоняет база ----------

/** Две вкладки: первая начала и не закончила, вторая шлёт то же самое; база держит вторую, пока первая не завершится. */
async function race(first: (c: pg.Client) => Promise<unknown>, second: (c: pg.Client) => Promise<unknown>, c1: pg.Client, c2: pg.Client) {
  await c1.query('begin');
  await first(c1);
  const pending = second(c2);                 // упирается в блокировку строки или индекса
  await new Promise((r) => setTimeout(r, 150));
  await c1.query('commit');
  return pending;
}

test('О-1: две вкладки одновременно добавляют одно обязательство — в реестре одна задача', async () => {
  const code = `FNO300-2026-Q${++seq}`;
  const add = (c: pg.Client) => newTask(c, {client_id: clientA, catalog_code: code, period_key: '2026'});
  await assert.rejects(race(add, add, a, a2), /duplicate key value violates unique constraint "tasks_catalog_uidx"/);
  const {rows} = await a.query('select count(*)::int n from tasks where catalog_code = $1', [code]);
  assert.equal(rows[0].n, 1);
});

test('О-2: две вкладки одновременно закрывают задачу разными номерами — принят один номер', async () => {
  const t = await newTask(a);
  await assert.rejects(
    race((c) => close(c, t.id, 'KZ-A'), (c) => close(c, t.id, 'KZ-B'), a, a2),
    /Задача уже закрыта с квитанцией № KZ-A/,
  );
  assert.equal((await get(a, t.id))!.receipt_no, 'KZ-A');
});

test('О-3: cron запустился дважды за день — одно напоминание на задачу и канал', async () => {
  const t = await newTask(a);
  const s1 = await asServer();
  const s2 = await asServer();
  const send = (c: pg.Client) => c.query(`insert into reminder_log (task_id, channel, days_left) values ($1, 'telegram', 10)`, [t.id]);
  await assert.rejects(race(send, send, s1, s2), /duplicate key value violates unique constraint/);
  const {rows} = await s1.query('select count(*)::int n from reminder_log where task_id = $1', [t.id]);
  assert.equal(rows[0].n, 1);
});

test('О-4: две вкладки одновременно создают период на тот же год — период один', async () => {
  const add = (c: pg.Client) => c.query(`insert into periods (title, year) values ('Отчётный 2030', 2030)`);
  await assert.rejects(race(add, add, a, a2), /duplicate key value violates unique constraint "periods_owner_year_uidx"/);
  const {rows} = await a.query('select count(*)::int n from periods where year = 2030');
  assert.equal(rows[0].n, 1);
});

test('О-5: «Сделать активным» в двух вкладках на разные периоды — активный период один', async () => {
  const p1 = (await a.query(`insert into periods (title, year) values ('Отчётный 2031', 2031) returning id`)).rows[0].id;
  const p2 = (await a.query(`insert into periods (title, year) values ('Отчётный 2032', 2032) returning id`)).rows[0].id;
  await assert.rejects(
    race((c) => c.query('select activate_period($1)', [p1]), (c) => c.query('select activate_period($1)', [p2]), a, a2),
    /duplicate key value violates unique constraint "periods_one_active_uidx"/,
  );
  const {rows} = await a.query('select count(*)::int n from periods where is_active');
  assert.equal(rows[0].n, 1);
});
