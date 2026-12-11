// Нейросеть. Два режима:
//   mode=reviews — разметка обезличенных отзывов: тон и темы;
//   mode=insights — разбор по ответам анкеты: факты со ссылкой на ответ, цитаты, гипотезы, первый шаг, ответ на отзыв.
// Браузер присылает только обезличенные данные: ответы анкеты без названия бизнеса и цифр выручки, отзывы без имён и контактов.
// Ответ модели проверяется кодом (lib/aiGuard.js), а не только промптом.
// Переменные окружения: AI_API_KEY, AI_BASE_URL (OpenAI-совместимый), AI_MODEL.
import { guardAnswer } from '../lib/aiGuard.js';

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 86_400_000);
  list.push(now); hits.set(ip, list);
  return list.length > 20;
}

const SYSTEM = `Ты консультант по клиентскому сервису для малого бизнеса в сфере услуг в России.
Тебе дают ответы владельца на анкету (у каждого ответа есть id) и, если есть, обезличенные отзывы клиентов.
Пиши по-русски, просто, без канцелярита.
Строгие правила:
- facts: только то, что прямо следует из ответов анкеты. У каждого факта поле ref — id ответа, на который он опирается.
- Тебе дан список принципов из проверенной базы (исследования, практики сильных компаний, подходы экспертов). Если факт объясняется принципом, укажи поле principle — id принципа строго из списка. Не ссылайся на авторов и исследования, которых нет в списке.
- quotes: только дословные фрагменты из отзывов, без изменений. note — о чём эта цитата.
- hypotheses: догадки, которые данные не доказывают. Не больше двух.
- Не называй сумм денег, процентов и не обещай результат («закроет», «вернёт», «принесёт»).
- Порядок приоритетов уже выбран кодом по исследованиям и ответам. Ты его НЕ меняешь, не предлагаешь другой первый шаг и не добавляешь новых приоритетов.
- explain: по одному короткому объяснению (1–2 предложения) на каждый данный приоритет, поле priority — id приоритета строго из списка: почему это важно именно этому бизнесу, со ссылкой на его ответы.
- Не добавляй никаких чисел, которых нет во входных данных.
- reply: ответ владельца на самый тяжёлый отзыв, 2–4 предложения. Не обещай бонусов, скидок, подарков, компенсаций и не утверждай, что бизнес уже что-то разобрал или сделал. Только благодарность, сожаление и приглашение обсудить лично. Если отзывов нет — пустая строка.
Верни строго JSON:
{"facts":[{"text":"...","ref":"id ответа","principle":"id принципа или пусто"}],"quotes":[{"text":"...","note":"..."}],"hypotheses":["..."],"explain":[{"priority":"id приоритета","text":"..."}],"reply":"..."}`;

const TOPIC_IDS = ['wait', 'contact', 'staff', 'master', 'price', 'clean', 'return', 'refer', 'complain'];
const REVIEWS_SYSTEM = `Ты размечаешь отзывы клиентов о бизнесе в сфере услуг. Для каждого отзыва определи:
tone: "pos" (в целом доволен), "neg" (в целом недоволен), "mixed" (есть и то и другое), "neutral".
pos — темы, которые клиент хвалит; neg — темы, на которые жалуется. Темы только из списка:
wait — ожидание, опоздания, переносы; contact — дозвониться, ответ в мессенджере, запись; staff — отношение персонала и администратора;
master — мастер, врач, тренер, качество работы или продукта; price — цена, навязывание, лишние услуги; clean — чистота, атмосфера, интерьер;
return — вернётся ли клиент, постоянный ли он; refer — советует ли знакомым; complain — как компания отреагировала на проблему.
Учитывай отрицания («не первый раз», «ничего лишнего не навязывали», «не пожалела» — это похвала) и сарказм («ну просто прекрасно: заказ перепутали» — жалоба).
Верни строго JSON: {"marks": [{"tone": "...", "pos": [...], "neg": [...]}, ...]} — ровно по одному элементу на каждый отзыв, в том же порядке.`;

