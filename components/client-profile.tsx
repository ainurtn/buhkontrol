"use client";
import {useState} from 'react';
import {browserDB} from '@/lib/supabase-browser';
import {saveError} from '@/lib/save-error';
import {
  type Client, type ClientDraft, CLIENT_COLUMNS, emptyDraft, KIND_LABEL, REGIME_LABEL, VAT_LABEL, profileSummary,
} from '@/lib/clients';

type Props = {initialClients: Client[]; initialSelected?: string; children?: (client: Client) => React.ReactNode};

function Choice<T extends string>({label, why, value, options, onChange}: {
  label: string; why: string; value: T; options: Record<T, string>; onChange: (v: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="row">
        {(Object.keys(options) as T[]).map((k) => (
          <button key={k} type="button" className={'chip' + (value === k ? ' on' : '')} aria-pressed={value === k} onClick={() => onChange(k)}>
            {options[k]}
          </button>
        ))}
      </div>
      <span className="fine" style={{marginTop: 0}}>{why}</span>
    </fieldset>
  );
}

/** Экран S2: выбор клиента или новый клиент, анкета профиля, сохранение. */
export default function ClientProfile({initialClients, initialSelected, children}: Props) {
  const db = browserDB();
  const [clients, setClients] = useState(initialClients);
  const first = initialSelected && initialClients.some((c) => c.id === initialSelected) ? initialSelected : initialClients[0]?.id ?? 'new';
  const [selected, setSelected] = useState<string>(first);
  const [draft, setDraft] = useState<ClientDraft>(() => {
    const c = initialClients.find((x) => x.id === first);
    return c ? {...c} : emptyDraft();
  });
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  function pick(id: string) {
    setSelected(id);
    const c = clients.find((x) => x.id === id);
    setDraft(c ? {...c} : emptyDraft());
    setDirty(false);
    setMessage('');
    setError('');
  }

  function patch(p: Partial<ClientDraft>) {
    setDraft({...draft, ...p});
    setDirty(true);
    setMessage('');
  }

  /** Сохраняет профиль; возвращает сохранённого клиента или null при ошибке. */
  async function save(): Promise<Client | null> {
    const name = draft.name.trim();
    if (!name) {
      setError('Укажите название клиента');
      return null;
    }
    setSaving(true);
    setError('');
    const row = {name, kind: draft.kind, regime: draft.regime, has_staff: draft.has_staff, vat_payer: draft.vat_payer, astana_hub: draft.astana_hub};
    let res;
    try {
      res = selected === 'new'
        ? await db.from('clients').insert(row).select(CLIENT_COLUMNS).single()
        : await db.from('clients').update(row).eq('id', selected).select(CLIENT_COLUMNS).single();
    } catch (e) {
      res = {data: null, error: {message: String(e)}};
    }
    setSaving(false);
    if (res.error) {
      setError(saveError(res.error, {duplicate: 'Клиент с таким названием уже есть — изменения не сохранены.'}));
      return null;
    }
    const saved = res.data as Client;
    setClients(selected === 'new' ? [...clients, saved].sort((a, b) => a.name.localeCompare(b.name, 'ru')) : clients.map((c) => (c.id === saved.id ? saved : c)));
    setSelected(saved.id);
    setDraft({...saved});
    setDirty(false);
    setMessage('Профиль сохранён');
    return saved;
  }

  const current = clients.find((c) => c.id === selected);

  return (
    <section className="panel stack">
      <fieldset className="choice">
        <legend>Клиент</legend>
        <div className="row">
          {clients.map((c) => (
            <button key={c.id} type="button" className={'chip' + (selected === c.id ? ' on' : '')} aria-pressed={selected === c.id} onClick={() => pick(c.id)}>
              {c.name}
            </button>
          ))}
          <button type="button" className={'chip dashed' + (selected === 'new' ? ' on' : '')} aria-pressed={selected === 'new'} onClick={() => pick('new')}>
            + Новый клиент
          </button>
        </div>
        <span className="fine" style={{marginTop: 0}}>
          {selected === 'new' ? 'Новый клиент появится в списке и в переключателе реестра.' : 'Ответы заполнены из сохранённого профиля — поправьте, если бизнес изменился.'}
        </span>
      </fieldset>

      <label style={{maxWidth: 420}}>
        Название {selected === 'new' ? 'нового клиента' : 'клиента'}
        <input value={draft.name} onChange={(e) => patch({name: e.target.value})} placeholder="например, ТОО «Восток Трейд»" maxLength={200} />
      </label>

      <Choice label="Тип организации" why="От типа зависят декларации: у ТОО — КПН, у ИП — ИПН." value={draft.kind} options={KIND_LABEL} onChange={(v) => patch({kind: v})} />
      <Choice label="Режим налогообложения" why="Режим определяет основную декларацию и сроки её сдачи." value={draft.regime} options={REGIME_LABEL} onChange={(v) => patch({regime: v})} />
      <Choice
        label="Есть наёмные работники?" why="Если да — добавим отчёт по зарплатным налогам и ежемесячные соцплатежи."
        value={draft.has_staff ? 'yes' : 'no'} options={{yes: 'Да', no: 'Нет'}} onChange={(v) => patch({has_staff: v === 'yes'})}
      />
      <Choice label="Плательщик НДС?" why="Плательщики НДС сдают отдельную декларацию и платят НДС поквартально." value={draft.vat_payer} options={VAT_LABEL} onChange={(v) => patch({vat_payer: v})} />

      <label className={'hub' + (draft.astana_hub ? ' on' : '')}>
        <span className="row" style={{gap: 10}}>
          <input type="checkbox" checked={draft.astana_hub} onChange={(e) => patch({astana_hub: e.target.checked})} style={{width: 20, height: 20}} />
          Участник Astana Hub
        </span>
        <span className="fine" style={{marginTop: 0, fontWeight: 500}}>Формы те же. В задачах платежей появится пометка «льгота Astana Hub» — суммы меньше, сроки прежние.</span>
      </label>

      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="okmsg" role="status">{message} · {profileSummary(draft)}</p>}

      <div className="row">
        <button className="btn" type="button" onClick={save} disabled={saving || (!dirty && selected !== 'new')}>
          {saving ? 'Сохраняем…' : 'Сохранить профиль'}
        </button>
        <a className="btn secondary" href="/dashboard">Отмена</a>
      </div>

      {current && !dirty && children?.(current)}
    </section>
  );
}
