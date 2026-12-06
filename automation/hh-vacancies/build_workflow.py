# Собирает hh-vacancies.workflow.json — сценарий n8n: hh.kz RSS → Telegram с guardrail на пустой результат.
import json, pathlib

RSS_URL = ("https://hh.kz/search/vacancy/rss?text=%28product+manager%29+OR+%28%D0%BC%D0%B5%D0%BD%D0%B5%D0%B4%D0%B6%D0%B5%D1%80"
           "+%D0%BF%D1%80%D0%BE%D0%B5%D0%BA%D1%82%D0%BE%D0%B2%29+OR+%D0%BF%D1%80%D0%BE%D0%B4%D0%B0%D0%BA%D1%82"
           "&search_field=name&area=40&salary=400000&currency_code=KZT&only_with_salary=true&schedule=remote&order_by=publication_time")

CODE = r"""// Отбирает только новые вакансии и решает, какое сообщение отправить.
// kind: 'vacancy' — новая вакансия; 'empty' — новых нет; 'error' — hh.kz не ответил.
const cfg = $('Настройки').first().json;
const max = Number(cfg.maxPerRun) || 10;
const items = $input.all();

// 1) RSS не ответил или вернул не RSS — не падаем, а сообщаем.
if (items.some(i => i.json.error)) {
  return [{ json: { kind: 'error', text: '⚠️ Не удалось получить вакансии с hh.kz — сайт не ответил. Проверим в следующий раз.' } }];
}

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// HTML описания → текст: абзацы и переносы сохраняем, теги убираем.
const plain = h => String(h ?? '').replace(/<\/(p|div|li)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

// 2) Пустая лента: RSS Read с «Always Output Data» отдаёт один пустой элемент — в нём нет link.
const vacancies = items.map(i => i.json).filter(v => v.link && v.title);

// 3) «Только новые»: помним уже отправленные вакансии между запусками.
const store = $getWorkflowStaticData('global');
const seen = new Set(store.seen || []);
const key = v => v.guid || v.link;
const fresh = vacancies.filter(v => !seen.has(key(v)));
for (const v of vacancies) seen.add(key(v));
store.seen = [...seen].slice(-1000);

if (fresh.length === 0) {
  return [{ json: { kind: 'empty', text: 'Новых вакансий по вашему запросу пока нет, проверим в следующий раз.' } }];
}

const date = d => d ? new Date(d).toLocaleDateString('ru-RU', { timeZone: 'Asia/Almaty', day: 'numeric', month: 'long' }) : '';
const out = fresh.slice(0, max).map(v => {
  const about = plain(v.content || v.description || v.contentSnippet);
  const short = about.length > 350 ? about.slice(0, 350) + '…' : about;
  return { json: { kind: 'vacancy', text: [
    `💼 <b>${esc(v.title)}</b>`,
    short && esc(short),
    v.pubDate && `🗓 ${esc(date(v.pubDate))}`,
    `🔗 <a href="${esc(v.link)}">Открыть на hh.kz</a>`,
  ].filter(Boolean).join('\n') } };
});
if (fresh.length > max) {
  const search = String(cfg.rssUrl).replace('/search/vacancy/rss', '/search/vacancy');
  out.push({ json: { kind: 'vacancy', text: `…и ещё ${fresh.length - max} новых. <a href="${esc(search)}">Все вакансии по запросу</a>` } });
}
return out;
"""

TG_CRED = {"telegramApi": {"id": "REPLACE_WITH_YOUR_CREDENTIAL", "name": "Telegram — бот вакансий"}}

def telegram(name, x, y, note):
    return {
        "parameters": {
            "chatId": "={{ $('Настройки').first().json.chatId }}",
            "text": "={{ $json.text }}",
            "additionalFields": {"appendAttribution": False, "parse_mode": "HTML", "disable_web_page_preview": True},
        },
        "name": name, "type": "n8n-nodes-base.telegram", "typeVersion": 1.2, "position": [x, y],
        "credentials": TG_CRED, "notes": note, "notesInFlow": True,
    }

