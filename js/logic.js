// Pure logic: no DOM, no storage. Amounts are integer paise. Dates are 'YYYY-MM-DD'.

export const ACCOUNTS = {
  jupiter: { name: 'Jupiter', short: 'Jupiter' },
  amazon: { name: 'Amazon Pay balance', short: 'Amazon Pay bal.' },
  friend: { name: "Friend's card", short: "Friend's card" },
  cash: { name: 'Cash', short: 'Cash' },
  house: { name: 'House bill', short: 'House bill' },
};

export const METHODS = {
  gpay: 'Google Pay',
  amazonupi: 'Amazon Pay UPI',
  upi: 'UPI',
  card: 'Debit card',
  bank: 'Bank transfer',
};

// "Paid with" choices shown in quick add. Each maps to an account + method.
export const PAY_OPTIONS = [
  { id: 'jupiter:gpay', account: 'jupiter', method: 'gpay', label: 'GPay', sub: 'Jupiter' },
  { id: 'jupiter:amazonupi', account: 'jupiter', method: 'amazonupi', label: 'Amazon UPI', sub: 'Jupiter' },
  { id: 'jupiter:card', account: 'jupiter', method: 'card', label: 'Card', sub: 'Jupiter' },
  { id: 'friend', account: 'friend', method: null, label: "Friend's card", sub: 'Owed' },
  { id: 'amazon', account: 'amazon', method: null, label: 'Amazon bal.', sub: 'Wallet' },
  { id: 'house', account: 'house', method: null, label: 'House bill', sub: 'Owed' },
  { id: 'cash', account: 'cash', method: null, label: 'Cash', sub: '' },
];

export const DEFAULT_CATEGORIES = [
  { id: 'food', name: 'Food & dining', icon: 'food', limit: 0 },
  { id: 'groceries', name: 'Groceries', icon: 'groceries', limit: 0 },
  { id: 'transport', name: 'Transport', icon: 'transport', limit: 0 },
  { id: 'shopping', name: 'Shopping', icon: 'shopping', limit: 0 },
  { id: 'bills', name: 'Bills & utilities', icon: 'bills', limit: 0 },
  { id: 'rent', name: 'Rent', icon: 'rent', limit: 0 },
  { id: 'subscriptions', name: 'Subscriptions', icon: 'subscriptions', limit: 0 },
  { id: 'entertainment', name: 'Entertainment', icon: 'entertainment', limit: 0 },
  { id: 'health', name: 'Health', icon: 'health', limit: 0 },
  { id: 'personal', name: 'Personal care', icon: 'personal', limit: 0 },
  { id: 'gifts', name: 'Gifts', icon: 'gifts', limit: 0 },
  { id: 'family', name: 'Family', icon: 'family', limit: 0 },
  { id: 'kuri', name: 'Kuri (chit fund)', icon: 'kuri', limit: 0 },
  { id: 'other', name: 'Other', icon: 'other', limit: 0 },
];

// System categories: never budgeted, never counted as spend.
export const SYSTEM_CATEGORIES = [
  { id: 'salary', name: 'Salary', icon: 'salary', system: true, income: true },
  { id: 'income', name: 'Other income', icon: 'income', system: true, income: true },
  { id: 'transfer', name: 'Transfers & savings', icon: 'transfer', system: true },
];

export const DEFAULT_RULES = [
  ['swiggy', 'food'], ['zomato', 'food'], ['eatsure', 'food'], ['dominos', 'food'], ['starbucks', 'food'], ['mcdonald', 'food'], ['kfc', 'food'], ['cafe', 'food'], ['restaurant', 'food'],
  ['blinkit', 'groceries'], ['zepto', 'groceries'], ['bigbasket', 'groceries'], ['instamart', 'groceries'], ['dmart', 'groceries'], ['jiomart', 'groceries'], ['grofers', 'groceries'],
  ['uber', 'transport'], ['ola', 'transport'], ['rapido', 'transport'], ['irctc', 'transport'], ['metro', 'transport'], ['fastag', 'transport'], ['petrol', 'transport'], ['fuel', 'transport'], ['indigo', 'transport'],
  ['amazon', 'shopping'], ['flipkart', 'shopping'], ['myntra', 'shopping'], ['ajio', 'shopping'], ['nykaa', 'personal'], ['meesho', 'shopping'], ['decathlon', 'shopping'],
  ['netflix', 'subscriptions'], ['spotify', 'subscriptions'], ['youtube', 'subscriptions'], ['hotstar', 'subscriptions'], ['primevideo', 'subscriptions'], ['apple.com', 'subscriptions'], ['google play', 'subscriptions'], ['icloud', 'subscriptions'], ['claude', 'subscriptions'], ['openai', 'subscriptions'],
  ['airtel', 'bills'], ['jio', 'bills'], ['vodafone', 'bills'], ['bescom', 'bills'], ['electricity', 'bills'], ['broadband', 'bills'], ['act fibernet', 'bills'], ['gas', 'bills'], ['water', 'bills'],
  ['pharmeasy', 'health'], ['apollo', 'health'], ['1mg', 'health'], ['practo', 'health'], ['cult', 'health'], ['hospital', 'health'], ['medical', 'health'],
  ['bookmyshow', 'entertainment'], ['pvr', 'entertainment'], ['inox', 'entertainment'], ['steam', 'entertainment'],
  ['urban company', 'personal'], ['salon', 'personal'],
  ['salary', 'salary'], ['sal ', 'salary'],
  ['add money', 'transfer'], ['wallet load', 'transfer'], ['self transfer', 'transfer'], ['ifn/', 'transfer'], ['transfer to pot', 'transfer'], ['mmtc', 'transfer'], ['upiatm', 'transfer'],
  ['bmtc', 'transport'], ['sbint', 'income'], ['refund', 'income'],
].map(([match, category]) => ({ match, category }));

export const DEFAULT_SETTINGS = {
  me: 'Me',
  partner: 'Partner',
  friend: 'Friend',
  house: 'Housemate',
  houseOpening: 0, // paise; positive = I owe the housemate
  houseOpeningParts: [], // what the starting balance is made of: [{ label, amount }], amount > 0 = they owe me
  monthMode: 'salary', // 'salary' (second-last working day) or 'calendar'
  budgetBasis: 'mine', // 'mine' = my share of spends, 'all' = everything we spend
  friendBillDay: 21,
  friendDueDay: 8,
  alertAt: 80, // percent
  walletOpening: 0, // paise already in the Amazon Pay balance
  lastPay: 'jupiter:gpay',
  lastBackup: null,
  inboxUrl: '', inboxKey: '', lastSync: null, // bank-message server (worker/)
  potsOpening: 0,
  bankBalance: null, // paise in Jupiter when last checked; null = not set
  bankAsOf: null,    // when it was checked (ms); entries added later move it
  bankGap: null,     // { amount, bank, at, via }: the bank showed a balance Pocket's payments don't add up to
  walletBalance: null, walletAsOf: null, // Amazon Pay, checked the same way (walletOpening is the older start figure)
  potsAsOf: null,    // when potsOpening was checked; later pot moves update it
  balancesFrom: null, // 'YYYY-MM-DD': starting balances are as of this day
};

