// Bank SMS helpers shared by the app and the message server (worker/). No dependencies.

const AMOUNT = /(?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?/i;
const MOVED = /\b(debited|credited|spent|paid|sent|received|withdrawn|deposited|transferred)\b/i;
// Never let anything through that could carry a login or payment code, and skip alerts about
// money that hasn't moved yet (requests, reminders, failures).
const SECRET = /\botp\b|one[- ]?time|verification|passcode|password|\bcvv\b|security code|login code/i;
const NOT_YET = /\bwill be\b|\brequest(ed)?\b|\bdue\b|\breminder\b|\bfailed\b|\bdeclined\b|\bunsuccessful\b|\bauto-?pay set\b|\bmandate (created|registered)\b/i;

export function isMoneySms(text) {
  const s = String(text || '');
  if (s.length < 15 || s.length > 1000) return false;
  if (amazonPayMail(s)) return true;
  return AMOUNT.test(s) && MOVED.test(s) && !SECRET.test(s) && !NOT_YET.test(s);
}

// Subject of Amazon Pay's receipt email, forwarded by the iPhone Mail automation:
// "Your payment of ₹ 478.0 to Blinkit. was successful". Failed or refunded ones don't match.
const AMAZON_MAIL = /^\s*your payment of (?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?) to (.{1,60}?)\.?\s+was successful\b/i;
export function amazonPayMail(text) {
  const m = String(text || '').match(AMAZON_MAIL);
  if (!m) return null;
  const amount = Math.round(Number(m[1].replace(/,/g, '')) * 100);
  return amount > 0 ? { amount, merchant: m[2].trim().replace(/\.$/, '') } : null;
}

// Bank SMS always name the account, card or bank. A forwarded payment message with none of
// that comes from the Amazon Pay receipt email (the only non-bank sender wired to the server),
// however Amazon words it: "Your payment of ₹ 50.0 to X was successful", "You paid ₹50 to X", …
const BANK_MARK = /\ba\/c\b|\bacc(?:oun)?t\b|\bacct\b|x{2,}\d{2,}|\*{2,}\d{2,}|\bbank\b|\bjupiter\b|\bfederal\b|\bupi ref\b|\bref(?:erence)?\.? ?no\b|\bneft\b|\bimps\b|\brtgs\b|\bavl\.? bal|\bcard ending\b|\b(?:debit|credit) card\b/i;
const MONEY_IN = /\b(credited|received|deposited|refund(?:ed)?|cashback|added to)\b/i;
export function walletMail(text) {
  const exact = amazonPayMail(text);
  if (exact) return exact;
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!isMoneySms(s) || BANK_MARK.test(s) || MONEY_IN.test(s)) return null;
  const a = s.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
  const amount = a ? Math.round(Number(a[1].replace(/,/g, '')) * 100) : 0;
  if (!(amount > 0)) return null;
  const to = s.match(/\bto\s+(.{1,60}?)(?:\.?\s+(?:was|is|has|on|via|using|from|successful(?:ly)?|for)\b|\.?\s*$)/i);
  return { amount, merchant: to ? to[1].trim().replace(/\.$/, '') : 'Amazon Pay' };
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');

// The date written in the SMS ("13-12-26", "13/12/2026", "13 Dec 2026", "13Dec26"), else the day it arrived.
export function smsDate(text, receivedAt) {
  const s = String(text || '');
  let d, m, y;
  let r = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (r) [, d, m, y] = r;
  else if ((r = s.match(/\b(\d{1,2})[- ]?([A-Za-z]{3})[a-z]*[- ,]*(\d{2,4})\b/)) && MONTHS[r[2].toLowerCase()]) { d = r[1]; m = MONTHS[r[2].toLowerCase()]; y = r[3]; }
  const fallback = new Date(receivedAt || Date.now());
  const fb = `${fallback.getFullYear()}-${pad(fallback.getMonth() + 1)}-${pad(fallback.getDate())}`;
  if (!d) return fb;
  y = Number(y); if (y < 100) y += 2000;
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  const t = Date.parse(iso);
  // A date that's invalid or more than 40 days from arrival is probably something else (a due date, a ref).
  if (Number.isNaN(t) || Math.abs(t - fallback.getTime()) > 40 * 86400000) return fb;
  return iso;
}

export function smsRef(text) {
  const r = String(text || '').match(/(?:ref(?:erence)?|rrn|utr|txn(?: id)?)\.?\s*(?:no\.?|number|id)?\s*[:#-]?\s*([A-Za-z0-9]{8,22})/i);
  return r ? r[1] : '';
}

export function smsVpa(text) {
  const r = String(text || '').match(/\b([a-z0-9._-]{2,}@[a-z]{2,})\b/i);
  return r ? r[1].toLowerCase() : '';
}
