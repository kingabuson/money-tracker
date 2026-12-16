import * as db from './db.js';
import * as L from './logic.js';
import { readRows, detectColumns, toLines } from './importer.js';
import { smsDate, smsRef, smsVpa, walletMail } from './sms.js';

const { fmt, shortDate, today } = L;

// ---------- state ----------
const S = {
  txns: [], banklines: [], settings: { ...L.DEFAULT_SETTINGS }, categories: [], rules: [], subs: {}, people: [], goals: [],
  view: 'home', periodOffset: 0, filter: 'all', search: '', showCount: 120,
  lastImport: null, bankStage: null, dismissed: {},
};

const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (p, o) => fmt(p, o).replace('₹', '<span class="cur">₹</span>');
const APP_VERSION = 41; // raise with the service worker version; fixes from the Mac can require it
const icon = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const $ = (sel, root = document) => root.querySelector(sel);

async function load() {
  const [txns, banklines, settings, categories, rules, subs, lastImport, dismissed, people, goals] = await Promise.all([
    db.all('txns'), db.all('banklines'), db.getMeta('settings'), db.getMeta('categories'), db.getMeta('rules'),
    db.getMeta('subs', {}), db.getMeta('lastImport', null), db.getMeta('dismissed', {}), db.getMeta('people', []), db.getMeta('goals', []),
  ]);
  S.people = people; S.goals = goals;
  S.txns = txns; S.banklines = banklines;
  S.settings = { ...L.DEFAULT_SETTINGS, ...(settings || {}) };
  S.categories = categories || L.DEFAULT_CATEGORIES.map(c => ({ ...c }));
  // Add categories introduced in later versions without touching the user's own.
  for (const c of L.DEFAULT_CATEGORIES) if (categories && !S.categories.some(x => x.id === c.id) && !(S.settings.removedCats || []).includes(c.id)) S.categories.push({ ...c });
  S.rules = rules || L.DEFAULT_RULES.map(r => ({ ...r }));
  S.subs = subs; S.lastImport = lastImport; S.dismissed = dismissed;
  if (!settings) await saveMeta();
}
async function saveMeta() {
  await Promise.all([db.setMeta('settings', S.settings), db.setMeta('categories', S.categories), db.setMeta('rules', S.rules), db.setMeta('subs', S.subs), db.setMeta('dismissed', S.dismissed), db.setMeta('people', S.people), db.setMeta('goals', S.goals)]);
}

const allCats = () => [...S.categories, ...L.SYSTEM_CATEGORIES];
const cat = (id) => allCats().find(c => c.id === id) || { id, name: id ? id[0].toUpperCase() + id.slice(1) : 'Other', icon: 'other' };
const person = (id) => S.people.find(p => p.id === id) || { id, name: 'Someone' };
const IOU_TEXT = { lent: (p) => `Lent to ${p}`, got: (p) => `${p} paid you back`, borrowed: (p) => `Borrowed from ${p}`, repaid: (p) => `Paid ${p} back` };
const names = () => ({ me: S.settings.me || 'Me', partner: S.settings.partner || 'Partner', friend: S.settings.friend || 'Friend', house: S.settings.house || 'Housemate' });
const period = (offset = S.periodOffset) => {
  let p = L.budgetPeriod(today(), S.settings, S.txns);
  for (let i = 0; i < offset; i++) p = L.budgetPeriod(L.addDays(p.start, -1), S.settings, S.txns);
  return p;
};
const sortTxns = (list) => list.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));

// ---------- routing ----------
const TABS = ['home', 'activity', 'plan', 'bank'];
function go(view) {
  S.view = view;
  if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
  render();
  window.scrollTo({ top: 0 });
}
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && v !== S.view) { S.view = v; render(); } });

function render() {
  const main = $('#main');
  const views = { home: viewHome, activity: viewActivity, plan: viewPlan, bank: viewBank, settings: viewSettings };
  const keepScroll = main.dataset.view === S.view ? scrollY : 0;
  main.classList.toggle('enter', main.dataset.view !== S.view);
  main.innerHTML = (views[S.view] || viewHome)();
  main.dataset.view = S.view;
  if (keepScroll) scrollTo(0, keepScroll); else scrollTo(0, 0);
  for (const a of document.querySelectorAll('.tabbar [data-go]')) {
    const on = a.dataset.go === S.view;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const b = reviewCount();
  const badge = $('#bank-badge');
  if (badge) { badge.textContent = b > 99 ? '99+' : b; badge.hidden = !b; }
  afterRender();
}

function afterRender() {
  wireLineCharts();
  // Fade the edges of horizontal scrollers only when they actually overflow.
  for (const el of document.querySelectorAll('.hscroll')) {
    const update = () => {
      const over = el.scrollWidth > el.clientWidth + 2;
      el.classList.toggle('fade-l', over && el.scrollLeft > 4);
      el.classList.toggle('fade-r', over && el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
  }
}

// ---------- shared pieces ----------
function txnRow(t) {
  const n = names();
  const c = cat(t.category);
  let title = t.merchant || c.name;
  let meta = [];
  let amountCls = 'neg', sign = '−';
  if (t.type === 'income') { amountCls = 'pos'; sign = '+'; meta.push(c.name); }
  else if (t.type === 'iou') {
    title = IOU_TEXT[t.kind](person(t.person).name);
    amountCls = t.kind === 'got' || t.kind === 'borrowed' ? 'pos' : 'neutral'; sign = t.kind === 'got' || t.kind === 'borrowed' ? '+' : '';
    meta.push(t.kind === 'lent' || t.kind === 'borrowed' ? 'Loan' : 'Pay-back');
  }
  else if (t.type === 'topup') {
    amountCls = 'neutral'; sign = '';
    title = 'Amazon Pay top-up';
    meta.push(t.from === 'friend' ? `From ${n.friend}’s card · split 50/50` : t.from === 'partner' ? `${n.partner} loaded it` : 'You loaded it');
  }
  else if (t.type === 'settle') {
    amountCls = 'neutral'; sign = '';
    title = t.settle === 'friend' ? `${t.from === 'partner' ? n.partner : 'You'} paid ${n.friend} back` : t.settle === 'house' ? `Paid ${n.house}` : (t.from === 'partner' ? `${n.partner} paid you` : `You paid ${n.partner}`);
    meta.push('Settle-up');
  } else {
    if (t.merchant) meta.push(c.name);
    if (t.category === 'transfer') { amountCls = 'neutral'; sign = ''; }
  }
  if (t.type === 'expense') {
    if (t.account === 'friend') meta.push(`${n.friend}'s card`);
    else if (t.account === 'house') meta.push(`${n.house}'s bill`);
    else if (t.account === 'amazon') meta.push('Shared wallet');
    else if (t.method && L.METHODS[t.method]) meta.push(L.METHODS[t.method]);
    if (t.owner === 'shared') meta.push('Shared');
    if (t.owner === 'partner') meta.push(`For ${n.partner}`);
    if (t.owner === 'house') meta.push(`House · off the rent`);
    if (t.paidBy === 'partner' && t.account !== 'amazon') meta.push(`${n.partner} paid`);
  }
  if (t.note) meta.push(t.note);
  const ic = t.type === 'topup' ? 'transfer' : t.type === 'settle' || t.type === 'iou' ? 'settle' : c.icon;
  const tone = t.type === 'income' ? 'pos' : t.type === 'settle' || t.type === 'iou' || t.type === 'topup' || t.category === 'transfer' ? 'neutral' : 'cat';
  return `<li><button class="row" data-act="edit" data-id="${h(t.id)}">
    <span class="tile ${tone}" style="--h:${hueFor(t.category)}">${icon(ic)}</span>
    <span class="row-main"><span class="row-title">${h(title)}</span><span class="row-meta">${h(meta.join(' · '))}</span></span>
    <span class="row-end"><span class="amt ${amountCls}">${sign}${fmt(t.amount)}</span>${t.bankLine ? `<span class="ok-badge" title="In bank statement">${icon('check')}<span class="sr">Matched with bank</span></span>` : t.needsReview ? '<span class="dot-badge" title="Needs a category"><span class="sr">Needs a category</span></span>' : ''}</span>
  </button></li>`;
}

const HUES = { food: 35, groceries: 135, transport: 250, shopping: 330, bills: 85, rent: 15, subscriptions: 290, entertainment: 0, health: 160, personal: 310, gifts: 355, other: 260, family: 200, kuri: 60, salary: 150, income: 150, transfer: 240 };
function hueFor(id) {
  if (id in HUES) return HUES[id];
  let x = 0; for (const ch of String(id)) x = (x * 31 + ch.charCodeAt(0)) % 360; return x;
}

function meter(spent, limit, { label = '' } = {}) {
  const st = L.budgetState(spent, limit, S.settings.alertAt);
  const pct = limit ? Math.min(100, (spent / limit) * 100) : 0;
  return `<div class="meter ${st.level}" role="meter" aria-valuemin="0" aria-valuemax="${limit / 100}" aria-valuenow="${spent / 100}" aria-label="${h(label)}"><span style="width:${pct}%"></span></div>`;
}

function statusPill(level) {
  if (level === 'over') return `<span class="pill crit">${icon('alert')}Over</span>`;
  if (level === 'close') return `<span class="pill warn">${icon('alert')}Close</span>`;
  if (level === 'full') return `<span class="pill done">${icon('check')}Paid</span>`;
  return '';
}

function empty(iconName, title, text, action = '') {
  return `<div class="empty">${icon(iconName, 'lg')}<p class="empty-title">${h(title)}</p><p>${text}</p>${action}</div>`;
}

// ---------- HOME ----------
// The bank's balance and Pocket's payments disagree: name the difference and offer to add it.
function gapText(g) {
  return g.amount > 0 ? `${fmt(g.amount)} came into Jupiter that Pocket has no payment for` : `${fmt(-g.amount)} left Jupiter that Pocket has no payment for`;
}
function gapNote(g) {
  const when = shortDate(L.iso(new Date(g.at)));
  const how = g.via === 'sms' ? `Your bank’s message on ${when} said ${fmt(g.bank)} was left.` : `You entered ${fmt(g.bank)} on ${when}.`;
  return `<div class="hero-note gap" role="status">
    <p><b>${gapText(g)}.</b> ${how} Jupiter already shows the bank’s figure; add the payment so your spending adds up.</p>
    <div class="btn-row"><button class="btn sm" data-act="gap-add">Add it</button><button class="btn sm ghost" data-act="gap-dismiss">Ignore</button></div>
  </div>`;
}

function viewHome() {
  const n = names();
  const p = period(0);
  const basis = S.settings.budgetBasis;
  const tot = L.periodTotals(S.txns, p, basis);
  const spend = L.categorySpend(S.txns, p, basis);
  const limitTotal = S.categories.reduce((a, c) => a + (c.limit || 0), 0);
  const daysLeft = Math.max(1, L.daysBetween(today(), p.end) + 1);
  const friend = L.friendStatus(S.txns, today(), S.settings);
  const house = L.houseStatus(S.txns, S.settings);
  const wallet = L.walletStatus(S.txns, S.settings);
  const pots = L.potsStatus(S.txns, S.settings);
  const gift = L.giftStatus(S.txns, S.settings);
  const bank = L.bankStatus(S.txns, S.settings);
  const partner = L.partnerBalance(S.txns, S.settings);
  const pb = L.peopleBalances(S.txns, S.people, S.settings);
  const hour = new Date().getHours();
  const greet = hour < 5 ? 'Late night' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // Money you have: Jupiter plus the Amazon Pay balance. Pots are savings, so they're shown but
  // not counted. Bills due before the month ends are set aside first. What's left of the salary
  // is a separate figure, on the month card.
  const pool = tot.income || limitTotal;
  const have = (bank.balance ?? 0) + wallet.balance;
  const dues = (friend.dueNow > 0 && friend.dueDate <= p.end ? friend.dueNow : 0) + Math.max(0, house.owed);
  const perDay = Math.max(0, Math.floor((have - dues) / daysLeft / 100) * 100);
  const shops = sortShopsLeft();
  const walletSpent = S.txns.filter(t => t.type === 'expense' && t.account === 'amazon' && t.date >= p.start && t.date <= p.end).reduce((a, t) => a + t.amount, 0);

  // Calendar month, but the salary landed a few days before it starts: say so instead of showing 2000% of income.
  const lateSalary = p.mode !== 'salary' && !S.txns.some(t => t.category === 'salary' && t.date >= p.start && t.date <= p.end)
    ? S.txns.filter(t => t.category === 'salary' && t.date < p.start && L.daysBetween(t.date, p.start) <= 7).sort((a, b) => b.date.localeCompare(a.date))[0] : null;
  const alerts = homeAlerts(p, spend, friend, house);
  const budgetRows = S.categories.filter(c => c.id !== 'rent' && (c.limit || spend[c.id])).map(c => ({ c, s: spend[c.id] || 0 }))
    .sort((a, b) => (b.c.limit ? b.s / b.c.limit : 0) - (a.c.limit ? a.s / a.c.limit : 0) || b.s - a.s).slice(0, 5);
  const recent = sortTxns([...S.txns]).slice(0, 6);

  return `
  <header class="top">
    <div>
      <p class="eyebrow">${greet}${S.settings.me && S.settings.me !== 'Me' ? ', ' + h(S.settings.me) : ''}</p>
      <h1 class="display">${h(p.label)}</h1>
      <p class="sub">${p.mode === 'salary' ? 'Salary month' : 'Month'} · ${shortDate(p.start)} – ${shortDate(p.end)}</p>
    </div>
    <button class="icon-btn" data-go="settings" aria-label="Settings">${icon('settings')}</button>
  </header>

  <section class="hero" aria-labelledby="have-h">
    <div class="hero-top">
      <p class="hero-label" id="have-h">Money you have</p>
      <p class="hero-days">${daysLeft} day${daysLeft === 1 ? '' : 's'} left</p>
    </div>
    <p class="hero-num">${money(have)}</p>
    <p class="hero-of">${have - dues > 0 ? `About <b>${fmt(perDay)}</b> a day until ${shortDate(p.end)}` : 'Nothing spare until your next salary'}${dues ? ` · ${fmt(dues)} set aside for bills` : ''}</p>
    <div class="sources">
      <button class="source" data-act="${bank.balance == null ? 'bank-set' : 'source'}" data-f="jupiter">
        <span class="source-top">${icon('bank')}<span>Jupiter</span></span>
        <span class="source-num">${bank.balance == null ? '—' : fmt(bank.balance)}</span>
        <span class="source-sub">${bank.balance == null ? 'Add your balance' : 'See payments'}</span>
      </button>
      <button class="source" data-act="source" data-f="amazon">
        <span class="source-top">${icon('transfer')}<span>Amazon Pay</span></span>
        <span class="source-num">${fmt(wallet.balance)}</span>
        <span class="source-sub">${gift ? `Gift card ${fmt(gift)} · yours` : walletSpent ? `${fmt(walletSpent)} spent this month` : 'See payments'}</span>
      </button>
    </div>
    ${pots.balance || S.settings.potsOpening ? `<button class="hero-pots" data-go="settings">${icon('target')}<span>Jupiter Pots <b>${fmt(pots.balance)}</b></span><span class="hero-pots-note">Saved, not counted</span></button>` : ''}
    ${S.settings.bankGap ? gapNote(S.settings.bankGap) : ''}
    ${lateSalary ? `<div class="hero-note"><p>Your salary came on ${shortDate(lateSalary.date)}, just before this month, so it isn’t counted here.</p><button class="btn sm" data-act="month-salary">Count from salary day</button></div>` : ''}
  </section>

  <div class="quick">
    <button class="quick-btn" data-act="source" data-f="all">${icon('activity')}<span>Payments</span></button>
    ${shops ? `<button class="quick-btn" data-act="sort-start">${icon('sparkles')}<span>Sort</span><span class="quick-badge">${shops} shop${shops > 1 ? 's' : ''}</span></button>` : ''}
  </div>

  <section class="card pad month" aria-labelledby="month-h">
    <div class="month-top"><h2 id="month-h">${basis === 'mine' ? 'You’ve spent' : 'You both spent'}</h2><p class="month-num">${fmt(tot.spent)}</p></div>
    ${monthLeft(p, tot, pool)}
    <button class="link month-link" data-go="plan">See where it went</button>
  </section>

  ${alerts.length ? `<section class="alerts" aria-label="Alerts"><ul role="list">${alerts.join('')}</ul></section>` : ''}

  <section aria-labelledby="bal-h">
    <div class="sec-head"><h2 id="bal-h">Who owes what</h2></div>
    <div class="hscroll balances">
      <button class="bal" data-act="friend-detail">
        <span class="bal-top">${icon('card')}<span>${h(n.friend)}’s card</span></span>
        <span class="bal-num">${fmt(friend.total)}</span>
        <span class="bal-sub">${friend.total <= 0 ? 'All paid back' : friend.dueNow > 0 ? `${fmt(friend.dueNow)} due ${shortDate(friend.dueDate)}` : `Bill on ${shortDate(friend.nextBill)}`}</span>
      </button>
      <button class="bal" data-act="house-detail">
        <span class="bal-top">${icon('rent')}<span>${h(n.house)}</span></span>
        <span class="bal-num ${house.owed < 0 ? 'pos' : ''}">${fmt(Math.abs(house.owed))}</span>
        <span class="bal-sub">${house.owed > 0 ? 'You owe' : house.owed < 0 ? `${h(n.house)} owes you` : 'Settled'}${house.open.length ? ` · ${house.open.length} bill${house.open.length > 1 ? 's' : ''} open` : ''}</span>
      </button>
      <button class="bal" data-act="partner-detail">
        <span class="bal-top">${icon('users')}<span>${h(n.partner)}</span></span>
        <span class="bal-num ${partner > 0 ? 'pos' : ''}">${fmt(Math.abs(partner))}</span>
        <span class="bal-sub">${partner > 0 ? `${h(n.partner)} owes you` : partner < 0 ? `You owe ${h(n.partner)}` : 'All square'}</span>
      </button>
      ${S.people.map(pp => { const b = pb[pp.id] || 0; return `<button class="bal" data-act="person" data-id="${h(pp.id)}">
        <span class="bal-top">${icon('person')}<span>${h(pp.name)}</span></span>
        <span class="bal-num ${b > 0 ? 'pos' : ''}">${fmt(Math.abs(b))}</span>
        <span class="bal-sub">${b > 0 ? 'Owes you' : b < 0 ? 'You owe' : 'Settled'}</span></button>`; }).join('')}
      <button class="bal add" data-act="person-new">${icon('plus')}<span>Add person</span></button>
    </div>
  </section>

  <section aria-labelledby="bud-h">
    <div class="sec-head"><h2 id="bud-h">Budgets</h2><button class="link" data-go="plan">See all</button></div>
    <ul class="card list-meters" role="list">${rentRow(p)}${budgetRows.map(({ c, s }) => budgetRow(c, s)).join('')}</ul>
    ${budgetRows.length ? ''
      : `<div class="card">${empty('target', 'No limits yet', 'Set a monthly limit per category and you’ll get a heads-up at ' + S.settings.alertAt + '% and when you go over.', '<button class="btn" data-go="plan">Set limits</button>')}</div>`}
  </section>

  <section aria-labelledby="rec-h">
    <div class="sec-head"><h2 id="rec-h">Recent</h2>${recent.length ? '<button class="link" data-go="activity">See all</button>' : ''}</div>
    ${recent.length ? `<ul class="card rows" role="list">${recent.map(txnRow).join('')}</ul>` : `<div class="card">${empty('sparkles', 'Nothing here yet', 'Tap <b>+</b> to add your first spend, or import your Jupiter statement from the Bank tab.')}</div>`}
  </section>`;
}

// What's left of the salary: the salary (plus money people sent back) less everything that went
// out of Jupiter this month: spending, the chit fund, loan payments, money lent, things paid for
// others. Money put in Pots still counts as yours. The bar is how much of it has gone.
function monthLeft(p, tot, pool) {
  const f = L.salaryFlow(S.txns, p);
  if (f.in.salary) {
    const used = Math.min(f.went, f.cameIn), level = f.left <= 0 ? 'over' : used >= f.cameIn * S.settings.alertAt / 100 ? 'close' : 'ok';
    return `<div class="meter ${level}" aria-hidden="true"><span style="width:${Math.min(100, (used / f.cameIn) * 100)}%"></span></div>
    <p class="month-of">${f.left >= 0 ? `<b>${fmt(f.left)}</b> left of your salary` : `<b>${fmt(-f.left)}</b> more than your salary went out`} · ${fmt(f.went)} went out</p>`;
  }
  if (!pool) return '<p class="month-of">Add your salary or set limits to compare.</p>';
  return `<div class="meter ${tot.spent > pool ? 'over' : tot.spent >= pool * S.settings.alertAt / 100 ? 'close' : 'ok'}" aria-hidden="true"><span style="width:${Math.min(100, (tot.spent / pool) * 100)}%"></span></div>
    <p class="month-of">${tot.spent > pool ? `${fmt(tot.spent - pool)} more than` : `${fmt(pool - tot.spent)} left of`} your limits · ${fmt(pool)}</p>`;
}

// "Where your salary went": a ring of everything that left Jupiter this month. Every spending
// category is its own part, in the same colour as its tile everywhere else in the app (so a
// category keeps its colour whatever else is on the ring). Money that left without being spent
// (loans and debts, things paid for others, money lent, top-ups) is in greys, then what's left.
const FLOW_META = {
  debts: { l: 'Loans and debts paid' },
  others: { l: 'Paid for others', d: 'They owe it back.' },
  lent: { l: 'Lent' },
  topups: { l: 'Amazon Pay top-ups' },
};
function flowWho(t) {
  const n = names();
  if (t.type === 'iou') return person(t.person).name;
  if (t.type === 'settle') return t.settle === 'friend' ? `${n.friend}’s card` : t.settle === 'house' ? n.house : t.settle === 'partner' ? n.partner : 'Someone';
  if (t.owner === 'house') return n.house;
  if (t.owner === 'shared' || t.owner === 'partner') return n.partner;
  return t.merchant || 'Other';
}
function flowTop(items) {
  const m = new Map();
  for (const t of items) { const k = flowWho(t); m.set(k, (m.get(k) || 0) + t.amount); }
  const list = [...m].sort((a, b) => b[1] - a[1]);
  return list.slice(0, 3).map(([k, v]) => `${h(k)} ${fmt(v)}`).join(' · ') + (list.length > 3 ? ` · ${list.length - 3} more` : '');
}
function whereSalaryWent(p) {
  const f = L.salaryFlow(S.txns, p);
  if (!f.in.salary) return '';
  const moves = Object.entries(FLOW_META).map(([k, m]) => ({ k, ...m, v: f.out[k], d: flowTop(f.items[k]) || m.d || '' })).filter(x => x.v > 0);
  const byCat = new Map();
  for (const t of f.items.spent) { const k = t.needsReview ? 'unsorted' : t.category || 'other'; byCat.set(k, (byCat.get(k) || 0) + t.amount); }
  const cats = [...byCat].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k: 'cat:' + k, l: k === 'unsorted' ? 'Not sorted yet' : cat(k).name, v,
    tone: k === 'unsorted' ? 'un' : `c" style="--h:${hueFor(k)}`, d: k === 'unsorted' ? 'Payments not given a category yet.' : '' }));
  const parts = [...cats, ...moves.map((x, i) => ({ ...x, tone: 'g' + (i + 1) }))];
  if (f.left > 0) parts.push({ k: 'left', l: 'Left', v: f.left, tone: 'left', d: f.out.pots > 0 ? `Includes ${fmt(f.out.pots)} moved into Pots.` : 'Still yours.' });
  const total = parts.reduce((a, x) => a + x.v, 0);
  const R = 52, C = 2 * Math.PI * R, gap = parts.length > 1 ? 2 : 0;
  let at = 0;
  const arcs = parts.map(x => {
    const len = Math.max(0.5, (x.v / total) * C - gap);
    const arc = `<circle class="ring-arc t-${x.tone}" r="${R}" cx="70" cy="70" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}"><title>${h(x.l)}: ${fmt(x.v)} (${share(x.v, total)}%)</title></circle>`;
    at += (x.v / total) * C;
    return arc;
  }).join('');
  const row = (x) => `<li><i class="sw t-${x.tone}" aria-hidden="true"></i><span class="fl-main"><span class="fl-top"><span class="fl-l">${h(x.l)}</span><span class="fl-v">${fmt(x.v)}</span></span>${x.d ? `<span class="fl-d">${x.d}</span>` : ''}</span></li>`;
  const spentParts = parts.filter(x => x.k.startsWith('cat:')), moveParts = parts.filter(x => x.k in FLOW_META), leftPart = parts.find(x => x.k === 'left');
  const extra = [f.in.other ? `${fmt(f.in.other)} people sent you` : '', f.out.pots < 0 ? `${fmt(-f.out.pots)} taken from Pots` : ''].filter(Boolean);
  return `<section class="card pad" aria-labelledby="sal-h">
    <div class="viz-head"><h2 id="sal-h" class="card-h">Where your salary went</h2><span class="viz-fig">${fmt(f.in.salary)}</span></div>
    <p class="viz-sub">Everything that left Jupiter this month${extra.length ? `, paid from your salary and ${extra.join(' and ')}` : ''}.</p>
    <div class="ring-wrap">
      <svg class="ring" viewBox="0 0 140 140" role="img" aria-label="${h(parts.map(x => `${x.l} ${fmt(x.v)}`).join('; '))}">
        <g transform="rotate(-90 70 70)">${arcs}</g>
        <text x="70" y="66" class="ring-num">${h(fmt(Math.max(0, f.left), { compact: true }))}</text>
        <text x="70" y="84" class="ring-cap">${f.left >= 0 ? 'left' : 'over'}</text>
      </svg>
    </div>
    ${spentParts.length ? `<h3 class="fl-h"><span>Spent on</span><span>${fmt(f.out.spent)}</span></h3><ul class="flow-legend" role="list">${spentParts.map(row).join('')}</ul>` : ''}
    ${moveParts.length ? `<h3 class="fl-h"><span>Other money out</span><span>${fmt(moveParts.reduce((a, x) => a + x.v, 0))}</span></h3><ul class="flow-legend" role="list">${moveParts.map(row).join('')}</ul>` : ''}
    ${leftPart ? `<ul class="flow-legend fl-left" role="list">${row(leftPart)}</ul>` : ''}
    ${f.left < 0 ? `<p class="viz-note">${fmt(-f.left)} more went out than came in. It came from money already in Jupiter before this month.</p>` : ''}
  </section>`;
}

