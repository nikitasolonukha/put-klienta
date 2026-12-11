// Логика приёма заявки, отдельно от Vercel, чтобы её можно было проверить на заглушках.
//
// Режимы:
//   demo — CRM_WEBHOOK_URL не задан. Заявка не принимается и никуда не уходит.
//   live — CRM_WEBHOOK_URL задан. Успех только при явном ответе по контракту CRM (см. crmConfirmed).
//          Telegram (TG_BOT_TOKEN + TG_CHAT_ID) — только уведомление после успеха CRM, он не заменяет CRM.

export function leadMode(env) {
  return env.CRM_WEBHOOK_URL ? 'live' : 'demo';
}

// Контракт CRM: код 2xx, тело — JSON-объект { "ok": true, "id": "<номер заявки>" }.
// HTML, пустое тело, просто 200, { ok: true } без номера — это НЕ подтверждение.
export function crmConfirmed(status, contentType, raw) {
  if (status < 200 || status > 299) return null;
  if (!/application\/json/i.test(contentType || '')) return null;
  let j;
  try { j = JSON.parse(raw); } catch { return null; }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.ok !== true) return null;
  const id = j.id;
  if (!((typeof id === 'string' && id.trim()) || (typeof id === 'number' && Number.isFinite(id)))) return null;
  return { id: String(id).slice(0, 64) };
}

export async function processLead(body, env, fetchImpl = fetch) {
  if (leadMode(env) === 'demo') return { status: 409, json: { ok: false, mode: 'demo', error: 'Демо-режим: заявки не принимаются' } };

  const name = String(body?.name || '').slice(0, 60).trim();
  const contact = String(body?.contact || '').slice(0, 60).trim();
  const text = String(body?.text || '').slice(0, 3500);
  if (!name || !contact || !text) return { status: 400, json: { ok: false, error: 'Нет имени, контакта или разбора' } };

  let crm;
  try {
    const r = await fetchImpl(env.CRM_WEBHOOK_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'express-diagnostics', name, contact, report: text }),
      signal: AbortSignal.timeout(10_000),
    });
    const raw = await r.text().catch(() => '');
    crm = crmConfirmed(r.status, r.headers?.get?.('content-type'), raw);
    if (!crm) return { status: 502, json: { ok: false, error: 'CRM не подтвердила приём заявки' } };
  } catch {
    return { status: 502, json: { ok: false, error: 'CRM недоступна' } };
  }

  let notified = false;
  if (env.TG_BOT_TOKEN && env.TG_CHAT_ID) {
    try {
      const r = await fetchImpl(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: env.TG_CHAT_ID, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10_000),
      });
      notified = r.ok;
    } catch {}
  }
  return { status: 200, json: { ok: true, confirmed: true, id: crm.id, notified } };
}
