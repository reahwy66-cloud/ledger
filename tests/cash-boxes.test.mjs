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

test('two-box model: campaign money goes to capital, the rest to packages, settlement paid shares first', async () => {
  const { cashBoxes } = await import('../dashboard-v2/core.mjs');
  const AY = 'ay', ME = 'me', CAMP = 'camp1', CON = 'con1';
  const cfg = { kind: 'config', id: 'cfg', data: { key: 'cash_boxes', model: 2, opening: { date: '2026-12-18', packages: 100, capital: 0 }, transfers: [{ date: '2026-12-21', from: 'packages', to: 'capital', amount: 30 }], owner_deferred_debt: 174.13, settlement: { cycle: 1, partners: [{ party_id: AY, name: 'أيهم', amount: 234.54 }, { party_id: ME, name: 'محمد', amount: 200.01 }], capital: 360.73 } } };
  const J = (id, date, op, lines) => ({ id, date, op, note: op, lines });
  const snap = { records: [cfg, { kind: 'campaign', id: CAMP, data: { total: 24.78, fee: 4.96 } }], journals: [
    J('old', '2026-12-17', 'receipt', [{ account: 'cash_usd', debit: 999, credit: 0 }, { account: 'receivable', debit: 0, credit: 999, contract_id: CON }]),
    J('r1', '2026-12-19', 'receipt', [{ account: 'cash_usd', debit: 140, credit: 0 }, { account: 'receivable', debit: 0, credit: 140, contract_id: CON }]),
    J('r2', '2026-12-19', 'ad_payment', [{ account: 'cash_usd', debit: 24.78, credit: 0 }, { account: 'receivable', debit: 0, credit: 24.78, campaign_id: CAMP }]),
    J('d1', '2026-12-20', 'draw', [{ account: 'drawings', debit: 234.54, credit: 0, party_id: AY }, { account: 'cash_usd', debit: 0, credit: 234.54 }]),
    J('w1', '2026-12-20', 'salary_payment', [{ account: 'wages_due', debit: 5, credit: 0 }, { account: 'cash_usd', debit: 0, credit: 5 }]),
  ] };
  const bx = cashBoxes(snap);
  assert.equal(bx.model, 2);
  assert.equal(bx.boxes.packages, -29.54);
  assert.equal(bx.boxes.capital, 54.78);
  assert.equal(bx.settle.partners[0].left, 0);
  assert.equal(bx.settle.partners[1].left, 200.01);
  assert.equal(bx.settle.capital.left, Math.round((360.73 - 54.78) * 100) / 100);
});
