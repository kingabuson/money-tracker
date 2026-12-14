// Money message inbox (Cloudflare Worker).
//   POST /sms          Shortcut → stores one bank SMS          (Authorization: Bearer PHONE_KEY)
//   GET  /inbox        app → lists waiting messages            (Authorization: Bearer APP_KEY)
//   POST /inbox/ack    app → deletes the ones it has saved     (Authorization: Bearer APP_KEY)
//   POST /patch        Mac → queues a correction for the app   (Authorization: Bearer ADMIN_KEY)
//   GET  /status       Mac → when messages arrived and were collected, no text (ADMIN_KEY)
// Messages that could hold a code (OTP etc.) or aren't money alerts are refused, and anything
// not collected deletes itself after 3 days.
import { isMoneySms, walletMail } from '../../js/sms.js';

const TTL = 3 * 86400;
const PATCH_TTL = 30 * 86400; // corrections wait longer: the app may not be opened for a while
const MAX_PATCH = 256 * 1024;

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

// A delivery log for working out where a missing payment got stuck: times and outcomes only, never the text.
async function note(env, what) {
  const at = Date.now();
  const rnd = [...crypto.getRandomValues(new Uint8Array(3))].map(x => x.toString(16).padStart(2, '0')).join('');
  await env.INBOX.put(`log:${at.toString(16).padStart(12, '0')}${rnd}`, JSON.stringify({ at, ...what }), { expirationTtl: TTL });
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
      if (!isMoneySms(text)) { await note(env, { ev: 'refused', len: text.length }); return json({ ok: true, kept: false }, 200); }
      // The same SMS sent twice is stored once. An Amazon receipt subject has no reference number,
      // so the minute it arrived keeps two same-sized orders apart.
      const id = await hashId(walletMail(text) ? `${text}|${Math.floor(Date.now() / 60000)}` : text);
      await env.INBOX.put('m:' + id, JSON.stringify({ id, text, at: Date.now() }), { expirationTtl: TTL });
      await note(env, { ev: 'kept', kind: walletMail(text) ? 'amazon' : 'bank' });
      return json({ ok: true, kept: true }, 200);
    }

    if (url.pathname === '/inbox' && req.method === 'GET') {
      if (!(await authorised(req, env.APP_KEY))) return json({ error: 'unauthorised' }, 401, cors);
      const [list, plist] = await Promise.all([env.INBOX.list({ prefix: 'm:' }), env.INBOX.list({ prefix: 'p:' })]);
      const items = (await Promise.all(list.keys.map(k => env.INBOX.get(k.name, 'json')))).filter(Boolean);
      const patches = (await Promise.all(plist.keys.map(k => env.INBOX.get(k.name, 'json')))).filter(Boolean);
      return json({ messages: items.sort((a, b) => a.at - b.at), patches: patches.sort((a, b) => a.id.localeCompare(b.id)) }, 200, cors);
    }

    if (url.pathname === '/inbox/ack' && req.method === 'POST') {
      if (!(await authorised(req, env.APP_KEY))) return json({ error: 'unauthorised' }, 401, cors);
      let body = {};
      try { body = await req.json(); } catch { /* empty */ }
      const clean = (list) => (Array.isArray(list) ? list : []).filter(id => /^[0-9a-f]{24}$/.test(id)).slice(0, 500);
      const ids = clean(body.ids), pids = clean(body.patches);
      await Promise.all([...ids.map(id => env.INBOX.delete('m:' + id)), ...pids.map(id => env.INBOX.delete('p:' + id))]);
      if (ids.length) await note(env, { ev: 'collected', n: ids.length });
      return json({ ok: true, deleted: ids.length + pids.length }, 200, cors);
    }

    if (url.pathname === '/patch' && req.method === 'POST') {
      if (!(await authorised(req, env.ADMIN_KEY))) return json({ error: 'unauthorised' }, 401);
      const raw = await req.text();
      if (raw.length > MAX_PATCH) return json({ error: 'too large' }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: 'bad json' }, 400); }
      if (!Array.isArray(body.ops) || !body.ops.length) return json({ error: 'no ops' }, 400);
      // Time-ordered id: 12 hex digits of milliseconds + 12 random, so the app applies them in order.
      const rnd = [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(16).padStart(2, '0')).join('');
      const id = Date.now().toString(16).padStart(12, '0') + rnd;
      const minApp = Number.isInteger(body.minApp) && body.minApp > 0 ? body.minApp : undefined; // older apps leave it waiting
      await env.INBOX.put('p:' + id, JSON.stringify({ id, note: String(body.note || '').slice(0, 200), ops: body.ops, minApp, at: Date.now() }), { expirationTtl: PATCH_TTL });
      return json({ ok: true, id, ops: body.ops.length }, 200);
    }

    if (url.pathname === '/status' && req.method === 'GET') {
      if (!(await authorised(req, env.ADMIN_KEY))) return json({ error: 'unauthorised' }, 401);
      const list = await env.INBOX.list({ prefix: 'log:' });
      const log = (await Promise.all(list.keys.map(k => env.INBOX.get(k.name, 'json')))).filter(Boolean).sort((a, b) => a.at - b.at);
      return json({ waiting: (await env.INBOX.list({ prefix: 'm:' })).keys.length, log }, 200);
    }

    return json({ error: 'not found' }, 404, cors);
  },
};
