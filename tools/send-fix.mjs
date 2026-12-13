// Send a correction to the phone through the message server, and apply the same change to the
// private copy on this Mac so both stay in step.
//
//   node tools/send-fix.mjs fix.json            send, then update private/starter-backup.json
//   node tools/send-fix.mjs fix.json --local    only update the Mac copy
//   node tools/send-fix.mjs fix.json --server http://localhost:8787 --keys worker/.dev.vars --backup copy.json   (testing)
//
// fix.json: { "note": "what this is", "minApp": 18, "ops": [ ... ] }  (ops: js/logic.js → applyPatch;
//           minApp: the APP_VERSION in js/app.js the fix needs, so an older copy on the phone leaves it waiting)
// The server key is read from private/server-keys.txt (ADMIN_KEY=...) and never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPatch, DEFAULT_SETTINGS, DEFAULT_CATEGORIES, DEFAULT_RULES } from '../js/logic.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const valueFlags = ['--server', '--backup', '--keys'];
const file = args.find((a, i) => !a.startsWith('--') && !valueFlags.includes(args[i - 1]));
const local = args.includes('--local');
const server = args.includes('--server') ? args[args.indexOf('--server') + 1] : 'https://money-inbox.money-inbox.workers.dev';
if (!file) { console.error('Usage: node tools/send-fix.mjs fix.json [--local] [--server URL]'); process.exit(1); }

const fix = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!Array.isArray(fix.ops) || !fix.ops.length) { console.error('fix.json needs a non-empty "ops" list'); process.exit(1); }

// Check the ops against the Mac copy first: refuse to send anything the phone would skip.
const backupPath = args.includes('--backup') ? path.resolve(args[args.indexOf('--backup') + 1]) : path.join(root, 'private', 'starter-backup.json');
const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
const m = backup.meta || (backup.meta = {});
const state = {
  txns: backup.txns, settings: { ...DEFAULT_SETTINGS, ...(m.settings || {}) },
  rules: m.rules || DEFAULT_RULES.map(r => ({ ...r })), people: m.people || [], categories: m.categories || DEFAULT_CATEGORIES.map(c => ({ ...c })),
};
const r = applyPatch(state, fix.ops);
if (r.skipped) { console.error(`${r.skipped} of ${fix.ops.length} ops would be skipped. Fix them before sending.`); process.exit(1); }

if (!local) {
  const keysPath = args.includes('--keys') ? path.resolve(args[args.indexOf('--keys') + 1]) : path.join(root, 'private', 'server-keys.txt');
  const keys = fs.readFileSync(keysPath, 'utf8');
  const key = (keys.match(/^ADMIN_KEY=(.+)$/m) || [])[1]?.trim();
  if (!key) { console.error('No ADMIN_KEY in private/server-keys.txt'); process.exit(1); }
  const res = await fetch(server.replace(/\/+$/, '') + '/patch', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ note: fix.note || '', ops: fix.ops, minApp: fix.minApp }) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('Server refused:', res.status, out.error || ''); process.exit(1); }
  console.log(`Queued for the phone: ${out.ops} ops (id ${out.id}). It applies the next time Pocket opens.`);
}

Object.assign(m, { settings: state.settings, rules: state.rules, people: state.people, categories: state.categories });
backup.txns = state.txns;
backup.exportedAt = new Date().toISOString();
fs.writeFileSync(backupPath, JSON.stringify(backup));
fs.chmodSync(backupPath, 0o600);
console.log(`Mac copy updated: ${r.applied} changes.`);
