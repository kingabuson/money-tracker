// Unit tests for the money logic. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

const S = { ...L.DEFAULT_SETTINGS };
const exp = (o) => ({ id: L.uid(), type: 'expense', account: 'jupiter', paidBy: 'me', owner: 'me', category: 'food', ...o });

test('amounts are integer paise and display sensibly', () => {
  assert.equal(L.toPaise('1,234.50'), 123450);
  assert.equal(L.toPaise('₹ 99'), 9900);
  assert.equal(L.fmt(8499), '₹84.99');          // small amounts keep paise
  assert.equal(L.fmt(7877842), '₹78,778');      // big figures read whole
  assert.equal(L.fmt(-50000), '−₹500');
});

test('salary month runs from the second-last working day', () => {
  assert.equal(L.secondLastWorkingDay(2026, 10), '2026-11-27'); // Nov 2026: Mon 30th is last
  assert.equal(L.secondLastWorkingDay(2026, 11), '2026-12-30');
  const p = L.budgetPeriod('2026-12-13', S);
  assert.deepEqual([p.start, p.end], ['2026-11-27', '2026-12-29']);
  // A salary that lands two days early moves the start of the month with it.
  const early = [{ type: 'income', category: 'salary', date: '2026-12-28', amount: 1 }];
  assert.equal(L.budgetPeriod('2026-12-29', S, early).start, '2026-12-28');
  const cal = L.budgetPeriod('2026-12-13', { ...S, monthMode: 'calendar' });
  assert.deepEqual([cal.start, cal.end], ['2026-12-01', '2026-12-31']);
});

test('friend card: bill on the 21st, due on the 8th, unbilled spends wait', () => {
  assert.deepEqual(L.friendCycle('2026-12-13', 21), { start: '2026-11-22', end: '2026-12-21' });
  const txns = [
    exp({ account: 'friend', amount: 50000, date: '2026-11-10' }),               // on the 21 Nov bill
    exp({ account: 'friend', amount: 100000, date: '2026-11-25' }),              // next bill
    exp({ account: 'friend', amount: 20000, date: '2026-11-12', paidBy: 'partner' }),
  ];
  const f = L.friendStatus(txns, '2026-12-05', S);
  assert.equal(f.total, 170000);
  assert.equal(f.dueNow, 70000);
  assert.equal(f.dueDate, '2026-12-08');
  assert.deepEqual(f.owed, { me: 150000, partner: 20000 });
  const settled = [...txns, { type: 'settle', settle: 'friend', from: 'me', amount: 50000, date: '2026-12-01' }];
  assert.equal(L.friendStatus(settled, '2026-12-05', S).owed.me, 100000);
  assert.equal(L.friendStatus(txns, '2026-12-09', S).overdue, true);
});

test('house: carried credit and house spends I covered come off the bill', () => {
  const settings = { ...S, houseOpening: -330000 }; // housemate owed me ₹3,300
  const spends = [260, 240, 170, 4184, 384, 195, 200, 600, 220, 323, 310, 252].map((r, i) =>
    exp({ owner: 'house', category: 'groceries', amount: r * 100, date: `2026-12-${String(i + 1).padStart(2, '0')}` }));
  let h = L.houseStatus(spends, settings);
  assert.equal(h.owed, -1063800); // housemate owes me ₹10,638
  assert.equal(h.coveredByMe, 733800);
  // House spends are not my spend.
  assert.equal(L.spendAmount(spends[0]), 0);
  // Two months of rent arrive as bills; the credit comes off.
  const bills = [exp({ account: 'house', category: 'rent', amount: 1500000, date: '2026-11-30' }), exp({ account: 'house', category: 'rent', amount: 1500000, date: '2026-12-31' })];
  h = L.houseStatus([...spends, ...bills], settings);
  assert.equal(h.owed, 3000000 - 1063800);
});

test('partner split is 50/50 for shared spends', () => {
  const txns = [
    exp({ owner: 'shared', amount: 100000, date: '2026-12-01' }),                     // partner owes 500
    exp({ owner: 'shared', amount: 40000, paidBy: 'partner', date: '2026-12-02' }),   // I owe 200
    exp({ owner: 'partner', amount: 30000, date: '2026-12-03' }),                     // partner owes 300
  ];
  assert.equal(L.partnerBalance(txns), 60000);
  assert.equal(L.spendAmount(txns[0]), 50000);
  assert.equal(L.spendAmount(txns[0], 'all'), 100000);
  txns.push({ type: 'settle', settle: 'partner', from: 'partner', amount: 60000, date: '2026-12-04' });
  assert.equal(L.partnerBalance(txns), 0);
});

