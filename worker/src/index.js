// Money message inbox (Cloudflare Worker).
//   POST /sms          Shortcut → stores one bank SMS          (Authorization: Bearer PHONE_KEY)
//   GET  /inbox        app → lists waiting messages            (Authorization: Bearer APP_KEY)
//   POST /inbox/ack    app → deletes the ones it has saved     (Authorization: Bearer APP_KEY)
// Messages that could hold a code (OTP etc.) or aren't money alerts are refused, and anything
// not collected deletes itself after 3 days.
import { isMoneySms } from '../../js/sms.js';

const TTL = 3 * 86400;

function corsHeaders(req, env) {
  const origin = req.headers.get('Origin') || '';
  const ok = String(env.APP_ORIGINS || '').split(',').map(s => s.trim()).includes(origin);
  return ok ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' };
}

function json(body, status, extra) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });
}

// Constant-time comparison of the bearer token with a secret.
async function authorised(req, secret) {
  if (!secret || secret.length < 24) return false;
  const got = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(got)), crypto.subtle.digest('SHA-256', enc.encode(secret))]);
  return crypto.subtle.timingSafeEqual ? crypto.subtle.timingSafeEqual(a, b) : new Uint8Array(a).every((x, i) => x === new Uint8Array(b)[i]);
}

async function hashId(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
}

async function readText(req) {
  const raw = (await req.text()).slice(0, 4000);
  if ((req.headers.get('Content-Type') || '').includes('json')) {
    try { const j = JSON.parse(raw); return String(j.text ?? j.message ?? ''); } catch { return ''; }
  }
  return raw;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (url.pathname === '/sms' && req.method === 'POST') {
      if (!(await authorised(req, env.PHONE_KEY))) return json({ error: 'unauthorised' }, 401);
      const text = (await readText(req)).replace(/\s+/g, ' ').trim();
      if (!isMoneySms(text)) return json({ ok: true, kept: false }, 200);
      const id = await hashId(text); // the same SMS sent twice is stored once
      await env.INBOX.put('m:' + id, JSON.stringify({ id, text, at: Date.now() }), { expirationTtl: TTL });
      return json({ ok: true, kept: true }, 200);
    }

    if (url.pathname === '/inbox' && req.method === 'GET') {
      if (!(await authorised(req, env.APP_KEY))) return json({ error: 'unauthorised' }, 401, cors);
      const list = await env.INBOX.list({ prefix: 'm:' });
      const items = (await Promise.all(list.keys.map(k => env.INBOX.get(k.name, 'json')))).filter(Boolean);
      return json({ messages: items.sort((a, b) => a.at - b.at) }, 200, cors);
    }

    if (url.pathname === '/inbox/ack' && req.method === 'POST') {
      if (!(await authorised(req, env.APP_KEY))) return json({ error: 'unauthorised' }, 401, cors);
      let ids = [];
      try { ids = (await req.json()).ids || []; } catch { /* empty */ }
      ids = ids.filter(id => /^[0-9a-f]{24}$/.test(id)).slice(0, 500);
      await Promise.all(ids.map(id => env.INBOX.delete('m:' + id)));
      return json({ ok: true, deleted: ids.length }, 200, cors);
    }

    return json({ error: 'not found' }, 404, cors);
  },
};
