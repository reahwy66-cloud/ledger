import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeDoc, encodeDoc as dashEncode} from '../dashboard-v2/print-link.mjs';
import {renderPayload} from '../dashboard-v2/print.mjs';
import {fundingInvoiceTotals} from '../dashboard-v2/documents.mjs';
import {encodeDoc, printLink, PRINT_PAGE} from '../mcp-server/src/doclink.js';
import {invoiceRows, fundingInvoiceInput, quoteInput, registerV2Tools} from '../mcp-server/src/v2.js';

const C = 'fakh', page = 'Fakhouri Main';
const camp = (id, status, spent, pct = 25, extra = {}) => ({id, kind: 'campaign', version: 1, data: {managed_funding: true, name: id, customer_id: C, page_name: page, platform: 'Meta', ad_date: '2026-11-1' + id.length, status, observed_spend: spent, fee_pct: pct, ...extra}});
const done = (id, spent, pct = 25) => { const fee = Math.round(spent * pct) / 100; return {id: 'j-' + id, date: '2026-11-20', op: 'ad_completed', payload: {campaign_id: id}, lines: [{account: 'receivable', party_id: C, campaign_id: id, debit: Math.round((spent + fee) * 100) / 100, credit: 0}, {account: 'ad_media_unreconciled', campaign_id: id, debit: 0, credit: spent}, {account: 'ad_income', campaign_id: id, debit: 0, credit: fee}]}; };
const snap = () => ({
  records: [{id: C, kind: 'customer', data: {name: 'فاخوري'}}, camp('a', 'closed', 14.85), camp('bb', 'closed', 18.36), camp('ccc', 'closed', 10, 25, {source_status: 'PAUSED'}), camp('live', 'active', 3),
    {id: 'k1', kind: 'contract', data: {customer_id: C, name: 'باقة محتوى', start_date: '2026-12-01', items: [{service: 'video', qty: 4, rate: 25}, {service: 'design', qty: 1, rate: 20}]}}],
  journals: [done('a', 14.85), done('bb', 18.36), done('ccc', 10),
    {id: 'pay', date: '2026-11-25', op: 'ad_payment', payload: {campaign_id: 'ccc'}, lines: [{account: 'cash_usd', debit: 12.5, credit: 0}, {account: 'receivable', party_id: C, campaign_id: 'ccc', debit: 0, credit: 12.5}]},
    {id: 'pay2', date: '2026-11-26', op: 'ad_payment', payload: {campaign_id: 'bb'}, lines: [{account: 'cash_usd', debit: 5, credit: 0}, {account: 'receivable', party_id: C, campaign_id: 'bb', debit: 0, credit: 5}]}]
});

test('MCP and dashboard encoders agree and round-trip Arabic text', async () => {
  const p = {type: 'funding', doc: {customer: 'فاخوري — «منتهية»', n: [1, 2.5]}, exp: '2026-12-31'};
  assert.equal(await encodeDoc(p), await dashEncode(p));
  assert.deepEqual(await decodeDoc('#' + await encodeDoc(p)), p);
  await assert.rejects(decodeDoc('#garbage'));
});

test('printLink points at riwaa.me print page with a 30-day expiry', async () => {
  const url = await printLink('quote', {client: 'x'}, {today: '2026-12-01'});
  assert(url.startsWith(PRINT_PAGE + '#1.'));
  assert.equal((await decodeDoc(new URL(url).hash)).exp, '2026-12-31');
});

test('unpaid filter keeps closed campaigns with a due; ledger fees make total equal booked receivable', () => {
  const rows = invoiceRows(snap(), C);
  assert.deepEqual(rows.map(r => r.id).sort(), ['a', 'bb']);
  for (const r of rows) assert.equal(r.total, r.booked);
  const {totals} = fundingInvoiceInput(rows, {customer: 'فاخوري', issue_date: '2026-12-01'});
  assert.deepEqual(totals, {campaigns: 2, spend: 33.21, fee: 8.3, total: 41.51, paid: 0, due: 41.51});
  assert.equal(invoiceRows(snap(), C, {filter: 'closed'}).length, 3);
});