test('people: lent, borrowed and repaid', () => {
  const people = [{ id: 'a', name: 'A', opening: 225000 }, { id: 'b', name: 'B', opening: -6500000 }];
  const txns = [
    { type: 'iou', person: 'a', kind: 'got', amount: 25000 },
    { type: 'iou', person: 'b', kind: 'repaid', amount: 1000000 },
  ];
  assert.deepEqual(L.peopleBalances(txns, people), { a: 200000, b: -5500000 });
});

test('budget alerts: close at the alert %, over at 100%', () => {
  assert.equal(L.budgetState(7900, 10000, 80).level, 'ok');
  assert.equal(L.budgetState(8000, 10000, 80).level, 'close');
  assert.equal(L.budgetState(10000, 10000, 80).level, 'full');
  assert.equal(L.budgetState(10001, 10000, 80).level, 'over');
  assert.equal(L.budgetState(10000, 0).level, 'none');
});

test('categorise: longest rule wins', () => {
  const rules = [{ match: 'amazon', category: 'shopping' }, { match: 'amazon prime', category: 'subscriptions' }];
  assert.equal(L.categorise('TO ECM/1/AMAZON PRIME PMTS', rules), 'subscriptions');
  assert.equal(L.categorise('amazon pay', rules), 'shopping');
  assert.equal(L.categorise('nothing here', rules), null);
});

test('narration parsing finds brands, people and pots', () => {
  assert.equal(L.parseNarration('UPIOUT/600000000001/swiggy.stores@axb/Pay fo/1111').merchant, 'Swiggy');
  const p = L.parseNarration('UPIOUT/600000000003/samplefriend@okaxis/rent share/3333');
  assert.equal(p.merchant, 'Samplefriend');
  assert.equal(p.payee, 'samplefriend@okaxis');
  assert.equal(L.parseNarration('IFN/JUPITER Transfer to pot').merchant, 'To Jupiter Pot');
  assert.equal(L.parseNarration('UPIOUT/1/9876543210@ybl/x/1').merchant, 'UPI ··3210');
  assert.equal(L.looksLikePerson({ payee: 'samplefriend@okaxis', merchant: 'Samplefriend' }), true);
  assert.equal(L.looksLikePerson({ payee: 'swiggy.stores@axb', merchant: 'Swiggy' }), false);
});

test('reconcile: matches within 3 days, flags missing and doubles', () => {
  const lines = [
    { id: 'l1', date: '2026-12-02', amount: 25000, dir: 'out', narration: 'UPIOUT/1/cafe@okicici/x' },
    { id: 'l2', date: '2026-12-03', amount: 9900, dir: 'out', narration: 'UPIOUT/2/shop@okicici/x' },
    { id: 'l3', date: '2026-12-05', amount: 4000, dir: 'out', narration: 'UPIOUT/3/tea@okicici/x' },
    { id: 'l4', date: '2026-12-05', amount: 4000, dir: 'out', narration: 'UPIOUT/3/tea@okicici/x' },
  ];
  const txns = [
    exp({ id: 'm1', amount: 25000, date: '2026-12-01', merchant: 'Cafe' }),   // matches l1
    exp({ id: 'm2', amount: 25000, date: '2026-12-02', merchant: 'Cafe' }),   // same spend entered twice
    exp({ id: 'm3', amount: 77700, date: '2026-12-04', merchant: 'Gift' }),   // not in bank
    exp({ id: 'm4', amount: 30000, date: '2026-12-04', account: 'friend' }), // other account: ignored
  ];
  const r = L.reconcile(lines, txns);
  assert.equal(r.matched.length, 1);
  assert.equal(r.matched[0].line.id, 'l1');
  assert.deepEqual(r.doubles.map(d => d.txn.id).concat(r.matched.map(m => m.txn.id)).sort(), ['m1', 'm2']);
  assert.deepEqual(r.missing.map(t => t.id), ['m3']);
  assert.deepEqual(r.newLines.map(l => l.id), ['l2', 'l3', 'l4']);
  assert.equal(r.bankDupes.length, 1);
});

