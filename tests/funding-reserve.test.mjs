import test from 'node:test';
import assert from 'node:assert/strict';
import {customerBalance, fundingReserve, trialBalance} from '../dashboard-v2/core.mjs';
import {fundingRows, fundingSummary, fundingTable, fundingStatement} from '../dashboard-v2/funding.mjs';
import {fundingReserve as mcpReserve, customerCredit, fundingView} from '../mcp-server/src/v2.js';

// Mirrors the real case: Arika prepaid 65 for ads, owes 125 on a content package,
// and starts a 10 USD lifetime-budget campaign at a 30% fee.
const C = 'arika', K = 'package', CP = 'camp';
const accounts = ['cash_usd:asset', 'receivable:asset', 'customer_credit:liability', 'deferred:liability', 'ad_media_unreconciled:liability', 'ad_income:income'].map(x => ({code: x.split(':')[0], kind: x.split(':')[1]}));
const campaign = (data = {}) => ({id: CP, kind: 'campaign', version: 1, data: {managed_funding: true, name: 'Arika launch', customer_id: C, page_name: 'Arika', platform: 'Meta', ad_date: '2026-11-30', status: 'active', observed_spend: 0, fee_pct: 30, planned_budget: 10, reserve_credit: true, ...data}});
const base = () => ({
  accounts,
  records: [{id: C, kind: 'customer', data: {name: 'آريكا', ad_fee_pct: 30}}, {id: K, kind: 'contract', data: {customer_id: C}}, campaign()],
  journals: [
    {id: 'pkg', date: '2026-11-20', op: 'invoice', payload: {contract_id: K}, lines: [{account: 'receivable', party_id: C, contract_id: K, debit: 125, credit: 0}, {account: 'deferred', party_id: C, contract_id: K, debit: 0, credit: 125}]},
    {id: 'prepaid', date: '2026-11-30', op: 'receipt', payload: {}, lines: [{account: 'cash_usd', debit: 65, credit: 0, native_amount: 65}, {account: 'customer_credit', party_id: C, debit: 0, credit: 65}]}
  ]
});
// What rwa2_save_funding_campaign posts on close: one ad_completed journal that books
// spend + fee and settles least(total, free credit) from customer_credit.
const close = (s, spent, {free = 65, date = '2026-12-03'} = {}) => {
  const fee = Math.round(spent * 30) / 100, total = Math.round((spent + fee) * 100) / 100, applied = Math.min(total, free);
  s.records[2] = campaign({status: 'closed', observed_spend: spent, fee, total, billing_date: date, credit_applied: applied});
  const lines = [{account: 'receivable', party_id: C, campaign_id: CP, debit: total, credit: 0}, {account: 'ad_media_unreconciled', party_id: C, campaign_id: CP, debit: 0, credit: spent}, {account: 'ad_income', party_id: C, campaign_id: CP, debit: 0, credit: fee}];
  if (applied > 0) lines.push({account: 'customer_credit', party_id: C, campaign_id: CP, debit: applied, credit: 0}, {account: 'receivable', party_id: C, campaign_id: CP, debit: 0, credit: applied});
  s.journals.push({id: 'done', date, op: 'ad_completed', payload: {campaign_id: CP, party_id: C, credit_applied: applied}, lines});
  return s;
};

test('active reserved campaign holds budget + fee from prepaid credit (65 credit, 13 reserved, 52 available)', () => {
  const b = customerBalance(base(), C, '2026-11');
  assert.equal(b.credit, 65);
  assert.equal(b.reserved, 13);
  assert.equal(b.available, 52);
  assert.equal(b.due, 125, 'the content package due is not mixed with the ad credit');
});

test('only active campaigns with reserve_credit and a planned budget reserve anything', () => {
  const d = campaign().data;
  assert.equal(fundingReserve(d), 13);
  assert.equal(fundingReserve({...d, reserve_credit: false}), 0);
  assert.equal(fundingReserve({...d, planned_budget: 0}), 0);
  for (const status of ['closed', 'pending', 'draft', 'cancelled']) assert.equal(fundingReserve({...d, status}), 0);
  assert.equal(fundingReserve({...d, planned_budget: 14.85, fee_pct: 25}), 18.56, 'fee rounds like the RPC');
  assert.equal(mcpReserve(d), fundingReserve(d), 'MCP and dashboard agree');
});

test('reservation is not a journal: trial balance and cash are untouched', () => {
  const s = base(), withRes = trialBalance(s, '2026-11');
  s.records[2] = campaign({reserve_credit: false});
  assert.deepEqual(trialBalance(s, '2026-11'), withRes);
});

test('closing releases the reservation and settles real spend + fee from the credit', () => {
  const s = close(base(), 8.4);
  const b = customerBalance(s, C, '2026-12');
  assert.equal(b.reserved, 0);
  assert.equal(b.credit, 54.08, '65 - (8.40 + 2.52)');
  assert.equal(b.available, 54.08);
  assert.equal(b.due, 125, 'no ad due left; only the package');
  const r = fundingRows(s)[0];
  assert.deepEqual([r.billed, r.creditApplied, r.paid, r.due], [10.92, 10.92, 10.92, 0]);
  const t = trialBalance(s, '2026-12');
  assert.equal(Math.round(t.reduce((x, a) => x + a.debit - a.credit, 0) * 100), 0);
});

test('credit smaller than the final total leaves only the difference due on the campaign', () => {
  const s = close(base(), 10, {free: 5});
  s.journals[1].lines = [{account: 'cash_usd', debit: 5, credit: 0}, {account: 'customer_credit', party_id: C, debit: 0, credit: 5}];
  const b = customerBalance(s, C, '2026-12'), r = fundingRows(s)[0];
  assert.equal(b.credit, 0);
  assert.equal(r.due, 8);
  assert.equal(b.due, 133);
});

test('reversing the completion journal restores the credit in one step', () => {
  const s = close(base(), 10);
  const done = s.journals.at(-1);
  s.journals.push({id: 'rev', date: '2026-12-04', op: 'reverse', reversal_of: 'done', payload: {}, lines: done.lines.map(l => ({...l, debit: l.credit, credit: l.debit}))});
  const b = customerBalance(s, C, '2026-12'), r = fundingRows(s)[0];
  assert.equal(b.credit, 65);
  assert.equal(b.due, 125);
  assert.equal(r.paid, 0);
});

test('funding table and statement show the reservation and the credit settlement', () => {
  let s = base();
  const html = fundingTable(fundingRows(s));
  assert(html.includes('محجوز') && html.includes('13.00'));
  assert.equal(fundingSummary(fundingRows(s)).reserved, 13);
  s = close(s, 10);
  const st = fundingStatement(fundingRows(s));
  assert(st.includes('تسوية من الرصيد المقدم'));
});

test('MCP view reports reserved, available and applied credit', () => {
  let s = base();
  assert.deepEqual(customerCredit(s, C), {credit: 65, reserved: 13, available: 52});
  assert.deepEqual(customerCredit(s, C, CP), {credit: 65, reserved: 0, available: 65});
  let v = fundingView(s, s.records[2]);
  assert.equal(v.reserved, 13);
  assert.equal(v.reserve_credit, true);
  s = close(s, 10);
  v = fundingView(s, s.records[2]);
  assert.deepEqual([v.total, v.credit_applied, v.due, v.reserved], [13, 13, 0, 0]);
});