function budgetRow(c, s) {
  const st = L.budgetState(s, c.limit, S.settings.alertAt);
  return `<li><button class="mrow" data-act="limit" data-cat="${h(c.id)}">
    <span class="tile cat sm" style="--h:${hueFor(c.id)}">${icon(c.icon)}</span>
    <span class="mrow-main">
      <span class="mrow-top"><span class="mrow-name">${h(c.name)}</span><span class="mrow-fig">${fmt(s)}${c.limit ? `<span class="of"> / ${fmt(c.limit)}</span>` : ''}</span></span>
      ${c.limit ? meter(s, c.limit, { label: c.name }) : '<span class="mrow-nolimit">No limit · tap to set</span>'}
      ${c.limit && st.level !== 'ok' ? `<span class="mrow-state">${statusPill(st.level)}<span>${st.level === 'over' ? `${fmt(s - c.limit)} over` : st.level === 'full' ? '' : `${fmt(c.limit - s)} left`}</span></span>` : ''}
    </span></button></li>`;
}

// Rent is paid to the housemate a month late, so the row says whether this month's payment has
// gone out, and what the housemate's balance will change about it. Tapping it opens the housemate.
function rentRow(p) {
  const n = names(), r = L.rentStatus(S.txns, p), owed = L.houseStatus(S.txns, S.settings).owed;
  const note = r.paid ? `Paid ${h(n.house)} on ${shortDate(r.last)}`
    : owed < 0 ? `${h(n.house)} owes you ${fmt(-owed)}. It comes off the rent.`
    : owed > 0 ? `${fmt(owed)} to pay ${h(n.house)}.` : `Pay ${h(n.house)} when the bill comes.`;
  return `<li><button class="mrow" data-act="house-detail">
    <span class="tile cat sm" style="--h:${hueFor('rent')}">${icon(cat('rent').icon)}</span>
    <span class="mrow-main">
      <span class="mrow-top"><span class="mrow-name">Rent this month</span>${r.paid ? `<span class="mrow-fig">${fmt(r.amount)}</span>${statusPill('full')}` : `<span class="pill warn">${icon('alert')}Not paid</span>`}</span>
      <span class="mrow-note">${note}</span>
    </span></button></li>`;
}

function homeAlerts(p, spend, friend, house) {
  const n = names();
  const out = [];
  const key = (k) => `${p.start}:${k}`;
  for (const c of S.categories) {
    if (!c.limit) continue;
    const s = spend[c.id] || 0;
    const st = L.budgetState(s, c.limit, S.settings.alertAt);
    if (st.level === 'none' || st.level === 'ok' || st.level === 'full' || S.dismissed[key(c.id + st.level)]) continue;
    const msg = st.level === 'over' ? `<b>${h(c.name)}</b> is over its limit by ${fmt(s - c.limit)}.` : `<b>${h(c.name)}</b> is at ${Math.round(st.ratio * 100)}%: ${fmt(c.limit - s)} left this month.`;
    out.push(alertItem(st.level === 'over' ? 'crit' : 'warn', msg, key(c.id + st.level)));
  }
  if (friend.dueNow > 0) {
    const k = `friend:${friend.dueDate}`;
    if (!S.dismissed[k]) out.push(alertItem(friend.overdue ? 'crit' : 'info', `${fmt(friend.dueNow)} on ${h(n.friend)}’s card is ${friend.overdue ? 'overdue since' : 'due by'} ${shortDate(friend.dueDate)}.`, k, `<button class="link" data-act="settle" data-kind="friend">Paid back</button>`));
  }
  if (house.open.length) {
    const k = `house:${house.open.map(b => b.id).join(',')}`;
    if (!S.dismissed[k]) out.push(alertItem('info', `${house.open.map(b => h(b.note || shortDate(b.date))).join(' + ')} still open with ${h(n.house)}: ${fmt(house.owed)} to pay.`, k, `<button class="link" data-act="house-detail">Details</button>`));
  }
  const rc = reviewCount();
  if (rc) out.push(alertItem('info', `${rc} bank line${rc > 1 ? 's need' : ' needs'} a category.`, null, `<button class="link" data-act="sort-start">Sort out</button>`));
  const lb = S.settings.lastBackup;
  if (S.txns.length > 10 && (!lb || L.daysBetween(lb.slice(0, 10), today()) > 14)) {
    const k = `backup:${today().slice(0, 7)}`;
    if (!S.dismissed[k]) out.push(alertItem('info', lb ? `Last backup was ${L.daysBetween(lb.slice(0, 10), today())} days ago.` : 'You haven’t made a backup yet. Your data lives only on this phone.', k, `<button class="link" data-act="export">Back up</button>`));
  }
  return out;
}

function alertItem(level, html, dismissKey, action = '') {
  const ic = level === 'crit' || level === 'warn' ? 'alert' : 'info';
  return `<li class="alert ${level}">${icon(ic)}<p>${html}</p><span class="alert-act">${action}${dismissKey ? `<button class="icon-btn sm" data-act="dismiss" data-key="${h(dismissKey)}" aria-label="Dismiss">${icon('x')}</button>` : ''}</span></li>`;
}

function reviewCount() { return S.txns.filter(t => t.needsReview).length; }

// ---------- ACTIVITY ----------
function filteredTxns() {
  const q = L.normalise(S.search);
  const f = S.filter;
  return sortTxns(S.txns.filter(t => {
    if (f === 'jupiter' && t.account !== 'jupiter') return false;
    if (f === 'friend' && !(t.account === 'friend' || (t.type === 'settle' && t.settle === 'friend'))) return false; // card top-ups carry account 'friend'
    if (f === 'house' && !(t.account === 'house' || t.owner === 'house' || (t.type === 'settle' && t.settle === 'house'))) return false;
    if (f === 'amazon' && !(t.account === 'amazon' || t.type === 'topup' || t.method === 'amazonupi')) return false;
    if (f === 'shared' && !(t.owner === 'shared' || t.paidBy === 'partner' || (t.type === 'settle' && t.settle === 'partner'))) return false;
    if (f === 'review' && !t.needsReview) return false;
    if (f.startsWith('cat:') && t.category !== f.slice(4)) return false;
    if (f === 'income' && t.type !== 'income') return false;
    if (f === 'people' && t.type !== 'iou') return false;
    if (q) {
      const hay = L.normalise([t.merchant, t.note, cat(t.category).name, t.narration, t.person ? person(t.person).name : '', (t.amount / 100).toString()].join(' '));
      if (!hay.includes(q)) return false;
    }
    return true;
  }));
}

function viewActivity() {
  const n = names();
  const list = filteredTxns();
  const shown = list.slice(0, S.showCount);
  const groups = [];
  for (const t of shown) {
    const g = groups.at(-1);
    if (g && g.date === t.date) g.items.push(t); else groups.push({ date: t.date, items: [t] });
  }
  const chips = [['all', 'All'], ['jupiter', 'Jupiter'], ['friend', `${n.friend}’s card`], ['house', n.house], ['shared', n.partner], ['amazon', 'Amazon Pay'], ['people', 'People'], ['income', 'Income'], ['review', 'Needs review']];
  return `
  <header class="top"><div><h1 class="display">Activity</h1><p class="sub">${list.length} entr${list.length === 1 ? 'y' : 'ies'}</p></div></header>
  <div class="search">${icon('search')}<input type="search" id="search" placeholder="Search merchant, note, amount" value="${h(S.search)}" aria-label="Search activity" enterkeyhint="search"></div>
  <div class="hscroll chips" role="group" aria-label="Filter">
    ${S.filter.startsWith('cat:') ? `<button class="chip on" data-act="filter" data-f="all" aria-pressed="true" data-text="${h(cat(S.filter.slice(4)).name)} ✕" aria-label="${h(cat(S.filter.slice(4)).name)}: clear filter">${h(cat(S.filter.slice(4)).name)} ✕</button>` : ''}
    ${chips.map(([k, l]) => `<button class="chip ${S.filter === k ? 'on' : ''}" data-act="filter" data-f="${k}" aria-pressed="${S.filter === k}" data-text="${h(l)}">${h(l)}</button>`).join('')}
  </div>
  ${S.filter === 'review' && list.length ? `<button class="btn wide sort-cta" data-act="sort-start">${icon('sparkles')}<span>Sort them one shop at a time</span></button>` : ''}
  ${groups.length ? groups.map(g => {
    const dayOut = g.items.reduce((a, t) => a + L.spendAmount(t, S.settings.budgetBasis), 0);
    return `<section class="day"><h2 class="day-h"><span>${L.dayLabel(g.date)}</span>${dayOut ? `<span class="day-t">${fmt(dayOut)}</span>` : ''}</h2><ul class="card rows" role="list">${g.items.map(txnRow).join('')}</ul></section>`;
  }).join('') : `<div class="card">${empty('search', 'No matches', S.search || S.filter !== 'all' ? 'Try another filter or search.' : 'Add a spend with the + button.')}</div>`}
  ${list.length > shown.length ? `<button class="btn ghost wide" data-act="more">Show more (${list.length - shown.length})</button>` : ''}`;
}

// ---------- PLAN ----------
function viewPlan() {
  const p = period();
  const basis = S.settings.budgetBasis;
  const spend = L.categorySpend(S.txns, p, basis);
  const tot = L.periodTotals(S.txns, p, basis);
  const periods = L.previousPeriods(period(0), S.settings, S.txns, 6).reverse();
  const series = periods.map(pp => ({ p: pp, ...L.periodTotals(S.txns, pp, basis) }));
  const max = Math.max(1, ...series.map(s => Math.max(s.income, s.spent)));
  const cats = S.categories.map(c => ({ c, s: spend[c.id] || 0 })).sort((a, b) => (b.c.limit ? 1 : 0) - (a.c.limit ? 1 : 0) || b.s - a.s);
  const limitTotal = S.categories.reduce((a, c) => a + (c.limit || 0), 0);
  const recurring = recurringList();
  const confirmed = recurring.filter(r => S.subs[r.key] === 'yes');
  const pending = recurring.filter(r => !S.subs[r.key]);
  const subTotal = confirmed.reduce((a, r) => a + r.monthly, 0);
  const savedPct = tot.income ? Math.round((tot.saved / tot.income) * 100) : null;
  const selIdx = series.findIndex(s => s.p.start === p.start);
  const prevP = L.budgetPeriod(L.addDays(p.start, -1), S.settings, S.txns);

  return `
  <header class="top"><div><h1 class="display">Insights</h1><p class="sub">${basis === 'mine' ? 'Your share of spends' : 'Everything you both spend'}</p></div></header>

  <div class="period-switch" role="group" aria-label="Choose month">
    <button class="icon-btn" data-act="period" data-d="1" aria-label="Previous month">${icon('chev-l')}</button>
    <div><p class="ps-label">${h(p.label)}</p><p class="ps-sub">${shortDate(p.start)} – ${shortDate(p.end)}</p></div>
    <button class="icon-btn" data-act="period" data-d="-1" aria-label="Next month" ${S.periodOffset === 0 ? 'disabled' : ''}>${icon('chev-r')}</button>
  </div>

  ${whereSalaryWent(p)}
  ${whereItWent(spend, tot.spent)}
  ${dayByDay(p, prevP, tot.income)}
  ${paidFrom(L.spendBySource(S.txns, p, basis))}

  <section class="card pad" aria-labelledby="ivs-h">
    <h2 id="ivs-h" class="card-h">Income vs spend</h2>
    <dl class="kpis light">
      <div><dt>Income</dt><dd>${fmt(tot.income, { compact: true })}</dd></div>
      <div><dt>Spent</dt><dd>${fmt(tot.spent, { compact: true })}</dd></div>
      <div><dt>Saved</dt><dd class="${savedPct !== null && tot.saved < 0 ? 'neg' : ''}">${savedPct === null ? '—' : savedPct + '%'}</dd></div>
    </dl>
    <div class="legend" aria-hidden="true"><span><i class="sw s1"></i>Income</span><span><i class="sw s2"></i>Spent</span></div>
    <div class="bars" role="group" aria-label="Income and spend, last six months">
      ${series.map((s, i) => `<button class="bar-g ${i === selIdx ? 'on' : ''}" data-act="period-pick" data-start="${s.p.start}" aria-label="${h(s.p.label)}: income ${fmt(s.income)}, spent ${fmt(s.spent)}">
        <span class="bar-pair"><span class="bar s1" style="height:${(s.income / max) * 100}%"></span><span class="bar s2" style="height:${(s.spent / max) * 100}%"></span></span>
        <span class="bar-x">${h(s.p.label.slice(0, 3))}</span></button>`).join('')}
    </div>
    <details class="table-view"><summary>Show as table</summary>
      <table><thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Spent</th><th scope="col">Saved</th></tr></thead>
      <tbody>${series.map(s => `<tr><th scope="row">${h(s.p.label)}</th><td>${fmt(s.income)}</td><td>${fmt(s.spent)}</td><td>${fmt(s.saved)}</td></tr>`).join('')}</tbody></table>
    </details>
  </section>

  ${topPlacesCard(L.topPlaces(S.txns, p, basis, 6))}

  <section aria-labelledby="lim-h">
    <div class="sec-head"><h2 id="lim-h">Budgets</h2><span class="sec-note">${limitTotal ? `${fmt(cats.reduce((a, { c, s }) => a + (c.limit ? s : 0), 0))} of ${fmt(limitTotal)} in limits` : 'Tap a category to set a limit'}</span></div>
    ${(() => {
      const rest = cats.filter(({ c }) => c.id !== 'rent');
      const live = rest.filter(({ c, s }) => c.limit || s), idle = rest.filter(({ c, s }) => !c.limit && !s);
      return `<ul class="card list-meters" role="list">${rentRow(p)}${live.map(({ c, s }) => budgetRow(c, s)).join('')}</ul>
      ${idle.length ? `<details class="card more-cats"><summary>${idle.length} categor${idle.length > 1 ? 'ies' : 'y'} with nothing this month</summary><ul class="list-meters" role="list">${idle.map(({ c, s }) => budgetRow(c, s)).join('')}</ul></details>` : ''}`;
    })()}
  </section>

  <section aria-labelledby="goal-h">
    <div class="sec-head"><h2 id="goal-h">Goals</h2><button class="link" data-act="goal-new">New goal</button></div>
    ${S.goals.length ? `<ul class="card list-meters" role="list">${S.goals.map(g => { const pr = L.goalProgress(g); return `<li><button class="mrow" data-act="goal" data-id="${h(g.id)}">
      <span class="tile cat sm" style="--h:${hueFor(g.id)}">${icon('target')}</span>
      <span class="mrow-main"><span class="mrow-top"><span class="mrow-name">${h(g.name)}</span><span class="mrow-fig">${fmt(pr.saved, { compact: true })}<span class="of"> / ${fmt(g.target, { compact: true })}</span></span></span>
      <span class="meter goal"><span style="width:${pr.ratio * 100}%"></span></span>
      <span class="mrow-nolimit">${pr.left ? `${fmt(pr.left)} to go${g.by ? ` · by ${shortDate(g.by)}${monthsTo(g.by) > 0 ? ` · ${fmt(Math.ceil(pr.left / monthsTo(g.by) / 100) * 100)}/mo` : ''}` : ''}` : 'Done'}</span></span></button></li>`; }).join('')}</ul>`
      : `<div class="card">${empty('target', 'Plan for big things', 'Home advance, a scooter, paying someone back: set a target and track what you put aside.', '<button class="btn" data-act="goal-new">New goal</button>')}</div>`}
  </section>

  <section aria-labelledby="sub-h">
    <div class="sec-head"><h2 id="sub-h">Subscriptions</h2><span class="sec-note">${confirmed.length ? `${fmt(subTotal)} / month` : ''}</span></div>
    ${confirmed.length ? `<ul class="card rows" role="list">${confirmed.map(r => subRow(r, true)).join('')}</ul>` : ''}
    ${(() => {
      const hi = pending.filter(r => r.confidence === 'high'), lo = pending.filter(r => r.confidence !== 'high');
      return `${hi.length ? `<p class="hint">${hi.length} likely subscription${hi.length > 1 ? 's' : ''}. Keep the real ones:</p><ul class="card rows" role="list">${hi.map(r => subRow(r, false)).join('')}</ul>` : ''}
      ${lo.length ? `<details class="card more-cats"><summary>${lo.length} other repeat payment${lo.length > 1 ? 's' : ''} to check</summary><ul class="rows" role="list">${lo.map(r => subRow(r, false)).join('')}</ul></details>` : ''}`;
    })()}
    ${!recurring.length ? `<div class="card">${empty('subscriptions', 'None found yet', 'Monthly repeats show up here once there are two or more months of data. Import your statement to find them faster.')}</div>` : ''}
  </section>`;
}