test('salary: the steady big monthly sender, without hardcoding the employer', () => {
  const mk = (date, amount, payee) => ({ date, amount, dir: 'in', narration: 'NFT/X', merchant: payee, payee });
  const lines = [
    mk('2026-09-29', 7000000, 'acme'), mk('2026-10-29', 7060000, 'acme'), mk('2026-11-27', 7060000, 'acme'),
    mk('2026-10-05', 1500000, 'friend'), mk('2026-12-01', 2000000, 'friend'),
  ];
  const s = L.findSalary(lines);
  assert.equal(s.sender, 'acme');
  assert.equal(s.lines.length, 3);
});

test('subscriptions: brand repeats are high confidence, people are left out', () => {
  const months = ['2026-09-29', '2026-10-29', '2026-11-28'];
  const txns = [
    ...months.map(d => exp({ amount: 14900, date: d, merchant: 'Netflix', payee: 'netflixupi@hdfcbank', category: 'subscriptions' })),
    ...months.map(d => exp({ amount: 500000, date: d, merchant: 'Samplefriend', payee: 'samplefriend@okaxis', category: 'other' })),
    ...['2026-05-01', '2026-06-01', '2026-07-01'].map(d => exp({ amount: 9900, date: d, merchant: 'Oldapp', category: 'other' })), // stopped
    exp({ amount: 100, date: '2026-12-01', merchant: 'Z' }),
  ];
  const r = L.detectRecurring(txns);
  assert.deepEqual(r.map(x => [x.merchant, x.confidence]), [['Netflix', 'high']]);
  assert.equal(r[0].monthly, 14900);
});

test('bank SMS paste', () => {
  const s = L.parseBankSms('Rs.320.50 debited from A/c XX0000 on 13-12-26 to VPA swiggy.stores@axb (UPI Ref 600000000001).');
  assert.equal(s.amount, 32050);
  assert.equal(s.dir, 'out');
  assert.equal(s.merchant, 'Swiggy');
  assert.equal(L.parseBankSms('INR 1,000.00 credited to A/c XX0000').dir, 'in');
});

test('shared Amazon Pay wallet: card top-ups split 50/50, joint spends move nothing', () => {
  const txns = [
    { type: 'topup', from: 'friend', account: 'friend', amount: 200000, date: '2026-12-01' },
    exp({ account: 'amazon', paidBy: 'wallet', owner: 'shared', category: 'transport', amount: 30000, date: '2026-12-02' }),
    exp({ account: 'amazon', paidBy: 'wallet', owner: 'me', category: 'food', amount: 10000, date: '2026-12-03' }),
  ];
  assert.equal(L.walletStatus(txns, { walletOpening: 5000 }).balance, 200000 + 5000 - 40000);
  const f = L.friendStatus(txns, '2026-12-05', S);
  assert.deepEqual(f.owed, { me: 100000, partner: 100000 });
  assert.equal(f.unbilled, 200000); // 1 Dec falls in the 22 Nov–21 Dec cycle, so it’s on the next bill
  // Spending from the wallet, even on my own things, doesn't change who owes whom.
  assert.equal(L.partnerBalance(txns), 0);
  assert.equal(L.spendAmount(txns[1]), 15000);
  // Loading it from my own Jupiter: the partner owes me half.
  assert.equal(L.partnerBalance([{ type: 'topup', from: 'me', account: 'jupiter', amount: 100000 }]), 50000);
});

test('bank history before the start date does not move balances twice', () => {
  const people = [{ id: 'a', name: 'A', opening: -6500000 }];
  const settings = { ...S, balancesFrom: '2026-12-13' };
  const txns = [
    { type: 'iou', person: 'a', kind: 'repaid', amount: 1000000, date: '2026-12-01', source: 'bank' }, // already in the opening
    { type: 'iou', person: 'a', kind: 'repaid', amount: 1000000, date: '2026-12-20', source: 'bank' },
    { type: 'iou', person: 'a', kind: 'repaid', amount: 500000, date: '2026-12-10', source: 'manual' },
    { type: 'iou', person: 'a', kind: 'repaid', amount: 700000, date: '2026-12-11', source: 'sms' }, // a bank message, also in the opening
  ];
  assert.equal(L.peopleBalances(txns, people, settings).a, -6500000 + 1000000 + 500000);
  assert.equal(L.peopleBalances(txns, people).a, -6500000 + 3200000);
});

