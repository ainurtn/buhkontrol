#!/usr/bin/env node
// Нагрузочный тест основного сценария «Подобрать обязательства → Добавить в реестр».
// N виртуальных бухгалтеров ОДНОВРЕМЕННО проходят его против ПРЕВЬЮ-адреса Vercel:
//
//   1. GET  /dashboard              — реестр (SSR + middleware → Supabase Auth)
//   2. GET  /calendar               — экран профиля клиента
//   3. POST clients                 — сохранить профиль клиента
//   4. GET  tasks?catalog_code      — что уже есть в реестре (S3 «Подбираем…»)
//   5. GET/POST periods             — найти или создать «Отчётный YYYY» (гонка за один период — нарочно)
//   6. POST tasks                   — «Добавить N в реестр» (триггеры, уникальный индекс)
//   7. GET  /dashboard              — возврат в реестр с баннером
//
// В конце удаляет всё, что создал (задачи → клиентов → период), даже если шаги упали.
// Вход по почте/SMS НЕ нагружается: у Supabase Auth жёсткие лимиты на письма и коды,
// и превью делит базу и Auth с живым сайтом — тест заблокировал бы вход настоящим людям.
//
// Запуск (Node 22.6+):
//   node --experimental-strip-types --no-warnings scripts/load-test.ts
// Переменные окружения:
//   PREVIEW_URL          https://taxtime-ainur-xxxx-ainur-tn.vercel.app  (не боевой домен!)
//   VERCEL_BYPASS        секрет «Protection Bypass for Automation» (превью закрыты Vercel Authentication)
//   AUTH_COOKIE          заголовок Cookie тестового аккаунта (sb-…-auth-token…), см. docs/load-test.md
//   SUPABASE_URL, SUPABASE_ANON_KEY   как NEXT_PUBLIC_* в .env.local
//   VUS=50               сколько одновременных пользователей
//   LT_YEAR=2099         год периода: заведомо не пересекается с настоящими данными
//   I_KNOW_DB_IS_SHARED=yes   подтверждение: превью пишет в ту же базу, что и живой сайт
//   STAGES=10,25,50      лесенка: тест идёт ступенями и останавливается на первой, где что-то сломалось
//                        (по умолчанию одна ступень = VUS)
//   LT_P95_MS=3000       ступень «не прошла», если p95 любого шага выше (медленно — тоже поломка)
//   LT_OUT=file.json     сохранить результат ступеней в JSON
//   CLEANUP_ONLY=<runId> только удалить остатки прошлого прогона
//   LT_LOCAL=yes         ТОЛЬКО калибровка скрипта: PREVIEW_URL и SUPABASE_URL должны быть localhost
//                        (production-сборка + заглушка e2e/mock-supabase.mjs). Результат — потолок одного
//                        процесса Node на этой машине, а не предел Vercel или Supabase.
import {buildPicks, toTaskRows} from '../lib/pick.ts';
import {todayAlmaty} from '../lib/status.ts';
import type {ClientDraft} from '../lib/clients.ts';