// ---------- insights: charts ----------
// Built to the dataviz method: one axis, thin marks, a legend for two or more series, values
// in the readout and a table view, validated categorical slots (--s1..--s4) for sources.
const tickFmt = (p) => { const v = p / 100; return v >= 1e5 ? `₹${+(v / 1e5).toFixed(1)}L` : v >= 1000 ? `₹${+(v / 1000).toFixed(v >= 1e4 ? 0 : 1)}K` : `₹${Math.round(v)}`; };
const share = (v, tot) => tot ? Math.round((v / tot) * 100) : 0;

function whereItWent(spend, total) {
  const p = period();
  const unsorted = S.txns.filter(t => t.needsReview && t.date >= p.start && t.date <= p.end).reduce((a, t) => a + L.spendAmount(t, S.settings.budgetBasis), 0);
  const rows = Object.entries(spend).filter(([, v]) => v > 0).map(([id, v]) => ({ c: cat(id), v })).sort((a, b) => b.v - a.v);
  if (!rows.length) return '';
  const max = rows[0].v;
  return `<section class="card pad" aria-labelledby="where-h">
    <div class="viz-head"><h2 id="where-h" class="card-h">Where it went</h2><span class="viz-fig">${fmt(total)}</span></div>
    <p class="viz-sub">By category. Tap one to see its months.</p>
    ${unsorted ? `<p class="viz-note">${fmt(unsorted)} of this is in Other because it isn’t sorted yet. <button class="link" data-act="sort-start">Sort now</button></p>` : ''}
    <ul class="rank" role="list">${rows.map(({ c, v }) => `<li><button class="rank-row" data-act="cat" data-id="${h(c.id)}" aria-label="${h(c.name)}: ${fmt(v)}, ${share(v, total)}% of spend">
      <span class="tile cat sm" style="--h:${hueFor(c.id)}" aria-hidden="true">${icon(c.icon)}</span>
      <span class="rank-main"><span class="rank-top"><span class="rank-name">${h(c.name)}</span><span class="rank-fig">${fmt(v)}</span></span>
      <span class="rank-track" aria-hidden="true"><span class="rank-bar" style="inline-size:${Math.max(1.5, (v / max) * 100)}%"></span><span class="rank-pct">${share(v, total)}%</span></span></span>
    </button></li>`).join('')}</ul>
  </section>`;
}

