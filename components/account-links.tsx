"use client";
import {useState} from 'react';
import {browserDB} from '@/lib/supabase-browser';
import {normalizeDestination} from '@/lib/auth/linking';

export default function AccountLinks({email, phone, hasGoogle}: {email: string; phone: string; hasGoogle: boolean}) {
  const db = browserDB();
  const [newPhone, setNewPhone] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [message, setMessage] = useState('');

  async function sendPhoneCode() {
    const target = normalizeDestination(newPhone);
    const {error} = await db.auth.updateUser({phone: target});
    if (error) return setMessage(error.message);
    setSentTo(target);
    setMessage('Код отправлен. Номер привяжется только после ввода кода.');
  }
  async function confirmPhone() {
    const {error} = await db.auth.verifyOtp({phone: sentTo, token: code.trim(), type: 'phone_change'});
    if (error) return setMessage('Код неверный, уже использован или истёк.');
    window.location.reload();
  }
  async function linkEmail() {
    const {error} = await db.auth.updateUser({email: newEmail}, {emailRedirectTo: window.location.origin + '/auth/callback?next=/account'});
    setMessage(error ? error.message : 'Письмо отправлено. Почта привяжется только после перехода по ссылке из него.');
  }
  async function linkGoogle() {
    const {error} = await db.auth.linkIdentity({provider: 'google', options: {redirectTo: window.location.origin + '/auth/callback?next=/account'}});
    if (error) setMessage(error.message);
  }

  return (
    <main className="wrap">
      <div className="eyebrow">Профиль</div>
      <h1>Способы входа</h1>
      <p className="muted">Все подтверждённые способы ведут в одну запись с вашими задачами.</p>
      <section className="panel">
        <table><tbody>
          <tr><td><b>Google</b></td><td>{hasGoogle ? <span className="pill ok">Привязан</span> : <button className="btn secondary" onClick={linkGoogle}>Привязать Google</button>}</td></tr>
          <tr><td><b>Почта</b></td><td>{email ? <span className="pill ok">{email}</span> : (
            <div className="row"><input type="email" placeholder="name@example.com" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} style={{maxWidth: 260}} /><button className="btn secondary" onClick={linkEmail}>Подтвердить почту</button></div>
          )}</td></tr>
          <tr><td><b>Телефон</b></td><td>{phone ? <span className="pill ok">+{phone.replace(/^\+/, '')}</span> : !sentTo ? (
            <div className="row"><input type="tel" placeholder="+7 701 000 00 00" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} style={{maxWidth: 220}} /><button className="btn secondary" onClick={sendPhoneCode}>Получить код</button></div>
          ) : (
            <div className="row"><input inputMode="numeric" maxLength={6} placeholder="Код" value={code} onChange={(e) => setCode(e.target.value)} style={{maxWidth: 120}} /><button className="btn" onClick={confirmPhone}>Подтвердить</button></div>
          )}</td></tr>
        </tbody></table>
        {message && <p>{message}</p>}
      </section>
      <p style={{marginTop: 20}}><a className="btn secondary" href="/dashboard">← К задачам</a></p>
    </main>
  );
}