test('Jupiter Pots: typed balance plus later moves, older moves ignored', () => {
  const settings = { potsOpening: 300000, balancesFrom: '2026-12-13' };
  const txns = [
    { type: 'expense', category: 'transfer', payee: 'jupiter-pot', amount: 200000, date: '2026-12-01', source: 'bank' },
    { type: 'expense', category: 'transfer', payee: 'jupiter-pot', amount: 100000, date: '2026-12-20', source: 'bank' },
    { type: 'income', category: 'transfer', payee: 'jupiter-pot', amount: 50000, date: '2026-12-22', source: 'bank' },
  ];
  assert.equal(L.potsStatus(txns, settings).balance, 350000);
});

test('short keywords only match at the start of a word', () => {
  const rules = L.DEFAULT_RULES;
  assert.equal(L.categorise('UPIOUT/1/manjolakumar@okicici/0000', rules), null);
  assert.equal(L.categorise('UPIOUT/1/olacabs@ybl', rules), 'transport');
  assert.equal(L.categorise('UPIOUT/1/swiggy1online.gpay@okpay', rules), 'food');
  assert.equal(L.categorise('POS NETFLIX.COM', rules), 'subscriptions');
  assert.equal(L.categorise('UPIOUT/1/payzomato@hdfcbank/UPI', rules), 'food');
  assert.equal(L.categorise('UPIOUT/1/mybmtcdqr@ybl', rules), 'transport');
});

test('corrections apply only allowed changes', () => {
  const state = {
    txns: [{ id: 'a', date: '2026-12-01', amount: 500, type: 'expense', category: 'other', createdAt: 1 }],
    settings: { ...L.DEFAULT_SETTINGS, inboxKey: 'secret' }, rules: [], people: [], categories: L.DEFAULT_CATEGORIES.map(c => ({ ...c })),
  };
  const r = L.applyPatch(state, [
    { op: 'txn.set', id: 'a', set: { category: 'food', createdAt: 99, needsReview: null } },
    { op: 'txn.put', value: { id: 'b', date: '2026-12-02', amount: 100, type: 'income', category: 'income' } },
    { op: 'txn.put', value: { id: 'c', date: 'bad', amount: 1, type: 'expense' } },
    { op: 'settings.set', set: { inboxKey: 'stolen', potsOpening: 5000 } },
    { op: 'rule.put', match: 'Corner.Shop@', category: 'family' },
    { op: 'category.set', id: 'family', set: { limit: 500000 } },
    { op: 'evil' },
  ]);
  assert.equal(state.txns.find(t => t.id === 'a').category, 'food');
  assert.equal(state.txns.find(t => t.id === 'a').createdAt, 1);
  assert.equal(state.txns.length, 2);
  assert.equal(state.settings.inboxKey, 'secret');
  assert.equal(state.settings.potsOpening, 5000);
  assert.equal(state.rules[0].match, 'corner.shop@');
  assert.equal(state.categories.find(c => c.id === 'family').limit, 500000);
  assert.equal(r.applied, 5); assert.equal(r.skipped, 2); assert.equal(r.put.length, 2);
  L.applyPatch(state, [{ op: 'txn.delete', id: 'b' }]);
  assert.equal(state.txns.length, 1);
});

test('bank balance follows Jupiter entries added after it was checked', () => {
  const settings = { bankBalance: 100000, bankAsOf: 1000 };
  const txns = [
    { type: 'expense', account: 'jupiter', amount: 20000, createdAt: 2000 },
    { type: 'expense', account: 'jupiter', amount: 50000, createdAt: 500 },
    { type: 'expense', account: 'amazon', amount: 7000, createdAt: 2000 },
    { type: 'income', account: 'jupiter', amount: 30000, createdAt: 2000 },
    { type: 'topup', account: 'jupiter', amount: 10000, createdAt: 2000 },
    { type: 'settle', account: 'jupiter', from: 'me', amount: 5000, createdAt: 2000 },
    { type: 'expense', account: 'jupiter', amount: 9000, createdAt: 3000, source: 'bank' },
  ];
  assert.equal(L.bankStatus(txns, settings).balance, 95000);
  assert.equal(L.bankStatus(txns, {}).balance, null);
});

test('statement closing balance follows the chain on the last day', () => {
  const lines = [
    { date: '2026-12-13', dir: 'out', amount: 25100, balance: 68307 },
    { date: '2026-12-13', dir: 'out', amount: 15500, balance: 93407 },
    { date: '2026-12-12', dir: 'out', amount: 100, balance: 8907 },
    { date: '2026-12-13', dir: 'out', amount: 32051, balance: 36256 },
    { date: '2026-12-13', dir: 'in', amount: 100000, balance: 108907 },
  ];
  assert.equal(L.statementEndBalance(lines), 36256);
});