// Running total through the salary month, against the month before, with income as a reference line.
function dayByDay(p, prevP, income) {
  const basis = S.settings.budgetBasis;
  const cur = L.cumulativeByDay(S.txns, p, basis), prev = L.cumulativeByDay(S.txns, prevP, basis);
  const isNow = today() >= p.start && today() <= p.end;
  const upto = isNow ? L.daysBetween(p.start, today()) : cur.length - 1;
  const shown = cur.slice(0, upto + 1);
  if (!shown.at(-1) && !prev.at(-1)) return '';
  const n = Math.max(cur.length, prev.length, 2);
  const W = 320, H = 172, l = 44, r = 10, t = 16, b = 24;
  const top = L.niceTicks(Math.max(1, ...shown, ...prev, income || 0), 4).at(-1);
  const x = (i) => +(l + (i / (n - 1)) * (W - l - r)).toFixed(1);
  const y = (v) => +(t + (1 - v / top) * (H - t - b)).toFixed(1);
  const line = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
  const area = `${line(shown)}L${x(shown.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const ticks = L.niceTicks(top, 4);
  const dateAt = (i) => L.addDays(p.start, i);
  const xLabels = [0, Math.round((n - 1) / 2), n - 1];
  const data = { cur: shown, prev, start: p.start, prevStart: prevP.start, n, l, r, W, now: isNow };
  const weekRows = [...new Set([...Array.from({ length: Math.floor((n - 1) / 7) }, (_, k) => (k + 1) * 7 - 1), upto])].filter(i => i <= Math.max(upto, prev.length - 1)).sort((a, c) => a - c);
  return `<section class="card pad" aria-labelledby="dbd-h">
    <div class="viz-head"><h2 id="dbd-h" class="card-h">Day by day</h2></div>
    <p class="viz-read" aria-live="polite" data-default></p>
    <div class="legend" aria-hidden="true"><span><i class="lk s1"></i>${isNow ? 'This month' : h(p.label)}</span><span><i class="lk prev"></i>${h(prevP.label)}</span>${income ? '<span><i class="lk ref"></i>Income</span>' : ''}</div>
    <div class="viz-line" tabindex="0" role="group" aria-label="Running spend by day. Use the arrow keys to move through the days." data-viz='${h(JSON.stringify(data))}'>
      <svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
        ${ticks.map(v => `<line class="grid" x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${l - 6}" y="${y(v) + 3.5}" text-anchor="end">${tickFmt(v)}</text>`).join('')}
        ${xLabels.map((i, k) => `<text class="tick" x="${x(i)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}">${h(shortDate(dateAt(i)))}</text>`).join('')}
        ${income && income <= top ? `<line class="ref" x1="${l}" x2="${W - r}" y1="${y(income)}" y2="${y(income)}"/><text class="ref-t" x="${l + 4}" y="${y(income) - 5}">Income ${h(tickFmt(income))}</text>` : ''}
        <path class="prev" d="${line(prev)}"/>
        <path class="wash" d="${area}"/>
        <path class="cur" d="${line(shown)}"/>
        <line class="cross" x1="0" x2="0" y1="${t}" y2="${H - b}"/>
        <circle class="dot prev-dot" r="4" cx="-20" cy="-20"/>
        <circle class="dot cur-dot" r="4" cx="${x(shown.length - 1)}" cy="${y(shown.at(-1))}"/>
      </svg>
    </div>
    <details class="table-view"><summary>Show as table</summary>
      <table><thead><tr><th scope="col">Day</th><th scope="col">${isNow ? 'This month' : h(p.label)}</th><th scope="col">${h(prevP.label)}</th></tr></thead>
      <tbody>${weekRows.map(i => `<tr><th scope="row">${h(shortDate(dateAt(i)))}</th><td>${i <= upto ? fmt(cur[i]) : '—'}</td><td>${i < prev.length ? fmt(prev[i]) : '—'}</td></tr>`).join('')}</tbody></table>
    </details>
  </section>`;
}

// Crosshair and readout for the day-by-day chart: pointer, touch and arrow keys.
function wireLineCharts() {
  for (const box of document.querySelectorAll('.viz-line')) {
    const d = JSON.parse(box.dataset.viz);
    const svg = box.querySelector('svg'), card = box.closest('section');
    const read = card.querySelector('.viz-read'), cross = svg.querySelector('.cross');
    const cd = svg.querySelector('.cur-dot'), pd = svg.querySelector('.prev-dot');
    const W = d.W;
    const xs = (i) => d.l + (i / (d.n - 1)) * (W - d.l - d.r);
    const yOf = (path, i) => { const seg = path.getAttribute('d').split(/[ML]/).filter(Boolean)[i]; return seg ? Number(seg.split(',')[1]) : null; };
    const curP = svg.querySelector('path.cur'), prevP = svg.querySelector('path.prev');
    const last = d.cur.length - 1;
    const show = (i, active) => {
      i = Math.max(0, Math.min(d.n - 1, i));
      const ci = Math.min(i, last);
      const date = L.addDays(d.start, i);
      const cv = i <= last ? d.cur[i] : null, pv = i < d.prev.length ? d.prev[i] : null;
      cross.setAttribute('x1', xs(i)); cross.setAttribute('x2', xs(i)); cross.classList.toggle('on', active);
      cd.setAttribute('cx', xs(ci)); cd.setAttribute('cy', yOf(curP, ci));
      if (pv != null && active) { pd.setAttribute('cx', xs(i)); pd.setAttribute('cy', yOf(prevP, i)); } else { pd.setAttribute('cx', -20); }
      read.replaceChildren();
      const strong = document.createElement('b'); strong.textContent = fmt(cv ?? d.cur[last]);
      const by = document.createElement('span'); by.textContent = ` spent by ${shortDate(i <= last ? date : L.addDays(d.start, last))}`;
      read.append(strong, by);
      if (pv != null) { const sub = document.createElement('span'); sub.className = 'viz-read-sub'; sub.textContent = `${fmt(pv)} by this day the month before`; read.append(sub); }
    };
    let cur = last;
    show(cur, false);
    const at = (e) => { const rc = svg.getBoundingClientRect(); const px = ((e.clientX - rc.left) / rc.width) * W; return Math.round(((px - d.l) / (W - d.l - d.r)) * (d.n - 1)); };
    box.addEventListener('pointermove', (e) => { cur = at(e); show(cur, true); });
    box.addEventListener('pointerdown', (e) => { cur = at(e); show(cur, true); });
    box.addEventListener('pointerleave', () => { cur = last; show(cur, false); });
    box.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      cur = e.key === 'Home' ? 0 : e.key === 'End' ? d.n - 1 : cur + (e.key === 'ArrowRight' ? 1 : -1);
      cur = Math.max(0, Math.min(d.n - 1, cur)); show(cur, true);
    });
    box.addEventListener('blur', () => { cur = last; show(cur, false); });
  }
}

const SOURCE_SLOTS = { jupiter: 1, amazon: 2, friend: 3, other: 4 }; // colour follows the source, never its rank
function paidFrom(src) {
  const n = names();
  const label = { jupiter: 'Jupiter', amazon: 'Amazon Pay', friend: `${n.friend}’s card`, other: 'Cash & other' };
  const parts = L.SOURCES.map(k => ({ k, l: label[k], v: src[k] })).filter(x => x.v > 0);
  const tot = parts.reduce((a, x) => a + x.v, 0);
  if (!tot) return '';
  return `<section class="card pad" aria-labelledby="src-h">
    <div class="viz-head"><h2 id="src-h" class="card-h">Paid from</h2></div>
    <div class="segbar" role="img" aria-label="${h(parts.map(x => `${x.l} ${fmt(x.v)}, ${share(x.v, tot)}%`).join('; '))}">
      ${parts.map(x => `<span class="segbar-part s${SOURCE_SLOTS[x.k]}" style="flex-grow:${x.v}" title="${h(`${x.l}: ${fmt(x.v)} (${share(x.v, tot)}%)`)}">${share(x.v, tot) >= 14 ? `${share(x.v, tot)}%` : ''}</span>`).join('')}
    </div>
    <ul class="seg-legend" role="list">${parts.map(x => `<li><i class="sw s${SOURCE_SLOTS[x.k]}" aria-hidden="true"></i><span class="seg-l">${h(x.l)}</span><span class="seg-v">${fmt(x.v)}</span></li>`).join('')}</ul>
  </section>`;
}

function topPlacesCard(list) {
  if (!list.length) return '';
  const max = list[0].total;
  return `<section class="card pad" aria-labelledby="top-h">
    <div class="viz-head"><h2 id="top-h" class="card-h">Top places</h2></div>
    <ul class="rank" role="list">${list.map(g => `<li><button class="rank-row" data-act="place" data-q="${h(g.name)}" aria-label="${h(g.name)}: ${fmt(g.total)} over ${g.count} payment${g.count > 1 ? 's' : ''}">
      <span class="rank-main"><span class="rank-top"><span class="rank-name">${h(g.name)}<span class="rank-n"> · ${g.count}×</span></span><span class="rank-fig">${fmt(g.total)}</span></span>
      <span class="rank-track" aria-hidden="true"><span class="rank-bar" style="inline-size:${Math.max(1.5, (g.total / max) * 100)}%"></span></span></span>
    </button></li>`).join('')}</ul>
  </section>`;
}

// One category: six months of columns (this one highlighted, the rest grey), its average, its payments.
function catSheet(id) {
  const c = cat(id);
  const basis = S.settings.budgetBasis;
  const p = period();
  const periods = L.previousPeriods(p, S.settings, S.txns, 6).reverse();
  const vals = L.categoryTrend(S.txns, periods, basis, id);
  const max = Math.max(1, ...vals);
  const top = L.niceTicks(max, 3).at(-1);
  const past = vals.slice(0, -1).filter(v => v > 0);
  const avg = past.length ? Math.round(past.reduce((a, v) => a + v, 0) / past.length) : 0;
  const now = vals.at(-1), before = vals.at(-2) || 0;
  const items = sortTxns(S.txns.filter(t => t.category === id && t.date >= p.start && t.date <= p.end && L.spendAmount(t, basis)));
  openSheet(`<div class="sheet-head"><h1 class="sheet-title"><span class="tile cat sm" style="--h:${hueFor(c.id)}">${icon(c.icon)}</span>${h(c.name)}</h1><button class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <p class="cat-now"><b>${fmt(now)}</b> in ${h(p.label)}${before ? `<span class="cat-delta ${now > before ? 'up' : 'down'}">${now > before ? '↑' : '↓'} ${fmt(Math.abs(now - before))} vs ${h(periods.at(-2).label)}</span>` : ''}</p>
    <div class="cols" role="img" aria-label="${h(periods.map((pp, i) => `${pp.label} ${fmt(vals[i])}`).join('; '))}${avg ? `; average ${fmt(avg)}` : ''}">
      ${avg ? `<span class="cols-ref" style="--r:${(avg / top).toFixed(4)}"><span>Avg ${h(tickFmt(avg))}</span></span>` : ''}
      ${periods.map((pp, i) => `<span class="col-g ${i === periods.length - 1 ? 'on' : ''}" style="--r:${(vals[i] / top).toFixed(4)}"><span class="col-v">${i === periods.length - 1 && vals[i] ? h(tickFmt(vals[i])) : ''}</span><span class="col"></span><span class="col-x">${h(pp.label.slice(0, 3))}</span></span>`).join('')}
    </div>
    <details class="table-view"><summary>Show as table</summary><table><thead><tr><th scope="col">Month</th><th scope="col">Spent</th></tr></thead><tbody>${periods.map((pp, i) => `<tr><th scope="row">${h(pp.label)}</th><td>${fmt(vals[i])}</td></tr>`).join('')}</tbody></table></details>
    ${items.length ? `<ul class="rows" role="list">${items.slice(0, 25).map(txnRow).join('')}</ul>` : `<p class="hint">Nothing in ${h(p.label)} yet.</p>`}
    <div class="sheet-actions"><button class="btn ghost" data-act="limit" data-cat="${h(c.id)}">${c.limit ? `Limit ${fmt(c.limit)}` : 'Set a limit'}</button><button class="btn primary wide" data-act="cat-payments" data-id="${h(c.id)}">See all in Payments</button></div>`, { label: c.name, cls: 'tall' });
}

function monthsTo(date) { return Math.max(0, Math.round(L.daysBetween(today(), date) / 30.4)); }

function recurringList() {
  const linked = new Set(S.txns.map(t => t.bankLine).filter(Boolean));
  const history = S.banklines.filter(l => l.dir === 'out' && !linked.has(l.id)).map(l => ({ type: 'expense', amount: l.amount, date: l.date, merchant: l.merchant, payee: l.payee, category: L.categorise(l.narration + ' ' + l.merchant, S.rules) || 'other' }));
  return L.detectRecurring([...S.txns, ...history]).filter(r => S.subs[r.key] !== 'no' && r.category !== 'transfer');
}

function subRow(r, confirmed) {
  return `<li class="row static sub-row">
    <span class="tile cat" style="--h:${hueFor(r.category)}">${icon(cat(r.category).icon)}</span>
    <span class="row-main"><span class="row-title">${h(r.merchant)}</span><span class="row-meta">Next ~${shortDate(r.nextDate)} · ${r.count}× so far</span></span>
    <span class="row-end"><span class="amt">${fmt(r.monthly)}<span class="per">/mo</span></span>${confirmed ? `<button class="link sm" data-act="sub" data-key="${h(r.key)}" data-v="">Remove</button>` : ''}</span>
    ${confirmed ? '' : `<span class="sub-btns"><button class="btn sm ghost" data-act="sub" data-key="${h(r.key)}" data-v="no">Not a sub</button><button class="btn sm" data-act="sub" data-key="${h(r.key)}" data-v="yes">${icon('check')}Keep</button></span>`}
  </li>`;
}

// ---------- BANK ----------
function viewBank() {
  const st = S.bankStage;
  const li = S.lastImport;
  const needs = S.txns.filter(t => t.needsReview);
  const groups = groupByPayee(needs);
  return `
  <header class="top"><div><h1 class="display">Bank check</h1><p class="sub">Match your Jupiter statement with what you added</p></div></header>

  ${st ? stageView(st) : `
  <section class="card pad import">
    <div class="import-head">${icon('upload', 'lg')}<div><h2 class="card-h">Import a statement</h2><p class="muted">Excel (.xlsx) or CSV. It’s read on this phone and never uploaded.</p></div></div>
    <label class="btn wide file">${icon('file')}Choose statement<input type="file" id="stmt" accept=".xlsx,.csv,.xls,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"></label>
    <details class="howto"><summary>How to get it from Jupiter</summary>
      <ol><li>Open Jupiter and tap your profile (top left).</li><li>Go to <b>Account services → Bank account statement</b>.</li><li>Pick the dates and choose <b>Excel</b>. Save it to Files.</li><li>Come back here and tap <b>Choose statement</b>.</li></ol>
    </details>
  </section>`}

  ${li && !st ? `<section class="card pad">
    <h2 class="card-h">Last check</h2>
    <p class="muted">${shortDate(li.range.start)} – ${shortDate(li.range.end)} · imported ${L.dayLabel(li.at.slice(0, 10))}</p>
    <dl class="kpis light four">
      <div><dt>Matched</dt><dd>${li.matched}</dd></div><div><dt>New</dt><dd>${li.added}</dd></div>
      <div><dt>Not in bank</dt><dd>${li.missing.length}</dd></div><div><dt>Doubles</dt><dd>${li.doubles.length + (li.bankDupes?.length || 0)}</dd></div>
    </dl>
    ${problemLists(li)}
  </section>` : ''}

  ${groups.length ? `<section aria-labelledby="rev-h">
    <div class="sec-head"><h2 id="rev-h">Needs a category</h2><span class="sec-note">${needs.length} lines</span></div>
    <p class="hint">Grouped by payee. Pick once and similar payments get sorted automatically next time.</p>
    <ul class="card rows" role="list">${groups.slice(0, 60).map(g => `<li><button class="row" data-act="group" data-key="${h(g.key)}">
      <span class="tile neutral">${icon(g.dir === 'in' ? 'income' : 'other')}</span>
      <span class="row-main"><span class="row-title">${h(g.merchant)}</span><span class="row-meta">${g.items.length} payment${g.items.length > 1 ? 's' : ''} · last ${shortDate(g.last)}</span></span>
      <span class="row-end"><span class="amt ${g.dir === 'in' ? 'pos' : 'neg'}">${g.dir === 'in' ? '+' : '−'}${fmt(g.total)}</span></span></button></li>`).join('')}</ul>
    ${groups.length > 60 ? `<p class="hint">Showing the 60 biggest payees.</p>` : ''}
    <button class="btn ghost wide sm review-rest" data-act="review-rest">Keep the rest as they are</button>
  </section>` : ''}

  <section aria-labelledby="rules-h">
    <div class="sec-head"><h2 id="rules-h">Auto-category rules</h2><button class="link" data-act="rule">Add rule</button></div>
    <details class="card rules"><summary>${S.rules.length} rules: if the bank text contains… use category</summary>
      <ul role="list">${S.rules.map((r, i) => `<li><button class="rule" data-act="rule" data-i="${i}"><span class="rule-m">${h(r.match)}</span>${icon('arrow-r')}<span>${h(ruleLabel(r.category))}${r.owner === 'house' ? ` · for ${h(names().house)}` : r.owner === 'shared' ? ' · shared' : ''}</span></button></li>`).join('')}</ul>
    </details>
  </section>`;
}

function ruleLabel(id) {
  const n = names();
  if (id && id.startsWith('iou:')) { const [, kind, pid] = id.split(':'); return IOU_TEXT[kind]?.(person(pid).name) || 'Loan'; }
  return ({ 'settle:friend': `Paid ${n.friend} back`, 'settle:house': `Paid ${n.house}`, 'settle:partner': `${n.partner} (settle-up)` })[id] || cat(id).name;
}

function groupByPayee(list) {
  const map = new Map();
  for (const t of list) {
    const key = (t.payee || L.merchantKey(t.merchant)) + '|' + (t.type === 'income' ? 'in' : 'out');
    if (!map.has(key)) map.set(key, { key, merchant: t.merchant || 'Unknown', payee: t.payee, dir: t.type === 'income' ? 'in' : 'out', items: [], total: 0, last: t.date });
    const g = map.get(key);
    g.items.push(t); g.total += t.amount; if (t.date > g.last) g.last = t.date;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

function problemLists(li) {
  const byId = new Map(S.txns.map(t => [t.id, t]));
  const missing = li.missing.map(id => byId.get(id)).filter(t => t && !t.bankLine);
  const doubles = li.doubles.map(d => ({ t: byId.get(d.txn), twin: byId.get(d.twin) })).filter(d => d.t && d.twin);
  let out = '';
  if (doubles.length) out += `<h3 class="mini-h">${icon('alert')}Possible double entries</h3><p class="hint">Same amount, a day apart, but only one bank line. Delete the extra one.</p><ul class="rows" role="list">${doubles.map(d => txnRow(d.t)).join('')}</ul>`;
  if (missing.length) out += `<h3 class="mini-h">${icon('info')}Added by you, not in the statement</h3><p class="hint">Wrong amount, a different account, or still pending? Tap to fix.</p><ul class="rows" role="list">${missing.map(txnRow).join('')}</ul>`;
  if (li.bankDupes?.length) out += `<h3 class="mini-h">${icon('alert')}Charged twice by the bank?</h3><p class="hint">Two identical lines on the same day. Often fine (two coffees), sometimes a double charge worth disputing.</p><ul class="rows" role="list">${li.bankDupes.map(([a]) => `<li class="row static"><span class="row-main"><span class="row-title">${h(a.merchant)}</span><span class="row-meta">${shortDate(a.date)} · two identical lines</span></span><span class="amt neg">−${fmt(a.amount)}</span></li>`).join('')}</ul>`;
  if (li.salary) out += `<p class="salary">${icon('salary')}<span>Salary found: <b>${fmt(li.salary.amount)}</b> on ${shortDate(li.salary.date)}</span></p>`;
  if (!out) out = `<p class="all-good">${icon('check')}Everything you added is in the statement.</p>`;
  return out;
}

function fileName(n) {
  const i = n.lastIndexOf('.');
  return i > 0 ? `<span class="name">${h(n.slice(0, i))}</span><span class="ext">${h(n.slice(i))}</span>` : `<span class="name">${h(n)}</span>`;
}

function stageView(st) {
  if (st.error) return `<section class="card pad"><div class="alert crit">${icon('alert')}<p>${h(st.error)}</p></div><button class="btn wide" data-act="stage-cancel">Try another file</button></section>`;
  const windows = [['period', 'This month'], ['3', 'Last 3 months'], ['6', 'Last 6 months'], ['all', 'Everything']];
  const from = windowStart(st.window, st);
  const inWindow = st.lines.filter(l => l.date >= from);
  const fresh = inWindow.filter(l => !st.known.has(l.id));
  return `<section class="card pad">
    <h2 class="card-h fname" title="${h(st.fileName)}">${fileName(st.fileName)}</h2>
    <p class="muted">${st.lines.length} lines · ${shortDate(st.range.start)} ${st.range.start.slice(0, 4)} – ${shortDate(st.range.end)} ${st.range.end.slice(0, 4)}</p>
    ${st.salary ? `<p class="salary">${icon('salary')}<span>Salary looks like <b>${h(st.salary.merchant)}</b>: ${fmt(st.salary.amount)} on ${shortDate(st.salary.date)}</span></p>` : ''}
    <fieldset class="seg wrap" aria-label="How far back to add">
      <legend>Add to activity from</legend>
      ${windows.map(([k, l]) => `<label data-text="${h(l)}"><input type="radio" name="win" value="${k}" ${st.window === k ? 'checked' : ''} data-act="window">${h(l)}</label>`).join('')}
    </fieldset>
    <p class="hint">${fresh.length} new line${fresh.length === 1 ? '' : 's'} from ${shortDate(from)}. Older lines are kept only to spot subscriptions and salary.</p>
    <div class="btn-row"><button class="btn ghost" data-act="stage-cancel">Cancel</button><button class="btn primary" data-act="stage-run">Check & add</button></div>
  </section>`;
}

function windowStart(w, st) {
  if (w === 'all') return st.range.start;
  const p0 = period(0);
  if (w === 'period') return p0.start;
  const n = Number(w);
  return L.previousPeriods(p0, S.settings, S.txns, n).at(-1).start;
}

async function onStatementFile(file) {
  try {
    const rows = await readRows(file);
    const det = detectColumns(rows);
    if (!det) throw new Error('Couldn’t find the Date / Particulars / Withdrawals columns in this file. Is it a bank statement?');
    const lines = (await toLines(rows, det)).map(l => ({ ...l, ...L.parseNarration(l.narration) }));
    if (!lines.length) throw new Error('No transactions found in this file.');
    const dates = lines.map(l => l.date).sort();
    const known = new Set(S.banklines.map(l => l.id));
    const sal = L.findSalary(lines);
    const lastSal = sal.lines.at(-1);
    S.bankStage = { fileName: file.name, lines, range: { start: dates[0], end: dates.at(-1) }, known, window: '6', salary: lastSal ? { ...lastSal } : null, salarySender: sal.sender };
  } catch (e) {
    S.bankStage = { error: e.message || String(e) };
  }
  render();
}

async function runImport() {
  const st = S.bankStage;
  const from = windowStart(st.window, st);
  const newLines = st.lines.filter(l => !st.known.has(l.id));
  // Remember the salary sender so future imports categorise it without guessing.
  if (st.salarySender && !S.rules.some(r => r.category === 'salary' && st.salarySender.includes(L.normalise(r.match)))) {
    const sample = st.salary ? (st.salary.payee || st.salary.merchant) : st.salarySender;
    S.rules.push({ match: L.normalise(sample).slice(0, 30), category: 'salary' });
  }
  await db.put('banklines', ...newLines);
  S.banklines.push(...newLines);
  const inWindow = st.lines.filter(l => l.date >= from);
  const rec = L.reconcile(inWindow, S.txns);
  const now = Date.now();
  const updates = [];
  for (const m of rec.matched) {
    m.txn.bankLine = m.line.id;
    if (!m.txn.payee && m.line.payee) m.txn.payee = m.line.payee;
    updates.push(m.txn);
  }
  const salaryIds = new Set(L.findSalary(st.lines).lines.map(l => l.id));
  const added = [];
  for (const l of rec.newLines) {
    added.push(txnFromLine(l, salaryIds.has(l.id), now));
  }
  await db.put('txns', ...updates, ...added);
  S.txns.push(...added);
  const salaryLine = st.lines.filter(l => salaryIds.has(l.id)).at(-1);
  S.lastImport = {
    at: new Date().toISOString(), range: rec.range || st.range, matched: rec.matched.length, added: added.length,
    missing: rec.missing.map(t => t.id), doubles: rec.doubles.map(d => ({ txn: d.txn.id, twin: d.twin.id })),
    bankDupes: rec.bankDupes.slice(0, 10), salary: salaryLine ? { amount: salaryLine.amount, date: salaryLine.date } : null,
  };
  await db.setMeta('lastImport', S.lastImport);
  // The statement's closing balance is the new Jupiter balance, as of now.
  const end = L.statementEndBalance(st.lines);
  const lastDay = st.lines.reduce((a, l) => (l.date > a ? l.date : a), '');
  const checked = S.settings.bankAsOf ? L.iso(new Date(S.settings.bankAsOf)) : '';
  if (end != null && lastDay >= checked) { // an older statement never overrides a newer balance
    S.settings.bankBalance = end; S.settings.bankAsOf = Date.now();
    // The statement adds every payment up to its last day, so a gap found by then is explained.
    if (S.settings.bankGap && L.iso(new Date(S.settings.bankGap.at)) <= lastDay) S.settings.bankGap = null;
  }
  await saveMeta();
  S.bankStage = null;
  render();
  toast(`${rec.matched.length} matched · ${added.length} added from the bank`);
}

function txnFromLine(l, isSalary, now) {
  const text = l.narration + ' ' + l.merchant + ' ' + (l.payee || '');
  const rule = isSalary ? null : L.ruleFor(text, S.rules);
  let category = isSalary ? 'salary' : rule?.category || null;
  const t = { id: L.uid(), date: l.date, amount: l.amount, merchant: l.merchant, payee: l.payee, narration: l.narration, account: 'jupiter', paidBy: 'me', owner: 'me', source: 'bank', bankLine: l.id, createdAt: now };
  t.method = /^TO (INTL\. )?ECM/i.test(l.narration) ? 'card' : l.payee && l.payee.includes('@') ? 'upi' : 'bank';
  applyKind(t, category, l.dir);
  if (rule?.owner && t.type === 'expense') t.owner = rule.owner;
  return t;
}

// ---------- bank messages (server inbox) ----------
// A bank SMS forwarded by the Shortcut becomes a transaction like a statement line would.
// Entries from earlier versions that came from an Amazon Pay receipt worded differently were
// filed as Jupiter bank payments. Turn them into shared wallet spends; checks each entry once.
async function repairWalletMail() {
  const fixed = [];
  for (const t of S.txns) {
    if (t.source !== 'sms' || t.viaMail || t.mailChecked || t.account !== 'jupiter' || t.type !== 'expense' || t.payee || t.smsRef) continue;
    t.mailChecked = true;
    const mail = walletMail(t.narration || '');
    if (mail && mail.amount === t.amount) {
      Object.assign(t, { account: 'amazon', paidBy: 'wallet', method: 'wallet', viaMail: true, owner: t.owner === 'me' ? 'shared' : t.owner });
      if (t.merchant === 'Bank message' || !t.merchant) t.merchant = mail.merchant;
    }
    fixed.push(t);
  }
  if (fixed.length) await db.put('txns', ...fixed);
  return fixed.filter(t => t.viaMail).length;
}

// File unsorted everyday payments by the weekday routine (see dailyGuess). A guess stays marked
// until the person files the payment themselves, so it can change: a "driver" paid again on other
// days turns out to be a shop. Payments the person has filed are never touched.
async function guessDaily() {
  const days = L.payDays(S.txns), changed = [];
  for (const t of S.txns) {
    const open = t.type === 'expense' && t.needsReview;
    const guessed = t.guess && t.category === t.guess && !open;
    if (!open && !guessed) continue;
    const g = L.dailyGuess(t, days);
    if (g && (open || g !== t.category)) { t.category = g; t.guess = g; delete t.needsReview; changed.push(t); }
    else if (!g && guessed) { t.category = 'other'; t.needsReview = true; delete t.guess; changed.push(t); }
  }
  if (changed.length) await db.put('txns', ...changed);
  return changed;
}

function txnFromSms(m) {
  const mail = walletMail(m.text);
  if (mail) {
    // Amazon Pay receipt email: paid from the shared wallet unless a Jupiter SMS shows it was Amazon UPI.
    const t = { id: L.uid(), date: smsDate('', m.at), amount: mail.amount, merchant: mail.merchant, narration: m.text.slice(0, 240), account: 'amazon', paidBy: 'wallet', owner: 'shared', method: 'wallet', source: 'sms', viaMail: true, smsId: m.id, createdAt: Date.now() };
    const rule = L.ruleFor(mail.merchant, S.rules);
    applyKind(t, rule?.category || null, 'out');
    if (rule?.owner) t.owner = rule.owner;
    return t;
  }
  const p = L.parseBankSms(m.text);
  if (!p.amount) return null;
  const vpa = smsVpa(m.text);
  const wallet = /amazon ?pay (balance|wallet)/i.test(m.text);
  const pot = /\bpot\b/i.test(m.text) && /jupiter/i.test(m.text);
  const merchant = pot ? (p.dir === 'in' ? 'From Jupiter Pot' : 'To Jupiter Pot') : (vpa && L.brandOf(vpa)) || p.merchant || (vpa ? vpa.split('@')[0] : 'Bank message');
  const t = { id: L.uid(), date: smsDate(m.text, m.at), amount: p.amount, merchant, payee: pot ? 'jupiter-pot' : vpa, narration: m.text.slice(0, 240), account: 'jupiter', paidBy: 'me', owner: 'me', source: 'sms', smsId: m.id, smsRef: smsRef(m.text), method: vpa ? 'upi' : 'bank', createdAt: Date.now() };
  if (wallet) Object.assign(t, { account: 'amazon', paidBy: 'wallet', owner: 'shared', method: 'wallet' });
  else if (p.balance != null) t.bankBal = p.balance; // what Jupiter says is left after it
  const rule = pot ? null : L.ruleFor(`${m.text} ${merchant} ${vpa}`, S.rules);
  applyKind(t, pot ? 'transfer' : rule?.category || null, p.dir);
  if (rule?.owner && t.type === 'expense') t.owner = rule.owner;
  return t;
}

let syncing = null, lastTry = 0;
async function syncInbox({ quiet = true, connecting = false } = {}) {
  const { inboxUrl, inboxKey } = S.settings;
  if (!inboxUrl || !inboxKey || syncing) return;
  if (quiet && Date.now() - lastTry < 5000) return;
  lastTry = Date.now();
  syncing = (async () => {
    const base = inboxUrl.replace(/\/+$/, '');
    const auth = { Authorization: 'Bearer ' + inboxKey };
    const res = await fetch(base + '/inbox', { headers: auth, cache: 'no-store' });
    if (res.status === 401) throw new Error('The message server didn’t accept the app key. Check it in Settings.');
    if (!res.ok) throw new Error('Couldn’t reach the message server.');
    const { messages = [], patches = [] } = await res.json();
    // Corrections sent from the Mac go first, so new messages see the latest rules.
    const patched = [];
    let fixes = 0;
    for (const pt of patches) {
      if (pt.minApp > APP_VERSION) continue; // needs a newer Pocket: leave it on the server until this copy updates
      const r = L.applyPatch(S, pt.ops);
      if (r.put.length) await db.put('txns', ...r.put);
      if (r.del.length) await db.del('txns', ...r.del);
      if (r.meta) await saveMeta();
      fixes += r.applied; patched.push(pt.id);
    }
    const added = [], linked = [], done = [];
    let stated; // the balance the newest Jupiter SMS gives, if it gives one
    for (const m of messages) {
      done.push(m.id);
      if (S.txns.some(t => t.smsId === m.id)) continue;
      const t = txnFromSms(m);
      if (!t) continue;
      if (t.account === 'jupiter') stated = t.bankBal;
      // Paid with Amazon Pay UPI from Jupiter: the bank SMS and Amazon's email describe one payment.
      const near = (x) => x.type === 'expense' && x.amount === t.amount && Math.abs(L.daysBetween(x.date, t.date)) <= 1;
      const viaAmazon = (x) => /amazon|@apl\b|apl\b/i.test(`${x.payee || ''} ${x.narration || ''}`) || x.method === 'amazonupi';
      if (t.viaMail) {
        const bank = [...S.txns, ...added].find(x => near(x) && x.account === 'jupiter' && !x.viaMail && viaAmazon(x));
        if (bank) { if (/^(amazon|bank message)/i.test(bank.merchant || '')) { bank.merchant = t.merchant; linked.push(bank); } continue; }
      } else if (t.type === 'expense' && t.account === 'jupiter' && viaAmazon(t)) {
        const mailed = [...S.txns, ...added].find(x => near(x) && x.viaMail && x.account === 'amazon');
        if (mailed) { Object.assign(mailed, { account: 'jupiter', paidBy: 'me', owner: t.owner, method: 'amazonupi', payee: t.payee, smsRef: t.smsRef }); delete mailed.viaMail; linked.push(mailed); continue; } // whose it is follows the bank SMS: yours unless a rule says otherwise
      }
      if (t.smsRef && S.txns.some(x => x.smsRef === t.smsRef)) continue;
      // Already typed in by hand? Link it instead of adding a second copy.
      const flow = t.type === 'income' ? 'in' : 'out';
      const twin = S.txns.find(x => !x.smsId && !x.bankLine && x.source !== 'bank' && x.amount === t.amount && Math.abs(L.daysBetween(x.date, t.date)) <= 1 && (x.type === 'income' ? 'in' : 'out') === flow && x.type !== 'topup');
      if (twin) { twin.smsId = m.id; twin.smsRef = t.smsRef; if (!twin.payee && t.payee) twin.payee = t.payee; linked.push(twin); continue; }
      added.push(t);
    }
    const p = period(0), before = L.categorySpend(S.txns, p, S.settings.budgetBasis);
    if (added.length || linked.length) { await db.put('txns', ...added, ...linked); S.txns.push(...added); }
    if (added.length) await guessDaily();
    // Check Pocket's Jupiter balance against the bank's. A difference means a payment never reached
    // Pocket (an SMS that didn't come through): say so on Home instead of drifting quietly.
    let gap = null;
    if (stated != null) {
      const had = S.settings.bankGap?.amount || 0;
      gap = L.noteBankBalance(S.settings, stated, L.bankStatus(S.txns, S.settings).balance, Date.now(), 'sms');
      if (gap && gap.amount === had) gap = null;
    }
    if (done.length || patched.length) await fetch(base + '/inbox/ack', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: done, patches: patched }) });
    S.settings.lastSync = Date.now(); await saveMeta();
    if (gap) { render(); toast(gapText(gap) + ' · see Home', 'warn'); }
    if (patched.length) { render(); toast(`Updated from your Mac: ${fixes} change${fixes === 1 ? '' : 's'}`); }
    if (added.length) {
      const review = added.filter(t => t.needsReview).length;
      render();
      toast(`Added ${added.length} payment${added.length > 1 ? 's' : ''}${review ? ` · ${review} to sort` : ''}`);
      // Same limit alerts as typing a spend in by hand.
      const after = L.categorySpend(S.txns, p, S.settings.budgetBasis), rank = { none: 0, ok: 0, full: 0, close: 1, over: 2 };
      for (const c of S.categories.filter(c => c.limit)) {
        const a = L.budgetState(before[c.id] || 0, c.limit, S.settings.alertAt).level, b = L.budgetState(after[c.id] || 0, c.limit, S.settings.alertAt).level;
        if (rank[b] > rank[a]) toast(b === 'over' ? `${c.name} is over its limit by ${fmt((after[c.id] || 0) - c.limit)}` : `${c.name} is at ${Math.round(((after[c.id] || 0) / c.limit) * 100)}% of ${fmt(c.limit)}`, b === 'over' ? 'crit' : 'warn');
      }
    } else if (!quiet && !patched.length) { render(); toast(connecting ? 'Connected. New bank SMS will add themselves.' : linked.length ? `Matched ${linked.length} you’d already added` : 'No new payments'); }
  })();
  try { await syncing; } catch (e) { if (!quiet) toast(e instanceof TypeError ? 'Couldn’t reach the message server. Check the address and your internet.' : e.message || 'Sync failed', 'warn'); } finally { syncing = null; }
}

// Apply a rule outcome (category or settle kind) to a transaction built from a bank line.
function applyKind(t, category, dir) {
  delete t.settle; delete t.from; delete t.needsReview; delete t.person; delete t.kind; delete t.guess;
  if (category && category.startsWith('iou:')) {
    const [, kind, pid] = category.split(':');
    t.type = 'iou'; t.kind = kind; t.person = pid; t.category = null;
    return t;
  }
  if (category && category.startsWith('settle:')) {
    t.type = 'settle'; t.settle = category.slice(7); t.from = dir === 'in' ? 'partner' : 'me'; t.category = null;
    if (t.settle !== 'partner') t.from = 'me';
    return t;
  }
  if (dir === 'in') {
    t.type = 'income';
    // Money in under a spending category is a refund (a friend paying back their lunch).
    const refund = allCats().some(c => c.id === category && !c.income && c.id !== 'transfer');
    t.category = refund ? category : category === 'transfer' ? 'transfer' : (category === 'salary' ? 'salary' : 'income');
    if (!category) t.needsReview = true;
  } else {
    t.type = 'expense';
    const valid = allCats().some(c => c.id === category && !c.income);
    t.category = valid ? category : 'other';
    if (!category || !valid) t.needsReview = true;
  }
  return t;
}

// ---------- SETTINGS ----------
function viewSettings() {
  const s = S.settings;
  const n = names();
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const opening = s.houseOpening || 0;
  return `
  <header class="top"><button class="icon-btn" data-go="home" aria-label="Back">${icon('chev-l')}</button><div class="grow"><h1 class="display">Settings</h1></div></header>
  ${!standalone ? `<section class="card pad install"><h2 class="card-h">${icon('download')}Install on your iPhone</h2><ol><li>Open this page in <b>Safari</b>.</li><li>Tap <b>Share</b>, then <b>Add to Home Screen</b>.</li><li>Keep <b>Open as Web App</b> on and tap <b>Add</b>.</li></ol><p class="muted">Then always open Pocket from the home screen. Safari keeps its own separate copy of the data.</p></section>` : ''}
  <form id="settings-form" class="stack">
    <section class="card pad">
      <h2 class="card-h">People</h2>
      <div class="grid2">
        <label class="field"><span>You</span><input name="me" value="${h(s.me)}" autocomplete="given-name"></label>
        <label class="field"><span>Partner</span><input name="partner" value="${h(s.partner)}" autocomplete="off"></label>
        <label class="field"><span>Friend (card owner)</span><input name="friend" value="${h(s.friend)}" autocomplete="off"></label>
        <label class="field"><span>Housemate (rent)</span><input name="house" value="${h(s.house)}" autocomplete="off"></label>
      </div>
      <p class="muted">Names stay on this phone.</p>
    </section>
    <section class="card pad">
      <h2 class="card-h">Month & budgets</h2>
      <fieldset class="seg-field"><legend>A month runs</legend><div class="seg">
        <label data-text="From salary day"><input type="radio" name="monthMode" value="salary" ${s.monthMode === 'salary' ? 'checked' : ''}>From salary day</label>
        <label data-text="1st to 1st"><input type="radio" name="monthMode" value="calendar" ${s.monthMode === 'calendar' ? 'checked' : ''}>1st to 1st</label>
      </div></fieldset>
      <p class="muted">Salary day = second-last working day of the month, or the day it actually lands.</p>
      <fieldset class="seg-field"><legend>Budgets count</legend><div class="seg">
        <label data-text="My share"><input type="radio" name="budgetBasis" value="mine" ${s.budgetBasis === 'mine' ? 'checked' : ''}>My share</label>
        <label data-text="Everything"><input type="radio" name="budgetBasis" value="all" ${s.budgetBasis === 'all' ? 'checked' : ''}>Everything</label>
      </div></fieldset>
      <label class="field inline"><span>Warn me at</span><select name="alertAt">${[70, 75, 80, 85, 90].map(v => `<option value="${v}" ${s.alertAt == v ? 'selected' : ''}>${v}% of a limit</option>`).join('')}</select></label>
    </section>
    <section class="card pad">
      <h2 class="card-h">${h(n.friend)}’s card</h2>
      <div class="grid2">
        <label class="field"><span>Bill date (day)</span><input name="friendBillDay" type="number" inputmode="numeric" min="1" max="28" value="${s.friendBillDay}"></label>
        <label class="field"><span>Pay back by (day)</span><input name="friendDueDay" type="number" inputmode="numeric" min="1" max="28" value="${s.friendDueDay}"></label>
      </div>
    </section>
    <section class="card pad">
      <h2 class="card-h">${h(n.house)} (rent & house)</h2>
      <label class="field"><span>Starting balance (₹)</span><input name="houseOpening" type="number" inputmode="decimal" step="0.01" value="${Math.abs(opening) / 100 || ''}" placeholder="0"></label>
      <fieldset class="seg-field"><legend>That amount is</legend><div class="seg">
        <label data-text="I owe ${h(n.house)}"><input type="radio" name="houseDir" value="owe" ${opening >= 0 ? 'checked' : ''}>I owe ${h(n.house)}</label>
        <label data-text="${h(n.house)} owes me"><input type="radio" name="houseDir" value="owed" ${opening < 0 ? 'checked' : ''}>${h(n.house)} owes me</label>
      </div></fieldset>
      <p class="muted">Only for what was owed before you started using the app. Log each month’s bill with <b>+</b>, then choose <b>House bill</b> under Paid with.</p>
    </section>
    <section class="card pad">
      <h2 class="card-h">Amazon Pay (shared wallet)</h2>
      <label class="field"><span>Balance right now (₹)</span><input name="walletBalance" type="number" inputmode="decimal" step="0.01" min="0" value="${L.walletStatus(S.txns, s).balance / 100}" placeholder="Check the Amazon app"></label>
      <label class="field"><span>Of that, gift card (₹)</span><input name="giftBalance" type="number" inputmode="decimal" step="0.01" min="0" value="${L.giftStatus(S.txns, s) == null ? '' : L.giftStatus(S.txns, s) / 100}" placeholder="Gift Cards in the Amazon app"></label>
      <p class="muted">Top-ups go in with <b>+ → Top up</b>. Spends paid with <b>Amazon bal.</b> come out of it and default to shared. Spends paid with <b>Gift card</b> are yours alone: the gift card is your money, so she doesn’t pay for them.</p>
    </section>
    <section class="card pad">
      <h2 class="card-h">Bank messages</h2>
      <label class="field"><span>Message server</span><input name="inboxUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" value="${h(s.inboxUrl || '')}" placeholder="https://money-inbox….workers.dev"></label>
      <label class="field"><span>App key</span><input name="inboxKey" type="password" autocomplete="off" spellcheck="false" value="${h(s.inboxKey || '')}" placeholder="Paste the app key"></label>
      <p class="muted">${s.inboxUrl && s.inboxKey ? `Checked ${s.lastSync ? new Date(s.lastSync).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'not yet'}. New bank SMS are added each time you open the app.` : 'Paste both and it connects by itself, no Save button needed. After that, bank SMS add themselves each time you open the app.'}</p>
      ${s.inboxUrl && s.inboxKey ? '<button type="button" class="btn ghost sync-now" data-act="sync-now">Check now</button>' : ''}
    </section>
    <section class="card pad">
      <h2 class="card-h">Jupiter</h2>
      <label class="field"><span>In your account right now (₹)</span><input name="bankBalance" type="number" inputmode="decimal" step="0.01" value="${L.bankStatus(S.txns, s).balance == null ? '' : L.bankStatus(S.txns, s).balance / 100}" placeholder="Check the Jupiter app"></label>
      <p class="muted">Every spend, top-up and payment from Jupiter after this updates it, and so does importing a statement. If it drifts, type what Jupiter shows.</p>
      <label class="field"><span>In your pots right now (₹)</span><input name="potsOpening" type="number" inputmode="decimal" step="0.01" min="0" value="${L.potsStatus(S.txns, s).balance / 100 || ''}" placeholder="0"></label>
      <p class="muted">Moves to and from pots update it. They’re savings, so they never count as spend or as money you have.</p>
    </section>
    <section class="card pad">
      <h2 class="card-h">Starting balances</h2>
      <label class="field"><span>Balances are as of</span><input name="balancesFrom" type="date" value="${s.balancesFrom || ''}" max="${today()}"></label>
      <p class="muted">Bank lines and bank messages from this day or earlier still count as spending, but don’t change what people owe. Their starting balances already include them.</p>
    </section>
  </form>

  <section class="card pad">
    <h2 class="card-h">Categories</h2>
    <ul class="cat-edit" role="list">${S.categories.map(c => `<li><span class="tile cat sm" style="--h:${hueFor(c.id)}">${icon(c.icon)}</span><span class="grow">${h(c.name)}</span>${c.custom ? `<button class="icon-btn sm" data-act="cat-del" data-cat="${h(c.id)}" aria-label="Remove ${h(c.name)}">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>
    <form id="cat-add" class="inline-add"><input name="name" placeholder="New category" aria-label="New category name" required><button class="btn sm">Add</button></form>
  </section>

  <section class="card pad">
    <h2 class="card-h">Backup</h2>
    <p class="muted">Everything is stored only on this phone. ${s.lastBackup ? `Last backup: ${L.dayLabel(s.lastBackup.slice(0, 10))}.` : 'No backup yet.'} Save one to Files or iCloud Drive now and then.</p>
    <div class="btn-row"><button class="btn primary" data-act="export">${icon('download')}Save backup</button><label class="btn ghost file">${icon('upload')}Restore<input type="file" id="restore" accept=".json,application/json"></label></div>
  </section>

  <section class="card pad">
    <h2 class="card-h">Danger zone</h2>
    <button class="btn danger wide" data-act="wipe">${icon('trash')}Erase all data on this phone</button>
  </section>
  <p class="foot">Pocket · works offline · your data stays on this phone</p>`;
}

async function saveSettingsForm(form) {
  const fd = new FormData(form);
  const s = S.settings;
  for (const k of ['me', 'partner', 'friend', 'house']) s[k] = (fd.get(k) || '').toString().trim() || L.DEFAULT_SETTINGS[k];
  s.monthMode = fd.get('monthMode') || 'salary';
  s.budgetBasis = fd.get('budgetBasis') || 'mine';
  s.alertAt = Number(fd.get('alertAt')) || 80;
  s.friendBillDay = Math.min(28, Math.max(1, Number(fd.get('friendBillDay')) || 21));
  s.friendDueDay = Math.min(28, Math.max(1, Number(fd.get('friendDueDay')) || 8));
  const ho = L.toPaise(fd.get('houseOpening') || 0);
  s.houseOpening = fd.get('houseDir') === 'owed' ? -Math.abs(ho) : Math.abs(ho);
  const wb = String(fd.get('walletBalance') ?? '').trim();
  if (wb !== '' && L.toPaise(wb) !== L.walletStatus(S.txns, s).balance) { s.walletBalance = Math.max(0, L.toPaise(wb)); s.walletAsOf = Date.now(); }
  const gb = String(fd.get('giftBalance') ?? '').trim(), gcur = L.giftStatus(S.txns, s);
  if (gb === '' && gcur != null) { s.giftBalance = null; s.giftAsOf = null; }
  else if (gb !== '' && L.toPaise(gb) !== gcur) { s.giftBalance = Math.max(0, L.toPaise(gb)); s.giftAsOf = Date.now(); }
  s.balancesFrom = fd.get('balancesFrom') || null;
  const po = Math.max(0, L.toPaise(fd.get('potsOpening') || 0));
  if (po !== L.potsStatus(S.txns, s).balance) { s.potsOpening = po; s.potsAsOf = Date.now(); }
  // Only a changed number resets the balance: re-saving the shown value must not drop later spends.
  const bb = String(fd.get('bankBalance') ?? '').trim(), cur = L.bankStatus(S.txns, s).balance;
  if (bb === '' && cur != null) { delete s.bankBalance; delete s.bankAsOf; }
  else if (bb !== '' && L.toPaise(bb) !== cur) L.noteBankBalance(s, L.toPaise(bb), cur, Date.now(), 'typed');
  const inboxUrl = String(fd.get('inboxUrl') || '').trim();
  s.inboxUrl = /^https:\/\/[^\s/]+(\/.*)?$/.test(inboxUrl) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(inboxUrl) ? inboxUrl : '';
  s.inboxKey = String(fd.get('inboxKey') || '').trim();
  await saveMeta();
}

// ---------- sheets (dialogs) ----------
const sheet = () => $('#sheet');
function openSheet(html, { label = 'Sheet', cls = '' } = {}) {
  const d = sheet();
  d.className = 'sheet ' + cls;
  d.setAttribute('aria-label', label);
  d.innerHTML = `<div class="grab" aria-hidden="true"></div>${html}`;
  if (!d.open) d.showModal();
  const af = d.querySelector('[autofocus]');
  if (af) af.focus();
}

function supportsTopLayerExit() {
  if (!(window.CSS?.supports?.('overlay', 'auto'))) return false;
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe); getComputedStyle(probe).display; probe.style.display = 'none';
  const ok = getComputedStyle(probe).display === 'block'; probe.remove(); return ok;
}
async function closeSheet() {
  const d = sheet();
  if (!d.open) return;
  if (!supportsTopLayerExit()) {
    d.setAttribute('data-closing', '');
    const anims = d.getAnimations({ subtree: true });
    if (anims.length) await Promise.race([Promise.allSettled(anims.map(a => a.finished)), new Promise(r => setTimeout(r, 400))]);
    d.removeAttribute('data-closing');
  }
  d.close();
}

// Light dismiss fallback where closedby isn't supported (Safari).
function wireSheet() {
  const d = sheet();
  d.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    let down = false;
    d.addEventListener('pointerdown', (e) => { down = outside(e); });
    d.addEventListener('pointerup', (e) => { if (down && outside(e)) closeSheet(); });
  }
  d.addEventListener('close', () => { d.innerHTML = ''; flushToasts(); });
}

// ---------- mark: one-tap sorting for payments that came in by themselves ----------
// Most entries arrive from bank SMS, Amazon emails or statements. Tapping one asks only what it
// was for; the amount, date and source stay as they came. Changes save as you tap.
let markRule = null;
const canMark = (t) => t.type === 'expense' || t.type === 'iou' || (t.type === 'settle' && t.from === 'me');

function markState(t) {
  if (t.type === 'expense') return { what: 'spend' };
  if (t.type === 'iou') return { what: t.kind === 'lent' ? 'lent' : 'back', to: 'p:' + t.person };
  return { what: 'back', to: t.settle };
}

function markSheet(t) {
  const n = names();
  const st = markState(t);
  const src = t.account === 'amazon' ? 'Amazon Pay' : t.account === 'friend' ? `${n.friend}’s card` : t.account === 'jupiter' ? 'Jupiter' : t.account === 'house' ? `${n.house}’s bill` : 'Cash';
  const title = t.type === 'expense' ? t.merchant || cat(t.category).name : t.merchant || (t.type === 'iou' ? IOU_TEXT[t.kind](person(t.person).name) : 'Payment');
  const whats = [['spend', 'A spend'], ['back', 'Paying back'], ['lent', 'Lending']];
  const targets = [...S.people.map(pp => ['p:' + pp.id, pp.name]), ['partner', n.partner], ...(st.what === 'back' ? [['house', n.house], ['friend', `${n.friend}’s card`]] : [])];
  const pb = L.peopleBalances(S.txns, S.people, S.settings);
  const owner = t.owner || 'me';
  openSheet(`<form id="mark-form" class="mark" data-id="${h(t.id)}">
    <div class="sheet-head">
      <div class="mark-top"><p class="mark-amt">${money(t.amount)}</p><p class="mark-meta">${h(title)} · ${L.dayLabel(t.date)} · ${h(src)}</p></div>
      <button type="button" class="icon-btn" data-act="mark-done" aria-label="Close">${icon('x')}</button>
    </div>
    <fieldset class="seg-field"><legend>This was</legend><div class="seg compact">
      ${whats.map(([k, l]) => `<label data-text="${l}"><input type="radio" name="what" value="${k}" ${st.what === k ? 'checked' : ''}>${l}</label>`).join('')}
    </div></fieldset>
    ${st.what === 'spend' ? `
    <div class="hscroll cat-grid" role="radiogroup" aria-label="Category">
      ${S.categories.map(c => `<label class="cat-opt" style="--h:${hueFor(c.id)}"><input type="radio" name="category" value="${h(c.id)}" ${t.category === c.id ? 'checked' : ''}><span class="tile cat">${icon(c.icon)}</span><span class="cat-name">${h(c.name)}</span></label>`).join('')}
    </div>
    <fieldset class="seg-field"><legend>Who it’s for</legend><div class="seg compact">
      ${[['me', 'Me'], ['shared', 'Shared'], ['partner', n.partner], ['house', 'House']].map(([k, l]) => `<label data-text="${h(l)}"><input type="radio" name="owner" value="${k}" ${owner === k ? 'checked' : ''}>${h(l)}</label>`).join('')}
    </div></fieldset>
    <p class="hint">${owner === 'house' ? `House spend: ${h(n.house)} adds it to the house total and takes it off your rent. It doesn’t count as your own spend.`
      : owner === 'shared' ? `Half is yours, half is ${h(n.partner)}’s.` : owner === 'partner' ? `${h(n.partner)}’s spend: ${h(n.partner)} owes you for it.`
      : 'Your own spend. For money you gave away, like a gift to family or friends, pick Gifts or Family.'}</p>`
    : `
    <fieldset class="seg-field"><legend>${st.what === 'lent' ? 'Lent to' : 'Paid back to'}</legend>
      <div class="hscroll pay-row" role="radiogroup" aria-label="${st.what === 'lent' ? 'Lent to' : 'Paid back to'}">
        ${targets.map(([k, l]) => { const b = k.startsWith('p:') ? pb[k.slice(2)] || 0 : null; return `<label class="pay-opt" data-text="${h(l)}"><input type="radio" name="to" value="${h(k)}" ${st.to === k ? 'checked' : ''}><span class="pay-l">${h(l)}</span>${b ? `<span class="pay-s">${b > 0 ? `owes you ${fmt(b)}` : `you owe ${fmt(-b)}`}</span>` : ''}</label>`; }).join('')}
      </div>
    </fieldset>
    <p class="hint">${st.what === 'lent' ? 'They owe you this until they pay it back.' : 'Money you owed. It comes off what you owe them and isn’t counted as a spend.'} <button type="button" class="link" data-act="person-new">Add someone</button></p>`}
    ${t.guess && t.category === t.guess ? `<p class="hint">Pocket guessed ${t.guess === 'transport' ? 'an auto ride' : 'tea or lunch'} from your weekday routine. Pick another category if that’s wrong.</p>` : ''}
    ${t.narration ? `<details class="from-msg"><summary>Message it came from</summary><p class="mono">${h(t.narration)}</p></details>` : ''}
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-act="edit-full" data-id="${h(t.id)}">Edit amount or date</button>
      <button type="button" class="btn primary" data-act="mark-done">Done</button>
    </div>
  </form>`, { label: 'What was this payment?' });
}

// Apply one tap from the mark sheet to the entry, keeping amount, date, source and bank links.
async function applyMark(form, changed) {
  const i = S.txns.findIndex(x => x.id === form.dataset.id);
  if (i < 0) return;
  const old = S.txns[i], t = { ...old };
  const fd = new FormData(form);
  const what = fd.get('what');
  const toSpend = () => {
    Object.assign(t, { type: 'expense', category: t.category || 'other', owner: t.owner || 'me', paidBy: t.account === 'amazon' ? 'wallet' : 'me' });
    delete t.settle; delete t.from; delete t.person; delete t.kind;
  };
  if (what === 'spend') {
    if (t.type !== 'expense') toSpend();
    if (changed === 'category') { t.category = fd.get('category'); if ((old.source === 'bank' || old.source === 'sms') && (old.payee || old.merchant) && old.category !== t.category) markRule = { match: old.payee || old.merchant, category: t.category }; }
    if (changed === 'owner') t.owner = fd.get('owner');
  } else {
    // Switching to paying back / lending keeps the entry until a person is picked.
    const to = changed === 'what' ? null : fd.get('to');
    if (!to) { markSheetFor(t, what); return; }
    delete t.category; t.owner = null; t.paidBy = null;
    if (to.startsWith('p:')) { Object.assign(t, { type: 'iou', person: to.slice(2), kind: what === 'lent' ? 'lent' : 'repaid' }); delete t.settle; delete t.from; }
    else { Object.assign(t, { type: 'settle', settle: to, from: 'me' }); delete t.person; delete t.kind; }
    t.category = null;
  }
  delete t.needsReview; delete t.guess;
  S.txns[i] = t;
  await db.put('txns', t);
  render();
  markSheet(t);
}

// Re-open the sheet showing a choice the entry doesn't have yet (paying back / lending, no person picked).
function markSheetFor(t, what) {
  markSheet({ ...t, type: 'iou', kind: what === 'lent' ? 'lent' : 'repaid', person: null, settle: undefined });
}

// ---------- add / edit ----------
let draft = null;

function newDraft(over = {}) {
  const pay = L.PAY_OPTIONS.find(o => o.id === S.settings.lastPay) || L.PAY_OPTIONS[0];
  return { id: null, type: 'expense', amountStr: '', merchant: '', note: '', category: null, pay: pay.id, paidBy: 'me', owner: S.settings.lastOwner || 'me', date: today(), settle: 'friend', from: 'me', incomeAccount: 'jupiter', person: S.people[0]?.id || null, kind: 'repaid', ...over };
}

function draftFromTxn(t) {
  const payId = t.account === 'jupiter' ? `jupiter:${['gpay', 'amazonupi', 'card'].includes(t.method) ? t.method : 'gpay'}` : t.method === 'giftcard' ? 'amazon:gift' : (L.PAY_OPTIONS.find(o => o.account === t.account)?.id || 'jupiter:gpay');
  return newDraft({
    id: t.id, type: t.type, amountStr: String(t.amount / 100), merchant: t.merchant || '', note: t.note || '', category: t.category,
    pay: payId, paidBy: t.paidBy || 'me', owner: t.owner || 'me', date: t.date, settle: t.settle || 'friend', from: t.from || 'me',
    incomeAccount: t.account === 'amazon' ? 'amazon' : t.account === 'cash' ? 'cash' : 'jupiter', orig: t,
    ...(t.type === 'iou' ? { type: 'settle', settle: 'people', person: t.person, kind: t.kind } : {}),
    ...(t.type === 'topup' ? { from: t.from || 'friend' } : {}),
    ...(t.account === 'amazon' ? { paidBy: 'me' } : {}),
  });
}

function openAdd(over) {
  draft = over && over.id ? over : newDraft(over);
  renderAdd();
}

function amountPaise() { return L.toPaise(draft.amountStr || '0'); }

function renderAdd(keepFocus) {
  const n = names();
  const d = draft;
  const amt = amountPaise();
  const ownerOpts = [['me', 'Me'], ['shared', 'Shared'], ['partner', n.partner]];
  if (d.pay !== 'house') ownerOpts.push(['house', 'House']);
  const payOpts = L.PAY_OPTIONS.map(o => ({ ...o, label: o.id === 'friend' ? `${n.friend}’s card` : o.id === 'house' ? `${n.house}’s bill` : o.label }));
  const expenseCats = S.categories;
  const incomeCats = L.SYSTEM_CATEGORIES.filter(c => c.income || c.id === 'transfer');
  const cats = d.type === 'income' ? incomeCats : expenseCats;
  const canSave = amt > 0 && (d.type === 'settle' ? (d.settle !== 'people' || d.person) : d.type === 'topup' || d.category);
  const typeLabel = { expense: 'Spend', income: 'Income', topup: 'Top up', settle: 'Settle' };
  const html = `
  <form id="add-form" class="add" autocomplete="off">
    <div class="sheet-head">
      <fieldset class="seg compact" aria-label="Type">
        ${['expense', 'income', 'topup', 'settle'].map(k => `<label data-text="${typeLabel[k]}"><input type="radio" name="type" value="${k}" ${d.type === k ? 'checked' : ''}>${typeLabel[k]}</label>`).join('')}
      </fieldset>
      <button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button>
    </div>
    <h1 class="sr" id="add-title">${d.id ? 'Edit entry' : 'Add entry'}</h1>

    <output class="amount ${amt ? '' : 'zero'}" aria-live="polite" aria-label="Amount">${amountDisplay()}</output>

    ${d.type !== 'settle' && d.type !== 'topup' ? `<div class="merchant-row">
      <input class="merchant" name="merchant" value="${h(d.merchant)}" placeholder="${d.type === 'income' ? 'From (optional)' : 'Where? (optional)'}" aria-label="Merchant" enterkeyhint="done" autocapitalize="words">
      <button type="button" class="chip-btn" data-act="paste-sms" aria-label="Paste bank SMS">${icon('clipboard')}</button>
    </div>` : ''}

    <div class="add-mid">
    ${d.type === 'topup' ? topupFields(n) : d.type === 'settle' ? settleFields(n) : `
    <div class="hscroll cat-grid" role="radiogroup" aria-label="Category">
      ${cats.map(c => `<label class="cat-opt" style="--h:${hueFor(c.id)}"><input type="radio" name="category" value="${h(c.id)}" ${d.category === c.id ? 'checked' : ''}><span class="tile cat">${icon(c.icon)}</span><span class="cat-name">${h(c.name.replace(' & ', ' & '))}</span></label>`).join('')}
    </div>`}

    ${d.type === 'expense' ? `
    <div class="hscroll pay-row" role="radiogroup" aria-label="Paid with">
      ${payOpts.map(o => `<label class="pay-opt" data-text="${h(o.label)}"><input type="radio" name="pay" value="${o.id}" ${d.pay === o.id ? 'checked' : ''}><span class="pay-l">${h(o.label)}</span>${o.sub ? `<span class="pay-s">${h(o.sub)}</span>` : ''}</label>`).join('')}
    </div>
    <div class="who">
      ${d.pay === 'amazon' ? '' : `<fieldset class="seg compact"><legend>${d.pay === 'friend' ? 'Swiped by' : 'Paid by'}</legend>
        <label data-text="Me"><input type="radio" name="paidBy" value="me" ${d.paidBy === 'me' ? 'checked' : ''}>Me</label>
        <label data-text="${h(n.partner)}"><input type="radio" name="paidBy" value="partner" ${d.paidBy === 'partner' ? 'checked' : ''}>${h(n.partner)}</label>
      </fieldset>`}
      <fieldset class="seg compact"><legend>For</legend>
        ${ownerOpts.map(([k, l]) => `<label data-text="${h(l)}"><input type="radio" name="owner" value="${k}" ${d.owner === k ? 'checked' : ''}>${h(l)}</label>`).join('')}
      </fieldset>
    </div>
    ${d.pay === 'amazon' ? `<p class="hint">From the shared Amazon Pay balance (${fmt(L.walletStatus(S.txns, S.settings).balance)} left). The wallet is half each, so only a spend for one of you changes who owes whom.</p>` : ''}` : ''}
    ${d.type === 'income' ? `<fieldset class="seg compact"><legend>Into</legend>
      ${[['jupiter', 'Jupiter'], ['amazon', 'Amazon Pay bal.'], ['cash', 'Cash']].map(([k, l]) => `<label data-text="${l}"><input type="radio" name="incomeAccount" value="${k}" ${d.incomeAccount === k ? 'checked' : ''}>${l}</label>`).join('')}
    </fieldset>` : ''}

    <div class="meta-row">
      <label class="date-chip">${icon('calendar')}<input type="date" name="date" value="${d.date}" max="${L.addDays(today(), 60)}" aria-label="Date"></label>
      <input class="note" name="note" value="${h(d.note)}" placeholder="${d.pay === 'house' ? 'e.g. November rent' : 'Note'}" aria-label="Note">
    </div>
    ${d.owner === 'house' && d.type === 'expense' ? `<p class="hint">House spend: ${h(n.house)} adds it to the house total and takes it off your rent. It doesn’t count as your own spend.</p>` : ''}
    ${d.pay === 'house' && d.type === 'expense' ? `<p class="hint">${h(n.house)}’s monthly bill: adds to what you owe. Date it in the month it’s for.</p>` : ''}
    </div>

    <div class="keypad" role="group" aria-label="Amount keypad">
      ${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map(k => `<button type="button" class="key" data-key="${k}" aria-label="${k === 'del' ? 'Delete' : k === '.' ? 'Decimal point' : k}">${k === 'del' ? icon('delete') : k}</button>`).join('')}
    </div>
    <div class="sheet-actions">
      ${d.id ? `<button type="button" class="btn ghost danger-text" data-act="delete" data-id="${h(d.id)}">${icon('trash')}<span class="sr">Delete</span></button>` : ''}
      <button type="submit" class="btn primary wide" ${canSave ? '' : 'disabled'}>${canSave ? `Save ${fmt(amt)}` : d.type === 'settle' || d.type === 'topup' || d.category ? 'Enter an amount' : 'Pick a category'}</button>
    </div>
  </form>`;
  const focusName = keepFocus && document.activeElement?.name;
  const midTop = sheet().open ? sheet().querySelector('.add-mid')?.scrollTop || 0 : 0;
  openSheet(html, { label: d.id ? 'Edit entry' : 'Add entry', cls: 'tall add-sheet' });
  const mid = sheet().querySelector('.add-mid'); if (mid) mid.scrollTop = midTop;
  if (focusName && ['merchant', 'note'].includes(focusName)) {
    const el = sheet().querySelector(`[name="${focusName}"]`);
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  }
  for (const sel of sheet().querySelectorAll('.cat-grid input:checked, .pay-row input:checked')) {
    const row = sel.closest('.hscroll'), lab = sel.closest('label');
    row.scrollLeft = lab.offsetLeft - (row.clientWidth - lab.offsetWidth) / 2; // centre it without scrolling the sheet
  }
  afterRender();
}

function settleFields(n) {
  const d = draft;
  const f = await_friend();
  const house = L.houseStatus(S.txns, S.settings);
  const partner = L.partnerBalance(S.txns, S.settings);
  const kinds = [['friend', `${n.friend}’s card`], ['house', n.house], ['partner', n.partner], ['people', 'People']];
  let who = '';
  if (d.settle === 'people') {
    const pbal = L.peopleBalances(S.txns, S.people, S.settings);
    const b = d.person ? pbal[d.person] || 0 : 0;
    const pname = d.person ? person(d.person).name : '';
    return `<fieldset class="seg" aria-label="Settle with">${kinds.map(([k, l]) => `<label data-text="${h(l)}"><input type="radio" name="settle" value="${k}" ${d.settle === k ? 'checked' : ''}>${h(l)}</label>`).join('')}</fieldset>
      ${S.people.length ? `<div class="hscroll pay-row" role="radiogroup" aria-label="Person">${S.people.map(pp => `<label class="pay-opt" data-text="${h(pp.name)}"><input type="radio" name="person" value="${h(pp.id)}" ${d.person === pp.id ? 'checked' : ''}><span class="pay-l">${h(pp.name)}</span><span class="pay-s">${fmt(Math.abs(pbal[pp.id] || 0))}${(pbal[pp.id] || 0) > 0 ? ' owed' : (pbal[pp.id] || 0) < 0 ? ' you owe' : ''}</span></label>`).join('')}</div>
      <fieldset class="seg compact wrap4" aria-label="What happened">${['repaid', 'got', 'lent', 'borrowed'].map(k => `<label data-text="${h(IOU_TEXT[k](pname || '…'))}"><input type="radio" name="kind" value="${k}" ${d.kind === k ? 'checked' : ''}>${h({ repaid: 'I paid back', got: 'Got paid back', lent: 'I lent', borrowed: 'I borrowed' }[k])}</label>`).join('')}</fieldset>
      <p class="hint">${pname ? (b > 0 ? `${h(pname)} owes you ${fmt(b)}` : b < 0 ? `You owe ${h(pname)} ${fmt(-b)}` : `You and ${h(pname)} are square`) : ''}${Math.abs(b) > 0 && ((b < 0 && d.kind === 'repaid') || (b > 0 && d.kind === 'got')) ? ` · <button type="button" class="link" data-act="fill" data-v="${Math.abs(b)}">Use ${fmt(Math.abs(b))}</button>` : ''}</p>`
      : `<p class="hint">No people yet. <button type="button" class="link" data-act="person-new">Add someone</button> you lend to or borrow from.</p>`}`;
  }
  if (d.settle === 'friend') who = `<fieldset class="seg compact"><legend>Who paid ${h(n.friend)}</legend>
      <label data-text="Me"><input type="radio" name="from" value="me" ${d.from === 'me' ? 'checked' : ''}>Me</label>
      <label data-text="${h(n.partner)}"><input type="radio" name="from" value="partner" ${d.from === 'partner' ? 'checked' : ''}>${h(n.partner)}</label></fieldset>`;
  if (d.settle === 'partner') who = `<fieldset class="seg compact"><legend>Direction</legend>
      <label data-text="${h(n.partner)} paid me"><input type="radio" name="from" value="partner" ${d.from === 'partner' ? 'checked' : ''}>${h(n.partner)} paid me</label>
      <label data-text="I paid ${h(n.partner)}"><input type="radio" name="from" value="me" ${d.from === 'me' ? 'checked' : ''}>I paid ${h(n.partner)}</label></fieldset>`;
  const owedLine = d.settle === 'friend' ? `Owed on the card: you ${fmt(f.owed.me)} · ${h(n.partner)} ${fmt(f.owed.partner)}` :
    d.settle === 'house' ? (house.owed >= 0 ? `You owe ${h(n.house)} ${fmt(house.owed)}` : `${h(n.house)} owes you ${fmt(-house.owed)}`) :
    (partner > 0 ? `${h(n.partner)} owes you ${fmt(partner)}` : partner < 0 ? `You owe ${h(n.partner)} ${fmt(-partner)}` : 'You’re all square');
  const suggest = d.settle === 'friend' ? (d.from === 'partner' ? f.owed.partner : f.owed.me) : d.settle === 'house' ? Math.max(0, house.owed) : Math.abs(partner);
  return `<fieldset class="seg" aria-label="Settle with">${kinds.map(([k, l]) => `<label data-text="${h(l)}"><input type="radio" name="settle" value="${k}" ${d.settle === k ? 'checked' : ''}>${h(l)}</label>`).join('')}</fieldset>
    ${who}
    <p class="hint">${owedLine}${suggest > 0 ? ` · <button type="button" class="link" data-act="fill" data-v="${suggest}">Use ${fmt(suggest)}</button>` : ''}</p>`;
}
function topupFields(n) {
  const d = draft;
  const w = L.walletStatus(S.txns, S.settings);
  const from = [['friend', `${n.friend}’s card`], ['me', 'My Jupiter'], ['partner', n.partner]];
  return `<p class="hint center">Money into the shared Amazon Pay balance (${fmt(w.balance)} now).</p>
    <fieldset class="seg compact"><legend>From</legend>${from.map(([k, l]) => `<label data-text="${h(l)}"><input type="radio" name="from" value="${k}" ${d.from === k ? 'checked' : ''}>${h(l)}</label>`).join('')}</fieldset>
    <p class="hint">${d.from === 'friend' ? `Adds to what you both owe ${h(n.friend)}, half each.` : d.from === 'me' ? `You loaded the joint wallet, so ${h(n.partner)} owes you half.` : `${h(n.partner)} loaded it, so you owe half.`}</p>`;
}

function await_friend() { return L.friendStatus(S.txns, today(), S.settings); }

function amountDisplay() {
  const s = draft.amountStr;
  if (!s) return '<span class="cur">₹</span>0';
  const [i, dec] = s.split('.');
  const intFmt = Number(i || 0).toLocaleString('en-IN');
  return `<span class="cur">₹</span>${intFmt}${dec !== undefined ? '.' + dec : ''}`;
}

function keypadPress(k) {
  let s = draft.amountStr;
  if (k === 'del') s = s.slice(0, -1);
  else if (k === '.') { if (!s.includes('.')) s = (s || '0') + '.'; }
  else {
    if (s.includes('.') && s.split('.')[1].length >= 2) return;
    if (s.replace('.', '').length >= 9) return;
    s = s === '0' ? k : s + k;
  }
  draft.amountStr = s;
  const out = sheet().querySelector('.amount');
  if (out) { out.innerHTML = amountDisplay(); out.classList.toggle('zero', !amountPaise()); }
  updateSaveBtn();
}

function updateSaveBtn() {
  const btn = sheet().querySelector('.sheet-actions [type=submit]');
  if (!btn) return;
  const amt = amountPaise();
  const noCat = draft.type === 'settle' || draft.type === 'topup';
  const ok = amt > 0 && (noCat || draft.category);
  btn.disabled = !ok;
  btn.textContent = ok ? `Save ${fmt(amt)}` : noCat || draft.category ? 'Enter an amount' : 'Pick a category';
}

function syncDraftFromForm(form) {
  const fd = new FormData(form);
  for (const k of ['type', 'category', 'pay', 'paidBy', 'owner', 'date', 'settle', 'from', 'incomeAccount', 'merchant', 'note', 'person', 'kind']) {
    if (fd.has(k)) draft[k] = fd.get(k);
  }
}

async function saveDraft() {
  const d = draft;
  const amount = amountPaise();
  if (!amount) return;
  const old = d.orig || {};
  const t = { ...old, id: d.id || L.uid(), amount, date: d.date || today(), note: d.note.trim(), createdAt: old.createdAt || Date.now(), source: old.source || 'manual' };
  delete t.needsReview; delete t.guess;
  const p = period(0);
  const before = L.categorySpend(S.txns, p, S.settings.budgetBasis);
  if (d.type === 'expense') {
    const pay = L.PAY_OPTIONS.find(o => o.id === d.pay) || L.PAY_OPTIONS[0];
    Object.assign(t, { type: 'expense', category: d.category, merchant: d.merchant.trim(), account: pay.account, method: pay.method, paidBy: d.paidBy, owner: d.owner });
    if (pay.account === 'house' && t.owner === 'house') t.owner = 'shared';
    if (pay.account === 'amazon') t.paidBy = 'wallet';
    if (pay.method === 'giftcard') t.owner = 'me'; // the gift card is yours: she doesn't pay for what it buys
    else if (d.paidBy === 'partner' && ['jupiter', 'cash'].includes(pay.account)) { t.account = 'partner'; t.method = null; }
    delete t.settle; delete t.from; delete t.person; delete t.kind;
    S.settings.lastPay = d.pay; S.settings.lastOwner = d.owner === 'house' ? S.settings.lastOwner : d.owner;
    // Learn: a re-categorised bank entry teaches a rule for its payee.
    if (old.source === 'bank' && old.category !== d.category && (old.payee || old.merchant)) offerRule = { match: old.payee || old.merchant, category: d.category };
  } else if (d.type === 'topup') {
    const from = L.TOPUP_FROM.includes(d.from) ? d.from : 'friend';
    Object.assign(t, { type: 'topup', from, account: from === 'friend' ? 'friend' : from === 'me' ? 'jupiter' : 'partner', method: from === 'me' ? 'upi' : null, category: null, merchant: 'Amazon Pay', owner: null, paidBy: null });
    delete t.settle; delete t.person; delete t.kind;
  } else if (d.type === 'income') {
    Object.assign(t, { type: 'income', category: d.category, merchant: d.merchant.trim(), account: d.incomeAccount, method: null, paidBy: 'me', owner: 'me' });
    delete t.settle; delete t.from; delete t.person; delete t.kind;
  } else if (d.settle === 'people') {
    if (!d.person) return;
    Object.assign(t, { type: 'iou', person: d.person, kind: d.kind, category: null, merchant: '', owner: null, paidBy: null });
    delete t.settle; delete t.from;
    t.account = old.account && old.account !== 'partner' ? old.account : 'jupiter';
    t.method = t.account === 'jupiter' ? (old.method || 'upi') : null;
  } else {
    Object.assign(t, { type: 'settle', settle: d.settle, from: d.settle === 'house' ? 'me' : d.from, category: null, merchant: '', owner: null, paidBy: null });
    delete t.person; delete t.kind;
    t.account = t.from === 'me' ? (old.account && old.account !== 'partner' ? old.account : 'jupiter') : 'partner';
    t.method = t.account === 'jupiter' ? (old.method || 'upi') : null;
  }
  // Added to explain a gap: the bank's balance already includes it, so it mustn't move Jupiter again.
  if (d.fillsGap && !d.id && S.settings.bankGap) {
    if (t.account === 'jupiter') t.createdAt = Math.min(t.createdAt, S.settings.bankAsOf || t.createdAt);
    L.fillBankGap(S.settings, t);
  }
  const i = S.txns.findIndex(x => x.id === t.id);
  if (i >= 0) S.txns[i] = t; else S.txns.push(t);
  await db.put('txns', t);
  await saveMeta();
  requestPersist();
  const after = L.categorySpend(S.txns, p, S.settings.budgetBasis);
  await closeSheet();
  render();
  // Alert when this entry pushes a category over the warning line or the limit.
  const c = S.categories.find(x => x.id === t.category);
  let alerted = false;
  if (c && c.limit && t.date >= p.start && t.date <= p.end) {
    const a = L.budgetState(before[c.id] || 0, c.limit, S.settings.alertAt).level;
    const b = L.budgetState(after[c.id] || 0, c.limit, S.settings.alertAt).level;
    const rank = { none: 0, ok: 0, full: 0, close: 1, over: 2 };
    if (rank[b] > rank[a]) {
      alerted = true;
      toast(b === 'over' ? `${c.name} is over its limit by ${fmt((after[c.id] || 0) - c.limit)}` : `${c.name} is at ${Math.round(((after[c.id] || 0) / c.limit) * 100)}% of ${fmt(c.limit)}`, b === 'over' ? 'crit' : 'warn');
    }
  }
  if (offerRule) {
    const r = offerRule; offerRule = null;
    toast(`Always file “${r.match}” under ${cat(r.category).name}?`, 'info', { label: 'Yes', fn: async () => { S.rules.push({ match: L.normalise(r.match), category: r.category }); await saveMeta(); toast('Rule added'); } });
  } else if (!alerted) toast(d.id ? 'Saved' : `Added ${fmt(amount)}`);
}
let offerRule = null;

async function pasteSms() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { /* denied */ }
  const p = L.parseBankSms(text);
  if (!p.amount) {
    if (!draft || !sheet().open) openAdd();
    toast('No amount found on the clipboard. Copy the bank SMS first.', 'warn');
    return;
  }
  const category = L.categorise(p.merchant, S.rules);
  const valid = S.categories.some(c => c.id === category);
  const over = { amountStr: String(p.amount / 100), merchant: p.merchant, type: p.dir === 'in' ? 'income' : 'expense', category: p.dir === 'in' ? 'income' : (valid ? category : null) };
  if (draft && sheet().open) { Object.assign(draft, over); renderAdd(); }
  else openAdd(over);
}

// ---------- detail sheets ----------
function friendDetail() {
  const n = names();
  const f = L.friendStatus(S.txns, today(), S.settings);
  const recent = sortTxns(S.txns.filter(t => (t.type === 'expense' && t.account === 'friend') || (t.type === 'topup' && t.from === 'friend') || (t.type === 'settle' && t.settle === 'friend'))).slice(0, 8);
  openSheet(`<div class="sheet-head"><h1 class="sheet-title">${h(n.friend)}’s card</h1><button class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <p class="big-num">${money(f.total)}</p><p class="muted center">owed in total</p>
    <dl class="kpis light">
      <div><dt>You</dt><dd>${fmt(f.owed.me)}</dd></div><div><dt>${h(n.partner)}</dt><dd>${fmt(f.owed.partner)}</dd></div>
      <div><dt>This cycle</dt><dd>${fmt(f.unbilled)}</dd></div>
    </dl>
    <p class="hint">Bill closes on the ${ordinal(S.settings.friendBillDay)}, pay back by the ${ordinal(S.settings.friendDueDay)}. ${f.dueNow > 0 ? `<b>${fmt(f.dueNow)}</b> from the bill of ${shortDate(f.lastBill)} is due ${shortDate(f.dueDate)}.` : 'Nothing billed is pending.'} Spends since ${shortDate(f.cycle.start)} go on the next bill (${shortDate(f.nextBill)}).</p>
    ${recent.length ? `<ul class="rows" role="list">${recent.map(txnRow).join('')}</ul>` : ''}
    <div class="sheet-actions"><button class="btn primary wide" data-act="settle" data-kind="friend">Paid ${h(n.friend)} back</button></div>`, { label: `${n.friend}'s card` });
}

// "What makes up ₹10,638": the parts of the starting balance, then everything added since,
// each signed the way the headline reads (they owe you, or you owe them).
// A bare starting balance with nothing after it needs no breakdown.
const PERSON_LINE = { lent: 'You lent', got: 'Paid you back', borrowed: 'You borrowed', repaid: 'You paid back' };
function breakdownHtml(bd, who, label) {
  if (!bd.lines.length && bd.start.every(p => !p.label)) return '';
  const dir = bd.total < 0 ? -1 : 1;
  const amt = (a) => { const v = a * dir; return `<b>${v < 0 ? '−' + fmt(-v) : fmt(v)}</b>`; };
  const start = bd.start.map(p => `<li><span>${h(p.label || (bd.start.length > 1 ? 'Other' : 'Starting balance'))}</span>${amt(p.amount)}</li>`);
  const since = bd.lines.map(l => `<li><span>${h(label(l))}${l.n > 1 ? ` <span class="bd-n">· ${l.n} payments</span>` : ''}</span>${amt(l.amount)}</li>`);
  const head = (t) => `<li class="bd-group" aria-hidden="true">${t}</li>`;
  const parts = bd.start.some(p => p.label); // a starting balance split into parts gets its own group
  return `<h2 class="mini-h">Breakdown</h2>
    <ul class="plain breakdown">
      ${parts ? head('Starting balance') : ''}${start.join('')}
      ${parts && since.length ? head('Since then') : ''}${since.join('')}
      <li class="bd-total"><span>${bd.total > 0 ? `${h(who)} owes you` : bd.total < 0 ? `You owe ${h(who)}` : 'All square'}</span><b>${fmt(Math.abs(bd.total))}</b></li>
    </ul>`;
}

function houseDetail() {
  const n = names();
  const hs = L.houseStatus(S.txns, S.settings);
  const items = sortTxns(S.txns.filter(t => (t.type === 'expense' && (t.account === 'house' || t.owner === 'house')) || (t.type === 'settle' && t.settle === 'house')));
  const covered = items.filter(t => t.owner === 'house');
  const coveredTotal = covered.reduce((a, t) => a + t.amount, 0);
  openSheet(`<div class="sheet-head"><h1 class="sheet-title">${h(n.house)}</h1><button class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <p class="big-num ${hs.owed < 0 ? 'pos' : ''}">${money(Math.abs(hs.owed))}</p><p class="muted center">${hs.owed > 0 ? `you owe ${h(n.house)}` : hs.owed < 0 ? `${h(n.house)} owes you` : 'settled'}</p>
    ${breakdownHtml(L.houseBreakdown(S.txns, S.settings), n.house, (l) => l.key === 'bill' ? `Bills from ${n.house}` : l.key === 'paid' ? `You paid ${n.house}` : `${cat(l.cat).name} you paid for`)
      || (S.settings.houseOpening ? `<p class="hint">Includes a starting balance of ${fmt(Math.abs(S.settings.houseOpening))} (${S.settings.houseOpening > 0 ? 'you owed' : 'owed to you'}).</p>` : '')}
    ${hs.open.length ? `<h2 class="mini-h">Open bills</h2><ul class="plain">${hs.open.map(b => `<li><span>${h(b.note || 'Bill · ' + shortDate(b.date))}</span><b>${fmt(b.left)}</b></li>`).join('')}</ul>` : ''}
    ${covered.length ? `<h2 class="mini-h">House spends you covered · ${fmt(coveredTotal)}</h2><p class="hint">Send this list to ${h(n.house)} before the monthly calculation.</p><button class="btn ghost sm" data-act="copy-house">${icon('clipboard')}Copy list</button>` : ''}
    ${items.length ? `<ul class="rows" role="list">${items.slice(0, 30).map(txnRow).join('')}</ul>` : `<p class="hint">Add ${h(n.house)}’s monthly bill with <b>+</b> → Paid with: <b>${h(n.house)}’s bill</b>. Groceries you buy for the house: <b>For: ${h(n.house)}</b>.</p>`}
    <div class="sheet-actions"><button class="btn ghost" data-act="house-bill">${icon('plus')}Add bill</button><button class="btn primary wide" data-act="settle" data-kind="house">Paid ${h(n.house)}</button></div>`, { label: n.house });
}

function partnerDetail() {
  const n = names();
  const bal = L.partnerBalance(S.txns, S.settings);
  const items = sortTxns(S.txns.filter(t => (t.type === 'expense' && (t.owner === 'shared' || t.owner === 'partner' || t.paidBy === 'partner')) || (t.type === 'topup' && t.from !== 'friend') || (t.type === 'settle' && t.settle === 'partner'))).slice(0, 12);
  openSheet(`<div class="sheet-head"><h1 class="sheet-title">${h(n.partner)}</h1><button class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <p class="big-num ${bal > 0 ? 'pos' : ''}">${money(Math.abs(bal))}</p><p class="muted center">${bal > 0 ? `${h(n.partner)} owes you` : bal < 0 ? `you owe ${h(n.partner)}` : 'all square'}</p>
    <p class="hint">Shared spends split 50/50. Spends marked “For ${h(n.partner)}” count fully to ${h(n.partner)}. ${h(n.friend)}’s card is tracked separately.</p>
    ${items.length ? `<ul class="rows" role="list">${items.map(txnRow).join('')}</ul>` : ''}
    <div class="sheet-actions"><button class="btn primary wide" data-act="settle" data-kind="partner">Settle up</button></div>`, { label: n.partner });
}

function personDetail(id) {
  const pp = person(id);
  const b = L.peopleBalances(S.txns, S.people, S.settings)[id] || 0;
  const items = sortTxns(S.txns.filter(t => t.type === 'iou' && t.person === id));
  openSheet(`<div class="sheet-head"><h1 class="sheet-title">${h(pp.name)}</h1><button class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <p class="big-num ${b > 0 ? 'pos' : ''}">${money(Math.abs(b))}</p><p class="muted center">${b > 0 ? `${h(pp.name)} owes you` : b < 0 ? `you owe ${h(pp.name)}` : 'all square'}</p>
    ${pp.note ? `<p class="hint">${h(pp.note)}</p>` : ''}
    ${breakdownHtml(L.personBreakdown(S.txns, pp, S.settings), pp.name, (l) => PERSON_LINE[l.key])
      || (pp.opening ? `<p class="hint">Includes a starting balance of ${fmt(Math.abs(pp.opening))} (${pp.opening > 0 ? 'owed to you' : 'you owed'}).</p>` : '')}
    ${items.length ? `<ul class="rows" role="list">${items.slice(0, 30).map(txnRow).join('')}</ul>` : ''}
    <div class="sheet-actions"><button class="btn ghost" data-act="person-edit" data-id="${h(id)}">${icon('edit')}<span class="sr">Edit ${h(pp.name)}</span></button>
      <button class="btn primary wide" data-act="person-settle" data-id="${h(id)}" data-kind="${b > 0 ? 'got' : 'repaid'}">${b > 0 ? 'Got paid back' : b < 0 ? 'I paid back' : 'Add entry'}</button></div>`, { label: pp.name });
}

function personForm(id) {
  const pp = id ? person(id) : { name: '', opening: 0, note: '' };
  openSheet(`<form id="person-form" data-id="${h(id || '')}">
    <div class="sheet-head"><h1 class="sheet-title">${id ? 'Edit person' : 'Add person'}</h1><button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <label class="field"><span>Name</span><input name="name" value="${h(pp.name)}" required autocomplete="off" autofocus></label>
    <label class="field"><span>Balance right now (₹)</span><input name="opening" type="number" inputmode="decimal" step="0.01" min="0" value="${pp.opening ? Math.abs(pp.opening) / 100 : ''}" placeholder="0"></label>
    <fieldset class="seg-field"><legend>That amount</legend><div class="seg">
      <label data-text="They owe me"><input type="radio" name="dir" value="owed" ${pp.opening >= 0 ? 'checked' : ''}>They owe me</label>
      <label data-text="I owe them"><input type="radio" name="dir" value="owe" ${pp.opening < 0 ? 'checked' : ''}>I owe them</label>
    </div></fieldset>
    <label class="field"><span>Note (optional)</span><input name="note" value="${h(pp.note || '')}" placeholder="e.g. iPhone + MacBook loan"></label>
    <div class="sheet-actions">${id ? `<button type="button" class="btn ghost danger-text" data-act="person-del" data-id="${h(id)}">Remove</button>` : ''}<button class="btn primary wide">Save</button></div>
  </form>`, { label: id ? 'Edit person' : 'Add person' });
}

function goalSheet(id) {
  const g = S.goals.find(x => x.id === id);
  if (!g) return;
  const pr = L.goalProgress(g);
  openSheet(`<form id="goal-move" data-id="${h(id)}">
    <div class="sheet-head"><h1 class="sheet-title">${h(g.name)}</h1><button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <p class="big-num">${money(pr.saved)}</p><p class="muted center">of ${fmt(g.target)}${g.by ? ` · by ${shortDate(g.by)}` : ''}</p>
    <div class="meter goal" aria-hidden="true"><span style="width:${pr.ratio * 100}%"></span></div>
    ${g.note ? `<p class="hint">${h(g.note)}</p>` : ''}
    <label class="field big"><span>Put aside (₹)</span><input name="amount" type="number" inputmode="decimal" step="1" placeholder="${pr.left ? Math.round(pr.left / 100) : ''}" autofocus></label>
    <fieldset class="seg-field"><legend>Move</legend><div class="seg compact">
      <label data-text="Add"><input type="radio" name="dir" value="in" checked>Add</label>
      <label data-text="Take out"><input type="radio" name="dir" value="out">Take out</label>
    </div></fieldset>
    ${(g.moves || []).length ? `<ul class="plain">${[...g.moves].reverse().slice(0, 8).map(m => `<li><span>${shortDate(m.date)}${m.note ? ' · ' + h(m.note) : ''}</span><b>${m.amount < 0 ? '−' : '+'}${fmt(Math.abs(m.amount))}</b></li>`).join('')}</ul>` : ''}
    <div class="sheet-actions"><button type="button" class="btn ghost" data-act="goal-edit" data-id="${h(id)}">${icon('edit')}<span class="sr">Edit goal</span></button><button class="btn primary wide">Save</button></div>
  </form>`, { label: g.name });
}

function goalForm(id) {
  const g = id ? S.goals.find(x => x.id === id) : { name: '', target: 0, by: '', note: '' };
  openSheet(`<form id="goal-form" data-id="${h(id || '')}">
    <div class="sheet-head"><h1 class="sheet-title">${id ? 'Edit goal' : 'New goal'}</h1><button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <label class="field"><span>Goal</span><input name="name" value="${h(g.name)}" required placeholder="e.g. Home advance" autofocus></label>
    <div class="grid2">
      <label class="field"><span>Target (₹)</span><input name="target" type="number" inputmode="numeric" min="0" step="500" value="${g.target ? g.target / 100 : ''}" required></label>
      <label class="field"><span>By (optional)</span><input name="by" type="date" value="${h(g.by || '')}"></label>
    </div>
    <label class="field"><span>Note</span><input name="note" value="${h(g.note || '')}" placeholder="Where the money is kept"></label>
    <div class="sheet-actions">${id ? `<button type="button" class="btn ghost danger-text" data-act="goal-del" data-id="${h(id)}">Delete</button>` : ''}<button class="btn primary wide">Save goal</button></div>
  </form>`, { label: 'Goal' });
}

function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

function limitSheet(id) {
  const c = S.categories.find(x => x.id === id);
  if (!c) return;
  const p = period();
  const spent = L.categorySpend(S.txns, p, S.settings.budgetBasis)[c.id] || 0;
  const avg = averageSpend(c.id);
  openSheet(`<form id="limit-form" data-cat="${h(c.id)}">
    <div class="sheet-head"><h1 class="sheet-title"><span class="tile cat sm" style="--h:${hueFor(c.id)}">${icon(c.icon)}</span>${h(c.name)}</h1><button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <label class="field big"><span>Monthly limit (₹)</span><input name="limit" type="number" inputmode="numeric" min="0" step="100" value="${c.limit ? c.limit / 100 : ''}" placeholder="No limit" autofocus></label>
    <p class="hint">This month so far: <b>${fmt(spent)}</b>${avg ? ` · average of the last 3 months: <b>${fmt(avg)}</b> <button type="button" class="link" data-act="fill-limit" data-v="${Math.ceil(avg / 50000) * 500}">Use ${fmt(Math.ceil(avg / 50000) * 50000)}</button>` : ''}. You’ll be warned at ${S.settings.alertAt}% and when it goes over.</p>
    <div class="sheet-actions">${c.limit ? `<button type="button" class="btn ghost" data-act="clear-limit">Remove limit</button>` : ''}<button class="btn primary wide">Save</button></div>
  </form>`, { label: `${c.name} limit` });
}

function averageSpend(catId) {
  const ps = L.previousPeriods(period(0), S.settings, S.txns, 4).slice(1);
  const vals = ps.map(p => L.categorySpend(S.txns, p, S.settings.budgetBasis)[catId] || 0);
  const nonZero = vals.filter(Boolean);
  return nonZero.length ? Math.round(nonZero.reduce((a, b) => a + b, 0) / nonZero.length) : 0;
}

function sortOptions(dir) {
  const n = names();
  return dir === 'in'
    ? [['salary', 'Salary', 'salary'], ['income', 'Other income', 'income'], ['transfer', 'Transfer / savings', 'transfer'], ['settle:partner', `${n.partner} paid me`, 'users'],
       ...S.people.flatMap(pp => [[`iou:got:${pp.id}`, `${pp.name} paid back`, 'person'], [`iou:borrowed:${pp.id}`, `Borrowed from ${pp.name}`, 'person']])]
    : [...S.categories.map(c => [c.id, c.name, c.icon]), ['transfer', 'Transfer / savings', 'transfer'], ['settle:friend', `Paid ${n.friend} back`, 'card'], ['settle:house', `Paid ${n.house}`, 'rent'], ['settle:partner', `Paid ${n.partner}`, 'users'],
       ...S.people.flatMap(pp => [[`iou:repaid:${pp.id}`, `Paid ${pp.name} back`, 'person'], [`iou:lent:${pp.id}`, `Lent to ${pp.name}`, 'person']])];
}

// File every line in a payee group, optionally remember it as a rule (with who it's for), and
// return copies of everything changed so the step can be undone.
async function fileGroup(g, v, { remember = false, owner = null } = {}) {
  const before = [], touched = [];
  const file = (t, dir) => {
    before.push(structuredClone(t));
    applyKind(t, v, dir);
    if (owner && t.type === 'expense') t.owner = owner;
    touched.push(t);
  };
  const rulesBefore = structuredClone(S.rules);
  for (const t of g.items) file(t, g.dir);
  if (remember && (g.payee || g.merchant)) {
    const match = L.normalise(g.payee || g.merchant);
    S.rules = S.rules.filter(r => r.match !== match);
    S.rules.push({ match, category: v, ...(owner && owner !== 'me' && g.dir === 'out' ? { owner } : {}) });
    // Apply the new rule to other open lines too.
    for (const t of S.txns.filter(t => t.needsReview && L.normalise([t.narration, t.merchant, t.payee].join(' ')).includes(match))) file(t, t.type === 'income' ? 'in' : 'out');
  }
  await db.put('txns', ...touched);
  await saveMeta();
  return { before, rulesBefore, count: touched.length };
}

// ---------- sort: one shop at a time ----------
// Every payment still without a category, grouped by shop or UPI handle. This month's shops come
// first, spends before money in, then the ones with the most payments. One tap files the whole
// group and moves on.
let sortQ = null;
function sortGroups() {
  const p = period(0);
  const recent = (g) => g.items.some(t => t.date >= p.start) ? 1 : 0;
  return groupByPayee(S.txns.filter(t => t.needsReview)).filter(g => !sortQ?.skipped.has(g.key))
    .sort((a, b) => recent(b) - recent(a) || (a.dir === 'out' ? 0 : 1) - (b.dir === 'out' ? 0 : 1) || b.items.length - a.items.length || b.total - a.total);
}
const sortShopsLeft = () => groupByPayee(S.txns.filter(t => t.needsReview)).length;

function startSort() { sortQ = { done: 0, skipped: new Set(), undo: null, owner: 'me' }; sortSheet(); }

function sortSheet() {
  const gs = sortGroups();
  const g = gs[0];
  const undo = sortQ.undo ? `<p class="sort-last">${icon('check')}<span class="sort-last-t">${h(sortQ.undo.label)}</span><button type="button" class="link" data-act="sort-undo">Undo</button></p>` : '';
  if (!g) {
    openSheet(`<div class="sheet-head"><h1 class="sheet-title">All sorted</h1><button class="icon-btn" data-act="sort-close" aria-label="Close">${icon('x')}</button></div>
      <p class="muted">${sortQ.done ? `You sorted ${sortQ.done} shop${sortQ.done > 1 ? 's' : ''}.` : 'Nothing is waiting for a category.'}${sortQ.skipped.size ? ` ${sortQ.skipped.size} skipped for later.` : ''}</p>
      ${undo}
      <div class="sheet-actions"><button class="btn primary wide" data-act="sort-close">Done</button></div>`, { label: 'Sort payments' });
    return;
  }
  const n = names();
  const recent = sortTxns(g.items.slice()).slice(0, 3);
  const owners = [['me', 'Me'], ['shared', 'Shared'], ['partner', n.partner], ['house', 'House']];
  openSheet(`<form id="sort-form" class="sorter" data-key="${h(g.key)}">
    <div class="sheet-head">
      <div class="sort-top"><p class="eyebrow">${gs.length} shop${gs.length > 1 ? 's' : ''} to sort${sortQ.done ? ` · ${sortQ.done} done` : ''}</p><h1 class="sheet-title">${h(g.merchant)}</h1></div>
      <button type="button" class="icon-btn" data-act="sort-close" aria-label="Close">${icon('x')}</button>
    </div>
    ${undo}
    <p class="muted">${g.dir === 'in' ? 'Money in · ' : ''}${g.items.length} payment${g.items.length > 1 ? 's' : ''} · ${fmt(g.total)}${g.payee ? ` · <span class="mono">${h(g.payee)}</span>` : ''}</p>
    <ul class="sort-peek" role="list">${recent.map(t => `<li><span>${h(L.dayLabel(t.date))}</span><span class="sort-amt">${fmt(t.amount)}</span></li>`).join('')}${g.items.length > 3 ? `<li class="more">and ${g.items.length - 3} more</li>` : ''}</ul>
    ${g.dir === 'out' ? `<fieldset class="seg-field"><legend>Who it’s for</legend><div class="seg compact">
      ${owners.map(([k, l]) => `<label data-text="${h(l)}"><input type="radio" name="owner" value="${k}" ${sortQ.owner === k ? 'checked' : ''}>${h(l)}</label>`).join('')}
    </div></fieldset>` : ''}
    <p class="sort-ask">What is it? One tap files ${g.items.length > 1 ? `all ${g.items.length}` : 'it'}.</p>
    <div class="opt-grid" role="radiogroup" aria-label="What is it?">
      ${sortOptions(g.dir).map(([v, l, ic]) => `<label class="cat-opt" style="--h:${hueFor(v)}"><input type="radio" name="cat" value="${h(v)}"><span class="tile cat">${icon(ic)}</span><span class="cat-name">${h(l)}</span></label>`).join('')}
    </div>
    <label class="check"><input type="checkbox" name="remember" checked><span>Always file this shop this way</span></label>
    <div class="sheet-actions"><button type="button" class="btn ghost wide" data-act="sort-skip">Skip for now</button></div>
  </form>`, { label: 'Sort payments', cls: 'tall' });
}

async function sortPick(form) {
  const fd = new FormData(form);
  const v = fd.get('cat');
  const g = sortGroups().find(x => x.key === form.dataset.key);
  if (!g || !v) return;
  const owner = g.dir === 'out' ? (fd.get('owner') || 'me') : null;
  const res = await fileGroup(g, v, { remember: !!fd.get('remember'), owner });
  sortQ.undo = { ...res, label: `${g.merchant} → ${ruleLabel(v)}` };
  sortQ.done++;
  render();
  sortSheet();
}

async function sortUndo() {
  const u = sortQ?.undo;
  if (!u) return;
  for (const old of u.before) { const i = S.txns.findIndex(x => x.id === old.id); if (i >= 0) S.txns[i] = old; }
  await db.put('txns', ...u.before);
  S.rules = u.rulesBefore;
  await saveMeta();
  sortQ.undo = null; sortQ.done = Math.max(0, sortQ.done - 1);
  render(); sortSheet();
}

function groupSheet(key) {
  const g = groupByPayee(S.txns.filter(t => t.needsReview)).find(x => x.key === key);
  if (!g) return;
  const opts = sortOptions(g.dir);
  openSheet(`<form id="group-form" data-key="${h(key)}">
    <div class="sheet-head"><h1 class="sheet-title">${h(g.merchant)}</h1><button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <p class="muted">${g.items.length} payment${g.items.length > 1 ? 's' : ''} · ${fmt(g.total)}${g.payee ? ` · <span class="mono">${h(g.payee)}</span>` : ''}</p>
    <div class="opt-grid" role="radiogroup" aria-label="What is it?">
      ${opts.map(([v, l, ic]) => `<label class="cat-opt" style="--h:${hueFor(v)}"><input type="radio" name="cat" value="${h(v)}" required><span class="tile cat">${icon(ic)}</span><span class="cat-name">${h(l)}</span></label>`).join('')}
    </div>
    <label class="check"><input type="checkbox" name="remember" checked><span>Remember for future imports</span></label>
    <div class="sheet-actions"><button class="btn primary wide">Apply to ${g.items.length}</button></div>
  </form>`, { label: g.merchant, cls: 'tall' });
}

function ruleSheet(i) {
  const r = i != null ? S.rules[i] : { match: '', category: 'food' };
  const n = names();
  const opts = [...S.categories.map(c => [c.id, c.name]), ...L.SYSTEM_CATEGORIES.map(c => [c.id, c.name]), ['settle:friend', `Paid ${n.friend} back`], ['settle:house', `Paid ${n.house}`], ['settle:partner', `${n.partner} settle-up`], ...S.people.flatMap(pp => ['repaid', 'lent', 'got', 'borrowed'].map(k => [`iou:${k}:${pp.id}`, IOU_TEXT[k](pp.name)]))];
  openSheet(`<form id="rule-form" data-i="${i ?? ''}">
    <div class="sheet-head"><h1 class="sheet-title">${i != null ? 'Edit rule' : 'New rule'}</h1><button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <label class="field"><span>If the bank text contains</span><input name="match" value="${h(r.match)}" required placeholder="e.g. swiggy or name@okaxis" autocapitalize="none" autofocus></label>
    <label class="field"><span>File it as</span><select name="category">${opts.map(([v, l]) => `<option value="${h(v)}" ${r.category === v ? 'selected' : ''}>${h(l)}</option>`).join('')}</select></label>
    <div class="sheet-actions">${i != null ? `<button type="button" class="btn ghost danger-text" data-act="rule-del" data-i="${i}">Delete</button>` : ''}<button class="btn primary wide">Save rule</button></div>
  </form>`, { label: 'Rule' });
}

function confirmSheet(title, text, okLabel, fn, tone = 'danger') {
  openSheet(`<div class="confirm"><h1 class="sheet-title">${h(title)}</h1><p>${text}</p>
    <div class="sheet-actions"><button class="btn ghost wide" data-act="close" autofocus>Cancel</button><button class="btn ${tone} wide" data-act="confirm-ok">${h(okLabel)}</button></div></div>`, { label: title });
  confirmFn = fn;
}
let confirmFn = null;

// ---------- toasts ----------
const pendingToasts = [];
function toast(msg, level = 'ok', action) {
  if (sheet().open) { pendingToasts.push([msg, level, action]); return; }
  const region = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${level}`;
  el.setAttribute('popover', 'manual');
  el.innerHTML = `${icon(level === 'crit' || level === 'warn' ? 'alert' : level === 'info' ? 'info' : 'check')}<p>${h(msg)}</p>${action ? `<button class="toast-act">${h(action.label)}</button>` : ''}<button class="icon-btn sm toast-x" aria-label="Dismiss">${icon('x')}</button>`;
  region.append(el);
  if (el.showPopover) el.showPopover(); else el.classList.add('shown');
  $('#announce').textContent = msg + (action ? '. Actions available' : '');
  const remove = () => { if (el.hidePopover && el.matches(':popover-open')) el.hidePopover(); setTimeout(() => el.remove(), 300); };
  el.querySelector('.toast-x').addEventListener('click', remove);
  if (action) el.querySelector('.toast-act').addEventListener('click', () => { action.fn(); remove(); });
  let timer = setTimeout(function tick() { if (el.contains(document.activeElement)) timer = setTimeout(tick, 1500); else remove(); }, action ? 8000 : level === 'crit' || level === 'warn' ? 6000 : 3000);
}
function flushToasts() { while (pendingToasts.length) toast(...pendingToasts.shift()); }

// ---------- backup ----------
async function exportBackup() {
  const data = await db.exportAll();
  const name = `pocket-backup-${today()}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Pocket backup' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    S.settings.lastBackup = new Date().toISOString();
    await saveMeta();
    render();
    toast('Backup ready. Keep it in Files or iCloud Drive.');
  } catch (e) {
    if (e.name !== 'AbortError') toast('Backup failed: ' + e.message, 'crit');
  }
}

async function restoreBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    confirmSheet('Restore this backup?', `It has ${data.txns?.length ?? 0} entries from ${data.exportedAt ? L.dayLabel(data.exportedAt.slice(0, 10)) : 'an unknown date'}. Everything on this phone now will be replaced.`, 'Replace and restore', async () => {
      // Keep this phone's message-server connection if the backup doesn't carry one.
      const keep = { inboxUrl: S.settings.inboxUrl, inboxKey: S.settings.inboxKey };
      const bs = data.meta?.settings;
      if (keep.inboxUrl && keep.inboxKey && bs && !(bs.inboxUrl && bs.inboxKey)) data.meta.settings = { ...bs, ...keep };
      await db.importAll(data); await load(); render(); toast('Backup restored');
    });
  } catch (e) { toast('That file isn’t a Pocket backup.', 'crit'); }
}

