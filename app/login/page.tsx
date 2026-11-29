"use client";
import {useState} from 'react';
import {browserDB} from '@/lib/supabase-browser';
import {supabaseConfigured} from '@/lib/env';
import {normalizeDestination} from '@/lib/auth/linking';

const NOT_READY = 'Вход пока не настроен: не подключена база Supabase.';
type Tab = 'email' | 'phone';

export default function Login() {
  const [tab, setTab] = useState<Tab>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<'sms' | 'whatsapp'>('whatsapp');
  const [code, setCode] = useState('');
  const [codeSentTo, setCodeSentTo] = useState('');
  const [message, setMessage] = useState('');

  async function emailLogin() {
    if (!supabaseConfigured) return setMessage(NOT_READY);
    const {error} = await browserDB().auth.signInWithOtp({email, options: {emailRedirectTo: window.location.origin + '/auth/callback'}});
    setMessage(error ? error.message : 'Проверьте почту: отправлена ссылка для входа.');
  }

  async function googleLogin() {
    if (!supabaseConfigured) return setMessage(NOT_READY);
    const {error} = await browserDB().auth.signInWithOAuth({provider: 'google', options: {redirectTo: window.location.origin + '/auth/callback'}});
    if (error) setMessage(error.message);
  }

  async function sendPhoneCode() {
    if (!supabaseConfigured) return setMessage(NOT_READY);
    const target = normalizeDestination(phone);
    const {error} = await browserDB().auth.signInWithOtp({phone: target, options: {channel}});
    if (error) return setMessage(error.message);
    setCodeSentTo(target);
    setMessage(channel === 'whatsapp' ? 'Код отправлен в WhatsApp.' : 'Код отправлен по SMS.');
  }

  async function verifyPhoneCode() {
    const {error} = await browserDB().auth.verifyOtp({phone: codeSentTo, token: code.trim(), type: 'sms'});
    if (error) return setMessage('Код неверный, уже использован или истёк. Запросите новый.');
    window.location.href = '/dashboard';
  }

  return (
    <main className="login panel">
      <div className="brand">Бух<span>Контроль</span></div>
      <h1>Вход в кабинет</h1>
      <p className="muted">Google, ссылка на почту или код на телефон — все ведут в одну запись после привязки в профиле.</p>
      {!supabaseConfigured && <p className="error">Демо-режим: вход заработает после подключения Supabase.</p>}

      <div className="row" style={{marginBottom: 15}}>
        <button className={'btn ' + (tab === 'email' ? '' : 'secondary')} onClick={() => setTab('email')}>Почта</button>
        <button className={'btn ' + (tab === 'phone' ? '' : 'secondary')} onClick={() => setTab('phone')}>Телефон</button>
      </div>

      {tab === 'email' && (
        <>
          <label>Email<input type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <div style={{marginTop: 15}}><button className="btn" onClick={emailLogin}>Получить ссылку на почту</button></div>
        </>
      )}

      {tab === 'phone' && (
        <>
          <label>Телефон<input type="tel" placeholder="+7 701 000 00 00" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!!codeSentTo} /></label>
          {!codeSentTo ? (
            <>
              <label style={{marginTop: 12}}>Куда отправить код
                <select value={channel} onChange={(e) => setChannel(e.target.value as 'sms' | 'whatsapp')}>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="sms">SMS</option>
                </select>
              </label>
              <div style={{marginTop: 15}}><button className="btn" onClick={sendPhoneCode}>Получить код</button></div>
            </>
          ) : (
            <>
              <label style={{marginTop: 12}}>Код из сообщения<input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></label>
              <div className="row" style={{marginTop: 15}}>
                <button className="btn" onClick={verifyPhoneCode}>Войти</button>
                <button className="btn secondary" onClick={() => { setCodeSentTo(''); setCode(''); }}>Другой номер</button>
              </div>
            </>
          )}
        </>
      )}

      <p className="muted">или</p>
      <button className="btn secondary" onClick={googleLogin}>Продолжить через Google</button>
      {message && <p>{message}</p>}
    </main>
  );
}