test('Amazon Pay and Pots follow a balance checked in their apps', () => {
  const txns = [
    { type: 'expense', account: 'amazon', amount: 1000, createdAt: 50 },
    { type: 'expense', account: 'amazon', amount: 2000, createdAt: 200 },
    { type: 'topup', account: 'friend', amount: 5000, createdAt: 300 },
    { type: 'expense', account: 'jupiter', payee: 'jupiter-pot', amount: 4000, createdAt: 300, date: '2026-12-14' },
  ];
  assert.equal(L.walletStatus(txns, { walletBalance: 10000, walletAsOf: 100 }).balance, 13000);
  assert.equal(L.potsStatus(txns, { potsOpening: 200000, potsAsOf: 100 }).balance, 204000);
});

test('insights: running total, sources, places, ticks', () => {
  const p = { start: '2026-12-01', end: '2026-12-05' };
  const txns = [
    { type: 'expense', category: 'food', amount: 10000, date: '2026-12-01', account: 'jupiter', owner: 'me', merchant: 'Cafe', payee: 'cafe@upi' },
    { type: 'expense', category: 'food', amount: 20000, date: '2026-12-03', account: 'amazon', owner: 'shared', merchant: 'Cafe', payee: 'cafe@upi' },
    { type: 'expense', category: 'transfer', amount: 99900, date: '2026-12-03', account: 'jupiter', owner: 'me' },
    { type: 'expense', category: 'bills', amount: 5000, date: '2026-12-09', account: 'jupiter', owner: 'me' },
    { type: 'expense', category: 'travel', amount: 3000, date: '2026-12-04', account: 'cash', owner: 'me', merchant: 'Auto' },
  ];
  assert.deepEqual(L.cumulativeByDay(txns, p, 'mine'), [10000, 10000, 20000, 23000, 23000]);
  assert.deepEqual(L.spendBySource(txns, p, 'mine'), { jupiter: 10000, amazon: 10000, friend: 0, other: 3000 });
  const places = L.topPlaces(txns, p, 'mine');
  assert.equal(places[0].name, 'Cafe'); assert.equal(places[0].total, 20000); assert.equal(places[0].count, 2);
  assert.deepEqual(L.categoryTrend(txns, [p], 'mine', 'food'), [20000]);
  assert.deepEqual(L.niceTicks(7600000, 4), [0, 2000000, 4000000, 6000000, 8000000]);
  assert.deepEqual(L.niceTicks(0), [0]);
});

test('everyday payments are guessed from the weekday routine', () => {
  const e = (id, date, rupees, payee, extra = {}) => ({ id, type: 'expense', date, amount: rupees * 100, payee, ...extra });
  const txns = [
    e('a1', '2026-12-14', 56, '9000000001@ybl'),            // Monday, new driver → auto
    e('a2', '2026-12-13', 56, '9000000002@ybl'),            // Sunday → leave
    e('a3', '2026-12-14', 600, '9000000003@ybl'),           // too big for an auto → leave
    e('t1', '2026-12-08', 45, 'q100@ybl'), e('t2', '2026-12-09', 50, 'q100@ybl'), e('t3', '2026-12-10', 45, 'q100@ybl'), // tea shop
    e('f1', '2026-12-08', 100, 'friend@okaxis'), e('f2', '2026-12-09', 100, 'friend@okaxis'), e('f3', '2026-12-10', 100, 'friend@okaxis'), // a person, not a shop QR
    e('g1', '2026-12-14', 80, 'pg.razorpay@axisbank'),      // payment gateway → leave
    e('w1', '2026-12-14', 50, null, { merchant: 'Ravi', viaMail: true }), // wallet, new payee → auto
  ];
  const days = L.payDays(txns), g = (id) => L.dailyGuess(txns.find(t => t.id === id), days);
  assert.equal(g('a1'), 'transport');
  assert.equal(g('a2'), null);
  assert.equal(g('a3'), null);
  assert.equal(g('t2'), 'food');
  assert.equal(g('f2'), null);
  assert.equal(g('g1'), null);
  assert.equal(g('w1'), 'transport');
});