async function requestPersist() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* ignore */ }
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const goEl = e.target.closest('[data-go]');
  if (goEl) { e.preventDefault(); if (sheet().open) await closeSheet(); go(goEl.dataset.go); return; }
  const key = e.target.closest('.key');
  if (key && draft) { keypadPress(key.dataset.key); return; }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const n = names();
  switch (act) {
    case 'add': openAdd(); break;
    case 'gap-add': {
      const g = S.settings.bankGap; if (!g) break;
      openAdd({ type: g.amount > 0 ? 'income' : 'expense', amountStr: String(Math.abs(g.amount) / 100), pay: 'jupiter:gpay', incomeAccount: 'jupiter', fillsGap: true });
      break;
    }
    case 'gap-dismiss': S.settings.bankGap = null; await saveMeta(); render(); toast('Ignored. Jupiter keeps the bank’s balance.'); break;
    case 'close': closeSheet(); break;
    case 'edit': { const t = S.txns.find(x => x.id === el.dataset.id); if (t) (canMark(t) ? markSheet(t) : openAdd(draftFromTxn(t))); break; }
    case 'edit-full': { const t = S.txns.find(x => x.id === el.dataset.id); if (t) openAdd(draftFromTxn(t)); break; }
    case 'mark-done': await closeSheet(); if (markRule) { const r = markRule; markRule = null; toast(`Always file “${r.match}” under ${cat(r.category).name}?`, 'info', { label: 'Yes', fn: async () => { S.rules = S.rules.filter(x => L.normalise(x.match) !== L.normalise(r.match)); S.rules.push({ match: L.normalise(r.match), category: r.category }); await saveMeta(); toast('Rule added'); } }); } break;
    case 'delete': {
      const t = S.txns.find(x => x.id === el.dataset.id);
      if (!t) break;
      S.txns = S.txns.filter(x => x.id !== t.id); await db.del('txns', t.id);
      await closeSheet(); render();
      toast('Deleted', 'ok', { label: 'Undo', fn: async () => { S.txns.push(t); await db.put('txns', t); render(); } });
      break;
    }
    case 'paste-sms': pasteSms(); break;
    case 'sync-now': syncInbox({ quiet: false }); break;
    case 'month-salary': S.settings.monthMode = 'salary'; await saveMeta(); render(); toast('Months now run from salary day'); break;
    case 'fill': draft.amountStr = String(Number(el.dataset.v) / 100); renderAdd(); break;
    case 'filter': S.filter = el.dataset.f; S.showCount = 120; render(); break;
    case 'more': S.showCount += 200; render(); break;
    case 'period': S.periodOffset = Math.max(0, S.periodOffset + Number(el.dataset.d)); render(); break;
    case 'period-pick': {
      let off = 0, p = period(0);
      while (p.start > el.dataset.start && off < 24) { off++; p = L.budgetPeriod(L.addDays(p.start, -1), S.settings, S.txns); }
      S.periodOffset = off; render(); break;
    }
    case 'limit': limitSheet(el.dataset.cat); break;
    case 'cat': catSheet(el.dataset.id); break;
    case 'sort-start': startSort(); break;
    case 'sort-skip': { const k = document.querySelector('#sort-form')?.dataset.key; if (k) sortQ.skipped.add(k); sortQ.undo = null; sortSheet(); break; }
    case 'sort-undo': await sortUndo(); break;
    case 'sort-close': { const d = sortQ?.done || 0; sortQ = null; await closeSheet(); if (d) toast(`${d} shop${d > 1 ? 's' : ''} sorted`); break; }
    case 'cat-payments': await closeSheet(); S.filter = 'cat:' + el.dataset.id; S.search = ''; S.showCount = 120; go('activity'); break;
    case 'place': S.filter = 'all'; S.search = el.dataset.q; S.showCount = 120; go('activity'); break;
    case 'fill-limit': { const inp = sheet().querySelector('[name=limit]'); inp.value = el.dataset.v; inp.focus(); break; }
    case 'clear-limit': { const c = S.categories.find(x => x.id === sheet().querySelector('form').dataset.cat); c.limit = 0; await saveMeta(); await closeSheet(); render(); break; }
    case 'dismiss': S.dismissed[el.dataset.key] = Date.now(); await saveMeta(); render(); break;
    case 'friend-detail': friendDetail(); break;
    case 'house-detail': houseDetail(); break;
    case 'partner-detail': partnerDetail(); break;
    case 'person': personDetail(el.dataset.id); break;
    case 'person-new': personForm(null); break;
    case 'person-edit': personForm(el.dataset.id); break;
    case 'person-settle': openAdd({ type: 'settle', settle: 'people', person: el.dataset.id, kind: el.dataset.kind }); break;
    case 'person-del': confirmSheet('Remove this person?', 'Their entries stay in Activity but won’t count toward a balance.', 'Remove', async () => { S.people = S.people.filter(p => p.id !== el.dataset.id); await saveMeta(); render(); }); break;
    case 'goal': goalSheet(el.dataset.id); break;
    case 'goal-new': goalForm(null); break;
    case 'goal-edit': goalForm(el.dataset.id); break;
    case 'goal-del': S.goals = S.goals.filter(g => g.id !== el.dataset.id); await saveMeta(); await closeSheet(); render(); toast('Goal deleted'); break;
    case 'settle': openAdd({ type: 'settle', settle: el.dataset.kind, from: el.dataset.kind === 'partner' ? 'partner' : 'me' }); break;
    case 'house-bill': openAdd({ type: 'expense', pay: 'house', category: 'rent', owner: 'shared' }); break;
    case 'copy-house': {
      const items = sortTxns(S.txns.filter(t => t.type === 'expense' && t.owner === 'house')).reverse();
      const text = items.map(t => `${shortDate(t.date)}  ${(t.merchant || cat(t.category).name)}${t.note ? ' (' + t.note + ')' : ''}  ₹${(t.amount / 100).toLocaleString('en-IN')}`).join('\n') + `\nTotal ₹${(items.reduce((a, t) => a + t.amount, 0) / 100).toLocaleString('en-IN')}`;
      try { await navigator.clipboard.writeText(text); await closeSheet(); toast('List copied. Paste it in WhatsApp.'); } catch { toast('Couldn’t copy', 'warn'); }
      break;
    }
    case 'sub': { const v = el.dataset.v; if (v) S.subs[el.dataset.key] = v; else delete S.subs[el.dataset.key]; await saveMeta(); render(); break; }
    case 'group': groupSheet(el.dataset.key); break;
    case 'rule': ruleSheet(el.dataset.i != null && el.dataset.i !== '' ? Number(el.dataset.i) : null); break;
    case 'rule-del': S.rules.splice(Number(el.dataset.i), 1); await saveMeta(); await closeSheet(); render(); toast('Rule deleted'); break;
    case 'stage-cancel': S.bankStage = null; render(); break;
    case 'wallet': openAdd({ type: 'topup', from: 'friend' }); break;
    case 'source': S.filter = el.dataset.f; S.search = ''; S.showCount = 120; go('activity'); break;
    case 'spend-from': openAdd({ type: 'expense', pay: el.dataset.pay, ...(el.dataset.pay === 'amazon' ? { owner: 'shared' } : {}) }); break;
    case 'bank-set': location.hash = '#settings'; requestAnimationFrame(() => document.querySelector('[name="bankBalance"]')?.focus()); break;
    case 'review-rest': {
      const rest = S.txns.filter(t => t.needsReview);
      confirmSheet('Keep the rest as they are?', `${rest.length} lines keep their best-guess category (most go to Other). You can still change any of them in Activity.`, 'Keep them', async () => {
        for (const t of rest) { delete t.needsReview; delete t.guess; }
        await db.put('txns', ...rest); render(); toast(`${rest.length} lines sorted`);
      }, 'primary');
      break;
    }
    case 'stage-run': el.disabled = true; el.textContent = 'Checking…'; await runImport(); break;
    case 'export': exportBackup(); break;
    case 'wipe': confirmSheet('Erase everything?', 'All entries, limits, rules and settings on this phone will be deleted. This can’t be undone unless you have a backup.', 'Erase all', async () => { await db.wipe(); await load(); go('home'); toast('All data erased'); }); break;
    case 'confirm-ok': { const fn = confirmFn; confirmFn = null; await closeSheet(); if (fn) await fn(); break; }
    case 'cat-del': {
      const id = el.dataset.cat;
      S.settings.removedCats = [...(S.settings.removedCats || []), id];
      S.categories = S.categories.filter(c => c.id !== id);
      for (const t of S.txns.filter(t => t.category === id)) { t.category = 'other'; await db.put('txns', t); }
      await saveMeta(); render(); break;
    }
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'stmt' && t.files[0]) { onStatementFile(t.files[0]); return; }
  if (t.id === 'restore' && t.files[0]) { restoreBackup(t.files[0]); return; }
  if (t.dataset.act === 'window' && S.bankStage) { S.bankStage.window = t.value; render(); return; }
  const settingsForm = t.closest('#settings-form');
  if (settingsForm) {
    await saveSettingsForm(settingsForm);
    if (t.name === 'inboxUrl' || t.name === 'inboxKey') {
      render();
      if (S.settings.inboxUrl && S.settings.inboxKey) { await syncInbox({ quiet: false, connecting: true }); render(); }
      else toast(t.name === 'inboxUrl' && !S.settings.inboxUrl && t.value ? 'That doesn’t look like a server address' : 'Saved');
      return;
    }
    if (t.type === 'radio' || t.tagName === 'SELECT') render();
    toast('Saved'); return;
  }
  const sortForm = t.closest('#sort-form');
  if (sortForm) { if (t.name === 'cat') await sortPick(sortForm); else if (t.name === 'owner') sortQ.owner = t.value; return; }
  const markForm = t.closest('#mark-form');
  if (markForm) { await applyMark(markForm, t.name); return; }
  const addForm = t.closest('#add-form');
  if (addForm && draft) {
    const prevType = draft.type, prevPay = draft.pay, prevSettle = draft.settle;
    syncDraftFromForm(addForm);
    if (draft.type !== prevType) {
      draft.category = draft.type === 'income' ? 'salary' : null;
      if (draft.type === 'settle' && !draft.settle) draft.settle = 'friend';
      if (draft.type === 'topup') draft.from = 'friend';
      if (draft.type === 'settle') draft.from = draft.settle === 'partner' ? 'partner' : 'me';
    }
    if (t.name === 'owner') draft.ownerTouched = true;
    if (draft.pay === 'amazon' && prevPay !== 'amazon' && !draft.ownerTouched) draft.owner = 'shared'; // the wallet is joint
    if (draft.pay === 'house' && prevPay !== 'house') { draft.category = draft.category || 'rent'; if (draft.owner === 'house') draft.owner = 'shared'; }
    if (draft.settle !== prevSettle) draft.from = draft.settle === 'partner' ? 'partner' : 'me';
    const structural = ['type', 'pay', 'owner', 'settle', 'from', 'person', 'kind'].includes(t.name);
    if (structural) renderAdd(); else updateSaveBtn();
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'search') {
    S.search = t.value;
    clearTimeout(t._deb);
    t._deb = setTimeout(() => {
      const pos = t.selectionStart; render();
      const s = $('#search'); if (s) { s.focus(); s.setSelectionRange(pos, pos); }
    }, 180);
  }
  if (t.closest('#add-form') && draft && (t.name === 'merchant' || t.name === 'note')) {
    draft[t.name] = t.value;
    // Suggest a category from the merchant name while typing.
    if (t.name === 'merchant' && draft.type === 'expense' && !draft.categoryTouched) {
      const c = L.categorise(t.value, S.rules);
      if (c && S.categories.some(x => x.id === c) && c !== draft.category) {
        draft.category = c;
        const r = sheet().querySelector(`.cat-grid input[value="${c}"]`);
        if (r) { r.checked = true; r.closest('label').scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }
        updateSaveBtn();
      }
    }
  }
});
document.addEventListener('pointerdown', (e) => { if (e.target.closest('.cat-grid') && draft) draft.categoryTouched = true; });

