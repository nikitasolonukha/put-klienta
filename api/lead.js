// Приём заявки. GET — режим (demo или live), POST — заявка. Логика в lib/lead.js.
// Переменные окружения: CRM_WEBHOOK_URL (обязательна для приёма), TG_BOT_TOKEN и TG_CHAT_ID (уведомление).
import { leadMode, processLead } from '../lib/lead.js';

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 3600_000);
  list.push(now); hits.set(ip, list);
  return list.length > 10;
}

export default async function handler(req, res) {
  if (req.method === 'GET') return res.status(200).json({ mode: leadMode(process.env) });
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'GET или POST' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
  if (limited(ip)) return res.status(429).json({ ok: false, error: 'Слишком много заявок, попробуйте позже' });
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }
  catch { return res.status(400).json({ ok: false, error: 'Неверный формат' }); }
  const { status, json } = await processLead(body, process.env);
  return res.status(status).json(json);
}
