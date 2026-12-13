// Statement import tests with made-up data only. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync, crc32 } from 'node:zlib';
import { rowsFromBytes, parseCSV, detectColumns, toLines, parseDate } from '../js/importer.js';
import { parseNarration, reconcile } from '../js/logic.js';

const fixture = new URL('./fixtures/sample-statement.csv', import.meta.url);

test('CSV: quoted fields keep their line breaks', () => {
  const rows = parseCSV('a,"b\nc",d\r\n1,"2,5",3');
  assert.deepEqual(rows, [['a', 'b\nc', 'd'], ['1', '2,5', '3']]);
});

test('dates: day first, serials and month names', () => {
  assert.equal(parseDate('05/12/2026'), '2026-12-05');
  assert.equal(parseDate('5-Dec-2026'), '2026-12-05');
  assert.equal(parseDate(46361), '2026-12-05');
  assert.equal(parseDate('Account Number'), null);
});

test('Jupiter-style statement: header found below the personal rows, wraps joined', async () => {
  const rows = await rowsFromBytes(new Uint8Array(readFileSync(fixture)), 'sample.csv');
  const det = detectColumns(rows);
  assert.equal(rows[det.headerRow][0], 'Date'); // blank rows are skipped, so just check we landed on the header
  const lines = await toLines(rows, det);
  assert.equal(lines.length, 8);
  const swiggy = lines[1];
  assert.equal(swiggy.narration, 'UPIOUT/600000000001/swiggy.stores@axb/Pay fo/1111'); // "@ax\nb" joined without a space
  assert.equal(swiggy.merchant, 'Swiggy');
  assert.deepEqual([swiggy.amount, swiggy.dir, swiggy.date], [32050, 'out', '2026-11-28']);
  assert.deepEqual([lines[0].amount, lines[0].dir], [7000000, 'in']);
  // Two identical lines stay separate but get different ids.
  assert.notEqual(lines[4].id, lines[5].id);
  // Re-importing gives the same ids, so nothing is added twice.
  const again = await toLines(rows, det);
  assert.deepEqual(again.map(l => l.id), lines.map(l => l.id));
  const r = reconcile(lines.map(l => ({ ...l, ...parseNarration(l.narration) })), []);
  assert.equal(r.bankDupes.length, 1);
});

test('xlsx: shared strings, inline strings and date-styled numbers', async () => {
  const xlsx = makeXlsx([
    ['Date', 'Particulars', 'Withdrawals', 'Deposits', 'Balance'],
    [{ date: 46361 }, 'UPIOUT/1/zepto@ybl/x/1', 199.5, '', 1000],
    [{ date: 46362 }, { inline: 'UPI IN/2/someone@okaxis/x/2' }, '', 500, 1500],
  ]);
  const rows = await rowsFromBytes(xlsx, 'x.xlsx');
  assert.equal(rows[1][0], '2026-12-05');
  const lines = await toLines(rows, detectColumns(rows));
  assert.deepEqual(lines.map(l => [l.date, l.amount, l.dir, l.merchant]), [
    ['2026-12-05', 19950, 'out', 'Zepto'],
    ['2026-12-06', 50000, 'in', 'Someone'],
  ]);
});

test('unsupported files say what to do', async () => {
  await assert.rejects(rowsFromBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2])), /Excel/);
  await assert.rejects(rowsFromBytes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), /\.xlsx/);
});

// --- tiny xlsx writer for the test (deflate + zip directory) ---
function makeXlsx(table) {
  const shared = [];
  const sIdx = (s) => { let i = shared.indexOf(s); if (i < 0) { i = shared.length; shared.push(s); } return i; };
  const col = (i) => String.fromCharCode(65 + i);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const rowsXml = table.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => {
    const ref = `${col(c)}${r + 1}`;
    if (v === '') return '';
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    if (v.date) return `<c r="${ref}" s="1"><v>${v.date}</v></c>`;
    if (v.inline) return `<c r="${ref}" t="inlineStr"><is><t>${esc(v.inline)}</t></is></c>`;
    return `<c r="${ref}" t="s"><v>${sIdx(v)}</v></c>`;
  }).join('')}</row>`).join('');
  const files = {
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${rowsXml}</sheetData></worksheet>`,
    'xl/sharedStrings.xml': `<sst>${shared.map(s => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
    'xl/styles.xml': '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
  };
  const parts = [], dir = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), nm = Buffer.from(name), crc = crc32(raw);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nm.length, 26);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(offset, 42);
    parts.push(local, nm, data); dir.push(cen, nm); offset += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length / 2, 8); end.writeUInt16LE(dir.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}