document.addEventListener('submit', async (e) => {
  const f = e.target;
  e.preventDefault();
  if (f.id === 'add-form') { syncDraftFromForm(f); await saveDraft(); }
  else if (f.id === 'limit-form') {
    const c = S.categories.find(x => x.id === f.dataset.cat);
    c.limit = L.toPaise(new FormData(f).get('limit') || 0);
    await saveMeta(); await closeSheet(); render();
    if (c.limit) toast(`${c.name}: ${fmt(c.limit)} a month`);
  } else if (f.id === 'group-form') {
    const fd = new FormData(f);
    const v = fd.get('cat');
    const g = groupByPayee(S.txns.filter(t => t.needsReview)).find(x => x.key === f.dataset.key);
    if (!g || !v) return;
    await fileGroup(g, v, { remember: !!fd.get('remember') });
    await closeSheet(); render(); toast(`${g.items.length} filed as ${ruleLabel(v)}`);
  } else if (f.id === 'rule-form') {
    const fd = new FormData(f);
    const r = { match: L.normalise(fd.get('match')), category: fd.get('category') };
    if (!r.match) return;
    const old = f.dataset.i !== '' ? S.rules[Number(f.dataset.i)] : null;
    if (old?.owner) r.owner = old.owner; // keep "for the house" when only the words or category change
    if (f.dataset.i !== '') S.rules[Number(f.dataset.i)] = r; else S.rules.push(r);
    await saveMeta(); await closeSheet(); render(); toast('Rule saved');
  } else if (f.id === 'person-form') {
    const fd = new FormData(f);
    const amt = L.toPaise(fd.get('opening') || 0);
    const data = { name: fd.get('name').toString().trim(), opening: fd.get('dir') === 'owe' ? -amt : amt, note: fd.get('note').toString().trim() };
    if (!data.name) return;
    let id = f.dataset.id;
    if (id) Object.assign(S.people.find(p => p.id === id), data);
    else { id = L.uid(); S.people.push({ id, ...data }); }
    await saveMeta();
    const wasAdding = draft && draft.type === 'settle' && draft.settle === 'people' && !f.dataset.id;
    await closeSheet();
    if (wasAdding) { draft.person = id; renderAdd(); } else render();
    toast(`${data.name} saved`);
  } else if (f.id === 'goal-form') {
    const fd = new FormData(f);
    const data = { name: fd.get('name').toString().trim(), target: L.toPaise(fd.get('target') || 0), by: fd.get('by') || '', note: fd.get('note').toString().trim() };
    let id = f.dataset.id;
    if (id) Object.assign(S.goals.find(g => g.id === id), data); else S.goals.push({ id: L.uid(), moves: [], ...data });
    await saveMeta(); await closeSheet(); render(); toast('Goal saved');
  } else if (f.id === 'goal-move') {
    const fd = new FormData(f);
    const g = S.goals.find(x => x.id === f.dataset.id);
    const amt = L.toPaise(fd.get('amount') || 0);
    if (!g || !amt) return;
    g.moves = g.moves || [];
    g.moves.push({ date: today(), amount: fd.get('dir') === 'out' ? -amt : amt });
    await saveMeta(); await closeSheet(); render(); toast(`${g.name}: ${fmt(L.goalProgress(g).saved)} saved`);
  } else if (f.id === 'cat-add') {
    const name = new FormData(f).get('name').toString().trim();
    if (!name) return;
    const id = 'c-' + L.merchantKey(name).slice(0, 12) + '-' + Date.now().toString(36).slice(-3);
    S.categories.push({ id, name, icon: 'other', limit: 0, custom: true });
    await saveMeta(); render(); toast(`Added ${name}`);
  }
});