// ---------- money ----------
export function toPaise(input) {
  if (typeof input === 'number') return Math.round(input * 100);
  if (input == null) return 0;
  let s = String(input).trim();
  if (!s) return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/^-/.test(s)) { neg = true; }
  s = s.replace(/[₹,\s]|INR|Rs\.?/gi, '').replace(/(dr|cr)\.?$/i, '').replace(/^[-+]/, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) * (neg ? -1 : 1);
}

const inrWhole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inrExact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inrCompact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });

export function fmt(paise, { exact = false, compact = false, sign = false } = {}) {
  const v = (paise || 0) / 100;
  const abs = Math.abs(v);
  let s;
  if (compact && abs >= 100000) s = inrCompact.format(abs);
  // Paise only where they matter: exact requests and small amounts. Big figures read better whole.
  else if (exact || (abs % 1 !== 0 && abs < 1000)) s = inrExact.format(abs);
  else s = inrWhole.format(Math.round(abs));
  if (v < 0) return '−' + s;
  if (sign && v > 0) return '+' + s;
  return s;
}

// ---------- dates ----------
export function iso(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); }
export function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }
export function today() { return iso(new Date()); }

function isWeekday(d) { const w = d.getDay(); return w !== 0 && w !== 6; }

// Second-last working day (Mon–Fri) of the given month (month is 0-based).
export function secondLastWorkingDay(year, month) {
  const d = new Date(year, month + 1, 0);
  let found = 0;
  while (true) {
    if (isWeekday(d)) { found++; if (found === 2) return iso(d); }
    d.setDate(d.getDate() - 1);
  }
}

// Budget period containing `date`. Salary mode: from the second-last working day of one month
// to the day before the next one. If a salary credit landed within 6 days of the expected
// date, the period starts on the real credit date instead.
export function budgetPeriod(date, settings, txns = []) {
  const d = parseISO(date);
  if (settings.monthMode === 'calendar') {
    const start = iso(new Date(d.getFullYear(), d.getMonth(), 1));
    const end = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    return { start, end, label: monthName(start), mode: 'calendar' };
  }
  const salaryDates = txns.filter(t => t.type === 'income' && t.category === 'salary').map(t => t.date).sort();
  const actual = (expected) => {
    const near = salaryDates.filter(s => Math.abs(daysBetween(expected, s)) <= 6);
    return near.length ? near[0] : expected;
  };
  const y = d.getFullYear(), m = d.getMonth();
  let start = actual(secondLastWorkingDay(y, m));
  if (date < start) start = actual(secondLastWorkingDay(y, m - 1));
  const s = parseISO(start);
  const nextStart = actual(secondLastWorkingDay(s.getFullYear(), s.getMonth() + 1));
  const end = addDays(nextStart, -1);
  // Name the period after the month it mostly covers (the one after the salary credit).
  const mid = addDays(start, 15);
  return { start, end, label: monthName(mid), mode: 'salary' };
}

export function previousPeriods(period, settings, txns, count) {
  const out = [period];
  let p = period;
  for (let i = 1; i < count; i++) { p = budgetPeriod(addDays(p.start, -1), settings, txns); out.push(p); }
  return out;
}

export function monthName(s) { return parseISO(s).toLocaleDateString('en-IN', { month: 'long' }); }
export function shortDate(s) { return parseISO(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); }
export function dayLabel(s, ref = today()) {
  const diff = daysBetween(s, ref);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const d = parseISO(s);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== parseISO(ref).getFullYear() ? { year: 'numeric' } : {}) });
}

// ---------- shares & balances ----------
export function shareOf(t, who) {
  if (t.owner === 'shared') return 0.5;
  if (t.owner === 'house') return 0; // paid on behalf of the house: comes off the house bill instead
  return t.owner === who ? 1 : 0;
}

export function isSpend(t) { return t.type === 'expense' && t.category !== 'transfer'; }

// Money paid back for something bought, like a friend paying for the lunch you covered: an
// income filed under a spending category. It takes that much off the category.
const NOT_REFUND = ['salary', 'income', 'transfer'];
export function isRefund(t) { return t.type === 'income' && !!t.category && !NOT_REFUND.includes(t.category); }

// What counts toward budgets/spend: my share, or the whole amount. Refunds count against it.
export function spendAmount(t, basis = 'mine') {
  if (isRefund(t)) return -(basis === 'all' ? t.amount : Math.round(t.amount * shareOf(t, 'me')));
  if (!isSpend(t)) return 0;
  return basis === 'all' ? t.amount : Math.round(t.amount * shareOf(t, 'me'));
}

// Starting balances (people, housemate) are typed in as of a date. Bank lines and bank messages
// from that date or before are history: they still count as spending, but must not move the
// balances again, or the same repayment would be counted twice. Entries typed by hand still count.
export function inBalances(t, settings = {}) {
  return !(settings.balancesFrom && (t.source === 'bank' || t.source === 'sms') && t.date <= settings.balancesFrom);
}

// Positive: partner owes me. Negative: I owe partner.
export function partnerBalance(txns, settings = {}) {
  txns = txns.filter(t => inBalances(t, settings));
  let net = 0;
  for (const t of txns) {
    if (t.type === 'expense' && t.account === 'amazon') {
      // The wallet is a common pool: card top-ups are already split as card debt, and gift cards are
      // free money, so spending from it never changes who owes whom.
      continue;
    } else if (t.type === 'topup') {
      if (t.from === 'me') net += t.amount / 2;          // I loaded the joint wallet: half was the partner's
      else if (t.from === 'partner') net -= t.amount / 2;
    } else if (t.type === 'expense') {
      if (t.paidBy === 'me') net += t.amount * shareOf(t, 'partner');
      else if (t.paidBy === 'partner') net -= t.amount * shareOf(t, 'me');
    } else if (t.type === 'settle' && t.settle === 'partner') {
      net += t.from === 'me' ? t.amount : -t.amount;
    }
  }
  return Math.round(net);
}

// Friend's card: billed on billDay, due on dueDay of the following month.
export function friendCycle(date, billDay = 21) {
  const d = parseISO(date);
  let start = new Date(d.getFullYear(), d.getMonth(), billDay + 1);
  if (d < start) start = new Date(d.getFullYear(), d.getMonth() - 1, billDay + 1);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, billDay);
  return { start: iso(start), end: iso(end) };
}

