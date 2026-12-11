// Приём заявки: пересылает готовый разбор менеджеру в Telegram и/или в вебхук CRM.
// Переменные окружения: TG_BOT_TOKEN, TG_CHAT_ID, CRM_WEBHOOK_URL. Ни одной нет — демо-режим.

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 3600_000);
  list.push(now); hits.set(ip, list);
  return list.length > 10;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
  if (limited(ip)) return res.status(429).json({ ok: false, error: 'Слишком много заявок, попробуйте позже' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const name = String(body.name || '').slice(0, 60).trim();
  const contact = String(body.contact || '').slice(0, 60).trim();
  const text = String(body.text || '').slice(0, 3500);
  if (!name || !contact || !text) return res.status(400).json({ ok: false, error: 'Нет имени, контакта или разбора' });

  const { TG_BOT_TOKEN, TG_CHAT_ID, CRM_WEBHOOK_URL } = process.env;
  if (!(TG_BOT_TOKEN && TG_CHAT_ID) && !CRM_WEBHOOK_URL) return res.status(200).json({ ok: true, demo: true });

  const jobs = [];
  if (TG_BOT_TOKEN && TG_CHAT_ID) {
    jobs.push(fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT_ID, text, disable_web_page_preview: true }),
    }));
  }
  if (CRM_WEBHOOK_URL) {
    jobs.push(fetch(CRM_WEBHOOK_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'express-diagnostics', name, contact, index: body.index, report: text }),
    }));
  }
  const results = await Promise.allSettled(jobs);
  const delivered = results.some(r => r.status === 'fulfilled' && r.value.ok);
  if (!delivered) return res.status(502).json({ ok: false, error: 'Не удалось доставить заявку' });
  return res.status(200).json({ ok: true, demo: false });
}
