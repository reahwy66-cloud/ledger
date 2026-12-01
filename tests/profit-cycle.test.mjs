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
  assert.deepEqual(data.cycles[0], {start: '2026-11-02', end: '2026-12-28', revenue: 308.59, expenses: 56.67, profit: 251.92, packages_profit: 243.33, funding_profit: 8.59, partner_pct: 35, partner_share: 88.17, owner_share: 163.75, settled_at: '2026-12-28', settled_by: 'dib'});
  s.records.push({id: 'cfg', kind: 'config', version: 1, data});
  s.journals.push(j('jan', '2026-12-29', 'service_income', 40));
  const next = profitCycle(s, '2027-01-05');
  assert.equal(next.start, '2026-12-29');
  assert.equal(next.revenue, 40);
  assert.equal(next.closed.length, 1);
  assert.equal(next.config.id, 'cfg');
});
