export const VERSION='2.5.0';
export const money=(v,c='USD')=>new Intl.NumberFormat('en-US',{minimumFractionDigits:c==='USD'?2:0,maximumFractionDigits:c==='USD'?2:2}).format(Number(v)||0)+(c==='USD'?' $':' ل.س');
export const round=v=>Math.round((Number(v)+Number.EPSILON)*100)/100;
export const uid=()=>crypto.randomUUID();
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Damascus',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function funding({mode,budget=0,total=0,value=0}){budget=Number(budget);total=Number(total);value=Number(value);if([budget,total,value].some(v=>!Number.isFinite(v)||v<0))throw Error('المبالغ غير صالحة');let fee;if(mode==='markup_total'){budget=round(total/(1+value/100));fee=round(total-budget);}else if(mode==='share_total'){fee=round(total*value/100);budget=round(total-fee);}else if(mode==='fixed_total'){fee=value;budget=round(total-fee);}else{fee=mode==='percent'?round(budget*value/100):value;total=round(budget+fee);}if(budget<=0||fee<0)throw Error('ميزانية الإعلان يجب أن تكون موجبة');return {budget,fee,total:round(budget+fee)};}
export function endOfCycle(start){const [y,m,d]=start.split('-').map(Number),last=new Date(Date.UTC(y,m+1,0)).getUTCDate(),next=new Date(Date.UTC(y,m,Math.min(d,last)));next.setUTCDate(next.getUTCDate()-1);return next.toISOString().slice(0,10);}
export function ledger(snapshot,month){const through=month+'-31',journals=(snapshot.journals||[]).filter(j=>j.date<=through),lines=journals.flatMap(j=>(j.lines||[]).map(l=>({...l,date:j.date,journal:j.id,op:j.op,note:j.note}))),period=lines.filter(l=>l.date.slice(0,7)===month),balance=(account,party,contract,campaign,funding)=>round(lines.filter(l=>l.account===account&&(!party||l.party_id===party)&&(!contract||l.contract_id===contract)&&(!campaign||l.campaign_id===campaign)&&(!funding||l.funding_account_id===funding)).reduce((s,l)=>s+Number(l.debit)-Number(l.credit),0));
const incomeCodes=new Set((snapshot.accounts||[]).filter(a=>a.kind==='income').map(a=>a.code)),expenseCodes=new Set((snapshot.accounts||[]).filter(a=>a.kind==='expense').map(a=>a.code));const revenue=round(period.filter(l=>incomeCodes.has(l.account)).reduce((s,l)=>s+Number(l.credit)-Number(l.debit),0)),expenses=round(period.filter(l=>expenseCodes.has(l.account)).reduce((s,l)=>s+Number(l.debit)-Number(l.credit),0));const native=account=>round(lines.filter(l=>l.account===account).reduce((s,l)=>s+Number(l.native_amount??(Number(l.debit)-Number(l.credit))),0)),cashPeriod=period.filter(l=>l.op!=='opening');return {journals,lines,period,balance,revenue,expenses,profit:round(revenue-expenses),usd:native('cash_usd'),syp:native('cash_syp'),bank:native('bank_usd'),cashIn:round(cashPeriod.filter(l=>['cash_usd','cash_syp','bank_usd'].includes(l.account)).reduce((s,l)=>s+Number(l.debit),0)),cashOut:round(cashPeriod.filter(l=>['cash_usd','cash_syp','bank_usd'].includes(l.account)).reduce((s,l)=>s+Number(l.credit),0))};}
// Prepaid ad funding: an active campaign with reserve_credit holds planned budget + fee% of the customer's unallocated credit (no journal; released when it closes).
export function fundingReserve(d){if(!d||!d.managed_funding||!d.reserve_credit||d.status!=='active')return 0;const b=round(d.planned_budget??0),p=Number(d.fee_pct??0);if(!(b>0)||!Number.isFinite(p))return 0;return round(b+round(b*p/100));}
export function reservedCredit(snapshot,id,month){const through=month?month+'-31':'9999-12-31';return round((snapshot.records||[]).filter(r=>r.kind==='campaign'&&r.data?.customer_id===id&&String(r.data.ad_date||'')<=through).reduce((s,r)=>s+fundingReserve(r.data),0));}
export function customerBalance(snapshot,id,month){const l=ledger(snapshot,month),credit=round(0-l.balance('customer_credit',id)),reserved=reservedCredit(snapshot,id,month);return {due:l.balance('receivable',id),credit,reserved,available:round(credit-reserved),deferred:-l.balance('deferred',id),ad:-l.balance('ad_funds',id)};}
export function trialBalance(snapshot,month){const l=ledger(snapshot,month);return (snapshot.accounts||[]).map(a=>{const b=l.balance(a.code);return {...a,balance:b,debit:b>0?b:0,credit:b<0?-b:0};});}
export function liquidate(assets,liabilities,pct=35){const gross=round(assets.reduce((s,a)=>s+Number(a.valuation||0),0)),net=round(gross-Number(liabilities||0));return {gross,net,partner:round(net*pct/100),owner:round(net-round(net*pct/100))};}
export function employeeBalance(snapshot,id,month){const l=ledger(snapshot,month);return {owed:-l.balance('wages_due',id),advance:l.balance('advance',id)};}
export function fundingBalance(snapshot,account,month){const l=ledger(snapshot,month),owner=account.data.owner_party_id,card=-l.balance('funder_due',null,null,null,account.id),profit=account.data.owner_kind==='partner'?-l.balance('distribution_due',owner):0;return {card,profit,total:round(card+profit)};}
export function contractProgress(snapshot,contract){const id=contract.id,rev=new Set((snapshot.journals||[]).filter(j=>j.reversal_of).map(j=>j.reversal_of)),initial=contract.data.initial_delivered||{};return (contract.data.items||[]).map(i=>({...i,done:round(Number(initial[i.service]||0)+(snapshot.journals||[]).filter(j=>j.op==='recognize'&&j.payload.contract_id===id&&j.payload.service===i.service&&!rev.has(j.id)).reduce((s,j)=>s+Number(j.payload.qty),0))}));}
export function monthlyRetainerProgress(contract,month,asOf=today()){const [y,m]=month.split('-').map(Number),days=new Date(Date.UTC(y,m,0)).getUTCDate(),start=month+'-01',end=month+'-'+String(days).padStart(2,'0'),startMonth=String(contract.data.start_date||'').slice(0,7),asOfMonth=String(asOf).slice(0,7),goal=round(Number(contract.data.monthly_target??contract.data.price??0));let elapsed=0;if(month>=startMonth){if(month<asOfMonth)elapsed=days;else if(month===asOfMonth)elapsed=Math.min(days,Math.max(0,Number(String(asOf).slice(8,10))||0));}const earned=round(goal*elapsed/days);return {goal,earned,elapsed,days,start,end,percent:goal>0?Math.min(100,round(earned/goal*100)):0};}
/* Profit cycles (دورات الأرباح): profit is not measured per month. Each package and funding
   campaign belongs to one cycle by its start date: cycle 1 takes everything that started by
   FIRST_CUTOFF; every later cycle takes what started after the previous cycle's cutoff and up to
   the day that previous cycle was settled. So when a package closes and a renewal starts while
   other packages are still running, the renewal (and any advance paid on it) counts in the NEXT
   cycle. A cycle can be settled once all of its own items are closed.
   Money tagged to a package/campaign follows that item's cycle; untagged costs (salaries,
   running costs) go by date to the cycle being run (its start → today / settlement day).
   Funding (ad_income and campaign-tagged lines) is reported in its own box beside packages.
   Settled cycles live in config {key:'profit_cycles', cycles:[...]}; nothing posts journals. */
