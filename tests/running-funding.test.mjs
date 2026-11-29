import test from 'node:test';
import assert from 'node:assert/strict';
import {interimBill,runningEstimate,fundingRows,fundingSummary,runningByCustomer,runningTable,fundingStatement} from '../dashboard-v2/funding.mjs';
import {ledger,defaultBox,round} from '../dashboard-v2/core.mjs';

const running=(id,customer,spent,{pct=25,daily=5,start='2026-11-20',on='2026-11-27'}={})=>({id,kind:'campaign',data:{managed_funding:true,name:id,customer_id:customer,page_name:'Main',platform:'Facebook',ad_date:start,status:'active',observed_spend:spent,observed_on:on,fee_pct:pct,daily_budget:daily}});
const interim=(id,cp,spent,fee)=>({id,op:'ad_interim_bill',date:'2026-11-27',note:id,payload:{campaign_id:cp,spent},lines:[{account:'receivable',campaign_id:cp,debit:round(spent+fee),credit:0},{account:'ad_media_unreconciled',campaign_id:cp,debit:0,credit:spent},{account:'ad_income',campaign_id:cp,debit:0,credit:fee}]});
const base=()=>({records:[{id:'fak',kind:'customer',data:{name:'Fakhouri',service_mode:'ads_only'}},{id:'c2',kind:'customer',data:{name:'Client 2'}}],journals:[]});

test('interim bills plus the close equal one bill of the final spend (no double billing, no rounding drift)',()=>{
  const a=interimBill({spent:14.85,pct:25});
  assert.deepEqual(a,{deltaSpent:14.85,deltaFee:3.71,total:18.56});
  const b=interimBill({spent:33.21,pct:25,billedSpent:14.85,billedFee:3.71});
  assert.deepEqual(b,{deltaSpent:18.36,deltaFee:4.59,total:22.95});
  const c=interimBill({spent:40,pct:25,billedSpent:33.21,billedFee:8.3});
  assert.equal(round(a.total+b.total+c.total),50);
  assert.equal(interimBill({spent:33.21,pct:25,billedSpent:33.21,billedFee:8.3}).total,0);
});

test('running campaign shows spend so far, days running, estimate and the next interim amount',()=>{
  const s=base();s.records.push(running('fb1','fak',33.21));s.journals.push(interim('i1','fb1',14.85,3.71));
  const r=fundingRows(s,{}, {asOf:'2026-11-29'})[0];
  assert.equal(r.billed,18.56);assert.equal(r.billedSpent,14.85);assert.equal(r.due,18.56);
  assert.equal(r.running.daysRunning,10);assert.equal(r.running.sinceSnapshot,2);
  assert.equal(r.running.estTotal,41.51);assert.equal(r.running.unbilled,22.95);
  assert.equal(r.running.projectedSpend,43.21);assert.deepEqual(r.running.next,{deltaSpent:18.36,deltaFee:4.59,total:22.95});
  assert.equal(r.running.exposure,41.51);
});

test('reversed interim bills are ignored and the next bill covers the whole spend again',()=>{
  const s=base();s.records.push(running('fb1','fak',20));s.journals.push(interim('i1','fb1',14.85,3.71),{id:'rv',op:'reverse',reversal_of:'i1',date:'2026-11-28',note:'undo',payload:{reference_id:'i1'},lines:[{account:'receivable',campaign_id:'fb1',debit:0,credit:18.56}]});
  const r=fundingRows(s,{}, {asOf:'2026-11-29'})[0];
  assert.equal(r.billedSpent,0);assert.equal(r.billed,0);assert.equal(r.due,0);assert.equal(r.running.next.total,25);
});

test('per-client running exposure adds the 4 Fakhouri campaigns and subtracts payments',()=>{
  const s=base();
  for(const [i,sp] of [[1,10],[2,12.4],[3,7.6],[4,20]].map(([i,sp])=>[i,sp]))s.records.push(running('fak'+i,'fak',sp));
  s.records.push(running('other','c2',8,{pct:30}));
  s.journals.push(interim('i1','fak1',10,2.5),{id:'pay',op:'ad_payment',date:'2026-11-28',note:'pay',payload:{campaign_id:'fak1'},lines:[{account:'receivable',campaign_id:'fak1',debit:0,credit:12.5}]});
  const rows=fundingRows(s,{}, {asOf:'2026-11-29'}),by=runningByCustomer(rows);
  const fak=by.find(c=>c.customer_id==='fak');
  assert.equal(fak.running,4);assert.equal(fak.runningDaily,20);assert.equal(fak.runningSpend,50);
  assert.equal(fak.runningEstimate,62.5);assert.equal(fak.runningExposure,50);assert.equal(fak.runningBilled,12.5);
  assert.equal(by.find(c=>c.customer_id==='c2').runningExposure,10.4);
  const t=fundingSummary(rows);assert.equal(t.running,5);assert.equal(t.runningExposure,60.4);assert.equal(t.due,0);
});

test('running table and statement escape labels and show the estimate section',()=>{
  const s=base();s.records.push(running('<b>x</b>','fak',10));
  const rows=fundingRows(s,{}, {asOf:'2026-11-29'});
  assert(!runningTable(rows).includes('<b>x</b>'));
  const html=fundingStatement(rows,{customer:'Fakhouri'});
  assert(html.includes('إعلانات جارية'));assert(html.includes('12.50'));
});

test('cash boxes have their own balances; internal transfers are not cash in/out',()=>{
  const s={accounts:[],journals:[
    {id:'o',date:'2026-11-29',op:'cash_box_opening',lines:[{account:'cash_funding_usd',debit:100,credit:0,native_amount:100},{account:'cash_production_usd',debit:48,credit:0,native_amount:48},{account:'cash_usd',debit:0,credit:148,native_amount:-148}]},
    {id:'r',date:'2026-11-29',op:'ad_payment',lines:[{account:'cash_funding_usd',debit:20,credit:0,native_amount:20},{account:'receivable',debit:0,credit:20}]},
    {id:'t',date:'2026-11-29',op:'cash_transfer',lines:[{account:'bank_usd',debit:50,credit:0,native_amount:50},{account:'cash_funding_usd',debit:0,credit:50,native_amount:-50}]}]};
  const l=ledger(s,'2026-11');
  assert.equal(l.fundingBox,70);assert.equal(l.productionBox,48);assert.equal(l.bank,50);assert.equal(l.usd,-148);
  assert.equal(l.cashIn,20);assert.equal(l.cashOut,0);
});

test('default box: ad money to funding, contracts and regular customers to production',()=>{
  const ads={data:{service_mode:'ads_only'}};
  assert.equal(defaultBox('ad_payment'),'cash_funding_usd');
  assert.equal(defaultBox('receipt',{customer:ads}),'cash_funding_usd');
  assert.equal(defaultBox('receipt',{customer:ads,contract_id:'k'}),'cash_production_usd');
  assert.equal(defaultBox('receipt',{customer:{data:{}}}),'cash_production_usd');
  assert.equal(defaultBox('expense'),'cash_production_usd');
});

test('fees round half-up in cents like the database (18.90 at 25% = 4.73)',()=>{
  assert.equal(interimBill({spent:18.9,pct:25}).deltaFee,4.73);
  const s=base();s.records.push(running('x','fak',18.9));
  assert.equal(fundingRows(s,{}, {asOf:'2026-11-29'})[0].running.estTotal,23.63);
});