// ── настройки и предохранители ────────────────────────────────────────────────
const PROD_HOSTS = new Set([
  'taxtime-ainur.vercel.app', 'taxtime-ainur.com', 'www.taxtime-ainur.com',
  'taxtime-ainur-ainur-tn.vercel.app', 'taxtime-ainur-git-main-ainur-tn.vercel.app',
]);
const env = (k: string, def?: string) => {
  const v = process.env[k] ?? def;
  if (v === undefined || v === '') { console.error(`Не задана переменная ${k}. См. docs/load-test.md`); process.exit(2); }
  return v;
};
const LOCAL = process.env.LT_LOCAL === 'yes';
const PREVIEW = new URL(env('PREVIEW_URL'));
const isLocalhost = (h: string) => h === 'localhost' || h === '127.0.0.1';
if (LOCAL) {
  if (!isLocalhost(PREVIEW.hostname) || !isLocalhost(new URL(env('SUPABASE_URL')).hostname)) {
    console.error('LT_LOCAL=yes разрешён только когда и PREVIEW_URL, и SUPABASE_URL — localhost.');
    process.exit(2);
  }
} else if (PROD_HOSTS.has(PREVIEW.hostname) || !PREVIEW.hostname.endsWith('.vercel.app')) {
  console.error(`Отказ: ${PREVIEW.hostname} — это боевой адрес или не превью Vercel. Нужен адрес вида taxtime-ainur-<hash>-ainur-tn.vercel.app.`);
  process.exit(2);
}
if (!LOCAL && process.env.I_KNOW_DB_IS_SHARED !== 'yes') {
  console.error('Превью подключено к той же базе Supabase, что и живой сайт: тест создаст и удалит тестовых клиентов и задачи\n' +
    'в аккаунте из AUTH_COOKIE. Используйте отдельный тестовый аккаунт и запустите с I_KNOW_DB_IS_SHARED=yes.');
  process.exit(2);
}
const SB = env('SUPABASE_URL').replace(/\/$/, '');
const ANON = env('SUPABASE_ANON_KEY');
const BYPASS = process.env.VERCEL_BYPASS ?? '';
const LOCAL_SESSION = {access_token: 'e2e-access', refresh_token: 'x', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 86_400,
  user: {id: '11111111-1111-4111-8111-111111111111', email: 'e2e.buh@example.com'}};
const COOKIE = LOCAL && !process.env.AUTH_COOKIE
  ? `sb-localhost-auth-token=base64-${Buffer.from(JSON.stringify(LOCAL_SESSION)).toString('base64url')}`
  : env('AUTH_COOKIE');
const STAGES = (process.env.STAGES ?? env('VUS', '50')).split(',').map(Number).filter((n) => n > 0);
const P95_MS = Number(env('LT_P95_MS', '3000'));
let VUS = STAGES[0];
const YEAR = Number(env('LT_YEAR', '2099'));
const RUN = process.env.CLEANUP_ONLY || Date.now().toString(36);
let PREFIX = `ЛТ-${RUN}-`;

// ── сессия из cookie @supabase/ssr: sb-<ref>-auth-token[.0,.1…] = "base64-" + base64url(JSON) ──
function sessionFromCookie(header: string): {access_token: string; user: {id: string; email?: string}} {
  const parts = new Map<string, string>();
  for (const kv of header.split(/;\s*/)) {
    const i = kv.indexOf('=');
    if (i > 0) parts.set(kv.slice(0, i).trim(), decodeURIComponent(kv.slice(i + 1).trim()));
  }
  const base = [...parts.keys()].find((k) => /^sb-.+-auth-token(\.0)?$/.test(k))?.replace(/\.0$/, '');
  if (!base) throw new Error('В AUTH_COOKIE нет cookie sb-…-auth-token');
  let raw = parts.get(base) ?? '';
  if (!raw) for (let n = 0; parts.has(`${base}.${n}`); n++) raw += parts.get(`${base}.${n}`);
  if (raw.startsWith('base64-')) raw = Buffer.from(raw.slice(7), 'base64url').toString('utf8');
  const s = JSON.parse(raw);
  if (!s?.access_token || !s?.user?.id) throw new Error('Cookie не похожа на сессию Supabase');
  if (s.expires_at && s.expires_at * 1000 < Date.now() + 5 * 60_000) throw new Error('Сессия истекает менее чем через 5 минут — войдите заново и скопируйте свежую cookie');
  return s;
}
const session = sessionFromCookie(COOKIE);
const USER = session.user.id;