export const FIRST_CUTOFF='2026-12-01';
const addDays=(iso,n)=>{const d=new Date(iso+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
export const isRetainer=c=>c.data?.type==='retainer'||!!c.data?.monthly_recurring;
const itemStart=r=>String(r.kind==='campaign'?(r.data?.ad_date||r.data?.start_date||''):(r.data?.start_date||''));
export function profitCycle(snapshot,asOf=today()){
 const recs=snapshot.records||[],cfg=recs.find(r=>r.kind==='config'&&r.data?.key==='profit_cycles');
 const closed=[...(cfg?.data?.cycles||[])].sort((a,b)=>String(a.end).localeCompare(String(b.end)));
 const last=closed.at(-1);
 const agreement=recs.filter(r=>r.kind==='agreement'&&r.data?.status==='active').sort((a,b)=>String(b.data.start_date||'').localeCompare(String(a.data.start_date||'')))[0];
 const floor=agreement?.data.start_date||'2026-11-02',start=last?addDays(last.end,1):floor;
 const from=last?(last.cutoff||last.end):null, cutoff=last?last.end:FIRST_CUTOFF;
 const pct=Number(agreement?.data.partner_pct??35);
 const items=recs.filter(r=>(r.kind==='contract'&&!r.data?.merged_into&&!isRetainer(r)&&r.data?.status!=='cancelled')||(r.kind==='campaign'&&r.data?.managed_funding&&r.data?.status!=='cancelled'));
 const cycleOf=r=>{const d=itemStart(r);if(from&&d&&d<=from)return 'past';return !d||d<=cutoff?'current':'next';};
 const member=new Map(items.map(r=>[r.id,cycleOf(r)]));
 const tagOf=l=>member.get(l.contract_id)||member.get(l.campaign_id);
 const all=(snapshot.journals||[]).filter(j=>j.date<=asOf).flatMap(j=>(j.lines||[]).map(l=>({...l,date:j.date})));
 const codes=kind=>new Set((snapshot.accounts||[]).filter(a=>a.kind===kind).map(a=>a.code));
 const inc=codes('income'),exp=codes('expense');
 const pl=all.filter(l=>inc.has(l.account)||exp.has(l.account));
 // tagged money follows its item's cycle but never reaches back before the partnership start
 const mine=pl.filter(l=>{const t=tagOf(l);return t?t==='current'&&l.date>=floor:l.date>=start;});
 const isFunding=l=>l.account==='ad_income'||!!l.campaign_id;
 const box=list=>{const revenue=round(list.filter(l=>inc.has(l.account)).reduce((s,l)=>s+Number(l.credit)-Number(l.debit),0)),expenses=round(list.filter(l=>exp.has(l.account)).reduce((s,l)=>s+Number(l.debit)-Number(l.credit),0));return {revenue,expenses,profit:round(revenue-expenses)};};
 const funding=box(mine.filter(isFunding)),packages=box(mine.filter(l=>!isFunding(l)));
 const revenue=round(funding.revenue+packages.revenue),expenses=round(funding.expenses+packages.expenses);
 const profit=round(revenue-expenses),partner=round(profit*pct/100);
 const nameOf=id=>recs.find(r=>r.id===id)?.data?.name||'';
 const view=r=>({id:r.id,kind:r.kind==='contract'?'contract':'campaign',name:r.data.name,customer:nameOf(r.data.customer_id),start:itemStart(r),end:r.data.end_date||''});
 const isOpen=r=>r.kind==='contract'?r.data.status==='active':['active','pending','draft'].includes(r.data.status);
 const byEnd=(a,b)=>String(a.end||'9999').localeCompare(String(b.end||'9999'));
 const open=items.filter(r=>member.get(r.id)==='current'&&isOpen(r)).map(view).sort(byEnd);
 const nextItems=items.filter(r=>member.get(r.id)==='next').map(view).sort((a,b)=>a.start.localeCompare(b.start));
 const next=box(pl.filter(l=>tagOf(l)==='next'&&l.date>=floor));
 const ends=open.map(o=>o.end).filter(Boolean).sort();
 return {start,end:asOf,cutoff,revenue,expenses,profit,pct,partner,owner:round(profit-partner),packages,funding,open,ready:open.length===0,expectedEnd:ends.at(-1)||'',next:{...next,items:nextItems},closed,config:cfg||null};
}
export function settleCycle(cycle,{at=today(),by=''}={}){
 if(!cycle.ready)throw Error('لسا في باقات أو حملات مفتوحة بالدورة');
 const entry={start:cycle.start,end:cycle.end,cutoff:cycle.cutoff,revenue:cycle.revenue,expenses:cycle.expenses,profit:cycle.profit,packages_profit:cycle.packages.profit,funding_profit:cycle.funding.profit,partner_pct:cycle.pct,partner_share:cycle.partner,owner_share:cycle.owner,settled_at:at,settled_by:by};
 return {...(cycle.config?.data||{}),key:'profit_cycles',name:'دورات الأرباح',cycles:[...cycle.closed,entry]};
}
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
