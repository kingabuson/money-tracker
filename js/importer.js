// Statement import: reads .xlsx, .csv and HTML-table ".xls" files entirely on the device.
// No libraries: a small ZIP reader + regex XML parsing keeps the app offline and dependency-free.
import { toPaise, iso, merchantFromNarration } from './logic.js';

// ---------- file → rows (array of arrays of strings/numbers) ----------
export async function readRows(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  return rowsFromBytes(buf, file.name || '');
}

export async function rowsFromBytes(buf, name = '') {
  if (buf[0] === 0x50 && buf[1] === 0x4b) return readXlsx(buf);
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) {
    throw new Error('This is the old .xls format. Open it in Numbers and export as CSV, or download the statement again as .xlsx.');
  }
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    throw new Error('PDF statements can’t be read here. In Jupiter, download the statement as Excel instead.');
  }
  const text = new TextDecoder('utf-8').decode(buf).replace(/^﻿/, '');
  if (/^\s*</.test(text) && /<table/i.test(text)) return htmlTableRows(text);
  return parseCSV(text);
}

export function parseCSV(text) {
  const rows = [];
  const delim = guessDelimiter(text);
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(v => String(v).trim()));
}

function guessDelimiter(text) {
  const head = text.split(/\r?\n/).slice(0, 15).join('\n');
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of head) if (ch in counts) counts[ch]++;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function decodeXml(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
}

function htmlTableRows(html) {
  const rows = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cells = (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(c => decodeXml(c.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
    if (cells.some(Boolean)) rows.push(cells);
  }
  return rows;
}

// ---------- minimal ZIP reader ----------
async function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file looks damaged (no ZIP directory).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    files[name] = { method, csize, local };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    has: (name) => name in files,
    async text(name) {
      const f = files[name];
      if (!f) return null;
      const lnameLen = dv.getUint16(f.local + 26, true), lextraLen = dv.getUint16(f.local + 28, true);
      const start = f.local + 30 + lnameLen + lextraLen;
      const data = buf.subarray(start, start + f.csize);
      if (f.method === 0) return new TextDecoder().decode(data);
      if (f.method !== 8) throw new Error('Unsupported compression in this file.');
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    },
  };
}