export function friendStatus(txns, date, settings) {
  txns = txns.filter(t => inBalances(t, settings));
  const billDay = settings.friendBillDay || 21, dueDay = settings.friendDueDay || 8;
  const owed = { me: 0, partner: 0 };
  for (const t of txns) {
    if (t.type === 'expense' && t.account === 'friend') owed[t.paidBy === 'partner' ? 'partner' : 'me'] += t.amount;
    if (t.type === 'settle' && t.settle === 'friend') owed[t.from === 'partner' ? 'partner' : 'me'] -= t.amount;
    if (t.type === 'topup' && t.from === 'friend') { const half = Math.round(t.amount / 2); owed.me += half; owed.partner += t.amount - half; }
  }
  const total = owed.me + owed.partner;
  const cycle = friendCycle(date, billDay);
  const onCard = (t) => (t.type === 'expense' && t.account === 'friend') || (t.type === 'topup' && t.from === 'friend');
  const unbilled = txns.filter(t => onCard(t) && t.date >= cycle.start && t.date <= date).reduce((a, t) => a + t.amount, 0);
  const lastBill = addDays(cycle.start, -1);
  const lb = parseISO(lastBill);
  const due = iso(new Date(lb.getFullYear(), lb.getMonth() + 1, dueDay));
  const dueNow = Math.max(0, total - unbilled);
  return {
    owed, total, unbilled, dueNow, dueDate: due, lastBill, cycle,
    overdue: dueNow > 0 && date > due,
    nextBill: cycle.end,
  };
}

// Amazon Pay balance: a joint wallet topped up (often from the friend's card) and spent by both.
export const TOPUP_FROM = ['friend', 'me', 'partner'];
export function walletStatus(txns, settings = {}) {
  // A balance checked in the Amazon app wins: only entries added after that moment move it.
  const checked = settings.walletBalance != null;
  txns = checked ? txns.filter(t => t.source !== 'bank' && (t.createdAt || 0) > (settings.walletAsOf || 0)) : txns.filter(t => inBalances(t, settings));
  let balance = checked ? settings.walletBalance : settings.walletOpening || 0, toppedUp = 0, spent = 0;
  for (const t of txns) {
    if (t.type === 'topup') { balance += t.amount; toppedUp += t.amount; }
    else if (t.type === 'expense' && t.account === 'amazon') { balance -= t.amount; spent += t.amount; }
    else if (t.type === 'income' && t.account === 'amazon') balance += t.amount;
  }
  return { balance, toppedUp, spent };
}

// Money in the Jupiter account: the balance last checked (typed in, or the end of the last
// statement) plus everything paid in or out of Jupiter that was added after that moment.
export function bankStatus(txns, settings = {}) {
  if (settings.bankBalance == null) return { balance: null, asOf: null };
  const asOf = settings.bankAsOf || 0;
  let balance = settings.bankBalance;
  for (const t of txns) {
    if (t.account !== 'jupiter' || t.source === 'bank' || !((t.createdAt || 0) > asOf)) continue;
    if (t.type === 'income') balance += t.amount;
    else if (t.type === 'expense' || t.type === 'topup') balance -= t.amount;
    else if (t.type === 'settle') balance += t.from === 'me' ? -t.amount : t.amount;
    else if (t.type === 'iou') balance += t.kind === 'got' || t.kind === 'borrowed' ? t.amount : -t.amount;
  }
  return { balance, asOf };
}

// Closing balance of a statement: on the last day, the line whose balance no other line starts from.
export function statementEndBalance(lines) {
  const withBal = lines.filter(l => Number.isInteger(l.balance));
  if (!withBal.length) return null;
  const last = withBal.reduce((a, l) => (l.date > a ? l.date : a), '');
  const day = withBal.filter(l => l.date === last);
  const starts = new Set(day.map(l => l.balance + (l.dir === 'out' ? l.amount : -l.amount)));
  const ends = day.filter(l => !starts.has(l.balance));
  return (ends.length === 1 ? ends[0] : day.at(-1)).balance;
}

// Jupiter Pots: money moved into a pot is saved, not spent. Starts from the balance typed in
// Settings and follows "To / From Jupiter Pot" lines in later statements.
export function potsStatus(txns, settings = {}) {
  let balance = settings.potsOpening || 0;
  const since = settings.potsAsOf ? (t) => t.source !== 'bank' && (t.createdAt || 0) > settings.potsAsOf : (t) => inBalances(t, settings);
  for (const t of txns.filter(since)) {
    if (t.payee !== 'jupiter-pot') continue;
    if (t.type === 'expense') balance += t.amount;
    else if (t.type === 'income') balance -= t.amount;
  }
  return { balance: Math.max(0, balance) };
}

// House bills (rent, utilities, shared groceries) are calculated by the housemate and paid later,
// often a month in arrears. Bills raise what I owe; my payments and house spends I covered lower it.
export function houseStatus(txns, settings) {
  txns = txns.filter(t => inBalances(t, settings));
  const bills = txns.filter(t => t.type === 'expense' && t.account === 'house').sort((a, b) => a.date.localeCompare(b.date));
  const credits = txns.filter(t => (t.type === 'settle' && t.settle === 'house') || (t.type === 'expense' && t.owner === 'house'));
  let paid = credits.reduce((a, t) => a + t.amount, 0);
  const opening = settings.houseOpening || 0;
  const owed = opening + bills.reduce((a, t) => a + t.amount, 0) - paid;
  // FIFO: which bills are still open?
  let pool = paid - Math.max(0, opening);
  const open = [];
  for (const b of bills) {
    if (pool >= b.amount) { pool -= b.amount; continue; }
    open.push({ ...b, left: b.amount - Math.max(0, pool) });
    pool = 0;
  }
  return { owed, open, coveredByMe: txns.filter(t => t.type === 'expense' && t.owner === 'house').reduce((a, t) => a + t.amount, 0) };
}

// Rent goes to the housemate once a month. A budget month counts it as paid when a payment to the
// housemate, or a spend filed as rent, falls inside it. The housemate's bill itself (account
// 'house') is what is owed, not a payment, so it never marks rent as paid.
export function rentStatus(txns, period) {
  const pays = txns.filter(t => t.date >= period.start && t.date <= period.end &&
    ((t.type === 'settle' && t.settle === 'house') || (t.type === 'expense' && t.category === 'rent' && t.account !== 'house')))
    .sort((a, b) => a.date.localeCompare(b.date));
  return { paid: pays.length > 0, amount: pays.reduce((a, t) => a + t.amount, 0), last: pays.at(-1)?.date || null };
}

// People: money lent or borrowed outside the card/house/partner flows.
// kind: 'lent' (I gave), 'got' (they paid me back), 'borrowed' (they gave me), 'repaid' (I paid them back).
// Balance > 0 means they owe me; < 0 means I owe them.
export const IOU_SIGN = { lent: 1, got: -1, borrowed: -1, repaid: 1 };
export function peopleBalances(txns, people = [], settings = {}) {
  txns = txns.filter(t => inBalances(t, settings));
  const out = {};
  for (const p of people) out[p.id] = p.opening || 0;
  for (const t of txns) {
    if (t.type !== 'iou' || !(t.person in out)) continue;
    out[t.person] += (IOU_SIGN[t.kind] || 0) * t.amount;
  }
  return out;
}

// What a balance is made of, for the housemate and person sheets. Every amount points toward
// "they owe me": positive raises what they owe, negative lowers it.
// The starting balance is split into the parts typed in for it; whatever the parts don't cover
// (say the starting balance was changed in Settings later) shows as one more line.
export function startParts(parts, opening) {
  const list = (Array.isArray(parts) ? parts : [])
    .filter(p => plain(p) && typeof p.label === 'string' && p.label.trim() && Number.isInteger(p.amount) && p.amount)
    .map(p => ({ label: p.label.trim(), amount: p.amount }));
  const rest = opening - list.reduce((a, p) => a + p.amount, 0);
  return rest ? [...list, { label: null, amount: rest }] : list;
}

