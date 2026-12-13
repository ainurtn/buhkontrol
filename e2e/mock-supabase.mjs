// Заглушка Supabase для сквозного теста: Auth (/auth/v1/user) и подмножество PostgREST.
// Повторяет то, что важно для теста: неизвестная колонка → 400 PGRST204, пустое
// NOT NULL → 400 23502, уникальные индексы → 409 23505. Данные живут в памяти
// процесса, поэтому переживают перезагрузку страницы, но не перезапуск сервера.
// Живая база и Auth не используются: тест безопасно гонять сколько угодно.
import http from 'node:http';

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 54321);
export const USER = {id: '11111111-1111-4111-8111-111111111111', email: 'e2e.buh@example.com', aud: 'authenticated', role: 'authenticated'};
const SCHEMA = {
  clients: {cols: ['id', 'owner_id', 'name', 'kind', 'regime', 'has_staff', 'vat_payer', 'astana_hub', 'created_at', 'updated_at'], required: ['name']},
  periods: {cols: ['id', 'owner_id', 'title', 'year', 'is_active', 'created_at'], required: ['title', 'year']},
  tasks: {cols: ['id', 'owner_id', 'period_id', 'title', 'due_on', 'status', 'organization', 'kind', 'created_at', 'client_id', 'catalog_code',
    'period_key', 'receipt_no', 'done_at', 'amount', 'manually_edited', 'hub_benefit'], required: ['title', 'due_on', 'period_id']},
  profiles: {cols: ['id', 'role', 'created_at'], required: []},
};
const DEFAULTS = {
  clients: {kind: 'TOO', regime: 'unknown', has_staff: false, vat_payer: 'unknown', astana_hub: false},
  periods: {is_active: false},
  tasks: {status: 'Новая', organization: 'ТОО', kind: 'Налоги', client_id: null, receipt_no: null, hub_benefit: false, catalog_code: null, period_key: null},
  profiles: {role: 'user'},
};
const UNIQUE = {
  periods: (r) => String(r.year),
  clients: (r) => r.name.trim().toLowerCase(),
  tasks: (r) => (r.catalog_code ? [r.client_id, r.catalog_code, r.period_key].join('|') : null),
};
// Переключатель «база остановлена»: 'up' | 'db' (PostgREST не отвечает, Auth жив) | 'all' (обрыв соединений).
let mode = 'up';
const MAX_ROWS = Number(process.env.MOCK_MAX_ROWS ?? 1000); // как api.max_rows в Supabase
const db = {clients: [], periods: [], tasks: [], profiles: [{id: USER.id, role: 'user'}]};
let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*'};
const send = (res, code, body, extra = {}) => { res.writeHead(code, {'content-type': 'application/json', ...cors, ...extra}); res.end(body === undefined ? '' : JSON.stringify(body)); };
const match = (r, k, v) => {
  if (v.startsWith('eq.')) return String(r[k]) === v.slice(3);
  if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(String(r[k]));
  if (v === 'is.null') return r[k] == null;
  return true;
};
const pick = (r, sel) => (!sel || sel === '*' ? r : Object.fromEntries(sel.split(',').map((c) => [c, r[c] ?? null])));
const badColumn = (t, row) => Object.keys(row).find((k) => !SCHEMA[t].cols.includes(k));