test('Amazon Pay payments with no payee are told apart by amount and time around the bus', () => {
  const at = (h, m) => new Date(2026, 11, 21, h, m).getTime(); // Monday 21 Dec, local time
  const w = (id, rupees, h, m, more = {}) => exp({ id, date: '2026-12-21', account: 'amazon', paidBy: 'wallet', owner: 'shared', viaMail: true, merchant: 'Amazon Pay', amount: rupees * 100, paidAt: at(h, m), needsReview: true, ...more });
  const txns = [
    w('auto1', 59, 7, 35), w('bus1', 120, 7, 39), w('tea1', 40, 8, 38), w('tea2', 65, 10, 5),
    w('tea3', 60, 16, 40), w('bus2', 120, 17, 17), w('auto2', 60, 18, 50), w('late', 60, 21, 30),
    w('big', 333, 9, 0), w('named', 60, 7, 30, { merchant: 'Zomato' }),
  ];
  const days = L.payDays(txns), g = (id) => L.dailyGuess(txns.find(t => t.id === id), days, txns);
  assert.equal(g('bus1'), 'transport');
  assert.equal(g('bus2'), 'transport');
  assert.equal(g('auto1'), 'transport');  // just before the morning bus
  assert.equal(g('auto2'), 'transport');  // after the evening bus
  assert.equal(g('tea1'), 'food');        // after the morning bus
  assert.equal(g('tea2'), 'food');
  assert.equal(g('tea3'), 'food');        // before the evening bus
  assert.equal(g('late'), null);          // ₹60 long after the bus: can't tell
  assert.equal(g('big'), null);
  // Without a time, only the bus fare is clear; at the weekend nothing is guessed.
  assert.equal(L.walletGuess({ ...txns[2], paidAt: undefined }, txns), 'food');
  assert.equal(L.walletGuess({ ...txns[0], paidAt: undefined }, txns), null);
  assert.equal(L.walletGuess({ ...txns[1], date: '2026-12-20' }, txns), null);
});

test('a balance is broken down into its starting parts and what came after', () => {
  const s = { ...S, houseOpening: -1063800, balancesFrom: '2026-12-13',
    houseOpeningParts: [{ label: 'Groceries carried over', amount: 330000 }, { label: 'Rent app', amount: 418400 }, { label: 'House groceries', amount: 255400 }, { label: 'His order', amount: 60000 }, { label: '', amount: 5 }] };
  const txns = [
    exp({ date: '2026-12-14', amount: 25000, owner: 'house', category: 'groceries' }),
    exp({ date: '2026-12-15', amount: 15000, owner: 'house', category: 'groceries' }),
    exp({ date: '2026-12-10', amount: 99900, owner: 'house', category: 'groceries', source: 'bank' }), // before the starting balance
    exp({ date: '2026-12-20', amount: 1200000, account: 'house', category: 'rent', owner: 'me' }),
    { id: 'p1', type: 'settle', settle: 'house', from: 'me', date: '2026-12-21', amount: 500000 },
  ];
  const b = L.houseBreakdown(txns, s);
  assert.deepEqual(b.start.map(p => p.amount), [330000, 418400, 255400, 60000]);
  assert.deepEqual(b.lines.map(l => [l.key, l.amount, l.n]), [['bill', -1200000, 1], ['paid', 500000, 1], ['covered:groceries', 40000, 2]]);
  assert.equal(b.total, -L.houseStatus(txns, s).owed);
  // A starting balance changed later keeps its parts and shows the rest on its own line.
  const moved = L.houseBreakdown([], { ...s, houseOpening: -1100000 });
  assert.deepEqual(moved.start.at(-1), { label: null, amount: 36200 });
  assert.equal(moved.total, 1100000);

  const p = { id: 'v', name: 'V', opening: 225000 };
  const iou = (kind, amount) => ({ id: L.uid(), type: 'iou', person: 'v', kind, amount, date: '2026-12-20' });
  const pb = L.personBreakdown([iou('lent', 50000), iou('got', 100000), iou('got', 25000)], p, s);
  assert.deepEqual(pb.start, [{ label: null, amount: 225000 }]);
  assert.deepEqual(pb.lines.map(l => [l.key, l.amount, l.n]), [['got', -125000, 2], ['lent', 50000, 1]]);
  assert.equal(pb.total, L.peopleBalances([iou('lent', 50000), iou('got', 100000), iou('got', 25000)], [p], s).v);
});