const groupLines = (rows) => {
  const m = new Map();
  for (const r of rows) {
    const g = m.get(r.key) || { key: r.key, cat: r.cat, amount: 0, n: 0 };
    g.amount += r.amount; g.n++; m.set(r.key, g);
  }
  return [...m.values()].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
};

export function houseBreakdown(txns, settings = {}) {
  txns = txns.filter(t => inBalances(t, settings));
  const start = startParts(settings.houseOpeningParts, -(settings.houseOpening || 0));
  const rows = [];
  for (const t of txns) {
    if (t.type === 'expense' && t.owner === 'house') rows.push({ key: 'covered:' + (t.category || 'other'), cat: t.category || 'other', amount: t.amount });
    else if (t.type === 'expense' && t.account === 'house') rows.push({ key: 'bill', amount: -t.amount });
    else if (t.type === 'settle' && t.settle === 'house') rows.push({ key: 'paid', amount: t.amount });
  }
  const lines = groupLines(rows);
  const total = [...start, ...lines].reduce((a, l) => a + l.amount, 0);
  return { start, lines, total };
}

export function personBreakdown(txns, p, settings = {}) {
  txns = txns.filter(t => inBalances(t, settings));
  const start = startParts(p.openingParts, p.opening || 0);
  const rows = txns.filter(t => t.type === 'iou' && t.person === p.id && IOU_SIGN[t.kind])
    .map(t => ({ key: t.kind, amount: IOU_SIGN[t.kind] * t.amount }));
  const lines = groupLines(rows);
  const total = [...start, ...lines].reduce((a, l) => a + l.amount, 0);
  return { start, lines, total };
}

export function goalProgress(goal) {
  const saved = (goal.moves || []).reduce((a, m) => a + m.amount, 0) + (goal.start || 0);
  return { saved, ratio: goal.target ? Math.min(1, saved / goal.target) : 0, left: Math.max(0, (goal.target || 0) - saved) };
}

// ---------- budgets ----------
export function categorySpend(txns, period, basis) {
  const map = {};
  for (const t of txns) {
    if (t.date < period.start || t.date > period.end) continue;
    const v = spendAmount(t, basis);
    if (v) map[t.category] = (map[t.category] || 0) + v;
  }
  return map;
}

export function budgetState(spent, limit, alertAt = 80) {
  if (!limit) return { level: 'none', ratio: 0 };
  const ratio = spent / limit;
  if (spent > limit) return { level: 'over', ratio };
  if (spent === limit) return { level: 'full', ratio }; // paid exactly: done, not over
  if (ratio * 100 >= alertAt) return { level: 'close', ratio };
  return { level: 'ok', ratio };
}

export function periodTotals(txns, period, basis) {
  let income = 0, spent = 0;
  for (const t of txns) {
    if (t.date < period.start || t.date > period.end) continue;
    // Income is the salary only: money people send (paying back, splitting a bill) isn't earned.
    if (t.type === 'income' && t.category === 'salary') income += t.amount;
    spent += spendAmount(t, basis);
  }
  return { income, spent, saved: income - spent };
}

// ---------- categorisation ----------
export function normalise(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

// Short keywords (3 letters or fewer) must start a word, so 'ola' matches 'olacabs' but not
// a name like 'manjolakumar'. Longer ones can sit inside a handle ('payzomato', 'mybmtcqr').
function startsWord(hay, m) {
  if (m.length > 3) return hay.includes(m);
  for (let i = hay.indexOf(m); i !== -1; i = hay.indexOf(m, i + 1)) {
    if (i === 0 || !/[a-z0-9]/.test(hay[i - 1]) || !/[a-z0-9]/.test(m[0])) return true;
  }
  return false;
}

export function categorise(text, rules) {
  const r = ruleFor(text, rules);
  return r ? r.category : null;
}

// The rule that matches, so callers can also use its owner ('house' files Rentomojo as a house cost).
export function ruleFor(text, rules) {
  const hay = normalise(text);
  if (!hay) return null;
  // Longest match wins so 'amazon prime' rules beat 'amazon'.
  let best = null;
  for (const r of rules) {
    const m = normalise(r.match);
    if (m && startsWord(hay, m) && (!best || m.length > best.match.length)) best = { ...r, match: m };
  }
  return best;
}

// Known payee handles → readable names. Generic QR/aggregator handles get a generic label,
// and keep the raw handle as `payee` so different shops don't merge.
const BRANDS = [
  [/swiggyinstamart|instamart/, 'Instamart'], [/swiggy/, 'Swiggy'], [/zomato|blinkit/, (s) => /blinkit/.test(s) ? 'Blinkit' : 'Zomato'],
  [/zepto/, 'Zepto'], [/bigbasket|bbnow/, 'BigBasket'], [/flipkart/, 'Flipkart'], [/myntra/, 'Myntra'], [/amzn|amazon/, 'Amazon'],
  [/playstore|google ?play/, 'Google Play'], [/google ?cloud/, 'Google Cloud'], [/netflix/, 'Netflix'], [/spotify/, 'Spotify'],
  [/youtube/, 'YouTube'], [/hotstar|jiocinema/, 'JioHotstar'], [/apple/, 'Apple'], [/adobe/, 'Adobe'], [/uber/, 'Uber'], [/\bola|olacabs/, 'Ola'],
  [/rapido/, 'Rapido'], [/irctc/, 'IRCTC'], [/bmtc/, 'BMTC'], [/airtel/, 'Airtel'], [/\bjio/, 'Jio'], [/cred/, 'CRED'], [/jupiter/, 'Jupiter'],
  [/bookmyshow/, 'BookMyShow'], [/pharmeasy/, 'PharmEasy'], [/apollo/, 'Apollo'], [/dmart/, 'DMart'], [/paypal\*?(\w+)/, (s, m) => 'PayPal · ' + cap(m[1])],
  [/^paytmqr|^paytm-|^paytm\.s/, 'Paytm merchant'], [/^q\d{6,}@ybl/, 'PhonePe merchant'], [/^bharatpe/, 'BharatPe merchant'], [/^vyapar/, 'Vyapar merchant'],
  [/razorpay/, 'Razorpay'], [/payu/, 'PayU merchant'],
];
function cap(s) { return String(s).toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()); }

export function brandOf(text) {
  const s = normalise(text);
  for (const [re, name] of BRANDS) { const m = s.match(re); if (m) return typeof name === 'function' ? name(s, m) : name; }
  return null;
}