test('explicit campaigns must be closed and belong to the customer', () => {
  assert.throws(() => invoiceRows(snap(), C, {ids: ['live']}), /not closed/);
  assert.throws(() => invoiceRows(snap(), C, {ids: ['nope']}), /not a funding campaign/);
  assert.equal(invoiceRows(snap(), C, {ids: ['ccc']})[0].due, 0);
});

test('rendered invoice matches documents.mjs totals, deducts payments, default status «منتهية», hosted logo', async () => {
  const rows = invoiceRows(snap(), C, {filter: 'closed'});
  const {doc, totals} = fundingInvoiceInput(rows, {customer: 'فاخوري', issue_date: '2026-12-01', number: 'F-7', deduct_paid: true});
  assert.equal(totals.paid, 17.5);
  const t = fundingInvoiceTotals(doc.groups, 25, doc.paid);
  assert.deepEqual([t.spend, t.fee, t.total, t.due], [totals.spend, totals.fee, totals.total, totals.due]);
  const p = await decodeDoc(new URL(await printLink('funding', doc, {today: '2026-12-01'})).hash);
  const html = renderPayload(p, {logoUrl: 'https://riwaa.me/dashboard/riwa-logo.png'});
  assert(html.includes('منتهية') && !html.includes('موقوفة'));
  assert(html.includes('F-7') && html.includes('فاخوري'));
  assert(html.includes('https://riwaa.me/dashboard/riwa-logo.png'));
  assert(html.includes('$' + totals.due.toFixed(2)));
  const auto = fundingInvoiceInput(rows, {customer: 'x', issue_date: '2026-12-01', status_label: 'auto'}).doc;
  assert.deepEqual(auto.groups[0].rows.map(r => r.status).sort(), ['منتهية', 'منتهية', 'موقوفة']);
});

test('quote from a contract uses its items, client and start; default terms are applied on render', async () => {
  const {doc, total} = quoteInput(snap(), {contract: 'k1', date: '2026-12-01'});
  assert.equal(doc.kind, 'contract');
  assert.equal(doc.client, 'فاخوري');
  assert.equal(total, 120);
  assert.deepEqual(doc.items.map(i => i.title), ['فيديو × 4', 'تصميم']);
  const html = renderPayload({type: 'quote', doc}, {logoUrl: 'L'});
  assert(html.includes('عقد خدمات') && html.includes('وسم صفحة رِواء'));
  assert.throws(() => quoteInput(snap(), {client: 'Lead'}), /items are required/);
  assert.equal(quoteInput(snap(), {client: 'Lead', items: [{title: 'ريلز', price: 50}], date: '2026-12-01'}).doc.kind, 'quote');
});

test('document tools only read the snapshot — they never call a posting RPC', async () => {
  const handlers = {}, calls = [];
  const server = {registerTool: (name, def, fn) => { handlers[name] = fn; }};
  Object.assign(process.env, {SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon'});
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { calls.push(String(url).split('/rpc/')[1]); return new Response(JSON.stringify(snap()), {status: 200}); };
  try {
    registerV2Tools(server, {token: 't'});
    const inv = JSON.parse((await handlers.v2_funding_invoice({customer: 'فاخوري', filter: 'unpaid', status_label: 'منتهية', type: 'رسائل', deduct_paid: false})).content[0].text);
    assert.equal(inv.read_only, true);
    assert.equal(inv.totals.total, 41.51);
    assert.deepEqual(inv.warnings, []);
    const q = JSON.parse((await handlers.v2_quote_document({contract: 'k1', signatures: true})).content[0].text);
    assert(q.url.startsWith(PRINT_PAGE));
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual([...new Set(calls)], ['rwa2_snapshot']);
});
