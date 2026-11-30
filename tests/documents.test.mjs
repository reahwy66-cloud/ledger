import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteDocument, quoteTotal, fundingInvoiceDocument, fundingInvoiceTotals, arabicWords, amountInWords, arDate} from '../dashboard-v2/documents.mjs';

test('Arabic amount words', () => {
  assert.equal(arabicWords(300), 'ثلاثمئة');
  assert.equal(arabicWords(250), 'مئتان وخمسون');
  assert.equal(arabicWords(1450), 'ألف وأربعمئة وخمسون');
  assert.equal(arabicWords(21), 'واحد وعشرون');
  assert.equal(amountInWords(300), 'ثلاثمئة دولار أمريكي فقط');
  assert.equal(amountInWords(10.85), 'عشرة دولار أمريكي وخمسة وثمانون سنتاً فقط');
});

test('Arabic dates', () => {
  assert.equal(arDate('2026-11-19'), '19 نوفمبر 2026');
  assert.equal(arDate('2026-11-07', false), '07 نوفمبر');
});

test('quote totals and contract sections', () => {
  const items = [{title: 'باقة', price: 200}, {title: 'ستوريات', price: 50}, {title: 'افتتاح', price: 50}];
  assert.equal(quoteTotal(items), 300);
  const html = quoteDocument({kind: 'contract', client: 'مطعم 44', items, terms: ['بند']});
  assert.match(html, /\$300/);
  assert.match(html, /ثلاثمئة دولار أمريكي فقط/);
  assert.match(html, /القيمة وآلية الدفع/);
  assert.match(html, /إقرار الطرفين/);
  const quote = quoteDocument({kind: 'quote', client: '<script>x</script>', items, terms: []});
  assert.doesNotMatch(quote, /<script>x/);
  assert.doesNotMatch(quote, /آلية الدفع/);
});

test('funding invoice reproduces the 19/11 Fakhouri invoice', () => {
  const groups = [
    {page: 'Fakhouri -Tourism', rows: [{spent: 50.86}, {spent: 10.99}]},
    {page: 'مجموعة الفاخوري', rows: [{spent: 18.93}, {spent: 14.86}, {spent: 18.36}, {spent: 15.38}]},
    {page: 'شركة هيلمان', rows: [{spent: 0.13}, {spent: 61.97}]}
  ];
  const t = fundingInvoiceTotals(groups, 25);
  assert.deepEqual([t.count, t.pages, t.spend, t.fee, t.due], [8, 3, 191.48, 47.87, 239.35]);
  const html = fundingInvoiceDocument({issue_date: '2026-11-19', fee_pct: 25, groups});
  assert.match(html, /\$239\.35/);
  assert.match(html, /8 حملات · 3 صفحات/);
});

test('funding invoice uses booked per-ad fees and deducts payments', () => {
  const groups = [{page: 'هيلمان', rows: [{spent: 8.68, fee: 2.17}, {spent: 0.13, fee: 0.03}]}];
  const t = fundingInvoiceTotals(groups, 25, 2);
  assert.deepEqual([t.spend, t.fee, t.total, t.due], [8.81, 2.2, 11.01, 9.01]);
});
