export const VERSION='2.6.0';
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
/* Profit cycles (دورات الأرباح): profit is not measured per month, and cycle membership does
   not depend on dates. Cycles are numbered 1, 2, 3…; the current one is (settled cycles + 1).
   When a package, funding campaign or customer is created, the owner picks «الدورة الحالية» or
   «الدورة الجاية»; that number is stored on the record as data.profit_cycle (a customer's
   choice is the default for its new packages/campaigns). Records from before this existed, or
   with no choice, belong to the current cycle. A settled cycle keeps the list of its items, so
   they stay in it for good. Money tagged to a package/campaign follows that item's cycle;
   untagged costs (salaries, running costs) belong to the cycle that is open when they are
   posted — unless the owner moved them: salaries stay monthly and come out of the current
   cycle, but when its money ran short the owner can say a month's salary was paid from the
   next cycle's money; that journal→cycle choice is kept in config.journal_cycles. A cycle can be settled once all of its own items are closed. Funding (ad_income and
   campaign-tagged lines) is reported in its own box beside packages.
   Settled cycles live in config {key:'profit_cycles', cycles:[...]}; nothing posts journals. */
const addDays=(iso,n)=>{const d=new Date(iso+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
export const isRetainer=c=>c.data?.type==='retainer'||!!c.data?.monthly_recurring;
export function currentCycleNo(snapshot){return ((snapshot.records||[]).find(r=>r.kind==='config'&&r.data?.key==='profit_cycles')?.data?.cycles||[]).length+1;}
export function profitCycle(snapshot,asOf=today()){
 const recs=snapshot.records||[],cfg=recs.find(r=>r.kind==='config'&&r.data?.key==='profit_cycles');
 const closed=[...(cfg?.data?.cycles||[])].sort((a,b)=>Number(a.no)-Number(b.no)||String(a.end).localeCompare(String(b.end)));
 const no=closed.length+1,last=closed.at(-1);
 const agreement=recs.filter(r=>r.kind==='agreement'&&r.data?.status==='active').sort((a,b)=>String(b.data.start_date||'').localeCompare(String(a.data.start_date||'')))[0];
 const floor=agreement?.data.start_date||'2026-11-02',start=last?addDays(last.end,1):floor;
 const pct=Number(agreement?.data.partner_pct??35);
 const settledIn=new Map();closed.forEach((c,i)=>(c.items||[]).forEach(id=>settledIn.set(id,Number(c.no||i+1))));
 const byId=new Map(recs.map(r=>[r.id,r])),nameOf=id=>byId.get(id)?.data?.name||'';
 const excluded=new Set(cfg?.data?.excluded||[]); // e.g. packages from before the partnership
 const items=recs.filter(r=>!excluded.has(r.id)).filter(r=>(r.kind==='contract'&&!r.data?.merged_into&&!isRetainer(r)&&r.data?.status!=='cancelled')||(r.kind==='campaign'&&r.data?.managed_funding&&r.data?.status!=='cancelled'));
 const cycleOf=r=>{if(settledIn.has(r.id))return settledIn.get(r.id);const own=Number(r.data?.profit_cycle||byId.get(r.data?.customer_id)?.data?.profit_cycle||0);return Math.max(own||no,no);};
 const member=new Map(items.map(r=>[r.id,cycleOf(r)]));
 const tagOf=l=>excluded.has(l.contract_id)||excluded.has(l.campaign_id)?-1:member.get(l.contract_id)??member.get(l.campaign_id);
 const all=(snapshot.journals||[]).filter(j=>j.date<=asOf).flatMap(j=>(j.lines||[]).map(l=>({...l,date:j.date,journal:j.id})));
 const moved=cfg?.data?.journal_cycles||{};
 const movedTo=l=>moved[l.journal]==null?null:Number(moved[l.journal]);
 const codes=kind=>new Set((snapshot.accounts||[]).filter(a=>a.kind===kind).map(a=>a.code));
 const inc=codes('income'),exp=codes('expense');
 const pl=all.filter(l=>inc.has(l.account)||exp.has(l.account));
 // tagged money follows its item's cycle (never reaching back before the partnership start);
 // untagged money belongs to the cycle that was open when it was posted
 const mine=pl.filter(l=>{const t=tagOf(l);if(t!=null)return t===no&&l.date>=floor;const mv=movedTo(l);return mv!=null?mv===no:l.date>=start;});
 const isFunding=l=>l.account==='ad_income'||!!l.campaign_id;
 const box=list=>{const revenue=round(list.filter(l=>inc.has(l.account)).reduce((s,l)=>s+Number(l.credit)-Number(l.debit),0)),expenses=round(list.filter(l=>exp.has(l.account)).reduce((s,l)=>s+Number(l.debit)-Number(l.credit),0));return {revenue,expenses,profit:round(revenue-expenses)};};
 const funding=box(mine.filter(isFunding)),packages=box(mine.filter(l=>!isFunding(l)));
 const revenue=round(funding.revenue+packages.revenue),expenses=round(funding.expenses+packages.expenses);
 const profit=round(revenue-expenses),partner=round(profit*pct/100);
 const view=r=>({id:r.id,kind:r.kind==='contract'?'contract':'campaign',name:r.data.name,customer:nameOf(r.data.customer_id),end:r.data.end_date||''});
 const isOpen=r=>r.kind==='contract'?r.data.status==='active':['active','pending','draft'].includes(r.data.status);
 const byEnd=(a,b)=>String(a.end||'9999').localeCompare(String(b.end||'9999'));
 const mineItems=items.filter(r=>member.get(r.id)===no);
 const open=mineItems.filter(isOpen).map(view).sort(byEnd);
 const nextItems=items.filter(r=>member.get(r.id)>no).map(view);
 const next=box(pl.filter(l=>((tagOf(l)??0)>no&&l.date>=floor)||(tagOf(l)==null&&(movedTo(l)??0)>no)));
 // untagged costs of this cycle and those moved to the next one, grouped by person and month
 const group=list=>{const g=new Map();for(const l of list.filter(l=>exp.has(l.account))){const k=(l.party_id||'')+'|'+l.date.slice(0,7)+'|'+l.account;if(!g.has(k))g.set(k,{party_id:l.party_id||'',name:nameOf(l.party_id)||'تكاليف عامة',month:l.date.slice(0,7),account:l.account,amount:0,journals:new Set()});const x=g.get(k);x.amount=round(x.amount+Number(l.debit)-Number(l.credit));x.journals.add(l.journal);}return [...g.values()].map(x=>({...x,journals:[...x.journals]})).filter(x=>x.amount).sort((a,b)=>a.month.localeCompare(b.month)||a.name.localeCompare(b.name,'ar'));};
 const costs=group(mine.filter(l=>tagOf(l)==null)),movedCosts=group(pl.filter(l=>tagOf(l)==null&&(movedTo(l)??0)>no));
 const ends=open.map(o=>o.end).filter(Boolean).sort();
 return {no,start,end:asOf,revenue,expenses,profit,pct,partner,owner:round(profit-partner),packages,funding,items:mineItems.map(r=>r.id),open,ready:open.length===0,expectedEnd:ends.at(-1)||'',next:{...next,items:nextItems,costs:movedCosts},costs,closed,config:cfg||null};
}
export function moveCostsData(cycle,journals,to){
 const data={...(cycle.config?.data||{key:'profit_cycles',name:'دورات الأرباح',cycles:[]})},map={...(data.journal_cycles||{})};
 for(const id of journals){if(Number(to)===cycle.no)delete map[id];else map[id]=Number(to);}
 return {...data,key:'profit_cycles',name:'دورات الأرباح',cycles:data.cycles||[],journal_cycles:map};
}
export function settleCycle(cycle,{at=today(),by=''}={}){
 if(!cycle.ready)throw Error('لسا في باقات أو حملات مفتوحة بالدورة');
 const entry={no:cycle.no,start:cycle.start,end:cycle.end,items:cycle.items,revenue:cycle.revenue,expenses:cycle.expenses,profit:cycle.profit,packages_profit:cycle.packages.profit,funding_profit:cycle.funding.profit,partner_pct:cycle.pct,partner_share:cycle.partner,owner_share:cycle.owner,settled_at:at,settled_by:by};
 return {...(cycle.config?.data||{}),key:'profit_cycles',name:'دورات الأرباح',cycles:[...cycle.closed,entry]};
}
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* Cash boxes (صناديق): the cash box and the card are one pool of money, split by the owner into
   صندوق الباقات (package payments → salaries, taxi/coffee), صندوق الحملات (clients' ad money →
   card deposits and Meta spend) and صندوق ربح الحملات (campaign fees → subscriptions). The owner's
   reconciled split is stored in config {key:'cash_boxes', current:{date,...}}; every journal after
   that date moves a box by a fixed rule, and config transfers move money between boxes (each must
   be returned). Movements that match no rule are listed for the owner instead of guessed. */
const CASH_ACCOUNTS=new Set(['cash_usd','cash_syp','bank_usd']);
const PACKAGE_COSTS=new Set(['transport_cost','hospitality_cost','production_cost','outsourced_service_cost','salary_cost']);
export function cashBoxes(snapshot){
 const recs=snapshot.records||[],cfg=recs.find(r=>r.kind==='config'&&r.data?.key==='cash_boxes');
 if(!cfg)return null;
 if(cfg.data.model===2)return cashBoxes2(snapshot,cfg);
 const base=cfg.data.current||cfg.data.opening,from=base.date;
 const box={packages:round(base.packages||0),campaigns:round(base.campaigns||0),campaign_profits:round(base.campaign_profits||0)};
 const byId=new Map(recs.map(r=>[r.id,r])),moves=[],review=[];
 const add=(k,amt,j,why)=>{amt=round(amt);if(!amt)return;box[k]=round(box[k]+amt);moves.push({date:j.date,box:k,amount:amt,note:j.note||why,journal:j.id});};
 for(const j of (snapshot.journals||[]).filter(j=>j.date>from).sort((a,b)=>String(a.date).localeCompare(String(b.date)))){
  const lines=j.lines||[],cash=round(lines.filter(l=>CASH_ACCOUNTS.has(l.account)).reduce((s,l)=>s+Number(l.debit)-Number(l.credit),0));
  // a reversal is classified like the entry it undoes (its lines are mirrored), with the cash sign it carries
  const rev=j.op==='reverse'||!!j.reversal_of,other=lines.filter(l=>!CASH_ACCOUNTS.has(l.account)).map(l=>rev?{...l,debit:l.credit,credit:l.debit}:l);
  if(!lines.some(l=>CASH_ACCOUNTS.has(l.account))||!other.length)continue; // no money moved, or cash ↔ card
  const has=(acc,side)=>other.find(l=>l.account===acc&&(side==='d'?Number(l.debit)>Number(l.credit):Number(l.credit)>Number(l.debit)));
  const pay=has('receivable','c');
  if(pay?.contract_id){add('packages',cash,j,'دفعة باقة');continue;}
  if(pay?.campaign_id){const d=byId.get(pay.campaign_id)?.data||{},total=Number(d.total||0),fee=Number(d.fee||0),f=total>0?round(cash*fee/total):0;add('campaign_profits',f,j,'أجور حملة');add('campaigns',cash-f,j,'دفعة حملة');continue;}
  const prepaid=has('customer_credit','c');
  if(prepaid){const pct=Number(byId.get(prepaid.party_id)?.data?.ad_fee_pct??25),f=round(cash*pct/(100+pct));add('campaign_profits',f,j,'أجور مقدّمة');add('campaigns',cash-f,j,'رصيد حملات مقدّم');continue;}
  if(has('customer_credit','d')){add('campaigns',cash,j,'رد رصيد زبون');continue;}
  if(has('wages_due','d')){add('packages',cash,j,'رواتب');continue;}
  if(has('operating_cost','d')){add('campaign_profits',cash,j,'اشتراكات ومصاريف إدارية');continue;}
  if(other.some(l=>PACKAGE_COSTS.has(l.account)&&Number(l.debit)>0)){add('packages',cash,j,'مصاريف');continue;}
  if(has('ad_media_unreconciled','d')){add('campaigns',cash,j,'سحوبات فيسبوك');continue;}
  if(has('partner_due','c')||has('partner_due','d')){add('campaigns',cash,j,'دين شريك');continue;}
  if(has('owner_advance','d')||has('owner_advance','c')){add('packages',cash,j,'سلفة محمد');continue;}
  review.push({date:j.date,amount:cash,note:j.note||j.op,journal:j.id});
 }
 for(const t of (cfg.data.transfers||[]).filter(t=>t.date>from)){box[t.from]=round(box[t.from]-Number(t.amount));box[t.to]=round(box[t.to]+Number(t.amount));moves.push({date:t.date,box:t.to,amount:round(Number(t.amount)),note:'نقل من '+t.from+': '+(t.note||''),transfer:true});}
 const owed={};for(const t of (cfg.data.transfers||[]))if(t.loan&&!t.returned){owed[t.from+'>'+t.to]=round((owed[t.from+'>'+t.to]||0)+Number(t.amount));}
 return {from,boxes:box,total:round(box.packages+box.campaigns+box.campaign_profits),moves,review,config:cfg,loans:owed};
}
export function boxTransferData(cfg,{from,to,amount,note='',date=today(),loan=true}){
 if(from===to||!(Number(amount)>0))throw Error('حدد صندوقين مختلفين ومبلغ');
 return {...cfg.data,transfers:[...(cfg.data.transfers||[]),{date,from,to,amount:round(amount),note,loan}]};
}

/* Two-box model (Dec 2026): the packages box is the daily working cash (client package
   payments, salaries, expenses, partner draws); the capital box holds company capital
   (campaign money that is left, equipment, partners' contributions). Everything that moves
   cash after the opening date lands in one of the two; transfers move money between them. */
export function cashBoxes2(snapshot,cfg){
 const recs=snapshot.records||[],o=cfg.data.opening||{},from=o.date,st=cfg.data.settlement||null;
 const byId=new Map(recs.map(r=>[r.id,r]));
 const moved=recs.find(r=>r.kind==='config'&&r.data?.key==='profit_cycles')?.data?.journal_cycles||{};
 // the cycle being settled keeps its own packages box; new daily work lands in the cycle after it
 const settling=Number(st?.cycle||0),active=Number(cfg.data.active_cycle||(settling?settling+1:1));
 // Payouts made before a cycle was finalized belong to that closed cycle, not to the running one.
 const closedCycles=(cfg.data.history||[]).filter(h=>h.finalized&&h.cycle).sort((a,b)=>a.cycle-b.cycle);
 const payoutCycle=(date)=>{if(settling)return settling;const h=closedCycles.find(h=>String(date)<=String(h.finalized));return h?Number(h.cycle):active;};
 const itemCycle=id=>{const r=byId.get(id);if(!r)return 0;return r.data?.profit_cycle?Number(r.data.profit_cycle):((r.data?.start_date||r.data?.ad_date||'')>='2026-11-02'?1:0);};
 const box={packages:round(o.packages||0),capital:round(o.capital||0)},cycles={},moves=[];
 const putCycle=(k,amt)=>{cycles[k]=round((cycles[k]||0)+amt);};
 putCycle(Number(o.cycle||settling||payoutCycle(from)),round(o.packages||0));
 const add=(k,amt,j,why,cyc)=>{amt=round(amt);if(!amt)return;box[k]=round(box[k]+amt);if(k==='packages')putCycle(cyc,amt);moves.push({date:j.date,box:k,amount:amt,note:j.note||why,journal:j.id,op:j.op,cycle:k==='packages'?cyc:null});};
 const partyPaid={},seen={};
 for(const j of (snapshot.journals||[]).filter(j=>j.date>from).sort((a,b)=>String(a.date).localeCompare(String(b.date))||(a.reversal_of?1:0)-(b.reversal_of?1:0)||String(a.created_at||'').localeCompare(String(b.created_at||'')))){
  const lines=j.lines||[],cash=round(lines.filter(l=>CASH_ACCOUNTS.has(l.account)).reduce((s,l)=>s+Number(l.debit)-Number(l.credit),0));
  if(!lines.some(l=>CASH_ACCOUNTS.has(l.account)))continue;
  const rev=j.op==='reverse'||!!j.reversal_of,other=lines.filter(l=>!CASH_ACCOUNTS.has(l.account)).map(l=>rev?{...l,debit:l.credit,credit:l.debit}:l);
  if(!other.length)continue;
  const has=(acc,side)=>other.find(l=>l.account===acc&&(side==='d'?Number(l.debit)>Number(l.credit):Number(l.credit)>Number(l.debit)));
  const toCapital=has('receivable','c')?.campaign_id||has('customer_credit','d')||has('ad_media_unreconciled','d')||has('equipment','d')||has('capital','c')||has('capital','d');
  const payout=cash<0&&other.some(l=>['drawings','partner_due','distribution_due','owner_advance'].includes(l.account)&&l.party_id&&Number(l.debit)>Number(l.credit));
  const orig=rev?seen[j.reversal_of||j.payload?.reference_id]:null;
  let cyc=moved[j.id]!=null?Number(moved[j.id]):null;
  if(cyc==null&&orig)cyc=orig.cyc;
  if(cyc==null){const c=has('receivable','c')?.contract_id;cyc=c?itemCycle(c):0;if(!cyc)cyc=payout?payoutCycle(j.date):active;}
  add(orig?orig.box:(toCapital?'capital':'packages'),cash,j,toCapital?'رأس المال':'الباقات',cyc);
  seen[j.id]={cyc,box:toCapital?'capital':'packages',paid:payout&&(!st?.since||j.date>=st.since)?other:null};
  if(orig?.paid){for(const l of orig.paid)if(['drawings','partner_due','distribution_due','owner_advance'].includes(l.account)&&l.party_id&&Number(l.debit)>Number(l.credit))partyPaid[l.party_id]=round((partyPaid[l.party_id]||0)-Number(l.debit)+Number(l.credit));continue;}
  if(payout&&(!st?.since||j.date>=st.since))for(const l of other)if(['drawings','partner_due','distribution_due','owner_advance'].includes(l.account)&&l.party_id&&Number(l.debit)>Number(l.credit))partyPaid[l.party_id]=round((partyPaid[l.party_id]||0)+Number(l.debit)-Number(l.credit));
 }
 for(const t of (cfg.data.transfers||[]).filter(t=>t.date>=from)){
  const c=Number(t.cycle||(t.from==='packages'||t.to==='packages'?(settling||active):0));
  box[t.from]=round(box[t.from]-Number(t.amount));box[t.to]=round(box[t.to]+Number(t.amount));
  if(t.from==='packages')putCycle(c,-Number(t.amount));if(t.to==='packages')putCycle(c,Number(t.amount));
  moves.push({date:t.date,box:t.to,amount:round(Number(t.amount)),note:(t.note||'نقل بين الصناديق'),transfer:true,from:t.from,cycle:c||null});
 }
 let settle=null;
 if(st){
  const capIn=round(moves.filter(x=>x.box==='capital'&&x.amount>0&&(!st.since||x.date>=st.since)).reduce((s,x)=>s+x.amount,0));
  const rows=(st.partners||[]).map(p=>({...p,paid:round(partyPaid[p.party_id]||0),left:round(Math.max(0,Number(p.amount)-(partyPaid[p.party_id]||0)))}));
  settle={cycle:st.cycle,partners:rows,capital:{amount:round(st.capital||0),paid:capIn,left:round(Math.max(0,Number(st.capital||0)-capIn))}};
  settle.left=round(rows.reduce((s,r)=>s+r.left,0)+settle.capital.left);
 }
 return {model:2,from,boxes:box,cycles,settling,active,total:round(box.packages+box.capital),moves,review:[],config:cfg,loans:{},settle};
}
// Billed contracts are locked on the server except status and note. The form
// re-orders items and fills in empty defaults, so put back whatever the user did
// not really change; real edits pass through and are still refused.
export function keepUntouched(old={},next={}){
 const key=i=>[i.service,Number(i.qty),Number(i.rate)].join('|'),sorted=a=>(a||[]).filter(i=>Number(i.qty)>0).map(key).sort().join(';'),out={...next};
 for(const k of Object.keys(out)){
  if(k==='items'){if(old.items&&sorted(old.items)===sorted(out.items))out.items=old.items;continue;}
  if(!(k in old)){if(out[k]===''||out[k]===0||out[k]==null)delete out[k];}
  else if(String(out[k]??'')===String(old[k]??''))out[k]=old[k];
 }
 return out;
}