// ── HTTP с замером ────────────────────────────────────────────────────────────
type Sample = {step: string; ms: number; ok: boolean; status: number; note?: string};
let samples: Sample[] = [];
async function timed(step: string, fn: () => Promise<Response>, okIf: (r: Response) => boolean = (r) => r.ok) {
  const t = performance.now();
  try {
    const r = await fn();
    const ok = okIf(r);
    const body = r.headers.get('content-type')?.includes('json') ? await r.json().catch(() => null) : (await r.text(), null);
    samples.push({step, ms: performance.now() - t, ok, status: r.status, note: ok ? undefined : (body?.code ? `${body.code} ${body.message ?? ''}` : r.headers.get('location') ?? '')});
    return {r, body};
  } catch (e) {
    samples.push({step, ms: performance.now() - t, ok: false, status: 0, note: String((e as Error).cause ?? e)});
    return {r: null, body: null};
  }
}
const page = (path: string) => fetch(new URL(path, PREVIEW), {
  redirect: 'manual',
  headers: {cookie: COOKIE, ...(BYPASS ? {'x-vercel-protection-bypass': BYPASS} : {})},
});
const rest = (path: string, init: RequestInit = {}) => fetch(`${SB}/rest/v1/${path}`, {
  ...init,
  headers: {apikey: ANON, authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json', prefer: 'return=representation', ...(init.headers ?? {})},
});
// 307 на /login значит «не авторизован» — это ошибка, а не успех.
const pageOk = (r: Response) => r.status === 200;

// ── один виртуальный бухгалтер ────────────────────────────────────────────────
let created = {tasks: [] as string[], clients: [] as string[], periods: [] as string[]};
const PROFILES: Omit<ClientDraft, 'name'>[] = [
  {kind: 'TOO', regime: 'general', has_staff: true, vat_payer: 'yes', astana_hub: false},
  {kind: 'TOO', regime: 'simplified', has_staff: true, vat_payer: 'no', astana_hub: true},
  {kind: 'IP', regime: 'simplified', has_staff: false, vat_payer: 'no', astana_hub: false},
  {kind: 'IP', regime: 'unknown', has_staff: true, vat_payer: 'unknown', astana_hub: false},
];

async function accountant(i: number, start: Promise<void>) {
  await start; // все стартуют в одну и ту же миллисекунду
  await timed('1 GET /dashboard', () => page('/dashboard'), pageOk);
  await timed('2 GET /calendar', () => page('/calendar'), pageOk);

  const draft: ClientDraft = {name: `${PREFIX}${i}`, ...PROFILES[i % PROFILES.length]};
  const c = await timed('3 POST clients', () => rest('clients?select=id,name,kind,regime,has_staff,vat_payer,astana_hub', {method: 'POST', body: JSON.stringify(draft)}));
  const client = Array.isArray(c.body) ? c.body[0] : null;
  if (!client) return;
  created.clients.push(client.id);

  const ex = await timed('4 GET tasks (что уже есть)', () => rest(`tasks?select=catalog_code&client_id=eq.${client.id}&period_key=eq.${YEAR}`));
  const existing = new Set<string>((ex.body ?? []).map((r: {catalog_code: string}) => r.catalog_code).filter(Boolean));
  const picks = buildPicks(draft, YEAR, existing, todayAlmaty());

  let p = await timed('5a GET periods', () => rest(`periods?select=id&year=eq.${YEAR}&limit=1`));
  let periodId: string | undefined = p.body?.[0]?.id;
  if (!periodId) {
    // 409 / 23505 здесь — ожидаемо: 50 вкладок одного бухгалтера создают один и тот же период, база пускает одну.
    const ins = await timed('5b POST periods', () => rest('periods?select=id', {method: 'POST', body: JSON.stringify({title: `Отчётный ${YEAR}`, year: YEAR, owner_id: USER})}), (r) => r.ok || r.status === 409);
    if (Array.isArray(ins.body) && ins.body[0]) { periodId = ins.body[0].id; created.periods.push(periodId!); }
    else { p = await timed('5c GET periods (после 23505)', () => rest(`periods?select=id&year=eq.${YEAR}&limit=1`)); periodId = p.body?.[0]?.id; }
  }
  if (!periodId) return;

  const rows = toTaskRows(picks, new Set(picks.filter((x) => x.addable).map((x) => x.code)), {client: {...draft, id: client.id}, year: YEAR, periodId, ownerId: USER});
  const t = await timed('6 POST tasks', () => rest('tasks?select=id', {method: 'POST', body: JSON.stringify(rows)}));
  if (Array.isArray(t.body)) created.tasks.push(...t.body.map((r: {id: string}) => r.id));

  await timed('7 GET /dashboard (после добавления)', () => page('/dashboard'), pageOk);
}

// ── уборка ────────────────────────────────────────────────────────────────────
async function cleanup() {
  const inList = (ids: string[]) => `in.(${ids.join(',')})`;
  // Остатки по префиксу имени — на случай, если прогон прервали (CLEANUP_ONLY).
  const left = await rest(`clients?select=id&name=like.${encodeURIComponent(PREFIX + '*')}`).then((r) => r.json()).catch(() => []);
  const clientIds = [...new Set([...created.clients, ...(Array.isArray(left) ? left.map((x: {id: string}) => x.id) : [])])];
  for (let k = 0; k < clientIds.length; k += 50) {
    const chunk = clientIds.slice(k, k + 50);
    await rest(`tasks?client_id=${inList(chunk)}`, {method: 'DELETE'});
    await rest(`clients?id=${inList(chunk)}`, {method: 'DELETE'});
  }
  // Период удаляем, только если в нём не осталось задач (on delete restrict защитит чужие).
  const periods = await rest(`periods?select=id&year=eq.${YEAR}&title=eq.${encodeURIComponent('Отчётный ' + YEAR)}`).then((r) => r.json()).catch(() => []);
  for (const per of Array.isArray(periods) ? periods : []) await rest(`periods?id=eq.${per.id}`, {method: 'DELETE'});
  const still = await rest(`clients?select=id&name=like.${encodeURIComponent(PREFIX + '*')}`).then((r) => r.json()).catch(() => []);
  console.log(`\nУборка: удалено клиентов ${clientIds.length}, задач ${created.tasks.length}${Array.isArray(still) && still.length ? `; НЕ удалено ${still.length} — запустите CLEANUP_ONLY=${RUN}` : ', остатков нет'}.`);
}

// ── отчёт ─────────────────────────────────────────────────────────────────────
const q = (xs: number[], p: number) => xs.length ? xs[Math.min(xs.length - 1, Math.floor(p * xs.length))] : 0;
type Stage = {vus: number; seconds: number; requests: number; failed: number; slowest: {step: string; p95: number} | null; pass: boolean; why: string[]};
function report(totalMs: number): Stage {
  const steps = [...new Set(samples.map((s) => s.step))].sort();
  console.log(`\n${VUS} одновременных пользователей, ${(totalMs / 1000).toFixed(1)} с на весь прогон\n`);
  console.log('шаг'.padEnd(36) + 'ок/всего'.padStart(10) + 'p50 мс'.padStart(9) + 'p95 мс'.padStart(9) + 'max мс'.padStart(9));
  let slowest: Stage['slowest'] = null;
  for (const st of steps) {
    const ss = samples.filter((s) => s.step === st);
    const ms = ss.map((s) => s.ms).sort((a, b) => a - b);
    const p95 = q(ms, 0.95);
    if (!slowest || p95 > slowest.p95) slowest = {step: st, p95};
    console.log(st.padEnd(36) + `${ss.filter((s) => s.ok).length}/${ss.length}`.padStart(10) +
      q(ms, 0.5).toFixed(0).padStart(9) + p95.toFixed(0).padStart(9) + (ms.at(-1) ?? 0).toFixed(0).padStart(9));
  }
  const errs = new Map<string, number>();
  for (const s of samples.filter((x) => !x.ok)) { const k = `${s.step} → ${s.status} ${s.note ?? ''}`.trim(); errs.set(k, (errs.get(k) ?? 0) + 1); }
  if (errs.size) { console.log('\nОшибки:'); for (const [k, n] of errs) console.log(`  ${n}× ${k}`); }
  const p409 = samples.filter((s) => s.step === '5b POST periods' && s.status === 409).length;
  if (samples.some((s) => s.step.includes(' GET /') && s.status === 401)) console.log('\nСтраницы отвечают 401 — Vercel Authentication не пустил: проверьте VERCEL_BYPASS.');
  if (samples.some((s) => s.step.includes(' GET /') && s.status >= 300 && s.status < 400)) console.log('\nСтраницы отвечают редиректом на /login — cookie устарела или не от этого Supabase-проекта.');
  if (p409) console.log(`\nОжидаемо: ${p409}× 409 на создании периода — база пустила один «Отчётный ${YEAR}» (урок 5).`);
  const failed = samples.filter((s) => !s.ok).length;
  const why: string[] = [];
  if (failed) why.push(`${failed} неуспешных запросов из ${samples.length}: ${[...errs.keys()][0]}`);
  if (slowest && slowest.p95 > P95_MS) why.push(`p95 шага «${slowest.step}» = ${slowest.p95.toFixed(0)} мс > ${P95_MS} мс`);
  console.log(why.length ? `\nСТУПЕНЬ ${VUS}: НЕ ПРОШЛА — ${why.join('; ')}` : `\nСТУПЕНЬ ${VUS}: прошла — все ${samples.length} запросов успешны, p95 ≤ ${P95_MS} мс.`);
  return {vus: VUS, seconds: +(totalMs / 1000).toFixed(1), requests: samples.length, failed, slowest, pass: why.length === 0, why};
}

// ── запуск ────────────────────────────────────────────────────────────────────
if (process.env.CLEANUP_ONLY) { await cleanup(); process.exit(0); }
console.log(`Прогон ${RUN}: ступени ${STAGES.join(' → ')} пользователей → ${PREVIEW.origin}${LOCAL ? ' [ЛОКАЛЬНО: калибровка]' : ''}, аккаунт ${session.user.email ?? USER}, период ${YEAR}`);
const results: Stage[] = [];
for (const [n, vusCount] of STAGES.entries()) {
  VUS = vusCount;
  samples = [];
  created = {tasks: [], clients: [], periods: []};
  PREFIX = `ЛТ-${RUN}-${n}-`;
  let go!: () => void;
  const start = new Promise<void>((res) => (go = res));
  const vus = Array.from({length: VUS}, (_, i) => accountant(i, start));
  const t0 = performance.now();
  go();
  let stage: Stage | undefined;
  try {
    await Promise.all(vus);
    stage = report(performance.now() - t0);
    results.push(stage);
  } finally {
    await cleanup();
  }
  if (!stage?.pass) break; // дальше нагружать сломанное бессмысленно
}
const broken = results.find((r) => !r.pass);
const lastOk = [...results].reverse().find((r) => r.pass);
console.log('\n══ ИТОГ ЛЕСЕНКИ ══');
for (const r of results) console.log(`${String(r.vus).padStart(4)} польз.: ${r.pass ? 'прошла' : 'СЛОМАЛОСЬ'}  ${r.requests} запросов, ${r.failed} ошибок, ${r.seconds} с` + (r.slowest ? `, самый медленный шаг p95: ${r.slowest.step} ${r.slowest.p95.toFixed(0)} мс` : ''));
console.log(broken ? `Первая сломанная ступень: ${broken.vus}. ${broken.why.join('; ')}. Последняя целая: ${lastOk?.vus ?? 'нет'}.` : `Все ступени (до ${STAGES.at(-1)}) прошли.`);
if (process.env.LT_OUT) (await import('node:fs')).writeFileSync(process.env.LT_OUT, JSON.stringify({run: RUN, local: LOCAL, target: PREVIEW.origin, p95LimitMs: P95_MS, stages: results}, null, 2));
process.exit(broken ? 1 : 0);