async function readXlsx(buf) {
  const zip = await unzip(buf);
  const shared = [];
  const ss = await zip.text('xl/sharedStrings.xml');
  if (ss) {
    for (const si of ss.match(/<si>[\s\S]*?<\/si>/g) || []) {
      const parts = [...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => m[1]);
      shared.push(decodeXml(parts.join('')));
    }
  }
  // Date-formatted cells: find style indexes whose numFmt is a date.
  const dateStyles = new Set();
  const styles = await zip.text('xl/styles.xml');
  if (styles) {
    const custom = {};
    for (const m of styles.matchAll(/<numFmt [^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) custom[m[1]] = decodeXml(m[2]);
    const xfs = (styles.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || '';
    let i = 0;
    for (const xf of xfs.match(/<xf [^>]*?(\/>|>)/g) || []) {
      const id = Number((xf.match(/numFmtId="(\d+)"/) || [])[1] || 0);
      const code = custom[id] || '';
      if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dmy]/i.test(code.replace(/\[[^\]]*\]|"[^"]*"/g, ''))) dateStyles.add(i);
      i++;
    }
  }
  // First worksheet in workbook order.
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = await zip.text('xl/workbook.xml');
  const rels = await zip.text('xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    const first = wb.match(/<sheet [^>]*r:id="([^"]+)"/);
    if (first) {
      const rel = rels.match(new RegExp(`<Relationship [^>]*Id="${first[1]}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`<Relationship [^>]*Target="([^"]+)"[^>]*Id="${first[1]}"`));
      if (rel) sheetPath = rel[1].startsWith('/') ? rel[1].slice(1) : 'xl/' + rel[1].replace(/^\.\//, '');
    }
  }
  const xml = await zip.text(sheetPath);
  if (!xml) throw new Error('No worksheet found in this Excel file.');
  const rows = [];
  for (const rm of xml.matchAll(/<row[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row = [];
    for (const cm of (rm[1] || '').matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || '';
      const ref = (attrs.match(/r="([A-Z]+)\d+"/) || [])[1];
      const t = (attrs.match(/\bt="(\w+)"/) || [])[1];
      const s = Number((attrs.match(/\bs="(\d+)"/) || [])[1] || -1);
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = '';
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = decodeXml([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''));
      else if (t === 'str' || t === 'b' || t === 'e') val = decodeXml(v || '');
      else if (v != null) val = dateStyles.has(s) ? excelDate(Number(v)) : Number(v);
      const col = ref ? colIndex(ref) : row.length;
      row[col] = val;
    }
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
    if (row.some(v => String(v).trim())) rows.push(row);
  }
  return rows;
}

function colIndex(letters) { let n = 0; for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }

function excelDate(serial) {
  const ms = Math.round((serial - 25569) * 86400000);
  const d = new Date(ms);
  return iso(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

// ---------- rows → statement lines ----------
const FIELDS = {
  date: /^(txn |transaction |tran |posting )?date|^date$|value date/i,
  narration: /narration|description|particulars|details|remarks|transaction details/i,
  debit: /debit|withdrawal|dr amount|paid out|^dr\.?$/i,
  credit: /credit|deposit|cr amount|paid in|^cr\.?$/i,
  amount: /^amount|txn amount|transaction amount/i,
  type: /^type$|dr ?\/ ?cr|cr ?\/ ?dr|debit\/credit|txn type/i,
  balance: /balance/i,
  ref: /ref|chq|cheque|utr/i,
};

export function detectColumns(rows) {
  for (let r = 0; r < Math.min(rows.length, 60); r++) {
    const cells = rows[r].map(c => String(c).trim());
    const map = {};
    cells.forEach((c, i) => {
      if (!c || c.length > 40) return;
      for (const [k, re] of Object.entries(FIELDS)) {
        if (map[k] !== undefined) continue;
        if (k === 'date' && /value date/i.test(c) && cells.some(x => /(txn|transaction|tran) date|^date$/i.test(x))) continue;
        if (k === 'amount' && map.debit !== undefined) continue;
        if (k === 'ref' && /narration|description|particular/i.test(c)) continue;
        if (re.test(c)) { map[k] = i; break; }
      }
    });
    if (map.date !== undefined && (map.debit !== undefined || map.amount !== undefined) && map.narration !== undefined) {
      return { headerRow: r, columns: map, headers: cells };
    }
  }
  return null;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
export function parseDate(v) {
  if (typeof v === 'number') return v > 20000 && v < 80000 ? excelDate(v) : null;
  const s = String(v || '').trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return iso(new Date(+m[1], +m[2] - 1, +m[3]));
  if ((m = s.match(/^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{2,4})/))) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return iso(new Date(y, +m[2] - 1, +m[1])); // Indian statements: day first
  }
  if ((m = s.match(/^(\d{1,2})[\/\-. ]?([A-Za-z]{3,4})[a-z]*[\/\-., ]+(\d{2,4})/))) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon === undefined) return null;
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return iso(new Date(y, mon, +m[1]));
  }
  if ((m = s.match(/^([A-Za-z]{3,4})[a-z]*[ \-](\d{1,2}),? (\d{4})/))) {
    const mon = MONTHS[m[1].toLowerCase()];
    if (mon === undefined) return null;
    return iso(new Date(+m[3], mon, +m[2]));
  }
  return null;
}

async function hash(s) {
  if (crypto.subtle) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(d)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return 'h' + (h >>> 0).toString(16);
}

export async function toLines(rows, detected) {
  const { headerRow, columns: c } = detected;
  const out = [];
  const seenKeys = new Map();
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r];
    const date = parseDate(row[c.date]);
    if (!date) continue;
    const narration = String(row[c.narration] ?? '').replace(/\r?\n/g, '').replace(/\s+/g, ' ').trim();
    let amount = 0, dir = null;
    if (c.debit !== undefined || c.credit !== undefined) {
      const dr = c.debit !== undefined ? toPaise(row[c.debit]) : 0;
      const cr = c.credit !== undefined ? toPaise(row[c.credit]) : 0;
      if (Math.abs(dr) > 0) { amount = Math.abs(dr); dir = 'out'; }
      else if (Math.abs(cr) > 0) { amount = Math.abs(cr); dir = 'in'; }
    } else if (c.amount !== undefined) {
      const raw = String(row[c.amount]);
      const v = toPaise(row[c.amount]);
      const typ = c.type !== undefined ? String(row[c.type]) : raw;
      amount = Math.abs(v);
      dir = /cr|credit/i.test(typ) && !/dr|debit/i.test(typ) ? 'in' : (/dr|debit/i.test(typ) ? 'out' : (v < 0 ? 'out' : 'in'));
    }
    if (!amount || !dir) continue;
    const balance = c.balance !== undefined ? toPaise(row[c.balance]) : null;
    const ref = c.ref !== undefined ? String(row[c.ref] ?? '').trim() : '';
    const base = `${date}|${amount}|${dir}|${narration}|${balance ?? ''}|${ref}`;
    const n = (seenKeys.get(base) || 0) + 1; seenKeys.set(base, n);
    out.push({ id: await hash(base + '|' + n), date, amount, dir, narration, balance, ref, merchant: merchantFromNarration(narration) });
  }
  return out;
}