// POST /__seed/<n> — быстро насыпать n задач (для проверки предела в 1000 строк)
const server = http.createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/__mode') { res.writeHead(200, {'content-type': 'application/json'}); return res.end(JSON.stringify({mode})); }
  const setMode = path.match(/^\/__(up|down|down-db)$/);
  if (setMode && req.method === 'POST') {
    mode = setMode[1] === 'up' ? 'up' : setMode[1] === 'down' ? 'all' : 'db';
    res.writeHead(200, {'content-type': 'application/json'});
    return res.end(JSON.stringify({mode}));
  }
  const seed = path.match(/^\/__seed\/(\d+)$/);
  if (seed && req.method === 'POST') {
    const per = db.periods[0] ?? (db.periods.push({id: uid(), owner_id: USER.id, title: 'Отчётный 2026', year: 2026, is_active: true, created_at: new Date().toISOString()}), db.periods[0]);
    for (let i = 0; i < Number(seed[1]); i++) db.tasks.push({...DEFAULTS.tasks, id: uid(), owner_id: USER.id, period_id: per.id, title: `Задача ${String(i).padStart(5, '0')}`, due_on: '2027-01-25', created_at: new Date().toISOString()});
    res.writeHead(200, {'content-type': 'application/json'});
    return res.end(JSON.stringify({tasks: db.tasks.length}));
  }
  if (mode === 'all') return req.socket.destroy();
  if (mode === 'db' && path.startsWith('/rest/v1/') && req.method !== 'OPTIONS') { res.writeHead(503, {'content-type': 'application/json', ...cors}); return res.end(JSON.stringify({message: 'database down'})); }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.method === 'OPTIONS') return send(res, 204);
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/__reset' && req.method === 'POST') { for (const t of ['clients', 'periods', 'tasks']) db[t] = []; mode = 'up'; return send(res, 204); }
    if (u.pathname === '/auth/v1/health') return send(res, 200, {name: 'GoTrue', version: 'mock'});
    if (u.pathname === '/auth/v1/user') return req.headers.authorization === 'Bearer e2e-access' ? send(res, 200, USER) : send(res, 401, {code: 401, msg: 'invalid JWT'});
    if (u.pathname === '/auth/v1/logout') return send(res, 204);
    if (!u.pathname.startsWith('/rest/v1/')) return send(res, 404, {});
    if (req.headers.authorization !== 'Bearer e2e-access' && req.method !== 'GET') return send(res, 401, {code: 'PGRST301', message: 'JWT expired'});
    const t = u.pathname.slice('/rest/v1/'.length);
    if (t === 'rpc/activate_period') {
      const {p_id} = JSON.parse(body || '{}');
      db.periods.forEach((p) => (p.is_active = p.id === p_id));
      return send(res, 200, null);
    }
    if (!SCHEMA[t]) return send(res, 404, {code: '42P01', message: `relation "public.${t}" does not exist`});
    const filters = [...u.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k));
    const sel = u.searchParams.get('select');
    const asObject = (req.headers.accept ?? '').includes('vnd.pgrst.object');
    const reply = (rows, code = 200, extra = {}) => {
      if (asObject) return rows.length === 1 ? send(res, code, pick(rows[0], sel)) : send(res, 406, {code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned'});
      const wantRows = req.method === 'GET' || (req.headers.prefer ?? '').includes('return=representation');
      return send(res, wantRows ? code : 204, wantRows ? rows.map((r) => pick(r, sel)) : undefined, extra);
    };
    let rows = db[t].filter((r) => filters.every(([k, v]) => match(r, k, v)));
    if (req.method === 'GET') {
      const order = u.searchParams.get('order');
      if (order) { const [c, dir] = order.split('.'); rows = [...rows].sort((a, z) => (a[c] > z[c] ? 1 : -1) * (dir === 'desc' ? -1 : 1)); }
      const limit = u.searchParams.get('limit');
      const total = rows.length;
      rows = rows.slice(0, Math.min(MAX_ROWS, limit ? Number(limit) : MAX_ROWS));
      return reply(rows, 200, (req.headers.prefer ?? '').includes('count=exact') ? {'content-range': `0-${Math.max(rows.length - 1, 0)}/${total}`} : {});
    }
    if (req.method === 'DELETE') { db[t] = db[t].filter((r) => !rows.includes(r)); return reply(rows); }
    if (req.method === 'PATCH') {
      const patch = JSON.parse(body);
      const bad = badColumn(t, patch);
      if (bad) return send(res, 400, {code: 'PGRST204', message: `Could not find the '${bad}' column of '${t}' in the schema cache`});
      rows.forEach((r) => Object.assign(r, patch));
      return reply(rows);
    }
    if (req.method === 'POST') {
      const incoming = [].concat(JSON.parse(body));
      for (const r of incoming) {
        const bad = badColumn(t, r);
        if (bad) return send(res, 400, {code: 'PGRST204', message: `Could not find the '${bad}' column of '${t}' in the schema cache`});
        const missing = SCHEMA[t].required.find((k) => r[k] === undefined || r[k] === null || r[k] === '');
        if (missing) return send(res, 400, {code: '23502', message: `null value in column "${missing}" of relation "${t}" violates not-null constraint`});
      }
      const created = incoming.map((r) => ({...DEFAULTS[t], id: uid(), owner_id: USER.id, created_at: new Date().toISOString(), ...r}));
      const key = UNIQUE[t];
      for (const r of created) {
        const k = key?.(r);
        if (k && [...db[t], ...created.filter((x) => x !== r)].some((x) => key(x) === k))
          return send(res, 409, {code: '23505', message: `duplicate key value violates unique constraint "${t}_uidx"`});
      }
      db[t].push(...created);
      return reply(created, 201);
    }
    send(res, 405, {});
  });
});
server.listen(PORT, () => console.log(`mock supabase on :${PORT}`));
