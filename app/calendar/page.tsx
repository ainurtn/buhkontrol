import {redirect} from 'next/navigation';
import {serverDB} from '@/lib/supabase-server';
import {supabaseConfigured} from '@/lib/env';
import {CLIENT_COLUMNS, type Client} from '@/lib/clients';
import ClientProfile from '@/components/client-profile';

export const metadata = {title: 'Календарь обязательств — БухКонтроль'};

export default async function CalendarPage({searchParams}: {searchParams: Promise<{client?: string}>}) {
  if (!supabaseConfigured) redirect('/login');
  const db = await serverDB();
  const {data: {user}} = await db.auth.getUser();
  if (!user) redirect('/login');
  const {data: clients} = await db.from('clients').select(CLIENT_COLUMNS).order('name');
  const {client} = await searchParams;
  return (
    <>
      <header className="top">
        <a className="brand" href="/dashboard">Бух<span>Контроль</span></a>
        <span className="muted">Шаг 1 из 2 · профиль клиента</span>
      </header>
      <main className="wrap narrow">
        <div className="eyebrow">Календарь обязательств</div>
        <h1>Профиль клиента</h1>
        <p className="muted">По ответам подберём налоговые и статистические формы и обязательные платежи со сроками. Если не уверены — выберите «Не знаю», такие пункты будут с пометкой «Проверьте».</p>
        <ClientProfile initialClients={(clients ?? []) as Client[]} initialSelected={client} />
      </main>
    </>
  );
}
