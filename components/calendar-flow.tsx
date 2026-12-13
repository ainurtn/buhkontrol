"use client";
import {useState} from 'react';
import {browserDB} from '@/lib/supabase-browser';
import {saveError, userError} from '@/lib/save-error';
import {plural, OBLIGATION} from '@/lib/plural';
import {type Client, profileSummary} from '@/lib/clients';
import {buildPicks, toTaskRows, GROUPS, type PickItem} from '@/lib/pick';
import {todayAlmaty, ruDate} from '@/lib/status';
import ClientProfile from '@/components/client-profile';

type Stage = 'profile' | 'loading' | 'preview' | 'error';
export type LastBatch = {ids: string[]; client: string; added: number; skipped: number};
export const BATCH_KEY = 'buh:lastBatch';

/** Экраны S2 → S3 (загрузка) → S4 (готово) / S5 (ошибка) → реестр. */
export default function CalendarFlow({initialClients, initialSelected}: {initialClients: Client[]; initialSelected?: string}) {
  const db = browserDB();
  const today = todayAlmaty();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [stage, setStage] = useState<Stage>('profile');
  const [client, setClient] = useState<Client | null>(null);
  const [items, setItems] = useState<PickItem[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function start(c: Client) {
    setClient(c);
    setStage('loading');
    setError('');
    const {data, error: e} = await db.from('tasks').select('catalog_code').eq('client_id', c.id).eq('period_key', String(year));
    if (e) {
      setError(e.message);
      setStage('error');
      return;
    }
    const existing = new Set((data ?? []).map((r: {catalog_code: string | null}) => r.catalog_code).filter(Boolean) as string[]);
    const picks = buildPicks(c, year, existing, today);
    setItems(picks);
    setChosen(new Set(picks.filter((p) => p.addable).map((p) => p.code)));
    setStage('preview');
  }

  function toggle(code: string) {
    const next = new Set(chosen);
    if (next.has(code)) next.delete(code); else next.add(code);
    setChosen(next);
  }

  async function add() {
    if (!client) return;
    setSaving(true);
    setError('');
    try {
      await addToRegistry(client);
    } catch (e) {
      setError(saveError({message: String(e)}));
    }
    setSaving(false);
  }

  /** Возвращается только при ошибке (она уже на экране); при успехе уводит в реестр. */
  async function addToRegistry(client: Client) {
    const fail = (msg: string) => { setError(msg); };
    const {data: {user}, error: ue} = await db.auth.getUser();
    if (!user) return fail(userError(ue));
    // Период года: берём существующий или создаём «Отчётный YYYY».
    let {data: period, error: pe} = await db.from('periods').select('id').eq('year', year).limit(1).maybeSingle();
    if (pe) return fail(saveError(pe));
    if (!period) {
      const created = await db.from('periods').insert({title: `Отчётный ${year}`, year, owner_id: user.id}).select('id').single();
      // Один период на год держит база (0006_once_rules.sql): если его успели создать
      // в другой вкладке, берём существующий.
      if (created.error?.code === '23505') {
        ({data: period, error: pe} = await db.from('periods').select('id').eq('year', year).limit(1).maybeSingle());
        if (pe || !period) return fail(saveError(pe));
      } else if (created.error) {
        return fail(saveError(created.error));
      } else {
        period = created.data;
      }
    }
    const rows = toTaskRows(items, chosen, {client, year, periodId: period!.id, ownerId: user.id});
    const skipped = items.filter((i) => i.exists).length;
    let ids: string[] = [];
    if (rows.length > 0) {
      const res = await db.from('tasks').insert(rows).select('id');
      if (res.error) return fail(saveError(res.error, {duplicate: 'Часть обязательств уже есть в реестре — обновите подбор. Ничего не добавлено.'}));
      ids = (res.data ?? []).map((r: {id: string}) => r.id);
    }
    const batch: LastBatch = {ids, client: client.name, added: ids.length, skipped};
    try { sessionStorage.setItem(BATCH_KEY, JSON.stringify(batch)); } catch { /* баннер просто не покажется */ }
    window.location.href = '/dashboard?added=1';
    await new Promise(() => {}); // ждём переход, кнопка остаётся «Добавляем…»
  }

  if (stage === 'profile') {
    return (
      <>
        <label style={{maxWidth: 220, marginBottom: 16}}>
          Период
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            <option value={thisYear}>Отчётный {thisYear}</option>
            <option value={thisYear + 1}>Отчётный {thisYear + 1}</option>
          </select>
        </label>
        <ClientProfile initialClients={initialClients} initialSelected={initialSelected}>
          {(c) => (
            <div className="row" style={{borderTop: '1px solid #eceef1', paddingTop: 18}}>
              <button className="btn" type="button" onClick={() => start(c)}>Подобрать обязательства →</button>
              <span className="fine" style={{marginTop: 0}}>для {c.name} на {year} год · ничего не добавится без вашего подтверждения</span>
            </div>
          )}
        </ClientProfile>
      </>
    );
  }

  if (stage === 'loading') {
    return (
      <section className="panel stack" role="status" aria-live="polite">
        <div className="row"><span className="spinner" aria-hidden="true" /><h2 style={{margin: 0}}>Подбираем обязательства…</h2></div>
        <p className="muted" style={{margin: 0}}>{client && profileSummary(client)} · {year}</p>
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton" />)}
        <div className="row"><button className="btn secondary" type="button" onClick={() => setStage('profile')}>← Изменить ответы</button></div>
      </section>
    );
  }

  if (stage === 'error') {
    return (
      <section className="panel stack" role="alert">
        <h2 style={{margin: 0}}>Не получилось подобрать обязательства</h2>
        <p className="muted" style={{margin: 0}}>Похоже, пропало соединение с базой. Профиль клиента сохранён, в реестре ничего не изменилось.</p>
        {error && <p className="fine" style={{marginTop: 0}}>Ошибка: {error}</p>}
        <div className="row">
          <button className="btn" type="button" onClick={() => client && start(client)}>Повторить</button>
          <button className="btn secondary" type="button" onClick={() => setStage('profile')}>← Изменить ответы</button>
          <a className="btn secondary" href="/dashboard">Вернуться в реестр</a>
        </div>
      </section>
    );
  }

  // stage === 'preview'
  const addableCount = items.filter((i) => i.addable).length;
  const selectedCount = items.filter((i) => i.addable && chosen.has(i.code)).length;
  const existingCount = items.filter((i) => i.exists).length;
  return (
    <div className="stack">
      <div>
        <div className="eyebrow">{client?.name} · {year}</div>
        <h2 style={{fontSize: 28, margin: '6px 0'}}>Нашли {items.length} {plural(items.length, OBLIGATION)}</h2>
        <p className="muted" style={{margin: 0}}>Снимите галочку с того, что к клиенту не относится. «Проверьте» — пункт зависит от ответа «Не знаю» или от данных, которых у нас нет. Прошедшие сроки не показываем.</p>
      </div>
      <div className="note" role="note">Сроки и формы справочные: сверяйтесь с kgd.gov.kz и stat.gov.kz. Ответственность за сдачу остаётся за бухгалтером.</div>
      {GROUPS.map((g) => {
        const list = items.filter((i) => i.kind === g.kind);
        if (list.length === 0) return null;
        return (
          <section key={g.kind} className="panel" style={{padding: '8px 22px 12px'}}>
            <h3 style={{margin: '14px 0 4px'}}>{g.title} <span className="muted" style={{fontWeight: 600, fontSize: 13}}>{list.length}</span></h3>
            {list.map((i) => (
              <div key={i.code} className="pickrow">
                <input type="checkbox" id={i.code} checked={i.addable && chosen.has(i.code)} disabled={!i.addable} onChange={() => toggle(i.code)} />
                <label htmlFor={i.code} className="picklabel">
                  <span><b>{i.title}</b></span>
                  <span className="fine" style={{marginTop: 0, fontWeight: 500}}>Почему: {i.why}</span>
                </label>
                <div className="pickmeta">
                  <b>{i.due ? 'до ' + ruDate(i.due) : 'по графику'}</b>
                  {i.exists ? <span className="pill">Уже в реестре</span>
                    : i.due === null ? <span className="pill mid">Добавьте вручную</span>
                    : i.verify ? <span className="pill mid">Проверьте</span>
                    : i.monthly ? <span className="pill new">Каждый месяц</span>
                    : <span className="pill ok">Подходит</span>}
                  {i.hubBenefit && <span className="pill hubpill">льгота Astana Hub</span>}
                </div>
              </div>
            ))}
          </section>
        );
      })}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="panel stickybar">
        <span className="muted">Выбрано {selectedCount} из {addableCount}{existingCount > 0 ? ` · уже в реестре: ${existingCount}` : ''}</span>
        <div className="row">
          <button className="btn secondary" type="button" onClick={() => setStage('profile')}>← Изменить ответы</button>
          <button className="btn" type="button" onClick={add} disabled={saving || selectedCount === 0}>
            {saving ? 'Добавляем…' : `Добавить ${selectedCount} в реестр`}
          </button>
        </div>
      </div>
    </div>
  );
}