test('rent counts as paid only when a payment goes out in the budget month', () => {
  const p = { start: '2026-11-27', end: '2026-12-29' };
  const bill = exp({ date: '2026-12-02', amount: 1200000, account: 'house', category: 'rent' });
  assert.equal(L.rentStatus([bill], p).paid, false);              // the housemate's bill is what's owed
  const old = { id: 'o', type: 'settle', settle: 'house', from: 'me', date: '2026-11-20', amount: 900000 };
  assert.equal(L.rentStatus([bill, old], p).paid, false);         // last month's payment
  const pay = { id: 'n', type: 'settle', settle: 'house', from: 'me', date: '2026-12-05', amount: 1100000 };
  assert.deepEqual(L.rentStatus([bill, old, pay], p), { paid: true, amount: 1100000, last: '2026-12-05' });
  assert.equal(L.rentStatus([exp({ date: '2026-12-03', amount: 500000, category: 'rent' })], p).paid, true);
});

test('a fix from the Mac can add a category', () => {
  const state = { txns: [], settings: {}, rules: [], people: [], categories: L.DEFAULT_CATEGORIES.map(c => ({ ...c })) };
  const r = L.applyPatch(state, [
    { op: 'category.put', value: { id: 'wallet-lump', name: 'Amazon Pay spends', icon: 'card' } },
    { op: 'category.put', value: { id: 'salary', name: 'Nope' } },
  ]);
  assert.equal(r.applied, 1); assert.equal(r.skipped, 1);
  const i = state.categories.findIndex(c => c.id === 'wallet-lump');
  assert.equal(state.categories[i + 1].id, 'other');
  assert.deepEqual(state.categories[i], { id: 'wallet-lump', name: 'Amazon Pay spends', icon: 'card', limit: 0 });
});

test('where the salary went: every payment out of Jupiter, grouped', () => {
  const p = { start: '2026-11-27', end: '2026-12-29' };
  const j = (o) => ({ id: L.uid(), account: 'jupiter', date: '2026-12-01', ...o });
  const f = L.salaryFlow([
    j({ type: 'income', category: 'salary', amount: 7000000 }),
    j({ type: 'income', category: 'income', amount: 300000 }),
    j({ type: 'expense', category: 'food', owner: 'me', amount: 100000 }),
    j({ type: 'expense', category: 'shopping', owner: 'shared', amount: 600000 }),
    j({ type: 'expense', category: 'bills', owner: 'house', amount: 418400 }),
    j({ type: 'expense', category: 'transfer', amount: 1250000, merchant: 'Housemate' }),
    j({ type: 'iou', kind: 'repaid', person: 'a', amount: 1000000 }),
    j({ type: 'iou', kind: 'lent', person: 'b', amount: 300000 }),
    j({ type: 'expense', category: 'transfer', payee: 'jupiter-pot', amount: 2700000 }),
    j({ type: 'income', category: 'transfer', payee: 'jupiter-pot', amount: 2450000 }),
    j({ type: 'expense', category: 'food', owner: 'me', amount: 99, date: '2026-11-20' }),
    { id: 'w', account: 'amazon', type: 'expense', category: 'food', owner: 'shared', amount: 5000, date: '2026-12-01' },
  ], p);
  assert.deepEqual(f.out, { spent: 400000, debts: 2250000, others: 718400, lent: 300000, topups: 0, pots: 250000 });
  assert.deepEqual(f.in, { salary: 7000000, other: 300000 });
  assert.equal(f.items.debts.length, 2);
  assert.equal(f.went, 400000 + 2250000 + 718400 + 300000);
  assert.equal(f.left, 7300000 - f.went); // the 2,500 moved into Pots is still yours
});

test('money paid back for a lunch takes it off Food', () => {
  const p = { start: '2026-12-01', end: '2026-12-31' };
  const txns = [
    exp({ date: '2026-12-02', amount: 60000, category: 'food', account: 'amazon', owner: 'shared' }),
    { id: 'r', type: 'income', category: 'food', owner: 'me', account: 'jupiter', amount: 22000, date: '2026-12-02' },
    { id: 'i', type: 'income', category: 'income', owner: 'me', account: 'jupiter', amount: 50000, date: '2026-12-03' },
  ];
  assert.equal(L.categorySpend(txns, p, 'mine').food, 30000 - 22000);
  assert.equal(L.periodTotals(txns, p, 'mine').spent, 8000);
  assert.equal(L.isRefund(txns[2]), false);
});

