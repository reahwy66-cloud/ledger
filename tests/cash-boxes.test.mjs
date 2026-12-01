import test from 'node:test';
import assert from 'node:assert/strict';
import {cashBoxes, boxTransferData} from '../dashboard-v2/core.mjs';

const cfg = (extra = {}) => ({id: 'cb', kind: 'config', version: 1, data: {key: 'cash_boxes', current: {date: '2026-12-01', packages: 100, campaigns: 532.44, campaign_profits: 14.86, total: 647.30}, transfers: [{date: '2026-12-01', from: 'campaigns', to: 'packages', amount: 31.5}], ...extra}});
const j = (id, date, lines, op = 'x', note = '') => ({id, date, op, note, lines});
const base = () => ({
  records: [cfg(), {id: 'ltb', kind: 'customer', data: {name: 'LTB', ad_fee_pct: 30}}, {id: 'fak', kind: 'customer', data: {name: 'فاخوري'}},
    {id: 'k44', kind: 'contract', data: {name: '44', customer_id: 'x'}}, {id: 'cp', kind: 'campaign', data: {managed_funding: true, customer_id: 'fak', spent: 127.21, fee: 31.8, total: 159.01}}],
  journals: [j('old', '2026-12-01', [{account: 'cash_usd', debit: 155, credit: 0}, {account: 'customer_credit', debit: 0, credit: 155}])]
});

test('opening split is the reconciled one; entries up to the reconciliation date are not counted twice', () => {
  const b = cashBoxes(base());
  assert.deepEqual(b.boxes, {packages: 100, campaigns: 532.44, campaign_profits: 14.86});
  assert.equal(b.total, 647.3);
  assert.equal(b.moves.length, 0);
});

test('later movements land in the right box', () => {
  const s = base();
  s.journals.push(
    j('p44', '2026-12-05', [{account: 'cash_usd', debit: 200, credit: 0}, {account: 'receivable', contract_id: 'k44', debit: 0, credit: 200}], 'receipt', 'آخر دفعة 44'),
    j('fak', '2026-12-06', [{account: 'cash_usd', debit: 159.01, credit: 0}, {account: 'receivable', campaign_id: 'cp', debit: 0, credit: 159.01}], 'ad_payment'),
    j('ltb2', '2026-12-07', [{account: 'cash_usd', debit: 130, credit: 0}, {account: 'customer_credit', party_id: 'ltb', debit: 0, credit: 130}], 'receipt'),
    j('sal', '2026-12-08', [{account: 'wages_due', debit: 155, credit: 0}, {account: 'cash_usd', debit: 0, credit: 155}], 'salary_payment'),
    j('gpt', '2026-12-09', [{account: 'operating_cost', debit: 22.47, credit: 0}, {account: 'bank_usd', debit: 0, credit: 22.47}], 'expense'),
    j('fb', '2026-12-10', [{account: 'ad_media_unreconciled', debit: 60, credit: 0}, {account: 'bank_usd', debit: 0, credit: 60}], 'opening'),
    j('dep', '2026-12-10', [{account: 'bank_usd', debit: 100, credit: 0}, {account: 'cash_usd', debit: 0, credit: 100}], 'opening'),
    j('taxi', '2026-12-11', [{account: 'transport_cost', debit: 3, credit: 0}, {account: 'cash_usd', debit: 0, credit: 3}], 'expense'));
  const b = cashBoxes(s);
  assert.equal(b.boxes.packages, round(100 + 200 - 155 - 3));
  assert.equal(b.boxes.campaign_profits, round(14.86 + 31.8 + 30 - 22.47), 'Fakhouri fee 31.80 + LTB fee 130×30/130 = 30, minus ChatGPT');
  assert.equal(b.boxes.campaigns, round(532.44 + 127.21 + 100 - 60), 'card deposit does not move a box');
  assert.equal(b.total, round(647.3 + 200 + 159.01 + 130 - 155 - 22.47 - 60 - 3));
  assert.deepEqual(b.review, []);
});

test('a reversal undoes its original; unknown movements are listed for review', () => {
  const s = base();
  const pay = [{account: 'cash_usd', debit: 50, credit: 0}, {account: 'receivable', contract_id: 'k44', debit: 0, credit: 50}];
  s.journals.push(j('p', '2026-12-05', pay), j('r', '2026-12-06', pay.map(l => ({...l, debit: l.credit, credit: l.debit})), 'reverse'),
    j('odd', '2026-12-07', [{account: 'cash_usd', debit: 10, credit: 0}, {account: 'capital', debit: 0, credit: 10}], 'contribution'));
  const b = cashBoxes(s);
  assert.equal(b.boxes.packages, 100);
  assert.equal(b.review.length, 1);
  assert.equal(b.review[0].amount, 10);
});

test('moving money between boxes keeps the total and remembers loans', () => {
  const s = base();
  const c = s.records[0];
  c.data = boxTransferData(c, {from: 'campaigns', to: 'packages', amount: 150, note: 'رواتب', date: '2026-12-08'});
  const b = cashBoxes(s);
  assert.equal(b.boxes.packages, 250);
  assert.equal(b.boxes.campaigns, 382.44);
  assert.equal(b.total, 647.3);
  assert.deepEqual(b.loans, {'campaigns>packages': 150});
  assert.throws(() => boxTransferData(c, {from: 'packages', to: 'packages', amount: 5}));
});

const round = v => Math.round(v * 100) / 100;
