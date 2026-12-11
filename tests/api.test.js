import test from 'node:test';
import assert from 'node:assert/strict';
import { processLead, leadMode, crmConfirmed } from '../lib/lead.js';
import { guardAnswer, SAFE_REPLY } from '../lib/aiGuard.js';
import { anonymize } from '../src/privacy.js';

const body = { name: 'Тест', contact: '@test', text: 'разбор' };
const raw = (status, text, type) => Promise.resolve({ ok: status >= 200 && status < 300, status, headers: { get: h => (h.toLowerCase() === 'content-type' ? type ?? null : null) }, text: async () => text });
const reply = (status, json) => raw(status, JSON.stringify(json), 'application/json; charset=utf-8');

// ---------- заявка ----------

test('заявка: HTML, пустой ответ, голый 200 и {ok:true} без номера — не подтверждение CRM', async () => {
  const env = { CRM_WEBHOOK_URL: 'https://crm.test/hook', TG_BOT_TOKEN: 'x', TG_CHAT_ID: '1' };
  const cases = [
    ['HTML 200', () => raw(200, '<html><body>OK</body></html>', 'text/html')],
    ['пустой 200', () => raw(200, '', null)],
    ['пустой JSON 200', () => raw(200, '', 'application/json')],
    ['текст OK 200', () => raw(200, 'OK', 'text/plain')],
    ['JSON без ok', () => reply(200, { id: 5 })],
    ['ok:true без номера', () => reply(200, { ok: true })],
    ['ok:"true" строкой', () => reply(200, { ok: 'true', id: 5 })],
    ['JSON-текст с типом html', () => raw(200, '{"ok":true,"id":5}', 'text/html')],
    ['201 с пустым номером', () => reply(201, { ok: true, id: '  ' })],
  ];
  for (const [name, crm] of cases) {
    const urls = [];
    const r = await processLead(body, env, url => { urls.push(url); return url.includes('crm.test') ? crm() : reply(200, { ok: true }); });
    assert.equal(r.json.ok, false, name);
    assert.notEqual(r.json.confirmed, true, name);
    assert.equal(r.status, 502, name);
    assert.equal(urls.length, 1, name + ': Telegram не вызывается и не заменяет CRM');
  }
  assert.deepEqual(crmConfirmed(200, 'application/json', '{"ok":true,"id":"A-1"}'), { id: 'A-1' });
});

test('заявка: без CRM — демо, ничего не отправляется', async () => {
  let calls = 0;
  const r = await processLead(body, { TG_BOT_TOKEN: 'x', TG_CHAT_ID: '1' }, () => { calls++; return reply(200, {}); });
  assert.equal(leadMode({ TG_BOT_TOKEN: 'x', TG_CHAT_ID: '1' }), 'demo');
  assert.equal(r.json.ok, false);
  assert.equal(r.json.mode, 'demo');
  assert.equal(calls, 0, 'Telegram не заменяет CRM и не вызывается');
});