// Pull down at the top of any screen to check the message server now (Settings → Check now does the same).
function wirePullToRefresh() {
  const el = $('#ptr');
  if (!el) return;
  const FAR = 70;
  let start = null, pull = 0;
  const set = (v) => { pull = v; el.style.setProperty('--pull', String(Math.round(v))); el.classList.toggle('ready', v >= FAR); };
  const reset = () => { start = null; el.classList.add('settle'); set(0); };
  addEventListener('touchstart', (e) => {
    el.classList.remove('settle');
    const blocked = e.touches.length !== 1 || scrollY > 0 || syncing || $('#sheet').open || e.target.closest('input, textarea, select, .hscroll, .viz-line');
    start = blocked ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!start) return;
    const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
    if (pull === 0 && (dy <= 0 || Math.abs(dx) > dy)) { start = null; return; } // a scroll or a sideways swipe
    set(Math.max(0, Math.min(110, dy * 0.5)));
  }, { passive: true });
  addEventListener('touchcancel', reset, { passive: true });
  addEventListener('touchend', async () => {
    if (!start) return;
    start = null;
    if (pull < FAR) { reset(); return; }
    const { inboxUrl, inboxKey } = S.settings;
    if (!inboxUrl || !inboxKey) { reset(); toast('Connect the message server in Settings first', 'warn'); return; }
    el.classList.add('settle', 'busy'); set(FAR);
    $('#announce').textContent = 'Checking for new payments';
    try { await syncInbox({ quiet: false }); } finally { el.classList.remove('busy'); set(0); }
  }, { passive: true });
}

