// GET /api/health — жив ли сервис. Для мониторинга (UptimeRobot и т. п.) и для
// проверки перед анонсом. Без авторизации, без секретов в ответе, без кэша.
// 200 — всё работает; 503 — приложение живо, но Supabase (вход или база) не отвечает.
import {SUPABASE_URL, SUPABASE_KEY, supabaseConfigured} from '@/lib/env';

export const dynamic = 'force-dynamic';

type Check = {ok: boolean; ms: number; error?: string};

async function probe(path: string): Promise<Check> {
  const t = Date.now();
  try {
    const r = await fetch(`${SUPABASE_URL}${path}`, {
      headers: {apikey: SUPABASE_KEY},
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    return r.ok ? {ok: true, ms: Date.now() - t} : {ok: false, ms: Date.now() - t, error: `HTTP ${r.status}`};
  } catch (e) {
    return {ok: false, ms: Date.now() - t, error: (e as Error).name === 'TimeoutError' ? 'timeout 3s' : 'unreachable'};
  }
}

export async function GET() {
  const [auth, database] = supabaseConfigured
    ? await Promise.all([probe('/auth/v1/health'), probe('/rest/v1/periods?select=id&limit=1')])
    : [{ok: false, ms: 0, error: 'not configured'}, {ok: false, ms: 0, error: 'not configured'}];
  const ok = auth.ok && database.ok;
  return Response.json(
    {
      status: ok ? 'ok' : 'degraded',
      app: 'ok',
      checks: {auth, database},
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'local',
      env: process.env.VERCEL_ENV ?? 'local',
      time: new Date().toISOString(),
    },
    {status: ok ? 200 : 503, headers: {'cache-control': 'no-store'}},
  );
}