// Parse a bank narration into { merchant, payee }. Handles Federal Bank/Jupiter shapes like
// "UPIOUT/412345678901/swiggy.stores@axb/Pay fo/1234", "TO ECM/123/AMAZON PRIME PMTS\AMAZON",
// "NFT/EMPLOYER NAME/HDFC.../HDFC BANK", "IFN/xyz Transfer to pot".
export function parseNarration(narr) {
  const raw = String(narr || '').replace(/\s+/g, ' ').trim();
  if (!raw) return { merchant: '', payee: '' };
  const parts = raw.split(/[\/\\|]/).map(p => p.trim()).filter(Boolean);
  const head = (parts[0] || '').toUpperCase();
  if (head === 'IFN') return { merchant: /withdraw/i.test(raw) ? 'From Jupiter Pot' : 'To Jupiter Pot', payee: 'jupiter-pot' };
  if (head === 'UPIATM') return { merchant: 'ATM cash', payee: 'atm' };
  if (/^SBINT/.test(head)) return { merchant: 'Interest', payee: 'interest' };
  const vpa = parts.find(p => p.includes('@'));
  if (vpa) {
    const brand = brandOf(vpa);
    const local = vpa.split('@')[0];
    if (brand) return { merchant: brand, payee: vpa.toLowerCase() };
    if (/^\d{8,}(-\d)?$/.test(local)) return { merchant: 'UPI ··' + local.replace(/-\d$/, '').slice(-4), payee: vpa.toLowerCase() };
    const name = cap(local.replace(/[._\d-]+/g, ' ').trim());
    return { merchant: name || 'UPI payment', payee: vpa.toLowerCase() };
  }
  const skip = /^(upi ?out|upi ?in|upi|imps|neft|nft|rtgs|ach|nach|pos|ecm|to ecm|to intl\. ecm( mrk| dcc)?|ft imps|ifi|by ecm tran rev|dr|cr|debit|credit|payment|na|ref|transfer|trf)$/i;
  for (const p of parts.slice(0)) {
    if (skip.test(p)) continue;
    if (/^\d[\d\s]*$/.test(p)) continue;
    if (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(p) || /^[A-Z]{4}H\d+$/.test(p)) continue; // IFSC / NEFT refs
    if (p.replace(/[^a-z]/gi, '').length < 3) continue;
    const brand = brandOf(p);
    return { merchant: brand || tidy(p), payee: normalise(p).slice(0, 40) };
  }
  return { merchant: tidy(raw.slice(0, 40)), payee: '' };
}

export function merchantFromNarration(narr) { return parseNarration(narr).merchant; }

function tidy(s) {
  s = s.replace(/\b(pvt|private|ltd|limited|llp|technologies|technolo|services|retail|internet|payments?|pmts)\b\.?/gi, '').replace(/\s{2,}/g, ' ').trim();
  if (!s) return '';
  return cap(s);
}

export function merchantKey(s) { return normalise(s).replace(/[^a-z0-9]/g, '').slice(0, 24); }

// ---------- bank reconciliation ----------
// lines: [{id, date, amount (paise, >0), dir: 'out'|'in', narration}]
// txns: all app transactions.
export function reconcile(lines, txns, { windowDays = 3 } = {}) {
  if (!lines.length) return { matched: [], newLines: [], missing: [], doubles: [], bankDupes: [], range: null };
  const dates = lines.map(l => l.date).sort();
  const range = { start: dates[0], end: dates[dates.length - 1] };
  const linked = new Set(txns.filter(t => t.bankLine).map(t => t.bankLine));
  const flowOf = (t) => {
    if (t.account !== 'jupiter') return null;
    if (t.type === 'expense') return 'out';
    if (t.type === 'income') return 'in';
    if (t.type === 'settle') return t.from === 'me' ? 'out' : 'in';
    if (t.type === 'transfer') return t.dir || 'out';
    if (t.type === 'topup') return 'out';
    if (t.type === 'iou') return t.kind === 'lent' || t.kind === 'repaid' ? 'out' : 'in';
    return null;
  };
  const candidates = txns.filter(t => !t.bankLine && t.source !== 'bank' && flowOf(t) && t.date >= addDays(range.start, -windowDays) && t.date <= addDays(range.end, windowDays));
  const used = new Set();
  const matched = [], newLines = [];
  const sorted = [...lines].filter(l => !linked.has(l.id)).sort((a, b) => a.date.localeCompare(b.date));
  for (const l of sorted) {
    let best = null, bestScore = Infinity;
    for (const t of candidates) {
      if (used.has(t.id) || t.amount !== l.amount || flowOf(t) !== l.dir) continue;
      const gap = Math.abs(daysBetween(t.date, l.date));
      if (gap > windowDays) continue;
      const sim = merchantKey(t.merchant) && merchantKey(l.narration).includes(merchantKey(t.merchant).slice(0, 5)) ? -0.5 : 0;
      const score = gap + sim;
      if (score < bestScore) { best = t; bestScore = score; }
    }
    if (best) { used.add(best.id); matched.push({ line: l, txn: best }); }
    else newLines.push(l);
  }
  // A manual entry left over that has the same amount and near date as a matched line
  // is probably the same spend entered twice.
  const doubles = [];
  const leftovers = candidates.filter(t => !used.has(t.id));
  for (const t of leftovers) {
    const twin = matched.find(m => m.txn.amount === t.amount && flowOf(m.txn) === flowOf(t) && Math.abs(daysBetween(m.txn.date, t.date)) <= 1);
    if (twin) doubles.push({ txn: t, twin: twin.txn, line: twin.line });
  }
  const doubleIds = new Set(doubles.map(d => d.txn.id));
  // Only entries inside the statement's dates can be "missing" from it.
  const missing = leftovers.filter(t => !doubleIds.has(t.id) && t.date >= range.start && t.date <= range.end);
  // Identical bank lines on the same day (possible double charge by the merchant).
  const seen = new Map(), bankDupes = [];
  for (const l of lines) {
    const k = `${l.date}|${l.amount}|${l.dir}|${normalise(l.narration).replace(/\d{6,}/g, '')}`;
    if (seen.has(k)) bankDupes.push([seen.get(k), l]); else seen.set(k, l);
  }
  return { matched, newLines, missing, doubles, bankDupes, range };
}