// ---------- boot ----------
async function boot() {
  wireSheet();
  await load();
  const moved = await repairWalletMail();
  const guessed = (await guessDaily()).filter(t => t.guess);
  const v = location.hash.slice(1);
  if (v && (TABS.includes(v) || v === 'settings')) S.view = v;
  render();
  if (guessed.length > 5) {
    const autos = guessed.filter(t => t.guess === 'transport').length;
    toast(`Sorted ${guessed.length} everyday payments: ${autos} auto ride${autos === 1 ? '' : 's'}, ${guessed.length - autos} tea or lunch`);
  }
  if (moved) toast(`${moved} Amazon Pay payment${moved > 1 ? 's' : ''} moved to your Amazon Pay balance, split with ${names().partner}`);
  syncInbox();
  // Coming back from Mail: the Shortcut may still be sending the receipt, so look again a few seconds later.
  let again;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(again);
    if (document.visibilityState === 'visible') { syncInbox(); again = setTimeout(() => syncInbox(), 8000); }
  });
  wirePullToRefresh();
  // Prefill from a link: ?add&amount=250&merchant=Swiggy (for the Shortcuts recipe / bookmarks).
  const q = new URLSearchParams(location.search);
  if (q.has('add') || q.has('amount')) {
    const amount = L.toPaise(q.get('amount') || 0);
    const merchant = (q.get('merchant') || '').slice(0, 60);
    const c = L.categorise(merchant, S.rules);
    openAdd({ amountStr: amount ? String(amount / 100) : '', merchant, category: S.categories.some(x => x.id === c) ? c : null });
    history.replaceState(null, '', location.pathname + location.hash);
  }
  if ('serviceWorker' in navigator && (location.hostname !== 'localhost' || new URLSearchParams(location.search).has('sw'))) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    // A new version took over: reload into it, unless you're mid-entry.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      if (sheet().open) { toast('Updated. Reload when you’re done', 'info', { label: 'Reload', fn: () => location.reload() }); return; }
      reloaded = true; location.reload();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      // Check for a new version each time the app comes back to the front.
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
  }
}
boot();

// Expose for tests in the browser console only.
window.__money = { S, L };
