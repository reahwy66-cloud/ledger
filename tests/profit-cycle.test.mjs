import test from 'node:test';
import assert from 'node:assert/strict';
import {profitCycle, settleCycle, ledger} from '../dashboard-v2/core.mjs';

const accounts = [{code: 'service_income', kind: 'income'}, {code: 'ad_income', kind: 'income'}, {code: 'salary_cost', kind: 'expense'}, {code: 'cash_usd', kind: 'asset'}, {code: 'deferred', kind: 'liability'}, {code: 'wages_due', kind: 'liability'}];
const j = (id, date, account, income, cost = 0) => ({id, date, op: 'x', lines: [
  ...(income ? [{account, debit: income < 0 ? -income : 0, credit: income > 0 ? income : 0}, {account: 'deferred', debit: income > 0 ? income : 0, credit: income < 0 ? -income : 0}] : []),
  ...(cost ? [{account: 'salary_cost', debit: cost, credit: 0}, {account: 'wages_due', debit: 0, credit: cost}] : [])]});
const base = () => ({
  accounts,
  records: [
    {id: 'ag', kind: 'agreement', data: {status: 'active', start_date: '2026-11-02', partner_pct: 35}},
    {id: 'c1', kind: 'customer', data: {name: 'آريكا'}},
    {id: 'k1', kind: 'contract', data: {name: 'باقة آريكا', customer_id: 'c1', type: 'package', status: 'active', end_date: '2026-12-28'}},
    {id: 'r1', kind: 'contract', data: {name: 'رويال', customer_id: 'c1', type: 'retainer', monthly_recurring: true, status: 'active'}},
    {id: 'f1', kind: 'campaign', data: {managed_funding: true, name: 'حملة فيستو', customer_id: 'c1', status: 'active'}},
    {id: 'f2', kind: 'campaign', data: {managed_funding: true, name: 'منتهية', customer_id: 'c1', status: 'closed'}}
  ],
  journals: [j('oct', '2026-10-20', 'service_income', 100), j('nov', '2026-11-20', 'service_income', 300, 50), j('fee', '2026-11-30', 'ad_income', 10), j('rev', '2026-12-01', 'ad_income', -10), j('dec', '2026-12-01', 'ad_income', 8.59, 6.67)]
});

test('cycle spans months from the partnership start, so a December reversal of a November fee nets out', () => {
  const c = profitCycle(base(), '2026-12-01');
  assert.equal(c.start, '2026-11-02');
  assert.equal(c.revenue, 308.59);
  assert.equal(c.expenses, 56.67);
  assert.equal(c.profit, 251.92);
  assert.equal(c.partner, 88.17);
  assert.equal(c.owner, 163.75);
  assert.equal(ledger(base(), '2026-12').revenue, -1.41, 'the month view alone still shows the negative December');
});

test('funding fees and campaign-tagged costs form their own box beside packages', () => {
  const s = base();
  s.journals.push({id: 'meta-tax', date: '2026-12-01', op: 'x', lines: [{account: 'salary_cost', campaign_id: 'f2', debit: 1, credit: 0}, {account: 'cash_usd', debit: 0, credit: 1}]});
  const c = profitCycle(s, '2026-12-01');
  assert.deepEqual(c.funding, {revenue: 8.59, expenses: 1, profit: 7.59});
  assert.deepEqual(c.packages, {revenue: 300, expenses: 56.67, profit: 243.33});
  assert.equal(c.profit, round2(c.funding.profit + c.packages.profit));
});
const round2 = v => Math.round(v * 100) / 100;

test('open packages and campaigns keep the cycle open; monthly retainers and closed items do not', () => {
  const c = profitCycle(base(), '2026-12-01');
  assert.deepEqual(c.open.map(o => o.id), ['k1', 'f1']);
  assert.equal(c.ready, false);
  assert.equal(c.expectedEnd, '2026-12-28');
  assert.throws(() => settleCycle(c), /مفتوحة/);
});

test('settling stores the cycle and the next one starts the following day', () => {
  const s = base();
  s.records.find(r => r.id === 'k1').data.status = 'closed';
  s.records.find(r => r.id === 'f1').data.status = 'closed';
  const c = profitCycle(s, '2026-12-28');
  assert.equal(c.ready, true);
  const data = settleCycle(c, {at: '2026-12-28', by: 'dib'});
  assert.equal(data.key, 'profit_cycles');
  assert.deepEqual(data.cycles[0], {no: 1, start: '2026-11-02', end: '2026-12-28', items: ['k1', 'f1', 'f2'], revenue: 308.59, expenses: 56.67, profit: 251.92, packages_profit: 243.33, funding_profit: 8.59, partner_pct: 35, partner_share: 88.17, owner_share: 163.75, settled_at: '2026-12-28', settled_by: 'dib'});
  s.records.push({id: 'cfg', kind: 'config', version: 1, data});
  s.journals.push(j('jan', '2026-12-29', 'service_income', 40));
  const next = profitCycle(s, '2027-01-05');
  assert.equal(next.start, '2026-12-29');
  assert.equal(next.revenue, 40);
  assert.equal(next.closed.length, 1);
  assert.equal(next.config.id, 'cfg');
});