// Salary: credits whose narration says salary; otherwise the sender that pays a large amount
// roughly every month (the employer), picked by the biggest median credit.
export function findSalary(lines) {
  const credits = lines.filter(l => l.dir === 'in');
  const byWord = credits.filter(l => /salary|\bsal\b|payroll/i.test(l.narration));
  if (byWord.length) return { lines: byWord, sender: null };
  const groups = new Map();
  for (const l of credits) {
    if (l.amount < 1000000) continue; // ₹10,000+
    const k = l.payee || merchantKey(l.merchant);
    if (!k || k === 'jupiter-pot') continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(l);
  }
  let best = null;
  for (const [k, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const monthly = list.slice(1).filter((l, i) => { const g = daysBetween(list[i].date, l.date); return g >= 20 && g <= 40; }).length;
    if (monthly < Math.max(1, Math.floor(list.length * 0.6))) continue;
    const med = [...list].sort((a, b) => a.amount - b.amount)[Math.floor(list.length / 2)].amount;
    if (!best || med > best.med) best = { k, list, med };
  }
  return best ? { lines: best.list, sender: best.k } : { lines: [], sender: null };
}

// ---------- subscriptions ----------
const SUB_BRANDS = /netflix|spotify|youtube|google ?(play|cloud|one)|apple|adobe|hotstar|jiocinema|airtel|\bjio|prime|audible|notion|openai|chatgpt|claude|anthropic|microsoft|linkedin|zee5|sonyliv|rentomojo|furlenco|cult|gym|act ?fibernet|broadband|insurance|lic\b/;
const MERCHANT_VPA = /merchant|store|shop|mart|pay(?!tm\b)|rzp|razorpay|paytm|qr|bill|ecom|cf\b|ltd|pvt|tech|enterprise|services|solutions|retail|foods|ventures|@(axb|yesbank|icici|hdfcbank|kotak|sbi)\b/;

// A UPI payment to a person (not a business). Repeats to people are usually rent shares,
// paying friends back or family, not subscriptions.
export function looksLikePerson(t) {
  const payee = String(t.payee || '');
  if (!payee.includes('@')) return false;
  if (brandOf(payee) || brandOf(t.merchant || '')) return false;
  return !MERCHANT_VPA.test(payee);
}

// Find ~monthly repeats with steady amounts. confidence: 'high' for known subscription brands or
// 3+ steady charges to a business that are still running; 'low' for the rest worth a look.
export function detectRecurring(txns) {
  const groups = new Map();
  let latest = '';
  for (const t of txns) {
    if (t.date > latest) latest = t.date;
    if (t.type !== 'expense' || ['transfer', 'rent', 'family', 'kuri'].includes(t.category)) continue;
    if (looksLikePerson(t) && t.category !== 'subscriptions') continue;
    const k = /merchant$|^UPI ··/.test(t.merchant || '') && t.payee ? t.payee : merchantKey(t.merchant);
    if (!k || k.length < 3) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const out = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    // Walk the list keeping a chain of ~monthly charges with similar amounts.
    let best = [];
    for (let i = 0; i < list.length; i++) {
      const chain = [list[i]];
      for (let j = i + 1; j < list.length; j++) {
        const prev = chain[chain.length - 1];
        const gap = daysBetween(prev.date, list[j].date);
        const close = Math.abs(list[j].amount - chain[0].amount) <= Math.max(chain[0].amount * 0.1, 2000);
        if (gap >= 26 && gap <= 35 && close) chain.push(list[j]);
      }
      if (chain.length > best.length) best = chain;
    }
    if (best.length < 2) continue;
    if (best.every(t => t.amount < 1000)) continue; // ₹1 card checks and tiny test charges
    const last = best[best.length - 1];
    if (latest && daysBetween(last.date, latest) > 45) continue; // stopped: no longer a running cost
    const avg = Math.round(best.reduce((a, t) => a + t.amount, 0) / best.length);
    const known = SUB_BRANDS.test(normalise(`${last.merchant} ${last.payee || ''}`)) || last.category === 'subscriptions';
    const confidence = known || best.length >= 3 ? 'high' : 'low';
    out.push({ key, merchant: last.merchant, monthly: avg, count: best.length, lastDate: last.date, nextDate: addDays(last.date, 30), category: last.category, confidence });
  }
  return out.sort((a, b) => (a.confidence === b.confidence ? b.monthly - a.monthly : a.confidence === 'high' ? -1 : 1));
}

// ---------- SMS parsing (for the Shortcuts recipe / paste) ----------
export function parseBankSms(text) {
  const s = String(text || '').replace(/\s+/g, ' ');
  const amt = s.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i) || s.match(/([\d,]+\.\d{2})/);
  const amount = amt ? toPaise(amt[1]) : 0;
  const dir = /credited|received|deposited/i.test(s) && !/debited/i.test(s) ? 'in' : 'out';
  let merchant = '';
  const m = s.match(/(?:\bto\b(?:\s+VPA\b)?|\bat\b|\btowards\b|\bVPA\b|\bfor\b)\s+([A-Za-z0-9@._&' -]{2,40}?)(?=\s+(?:on|via|ref|upi|avl|bal|info|\(|-)|[.,]|$)/i);
  if (m) merchant = m[1].includes('@') ? merchantFromNarration(m[1]) : tidy(m[1]);
  return { amount, dir, merchant, balance: smsBalance(s) };
}

// The account balance a bank SMS states after the payment ("Avl Bal Rs.521.92", "Bal: INR 521.92",
// "available balance is ₹521.92"), or null. A currency mark must follow, so it can't take the amount.
export function smsBalance(text) {
  const m = String(text || '').match(/\b(?:avl\.?|available|a\/c|clear|total)?\s*bal(?:ance)?\b\.?\s*(?:is|:|-|of)?\s*(?:rs\.?|inr|₹)\s*(-?[\d,]+(?:\.\d{1,2})?)/i);
  return m ? toPaise(m[1]) : null;
}

// The bank says the balance is `bank`; Pocket's payments add up to `pocket`. Pocket takes the
// bank's figure (from `at` on, later entries move it) and remembers any difference as a gap:
// money in or out Pocket has no payment for. Gaps add up until they're explained.
export function noteBankBalance(settings, bank, pocket, at, via) {
  settings.bankBalance = bank; settings.bankAsOf = at;
  if (pocket == null) return null;
  const amount = (settings.bankGap?.amount || 0) + (bank - pocket);
  settings.bankGap = Math.abs(amount) >= 100 ? { amount, bank, at, via } : null;
  return settings.bankGap;
}

// A payment added to explain the gap: money in shrinks a gap of money in, and so on.
export function fillBankGap(settings, t) {
  const g = settings.bankGap;
  if (!g || t.account !== 'jupiter') return;
  const sign = t.type === 'income' || (t.type === 'settle' && t.from !== 'me') || (t.type === 'iou' && ['got', 'borrowed'].includes(t.kind)) ? 1 : -1;
  const amount = g.amount - sign * t.amount;
  settings.bankGap = Math.abs(amount) >= 100 && Math.sign(amount) === Math.sign(g.amount) ? { ...g, amount } : null;
}

export function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

// ---------- everyday payments, guessed from the weekday routine ----------
// Weekdays go: auto to the bus stop, BMTC bus, sometimes an auto or tea near the office, lunch,
// then the same in reverse. Autos are a different driver almost every time; tea and lunch are the
// same few shops. So a UPI handle paid only on one day, ₹30–250 on a weekday, is an auto ride, and
// a shop QR (or a wallet payee) paid on 3+ days, ₹200 or less a time, is tea or lunch.
const NOT_DAILY = /razorpay|\.rz\b|bajajpay|cashfree|billdesk|payu|ccavenue|gpay-|okbiz|^pg\.|@apl\b|jupiter|^bank message$|^amazon pay/;
const SHOP_QR = /^(q\d+@|paytmqr|paytm\.[sd]|bharatpe)/;
const payKey = (t) => normalise(t.payee || t.merchant);

// Every date each payee was paid on (any kind of entry, so friends paid back count as people).
export function payDays(txns) {
  const m = new Map();
  for (const t of txns) {
    const k = payKey(t);
    if (!k) continue;
    if (!m.has(k)) m.set(k, new Set());
    m.get(k).add(t.date);
  }
  return m;
}

// Amazon Pay receipts don't say who was paid, so a wallet payment is told by its amount and when
// it was paid (paidAt), around the day's bus: the bus is ₹120; an auto (₹50–70) is the ride to the
// stop just before the morning bus or home after the evening one; tea (₹40–70) falls in between.
export const ROUTINE = { bus: 12000, auto: [5000, 7000], tea: [4000, 7000] };
const anonWallet = (t) => t.type === 'expense' && t.account === 'amazon' && normalise(t.merchant) === 'amazon pay';
const hourOf = (ms) => new Date(ms).getHours();
export function walletGuess(t, txns = [], r = ROUTINE) {
  if (!anonWallet(t) || !t.date) return null;
  const wd = parseISO(t.date).getDay();
  if (wd < 1 || wd > 5) return null;
  if (t.amount === r.bus) return 'transport';
  const within = (a, [lo, hi]) => a >= lo && a <= hi;
  const auto = within(t.amount, r.auto), tea = within(t.amount, r.tea);
  if (tea && !auto) return 'food'; // under ₹50: too little for an auto
  if (!t.paidAt) return null;
  const buses = txns.filter(x => x !== t && anonWallet(x) && x.amount === r.bus && x.date === t.date && x.paidAt);
  const am = buses.find(b => hourOf(b.paidAt) < 12), pm = buses.find(b => hourOf(b.paidAt) >= 12);
  const mins = (b) => (t.paidAt - b.paidAt) / 60000;
  if (auto && am && mins(am) < 0 && mins(am) >= -60) return 'transport'; // to the stop
  if (auto && pm && mins(pm) > 0 && mins(pm) <= 150) return 'transport'; // home from the stop
  // Between the morning and evening bus (at least one of them known): tea near the office.
  if (tea && (am || pm) && (!am || mins(am) > 0) && (!pm || mins(pm) < 0)) return 'food';
  return null;
}

export function dailyGuess(t, days, txns = []) {
  if (t.type !== 'expense' || !t.date) return null;
  if (anonWallet(t)) return walletGuess(t, txns);
  const key = payKey(t);
  if (!key || NOT_DAILY.test(key)) return null;
  const n = days.get(key)?.size || 0, rupees = t.amount / 100, wd = parseISO(t.date).getDay();
  if (n >= 3 && rupees <= 200 && (SHOP_QR.test(key) || t.viaMail)) return 'food';
  if (n === 1 && wd >= 1 && wd <= 5 && rupees >= 30 && rupees <= 250) return 'transport';
  return null;
}

// ---------- corrections from the Mac (queued on the message server) ----------
// A patch is a list of ops. Only these ops exist, and each is checked before it touches data:
//   txn.put    { value: full entry }          add or replace one entry
//   txn.set    { id, set: { field: value } }  change some fields of one entry, keep the rest
//   txn.delete { id }
//   txn.ensure { value, set? }                 add value unless the same payment is there (same account,
//                                             amount and type, a day either side); with set, change those fields on it
//   settings.set { set: { key: value } }     known settings only; never the server address or key
//   rule.put   { match, category, owner? }  owner: me | shared | partner | house
//   person.put { value: { id, name, opening?, note?, openingParts? } }
//   category.set { id, set: { name?, limit? } }
//   category.put { value: { id, name, icon?, limit? } }  add a category, or rename an existing one
const TXN_TYPES = ['expense', 'income', 'topup', 'settle', 'iou'];
const LOCKED_SETTINGS = ['inboxUrl', 'inboxKey', 'lastSync', 'lastBackup'];
const LOCKED_TXN_FIELDS = ['id', 'createdAt'];
const okId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 80;
const plain = (o) => o && typeof o === 'object' && !Array.isArray(o);

export function validTxn(t) {
  return plain(t) && okId(t.id) && /^\d{4}-\d{2}-\d{2}$/.test(t.date || '') && Number.isInteger(t.amount) && t.amount >= 0 && TXN_TYPES.includes(t.type);
}

export function applyPatch(state, ops) {
  const put = new Map(), del = new Set();
  let meta = false, applied = 0, skipped = 0;
  const findTxn = (id) => state.txns.findIndex(t => t.id === id);
  for (const op of Array.isArray(ops) ? ops : []) {
    if (!plain(op)) { skipped++; continue; }
    if (op.op === 'txn.put' && validTxn(op.value)) {
      const i = findTxn(op.value.id), t = { ...op.value };
      if (i >= 0) { t.createdAt = state.txns[i].createdAt ?? t.createdAt; state.txns[i] = t; } else state.txns.push(t);
      put.set(t.id, t); del.delete(t.id); applied++;
    } else if (op.op === 'txn.ensure' && validTxn(op.value)) {
      // Adds a payment the phone may never have heard of, unless it already has it: the same
      // amount on the same account within a day either side (a late email moves the date).
      const v = op.value, day = (d) => Date.parse(d + 'T00:00:00Z');
      const i = state.txns.findIndex(t => t.id === v.id || (t.account === v.account && t.amount === v.amount && t.type === v.type && Math.abs(day(t.date) - day(v.date)) <= 864e5));
      if (i >= 0) {
        // With `set`, the copy the phone already has (from an SMS, say) gets those fields instead.
        if (!plain(op.set)) { skipped++; continue; }
        const t = { ...state.txns[i] };
        for (const [k, x] of Object.entries(op.set)) {
          if (LOCKED_TXN_FIELDS.includes(k)) continue;
          if (x === null) delete t[k]; else t[k] = x;
        }
        if (!validTxn(t)) { skipped++; continue; }
        state.txns[i] = t; put.set(t.id, t); applied++;
        continue;
      }
      state.txns.push({ ...v }); put.set(v.id, v); del.delete(v.id); applied++;
    } else if (op.op === 'txn.set' && okId(op.id) && plain(op.set)) {
      const i = findTxn(op.id);
      if (i < 0) { skipped++; continue; }
      const t = { ...state.txns[i] };
      for (const [k, v] of Object.entries(op.set)) {
        if (LOCKED_TXN_FIELDS.includes(k)) continue;
        if (v === null) delete t[k]; else t[k] = v;
      }
      if (!validTxn(t)) { skipped++; continue; }
      state.txns[i] = t; put.set(t.id, t); applied++;
    } else if (op.op === 'txn.delete' && okId(op.id)) {
      const i = findTxn(op.id);
      if (i >= 0) state.txns.splice(i, 1);
      put.delete(op.id); del.add(op.id); applied++;
    } else if (op.op === 'settings.set' && plain(op.set)) {
      for (const [k, v] of Object.entries(op.set)) {
        if (LOCKED_SETTINGS.includes(k) || !(k in DEFAULT_SETTINGS) && k !== 'removedCats') continue;
        state.settings[k] = v; meta = true;
      }
      applied++;
    } else if (op.op === 'rule.put' && typeof op.match === 'string' && op.match.trim() && typeof op.category === 'string') {
      const match = normalise(op.match);
      const rule = { match, category: op.category };
      if (['me', 'shared', 'partner', 'house'].includes(op.owner)) rule.owner = op.owner;
      const i = state.rules.findIndex(r => normalise(r.match) === match);
      if (i >= 0) state.rules[i] = rule; else state.rules.push(rule);
      // With refile, payments still waiting to be sorted that match the new rule are filed by it.
      if (op.refile === true) state.txns.forEach((t, j) => {
        if (t.type !== 'expense' || !t.needsReview || !ruleFor(`${t.merchant || ''} ${t.payee || ''} ${t.narration || ''}`, [rule])) return;
        const u = { ...t, category: rule.category }; delete u.needsReview; delete u.guess;
        if (rule.owner) u.owner = rule.owner;
        state.txns[j] = u; put.set(u.id, u);
      });
      meta = true; applied++;
    } else if (op.op === 'person.put' && plain(op.value) && okId(op.value.id) && typeof op.value.name === 'string') {
      const v = { id: op.value.id, name: op.value.name, opening: Number.isInteger(op.value.opening) ? op.value.opening : 0, note: String(op.value.note || '') };
      if (Array.isArray(op.value.openingParts)) v.openingParts = startParts(op.value.openingParts, 0).filter(x => x.label);
      const i = state.people.findIndex(p => p.id === v.id);
      if (i >= 0) state.people[i] = { ...state.people[i], ...v }; else state.people.push(v);
      meta = true; applied++;
    } else if (op.op === 'category.put' && plain(op.value) && okId(op.value.id) && typeof op.value.name === 'string' && op.value.name.trim()
      && !SYSTEM_CATEGORIES.some(c => c.id === op.value.id)) {
      const v = op.value, c = state.categories.find(x => x.id === v.id);
      const icon = typeof v.icon === 'string' && /^[a-z-]{1,20}$/.test(v.icon) ? v.icon : 'other';
      if (c) { c.name = v.name.trim(); if (v.icon) c.icon = icon; }
      else state.categories.splice(Math.max(0, state.categories.findIndex(x => x.id === 'other')), 0, { id: v.id, name: v.name.trim(), icon, limit: Number.isInteger(v.limit) && v.limit >= 0 ? v.limit : 0 });
      meta = true; applied++;
    } else if (op.op === 'category.set' && okId(op.id) && plain(op.set)) {
      const c = state.categories.find(x => x.id === op.id);
      if (!c) { skipped++; continue; }
      if (typeof op.set.name === 'string' && op.set.name.trim()) c.name = op.set.name.trim();
      if (Number.isInteger(op.set.limit) && op.set.limit >= 0) c.limit = op.set.limit;
      meta = true; applied++;
    } else skipped++;
  }
  return { put: [...put.values()], del: [...del], meta, applied, skipped };
}

// ---------- insights ----------
// Running total of spend for each day of a period (index 0 = period start).
export function cumulativeByDay(txns, period, basis) {
  const n = daysBetween(period.start, period.end) + 1;
  const daily = new Array(n).fill(0);
  for (const t of txns) {
    if (t.date < period.start || t.date > period.end) continue;
    const v = spendAmount(t, basis);
    if (v) daily[daysBetween(period.start, t.date)] += v;
  }
  let run = 0;
  return daily.map(v => (run += v));
}

// Where the money in Jupiter went in a budget month: every payment out, grouped by what it was,
// and every payment in. Spending is your share; the rest of a shared or housemate spend is money
// paid for others, which they owe back. Money moved to and from Pots is netted.
export const FLOW_OUT = ['spent', 'debts', 'others', 'lent', 'topups', 'pots'];
export function salaryFlow(txns, period) {
  const out = { spent: 0, debts: 0, others: 0, lent: 0, topups: 0, pots: 0 };
  const inn = { salary: 0, other: 0 };
  const items = { spent: [], debts: [], others: [], lent: [], topups: [] };
  for (const t of txns) {
    if (t.account !== 'jupiter' || t.date < period.start || t.date > period.end) continue;
    const pot = t.payee === 'jupiter-pot';
    if (t.type === 'income') {
      if (pot) out.pots -= t.amount;
      else if (t.category === 'salary') inn.salary += t.amount;
      else inn.other += t.amount;
    } else if (t.type === 'expense') {
      if (pot) out.pots += t.amount;
      else if (t.category === 'transfer') { out.debts += t.amount; items.debts.push(t); }
      else {
        const mine = Math.round(t.amount * shareOf(t, 'me'));
        out.spent += mine;
        if (mine) items.spent.push({ ...t, amount: mine });
        if (t.amount > mine) { out.others += t.amount - mine; items.others.push({ ...t, amount: t.amount - mine }); }
      }
    } else if (t.type === 'iou') {
      if (t.kind === 'lent') { out.lent += t.amount; items.lent.push(t); }
      else if (t.kind === 'repaid') { out.debts += t.amount; items.debts.push(t); }
      else inn.other += t.amount;
    } else if (t.type === 'settle') {
      if (t.from === 'me') { out.debts += t.amount; items.debts.push(t); } else inn.other += t.amount;
    } else if (t.type === 'topup') { out.topups += t.amount; items.topups.push(t); }
  }
  // Left of the salary: what came in (salary, money people sent back, anything taken out of Pots)
  // less everything that went out. Money put in Pots is still yours, so it isn't taken off.
  const went = out.spent + out.debts + out.others + out.lent + out.topups;
  const cameIn = inn.salary + inn.other + Math.max(0, -out.pots);
  return { out, in: inn, items, went, cameIn, left: cameIn - went };
}

// Where spend was paid from. Jupiter, the Amazon Pay balance, the friend's card, then the rest.
export const SOURCES = ['jupiter', 'amazon', 'friend', 'other'];
export function spendBySource(txns, period, basis) {
  const out = { jupiter: 0, amazon: 0, friend: 0, other: 0 };
  for (const t of txns) {
    if (t.date < period.start || t.date > period.end) continue;
    const v = spendAmount(t, basis);
    if (v) out[SOURCES.includes(t.account) ? t.account : 'other'] += v;
  }
  return out;
}

// Biggest places by spend: grouped by UPI handle when there is one, otherwise by shop name.
export function topPlaces(txns, period, basis, count = 6) {
  const map = new Map();
  for (const t of txns) {
    if (t.date < period.start || t.date > period.end) continue;
    const v = spendAmount(t, basis);
    if (!v) continue;
    const key = normalise(t.payee) || merchantKey(t.merchant) || 'unknown';
    const g = map.get(key) || { key, name: t.merchant || 'Unknown', total: 0, count: 0 };
    g.total += v; g.count++;
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, count);
}

// One category's spend in each of the given periods (oldest first if they are passed that way).
export function categoryTrend(txns, periods, basis, catId) {
  return periods.map(p => categorySpend(txns, p, basis)[catId] || 0);
}

// Round axis ticks: 0 and up to `count` clean steps that cover max.
export function niceTicks(max, count = 3) {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const out = [];
  for (let v = 0; v < max + step * 0.999; v += step) out.push(Math.round(v));
  return out;
}
