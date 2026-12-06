// Заглушки для проверки сценария: RSS «как hh.kz» (режим в mode.txt: items | empty | error)
// и Telegram Bot API (пишет каждое sendMessage в sent.jsonl).
const http = require('http'); const fs = require('fs'); const path = require('path');
const DIR = __dirname;
const mode = () => { try { return fs.readFileSync(path.join(DIR, 'mode.txt'), 'utf8').trim(); } catch { return 'items'; } };
const now = Date.now();
const vac = [
  ['Product Manager (B2B SaaS)', 'ТОО «Пример Софт» (тест)', 'от 900 000 до 1 200 000 ₸ на руки', 'Удалённо, полный день. Развитие продукта для малого бизнеса: discovery, roadmap, метрики, работа с командой разработки.', 101],
  ['Менеджер проектов (IT)', 'Демо Компания (тест)', 'от 600 000 ₸', 'Удалённая работа. Ведение 2–3 проектов внедрения, Jira, Confluence, коммуникация с заказчиком.', 102],
  ['Продакт-менеджер мобильного приложения', 'ТОО «Тестовое приложение»', 'от 800 000 ₸', 'Удалённо. Отвечать за воронку и retention мобильного приложения, проводить A/B-тесты.', 103],
];
const rss = items => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Вакансии hh.kz</title><link>https://hh.kz/search/vacancy</link><description>Поиск вакансий</description>${items.map(([t, c, s, d, id], i) => `
<item><title>${t}</title><link>https://hh.kz/vacancy/1300${id}</link><guid>https://hh.kz/vacancy/1300${id}</guid>
<pubDate>${new Date(now - i * 3600e3).toUTCString()}</pubDate>
<description><![CDATA[<p><b>${c}</b></p><p>Зарплата: ${s}</p><p>${d}</p>]]></description></item>`).join('')}</channel></rss>`;
http.createServer((req, res) => {
  if (req.url.startsWith('/rss')) {
    const m = mode();
    if (m === 'error') { res.writeHead(503); return res.end('Service Unavailable'); }
    res.writeHead(200, {'content-type': 'application/rss+xml; charset=utf-8'});
    return res.end(rss(m === 'empty' ? [] : vac));
  }
  const tg = req.url.match(/^\/bot([^/]+)\/(\w+)/);
  if (tg) {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      let data; try { data = JSON.parse(body); } catch { data = Object.fromEntries(new URLSearchParams(body)); }
      fs.appendFileSync(path.join(DIR, 'sent.jsonl'), JSON.stringify({method: tg[2], mode: mode(), ...data}) + '\n');
      res.writeHead(200, {'content-type': 'application/json'});
      res.end(JSON.stringify({ok: true, result: {message_id: Date.now() % 100000, date: Math.floor(Date.now() / 1000), chat: {id: Number(data.chat_id) || 1, type: 'private'}, text: data.text}}));
    });
    return;
  }
  res.writeHead(404); res.end();
}).listen(8765, '127.0.0.1', () => console.log('mock on 8765'));