// A tagged line: income on one package (contract_id) or campaign (campaign_id).
const tagged = (id, date, key, ref, income) => ({id, date, op: 'recognize', lines: [{account: 'deferred', [key]: ref, debit: income, credit: 0}, {account: 'service_income', [key]: ref, debit: 0, credit: income}]});

test('a package opened for the next cycle stays out of the current one, whatever its dates', () => {
  const s = base();
  s.records.find(r => r.id === 'k1').data.status = 'closed';
  s.records.push({id: 'k2', kind: 'contract', data: {name: 'باقة آريكا الجديدة', customer_id: 'c1', type: 'package', status: 'active', start_date: '2026-11-25', profit_cycle: 2}},
    {id: 'k3', kind: 'contract', data: {name: 'باقة حالية', customer_id: 'c1', type: 'package', status: 'closed', start_date: '2026-12-20', profit_cycle: 1}});
  s.journals.push(tagged('k1-del', '2026-12-02', 'contract_id', 'k1', 50), tagged('k2-del', '2026-12-10', 'contract_id', 'k2', 75), tagged('k3-del', '2026-12-21', 'contract_id', 'k3', 30));
  const c = profitCycle(s, '2026-12-21');
  assert.equal(c.no, 1);
  assert.deepEqual(c.open.map(o => o.id), ['f1'], 'the next-cycle package does not hold cycle 1 open');
  assert.equal(c.packages.revenue, 380, 'k1 and k3 income here (300 untagged + 50 + 30), k2 not');
  assert.deepEqual(c.next.items.map(o => o.id), ['k2']);
  assert.equal(c.next.revenue, 75);
});

test('a new customer chosen for the next cycle brings its packages with it; records without a choice are current', () => {
  const s = base();
  s.records.push({id: 'c2', kind: 'customer', data: {name: 'زبون جديد', profit_cycle: 2}},
    {id: 'k4', kind: 'contract', data: {name: 'أول باقة', customer_id: 'c2', type: 'package', status: 'active'}});
  const c = profitCycle(s, '2026-12-01');
  assert.deepEqual(c.next.items.map(o => o.id), ['k4']);
  assert.deepEqual(c.open.map(o => o.id), ['k1', 'f1']);
});

test('after settling cycle 1, its items stay in it and the next-cycle items become current', () => {
  const s = base();
  s.records.find(r => r.id === 'k1').data.status = 'closed';
  s.records.find(r => r.id === 'f1').data.status = 'closed';
  s.records.push({id: 'k2', kind: 'contract', data: {name: 'تجديد', customer_id: 'c1', type: 'package', status: 'active', profit_cycle: 2}});
  s.journals.push(tagged('k1-del', '2026-12-02', 'contract_id', 'k1', 50), tagged('k2-del', '2026-12-10', 'contract_id', 'k2', 75));
  const first = profitCycle(s, '2026-12-15');
  assert.equal(first.ready, true);
  s.records.push({id: 'cfg', kind: 'config', version: 1, data: settleCycle(first, {at: '2026-12-15'})});
  s.journals.push(tagged('k1-late', '2026-12-20', 'contract_id', 'k1', 5));
  const second = profitCycle(s, '2026-12-31');
  assert.equal(second.no, 2);
  assert.equal(second.start, '2026-12-16');
  assert.deepEqual(second.open.map(o => o.id), ['k2']);
  assert.equal(second.packages.revenue, 75, 'k2 income from 10 Dec counts in cycle 2; late k1 income stays with cycle 1');
});

test('income an old package earned before the partnership start never enters cycle 1', () => {
  const s = base();
  s.records.push({id: 'old', kind: 'contract', data: {name: 'باقة تشرين الأول', customer_id: 'c1', type: 'package', status: 'active', start_date: '2026-10-01'}});
  s.journals.push(tagged('old-oct', '2026-10-15', 'contract_id', 'old', 40), tagged('old-nov', '2026-11-05', 'contract_id', 'old', 20));
  const c = profitCycle(s, '2026-12-01');
  assert.equal(c.packages.revenue, 320);
  assert(c.open.some(o => o.id === 'old'));
});