def rule(value, label):
    return {"conditions": {"options": {"caseSensitive": True, "leftValue": "", "typeValidation": "strict", "version": 2},
                           "conditions": [{"leftValue": "={{ $json.kind }}", "rightValue": value,
                                           "operator": {"type": "string", "operation": "equals"}}],
                           "combinator": "and"},
            "renameOutput": True, "outputKey": label}

nodes = [
    {"parameters": {"rule": {"interval": [{"field": "cronExpression", "expression": "0 9,13,18 * * *"}]}},
     "name": "Расписание: 9:00, 13:00, 18:00", "type": "n8n-nodes-base.scheduleTrigger", "typeVersion": 1.2, "position": [0, 0]},
    {"parameters": {}, "name": "Запуск вручную", "type": "n8n-nodes-base.manualTrigger", "typeVersion": 1, "position": [0, 200]},
    {"parameters": {"assignments": {"assignments": [
        {"id": "rss", "name": "rssUrl", "type": "string", "value": RSS_URL},
        {"id": "chat", "name": "chatId", "type": "string", "value": "ВАШ_CHAT_ID"},
        {"id": "max", "name": "maxPerRun", "type": "number", "value": 10}]}, "options": {}},
     "name": "Настройки", "type": "n8n-nodes-base.set", "typeVersion": 3.4, "position": [240, 100],
     "notes": "Фильтры поиска (RSS hh.kz), чат Telegram, не больше 10 вакансий за запуск", "notesInFlow": True},
    {"parameters": {"url": "={{ $json.rssUrl }}", "options": {}},
     "name": "RSS hh.kz", "type": "n8n-nodes-base.rssFeedRead", "typeVersion": 1.1, "position": [480, 100],
     "alwaysOutputData": True, "onError": "continueRegularOutput",
     "notes": "Пустая лента или ошибка не останавливают сценарий", "notesInFlow": True},
    {"parameters": {"jsCode": CODE}, "name": "Отобрать новые", "type": "n8n-nodes-base.code", "typeVersion": 2, "position": [720, 100],
     "notes": "Новые / пусто / ошибка", "notesInFlow": True},
    {"parameters": {"rules": {"values": [rule("vacancy", "Есть новые"), rule("empty", "Пусто"), rule("error", "Ошибка RSS")]}, "options": {}},
     "name": "Что отправить?", "type": "n8n-nodes-base.switch", "typeVersion": 3.2, "position": [960, 100]},
    telegram("Telegram: вакансия", 1220, -60, "По сообщению на вакансию"),
    telegram("Telegram: новых нет", 1220, 100, "Guardrail: пустой результат"),
    telegram("Telegram: hh.kz не ответил", 1220, 260, "Guardrail: ошибка источника"),
]

link = lambda node, index=0: {"node": node, "type": "main", "index": index}
connections = {
    "Расписание: 9:00, 13:00, 18:00": {"main": [[link("Настройки")]]},
    "Запуск вручную": {"main": [[link("Настройки")]]},
    "Настройки": {"main": [[link("RSS hh.kz")]]},
    "RSS hh.kz": {"main": [[link("Отобрать новые")]]},
    "Отобрать новые": {"main": [[link("Что отправить?")]]},
    "Что отправить?": {"main": [[link("Telegram: вакансия")], [link("Telegram: новых нет")], [link("Telegram: hh.kz не ответил")]]},
}

workflow = {
    "name": "hh.kz → Telegram: вакансии продакт / менеджер проектов",
    "nodes": nodes, "connections": connections, "pinData": {},
    "settings": {"executionOrder": "v1", "timezone": "Asia/Almaty", "saveManualExecutions": True},
    "active": False, "tags": [],
}
pathlib.Path(__file__).with_name("hh-vacancies.workflow.json").write_text(json.dumps(workflow, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("ok", len(nodes), "узлов")