test('a new rule with refile sorts matching unsorted payments', () => {
  const state = { txns: [
    { id: 'a', type: 'expense', category: 'other', needsReview: true, merchant: 'CORNER SUPER MARKET', owner: 'shared', amount: 4000, date: '2026-12-16' },
    { id: 'b', type: 'expense', category: 'other', needsReview: true, merchant: 'Paytm merchant', owner: 'me', amount: 5000, date: '2026-12-16' },
  ], rules: [], settings: {}, people: [] };
  const r = L.applyPatch(state, [{ op: 'rule.put', match: 'corner super', category: 'food', refile: true }]);
  assert.equal(state.txns[0].category, 'food');
  assert.equal(state.txns[0].needsReview, undefined);
  assert.equal(state.txns[0].owner, 'shared');
  assert.equal(state.txns[1].needsReview, true);
  assert.ok(r.put.some(t => t.id === 'a'));
});

test('txn.ensure adds a missing payment once, and skips one the phone already has', () => {
  const have = { id: 'x', type: 'expense', category: 'food', account: 'amazon', owner: 'shared', paidBy: 'wallet', amount: 12800, date: '2026-12-16', merchant: 'Swiggy' };
  const state = { txns: [have], rules: [], settings: {}, people: [] };
  const v = (id, amount, date) => ({ op: 'txn.ensure', value: { id, type: 'expense', category: 'food', account: 'amazon', owner: 'shared', paidBy: 'wallet', amount, date, merchant: 'M', createdAt: 1 } });
  L.applyPatch(state, [v('a', 12800, '2026-12-15'), v('b', 29657, '2026-12-15'), v('b', 29657, '2026-12-15')]);
  assert.equal(state.txns.length, 2);
  assert.ok(state.txns.some(t => t.id === 'b'));
});

test('txn.ensure with set relabels the copy the phone already has instead of adding one', () => {
  const sms = { id: 'sms1', type: 'expense', category: 'other', needsReview: true, account: 'jupiter', owner: 'me', paidBy: 'me', amount: 250000, date: '2026-12-16', merchant: 'UPI ··1234', source: 'sms', createdAt: 5 };
  const state = { txns: [sms], rules: [], settings: {}, people: [] };
  const op = { op: 'txn.ensure', value: { id: 'mac-x', type: 'expense', category: 'other', account: 'jupiter', owner: 'me', paidBy: 'me', amount: 250000, date: '2026-12-16', merchant: 'Item' }, set: { merchant: 'Item', needsReview: null, id: 'nope', createdAt: 9 } };
  const r = L.applyPatch(state, [op]);
  assert.equal(r.applied, 1);
  assert.equal(state.txns.length, 1);
  assert.equal(state.txns[0].merchant, 'Item');
  assert.equal(state.txns[0].needsReview, undefined);
  assert.equal(state.txns[0].id, 'sms1');
  assert.equal(state.txns[0].createdAt, 5);
  const empty = { txns: [], rules: [], settings: {}, people: [] };
  L.applyPatch(empty, [op]);
  assert.equal(empty.txns[0].id, 'mac-x');
});

test('bank SMS balance is read, not confused with the amount', () => {
  assert.equal(L.parseBankSms('Rs 597.00 debited from A/c XX1234 on 14-12-26 to VPA shop@ptybl. Avl Bal Rs 521.92').balance, 52192);
  assert.equal(L.parseBankSms('INR 180.00 credited to your account. Available balance: ₹701.92').balance, 70192);
  assert.equal(L.parseBankSms('Bal: INR 1,201.50 after Rs.40 debited').balance, 120150);
  assert.equal(L.parseBankSms('Rs 597.00 debited from A/c XX1234 via UPI').balance, null);
});

test('a bank balance that does not add up leaves a gap until a payment explains it', () => {
  const s = { bankBalance: 52192, bankAsOf: 1 };
  assert.equal(L.noteBankBalance(s, 70192, 52192, 10, 'sms').amount, 18000);
  assert.equal(s.bankBalance, 70192);
  L.fillBankGap(s, { type: 'income', account: 'jupiter', amount: 18000 });
  assert.equal(s.bankGap, null);
  assert.equal(L.noteBankBalance(s, 40000, 40050, 20, 'sms'), null); // under ₹1: not a gap
  L.noteBankBalance(s, 10000, 39700, 30, 'typed');
  assert.equal(s.bankGap.amount, -29700);
  L.fillBankGap(s, { type: 'expense', account: 'jupiter', amount: 20000 });
  assert.equal(s.bankGap.amount, -9700);
  assert.equal(L.noteBankBalance({}, 5000, null, 1, 'typed'), null);
});
