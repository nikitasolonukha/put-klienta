// Локальный сервер: статика + функции /api так же, как на Vercel. Без внешних зависимостей.
//   node scripts/dev.mjs                 — демо-режим заявок (CRM не задана)
//   CRM_STUB=ok node scripts/dev.mjs     — заглушка CRM подтверждает приём
//   CRM_STUB=fail node scripts/dev.mjs   — заглушка CRM отвечает ошибкой
// Реальные заявки отсюда никуда не уходят: CRM_WEBHOOK_URL указывает на заглушку внутри этого же сервера.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT || 8813);
if (process.env.CRM_STUB) process.env.CRM_WEBHOOK_URL = `http://localhost:${port}/__crm`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

function shim(res) {
  return {
    status(code) { res.statusCode = code; return this; },
    json(obj) { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); },
  };
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  let raw = '';
  for await (const c of req) raw += c;
  if (url.pathname === '/__crm') {
    // CRM_STUB: ok — ответ по контракту; fail — 500; html — 200 со страницей; empty — 200 без тела; noid — {ok:true} без номера.
    const mode = process.env.CRM_STUB;
    console.log(`[заглушка CRM] ${mode}: ${raw.slice(0, 80)}…`);
    if (mode === 'html') { res.statusCode = 200; res.setHeader('Content-Type', 'text/html'); return res.end('<html><body>OK</body></html>'); }
    if (mode === 'empty') { res.statusCode = 200; return res.end(); }
    res.setHeader('Content-Type', 'application/json');
    if (mode === 'noid') { res.statusCode = 200; return res.end('{"ok":true}'); }
    res.statusCode = mode === 'ok' ? 200 : 500;
    return res.end(JSON.stringify(mode === 'ok' ? { ok: true, id: 7 } : { ok: false }));
  }
  if (url.pathname.startsWith('/api/')) {
    const name = url.pathname.slice(5).replace(/[^a-z]/g, '');
    try {
      const mod = await import(`../api/${name}.js`);
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { body = raw; }
      return mod.default({ method: req.method, headers: req.headers, body }, shim(res));
    } catch { res.statusCode = 404; return res.end('{}'); }
  }
  const path = normalize(join(root, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!path.startsWith(normalize(root))) { res.statusCode = 403; return res.end(); }
  try {
    const data = await readFile(path);
    res.setHeader('Content-Type', TYPES[extname(path)] || 'application/octet-stream');
    res.end(data);
  } catch { res.statusCode = 404; res.end('not found'); }
}).listen(port, () => console.log(`http://localhost:${port}  CRM: ${process.env.CRM_STUB || 'нет (демо)'}`));