test('connector picks the same cycle numbers as the dashboard', async () => {
  const {cycleNo} = await import('../mcp-server/src/v2.js');
  const {currentCycleNo} = await import('../dashboard-v2/core.mjs');
  const s = base();
  assert.equal(cycleNo(s), 1);
  assert.equal(cycleNo(s, 'next'), 2);
  s.records.push({id: 'cfg', kind: 'config', data: {key: 'profit_cycles', cycles: [{no: 1, end: '2026-12-15', items: []}]}});
  assert.equal(cycleNo(s), currentCycleNo(s));
  assert.equal(cycleNo(s), 2);
});

test('a salary paid from the next cycle money moves there and can come back', async () => {
  const {moveCostsData} = await import('../dashboard-v2/core.mjs');
  const s = base();
  s.records.push({id: 'e1', kind: 'employee', data: {name: 'يمان'}});
  s.journals.push({id: 'sal-dec', date: '2026-12-01', op: 'salary_accrual', lines: [{account: 'salary_cost', party_id: 'e1', debit: 150, credit: 0}, {account: 'wages_due', party_id: 'e1', debit: 0, credit: 150}]});
  let c = profitCycle(s, '2026-12-05');
  assert.equal(c.expenses, 206.67);
  const row = c.costs.find(x => x.party_id === 'e1');
  assert.deepEqual([row.name, row.month, row.amount, row.journals], ['يمان', '2026-12', 150, ['sal-dec']]);
  s.records.push({id: 'cfg', kind: 'config', version: 1, data: moveCostsData(c, row.journals, 2)});
  c = profitCycle(s, '2026-12-05');
  assert.equal(c.expenses, 56.67, 'moved out of cycle 1');
  assert.equal(c.next.expenses, 150);
  assert.equal(c.next.costs[0].name, 'يمان');
  s.records.find(r => r.id === 'cfg').data = moveCostsData(c, ['sal-dec'], 1);
  assert.equal(profitCycle(s, '2026-12-05').expenses, 206.67, 'moved back');
});

test('connector moves one employee month of salary through the config record only', async () => {
  const {registerV2Tools} = await import('../mcp-server/src/v2.js');
  const s = base();
  s.records.push({id: 'e1', kind: 'employee', data: {name: 'يمان'}});
  s.journals.push({id: 'd1', date: '2026-12-01', op: 'daily_payroll', lines: [{account: 'salary_cost', party_id: 'e1', debit: 5, credit: 0}, {account: 'wages_due', party_id: 'e1', debit: 0, credit: 5}]},
    {id: 'd2', date: '2026-12-02', op: 'daily_payroll', lines: [{account: 'salary_cost', party_id: 'e1', debit: 5, credit: 0}, {account: 'wages_due', party_id: 'e1', debit: 0, credit: 5}]});
  const handlers = {}, calls = [];
  Object.assign(process.env, {SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon'});
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { const name = String(url).split('/rpc/')[1]; calls.push({name, body: init?.body && JSON.parse(init.body)}); return new Response(JSON.stringify(name === 'rwa2_snapshot' ? s : {ok: true}), {status: 200}); };
  try {
    registerV2Tools({registerTool: (n, d, fn) => { handlers[n] = fn; }}, {token: 't'});
    const ask = JSON.parse((await handlers.v2_move_salary_cycle({employee: 'يمان', month: '2026-12', to: 'next', confirmed: false})).content[0].text);
    assert.equal(ask.needsConfirmation, true);
    const done = JSON.parse((await handlers.v2_move_salary_cycle({employee: 'يمان', month: '2026-12', to: 'next', confirmed: true})).content[0].text);
    assert.deepEqual([done.amount, done.entries, done.cycle], [10, 2, 2]);
  } finally { globalThis.fetch = realFetch; }
  const write = calls.find(c => c.name === 'rwa2_save_record');
  assert.equal(write.body.p.kind, 'config');
  assert.deepEqual(write.body.p.data.journal_cycles, {d1: 2, d2: 2});
  assert(!calls.some(c => c.name === 'rwa2_post'));
});

test('excluded packages (from before the partnership) neither hold the cycle open nor add income', () => {
  const s = base();
  s.records.push({id: 'pre', kind: 'contract', data: {name: 'تصاميم محوك', customer_id: 'c1', type: 'package', status: 'active'}},
    {id: 'cfg', kind: 'config', data: {key: 'profit_cycles', cycles: [], excluded: ['pre']}});
  s.journals.push(tagged('pre-dec', '2026-12-01', 'contract_id', 'pre', 25));
  const c = profitCycle(s, '2026-12-01');
  assert(!c.open.some(o => o.id === 'pre'));
  assert.equal(c.packages.revenue, 300);
  assert.equal(c.next.revenue, 0);
});