test('заявка: CRM подтвердила — успех, Telegram только уведомление', async () => {
  const urls = [];
  const r = await processLead(body, { CRM_WEBHOOK_URL: 'https://crm.test/hook', TG_BOT_TOKEN: 'x', TG_CHAT_ID: '1' }, url => {
    urls.push(url);
    return url.includes('crm.test') ? reply(200, { ok: true, id: 42 }) : reply(500, {});
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.confirmed, true);
  assert.equal(r.json.id, '42');
  assert.equal(r.json.notified, false, 'падение Telegram не ломает принятую заявку');
  assert.ok(urls[0].includes('crm.test'), 'сначала CRM');
});

test('заявка: CRM ответила ошибкой — не успех, Telegram не шлём', async () => {
  const urls = [];
  const r = await processLead(body, { CRM_WEBHOOK_URL: 'https://crm.test/hook', TG_BOT_TOKEN: 'x', TG_CHAT_ID: '1' }, url => { urls.push(url); return reply(500, {}); });
  assert.equal(r.status, 502);
  assert.equal(r.json.ok, false);
  assert.equal(urls.length, 1);
});

test('заявка: CRM вернула 200, но {ok:false} — не успех', async () => {
  const r = await processLead(body, { CRM_WEBHOOK_URL: 'https://crm.test/hook' }, () => reply(200, { ok: false, error: 'дубль' }));
  assert.equal(r.json.ok, false);
});

test('заявка: сеть до CRM упала — ошибка, а не демо', async () => {
  const r = await processLead(body, { CRM_WEBHOOK_URL: 'https://crm.test/hook' }, () => Promise.reject(new Error('ECONNRESET')));
  assert.equal(r.status, 502);
  assert.equal(r.json.ok, false);
  assert.notEqual(r.json.mode, 'demo');
});

test('заявка: без имени или контакта — 400', async () => {
  const r = await processLead({ text: 'x' }, { CRM_WEBHOOK_URL: 'https://crm.test/hook' }, () => reply(200, {}));
  assert.equal(r.status, 400);
});

// ---------- проверка ответа ИИ ----------

const ctx = { answerIds: ['speed', 'after'], reviews: ['Не могла дозвониться два дня, ушла в другой салон.'] };

test('ИИ: обещание денег и факт без ссылки на анкету — отброшены, ответ неподтверждён', () => {
  const g = guardAnswer({
    facts: [{ text: 'Этот шаг закроет 820 тыс. ₽ в год', ref: 'speed' }, { text: 'У вас плохой сайт', ref: 'site' }],
    first_step: 'Наймите администратора, это вернёт 300 тыс. ₽',
    reply: 'Спасибо!',
  }, ctx);
  assert.equal(g.verified, false);
  assert.equal(g.facts.length, 0);
  assert.equal(g.first_step, undefined, 'свой первый шаг ИИ не принимается: приоритет выбирает код');
  assert.ok(g.flags.some(f => f.includes('первый шаг')));
  assert.ok(g.flags.length >= 3);
});

test('ИИ: выдуманная цитата отброшена, настоящая оставлена', () => {
  const g = guardAnswer({
    facts: [{ text: 'Вы отвечаете через несколько часов', ref: 'speed' }],
    quotes: [{ text: 'Не могла дозвониться два дня' }, { text: 'Мастер нахамил и испортил стрижку' }],
  }, ctx);
  assert.equal(g.verified, true);
  assert.deepEqual(g.quotes.map(q => q.text), ['Не могла дозвониться два дня']);
});

test('ИИ: ответ клиенту с бонусом и «уже разобрались» заменён безопасным шаблоном', () => {
  for (const bad of ['Мы уже разобрались с администратором и дарим вам скидку 20%.', 'Приносим извинения, в качестве компенсации следующий визит бесплатно.']) {
    const g = guardAnswer({ facts: [{ text: 'Отвечаете через несколько часов', ref: 'speed' }], reply: bad }, ctx);
    assert.equal(g.reply, SAFE_REPLY);
    assert.equal(g.replySafe, true);
  }
});

test('ИИ: нормальный ответ проходит без изменений', () => {
  const ok = 'Здравствуйте! Спасибо, что написали, нам очень жаль. Напишите нам в личные сообщения, хотим разобраться и предложить решение.';
  const g = guardAnswer({ facts: [{ text: 'После первого визита клиентам ничего не пишут', ref: 'after' }], hypotheses: ['Часть клиентов уходит из-за долгого ответа'], reply: ok }, ctx);
  assert.equal(g.verified, true);
  assert.equal(g.reply, ok);
  assert.equal(g.hypotheses.length, 1);
});

test('ИИ: без отзывов ответ клиенту пустой', () => {
  const g = guardAnswer({ facts: [{ text: 'x y z', ref: 'speed' }], reply: 'Спасибо' }, { answerIds: ['speed'], reviews: [] });
  assert.equal(g.reply, '');
});

// ---------- обезличивание ----------

test('обезличивание: имена, телефоны, почта, ники и ссылки', () => {
  const t = anonymize('Хожу к Марине второй год. Звонила на +7 (912) 345-67-89, писала на anna@mail.ru и @salon_len, сайт https://len.ru. Администратор Ольга грубила.');
  for (const leak of ['Марин', '912', 'anna@', '@salon_len', 'len.ru', 'Ольга']) assert.ok(!t.includes(leak), `${leak} в «${t}»`);
  assert.ok(t.startsWith('Хожу к [имя]'));
  assert.ok(t.includes('Администратор'), 'начало предложения не трогаем');
});

test('ИИ: ссылка на принцип, которого нет в базе, отброшена, а настоящая сохранена', () => {
  const g = guardAnswer({ facts: [
    { text: 'Отвечаете через несколько часов', ref: 'speed', principle: 'lead_response_time' },
    { text: 'После визита ничего не пишете', ref: 'after', principle: 'invented_guru' },
  ] }, { ...ctx, principleIds: ['lead_response_time'] });
  assert.equal(g.facts[0].principle, 'lead_response_time');
  assert.equal(g.facts[1].principle, undefined);
  assert.ok(g.flags.some(f => f.includes('invented_guru')));
});

test('обезличивание: мессенджеры и бренды не превращаются в имена', () => {
  const t = anonymize('Не могла дозвониться два дня, в WhatsApp ответили вечером. Писала в Telegram и в Яндекс Картах, мастер Алёна молодец.');
  assert.ok(t.includes('WhatsApp') && t.includes('Telegram') && t.includes('Яндекс Картах'), t);
  assert.ok(!t.includes('Алёна'), t);
});

test('обезличивание: имя в начале предложения и с маленькой буквы скрыто, обычные слова целы', () => {
  const t = anonymize('Марина нахамила. Мастер алёна молодец, спасибо Сергею. Мало света, жене не понравилось, над столом лампа, коктейль с ромом.');
  for (const n of ['Марина', 'алёна', 'Сергею']) assert.ok(!t.includes(n), t);
  for (const w of ['света', 'жене', 'над', 'ромом', 'нахамила']) assert.ok(t.includes(w), t);
});