async function callModel(system, user, env, temperature = 0.2) {
  const { AI_API_KEY, AI_BASE_URL = 'https://api.openai.com/v1', AI_MODEL = 'gpt-4o-mini' } = env;
  const r = await fetch(`${AI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${AI_API_KEY}` },
    body: JSON.stringify({ model: AI_MODEL, temperature, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    signal: AbortSignal.timeout(50_000),
  });
  if (!r.ok) throw new Error(`Модель ответила ${r.status}`);
  const j = await r.json();
  const raw = j.choices?.[0]?.message?.content || '{}';
  return JSON.parse(raw.replace(/^```json\s*|```$/g, ''));
}

const reviewList = body => (Array.isArray(body.reviews) ? body.reviews : []).slice(0, 60).map(t => String(t).slice(0, 500));

async function reviewsMode(body, res) {
  const list = reviewList(body);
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

async function insightsMode(body, res) {
  const answers = (Array.isArray(body.answers) ? body.answers : []).slice(0, 24).map(a => ({
    id: String(a?.id || '').slice(0, 20), stage: String(a?.stage || '').slice(0, 40),
    question: String(a?.question || '').slice(0, 200), answer: String(a?.answer || '').slice(0, 120),
  })).filter(a => a.id);
  if (!answers.length) return res.status(400).json({ ok: false, error: 'Нет ответов анкеты' });
  const reviews = reviewList(body).slice(0, 30);
  const niche = String(body.niche || '').slice(0, 80);
  const principles = (Array.isArray(body.principles) ? body.principles : []).slice(0, 15).map(p => ({
    id: String(p?.id || '').slice(0, 60), who: String(p?.who || '').slice(0, 100), principle: String(p?.principle || '').slice(0, 300),
  })).filter(p => p.id);
  const priorities = (Array.isArray(body.priorities) ? body.priorities : []).slice(0, 3).map(p => ({
    id: String(p?.id || '').slice(0, 60), title: String(p?.title || '').slice(0, 120), status: p?.status === 'measure' ? 'measure' : 'gap', hypothesis: p?.hypothesis === true, action: String(p?.action || '').slice(0, 400),
  })).filter(p => p.id);
  const user = `Сфера: ${niche || 'не указана'}\n\nПриоритеты (порядок выбран кодом, не меняй его):\n${priorities.length ? priorities.map((p, i) => `${i + 1}. [${p.id}] ${p.title}${p.status === 'measure' ? ' (данных нет, сначала измерить)' : ''}${p.hypothesis ? ' (гипотеза: прямых данных по нише нет, не называй это доказанным)' : ''}. Действие: ${p.action}`).join('\n') : 'нет'}\n\nОтветы анкеты:\n${answers.map(a => `[${a.id}] этап «${a.stage}»: ${a.question} — ${a.answer}`).join('\n')}\n\nПринципы из базы:\n${principles.length ? principles.map(p => `[${p.id}] ${p.who}: ${p.principle}`).join('\n') : 'нет'}\n\nОтзывы:\n${reviews.length ? reviews.map((t, i) => `${i + 1}. ${t}`).join('\n') : 'нет'}`;
  const data = await callModel(SYSTEM, user, process.env, 0.3);
  const checked = guardAnswer(data, { answerIds: answers.map(a => a.id), reviews, principleIds: principles.map(p => p.id), priorityIds: priorities.map(p => p.id), inputText: user });
  return res.status(200).json({ ok: true, ...checked });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (!process.env.AI_API_KEY) return res.status(503).json({ ok: false, error: 'ИИ не подключён' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
  if (limited(ip)) return res.status(429).json({ ok: false, error: 'Лимит ИИ-разборов на сегодня исчерпан' });
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }
  catch { return res.status(400).json({ ok: false, error: 'Неверный формат' }); }
  try {
    if (body.mode === 'reviews') return await reviewsMode(body, res);
    return await insightsMode(body, res);
  } catch {
    return res.status(502).json({ ok: false, error: 'Нейросеть не ответила вовремя' });
  }
}
