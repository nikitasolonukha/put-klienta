// ИИ-разбор: по обезличенной сводке диагностики и тексту отзывов пишет 3 вывода,
// ответ на самый тяжёлый отзыв и первый шаг. Контактов клиента здесь нет: только ответы и отзывы.
// Переменные окружения: AI_API_KEY, AI_BASE_URL (OpenAI-совместимый, по умолчанию OpenAI), AI_MODEL.

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 86_400_000);
  list.push(now); hits.set(ip, list);
  return list.length > 20;
}

const SYSTEM = `Ты консультант по клиентскому сервису для малого B2C-бизнеса в сфере услуг в России.
Тебе дают результаты экспресс-диагностики пути клиента (этапы: Вход, Новый клиент, Покупают больше, Возвращаются, Рекомендуют, Вау) и, если есть, отзывы клиентов.
Пиши по-русски, просто, как владельцу бизнеса, без канцелярита и без англицизмов.
Каждый вывод должен опираться на конкретный ответ анкеты, цифру этапа или цитату из отзыва. Не выдумывай проблемы, которых нет в данных (например, про описание услуг, сайт, цены, если о них ничего не сказано), и не выдумывай цифры.
Если отзывов нет, поле reply оставь пустой строкой.
Верни строго JSON:
{"insights": ["3 коротких вывода, каждый 1–2 предложения, конкретно про этот бизнес"],
 "reply": "готовый ответ на самый тяжёлый отзыв от имени владельца, 3–5 предложений, или пустая строка, если отзывов нет",
 "first_step": "одно действие на завтра, которое даст самый быстрый результат, 1–2 предложения"}`;

const TOPIC_IDS = ['wait', 'contact', 'staff', 'master', 'price', 'clean', 'return', 'refer', 'complain'];
const REVIEWS_SYSTEM = `Ты размечаешь отзывы клиентов о бизнесе в сфере услуг. Для каждого отзыва определи:
tone: "pos" (в целом доволен), "neg" (в целом недоволен), "mixed" (есть и то и другое), "neutral".
pos — темы, которые клиент хвалит; neg — темы, на которые жалуется. Темы только из списка:
wait — ожидание, опоздания, переносы; contact — дозвониться, ответ в мессенджере, запись; staff — отношение персонала и администратора;
master — мастер, врач, тренер, качество работы или продукта; price — цена, навязывание, лишние услуги; clean — чистота, атмосфера, интерьер;
return — вернётся ли клиент, постоянный ли он; refer — советует ли знакомым; complain — как компания отреагировала на проблему.
Учитывай отрицания («не первый раз», «ничего лишнего не навязывали», «не пожалела» — это похвала) и сарказм («ну просто прекрасно: заказ перепутали» — жалоба).
Верни строго JSON: {"marks": [{"tone": "...", "pos": [...], "neg": [...]}, ...]} — ровно по одному элементу на каждый отзыв, в том же порядке.`;

async function callModel(system, user, env) {
  const { AI_API_KEY, AI_BASE_URL = 'https://api.openai.com/v1', AI_MODEL = 'gpt-4o-mini' } = env;
  const r = await fetch(`${AI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${AI_API_KEY}` },
    body: JSON.stringify({ model: AI_MODEL, temperature: 0.2, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    signal: AbortSignal.timeout(50_000),
  });
  if (!r.ok) throw new Error(`Модель ответила ${r.status}`);
  const j = await r.json();
  const raw = j.choices?.[0]?.message?.content || '{}';
  return JSON.parse(raw.replace(/^```json\s*|```$/g, ''));
}

async function reviewsMode(body, res) {
  const list = (Array.isArray(body.reviews) ? body.reviews : []).slice(0, 60).map(t => String(t).slice(0, 500));
  if (!list.length) return res.status(400).json({ ok: false, error: 'Нет отзывов' });
  const data = await callModel(REVIEWS_SYSTEM, list.map((t, i) => `${i + 1}. ${t}`).join('\n'), process.env);
  const marks = (Array.isArray(data.marks) ? data.marks : []).slice(0, list.length).map(m => ({
    tone: ['pos', 'neg', 'mixed', 'neutral'].includes(m?.tone) ? m.tone : 'neutral',
    pos: (Array.isArray(m?.pos) ? m.pos : []).filter(t => TOPIC_IDS.includes(t)),
    neg: (Array.isArray(m?.neg) ? m.neg : []).filter(t => TOPIC_IDS.includes(t)),
  }));
  if (marks.length !== list.length) return res.status(502).json({ ok: false, error: 'Разметка неполная' });
  return res.status(200).json({ ok: true, marks });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const { AI_API_KEY, AI_BASE_URL = 'https://api.openai.com/v1', AI_MODEL = 'gpt-4o-mini' } = process.env;
  if (!AI_API_KEY) return res.status(503).json({ ok: false, error: 'ИИ не подключён' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
  if (limited(ip)) return res.status(429).json({ ok: false, error: 'Лимит ИИ-разборов на сегодня исчерпан' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  if (body.mode === 'reviews') {
    try { return await reviewsMode(body, res); } catch (e) { return res.status(502).json({ ok: false, error: 'Нейросеть не разметила отзывы' }); }
  }
  const summary = String(body.summary || '').slice(0, 3000);
  const reviews = String(body.reviews || '').slice(0, 8000);
  if (!summary) return res.status(400).json({ ok: false, error: 'Нет данных диагностики' });

  try {
    const r = await fetch(`${AI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${AI_API_KEY}` },
      body: JSON.stringify({
        model: AI_MODEL, temperature: 0.4, response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: `Диагностика:\n${summary}\n\nОтзывы:\n${reviews || 'нет'}` },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!r.ok) return res.status(502).json({ ok: false, error: `Модель ответила ${r.status}` });
    const j = await r.json();
    const raw = j.choices?.[0]?.message?.content || '{}';
    const data = JSON.parse(raw.replace(/^```json\s*|```$/g, ''));
    const clean = s => String(s || '').slice(0, 1200);
    return res.status(200).json({
      ok: true,
      insights: (Array.isArray(data.insights) ? data.insights : []).slice(0, 3).map(clean),
      reply: clean(data.reply),
      first_step: clean(data.first_step),
    });
  } catch (e) {
    return res.status(502).json({ ok: false, error: 'ИИ не ответил вовремя' });
  }
}
