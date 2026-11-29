-- Riwaa v2 — separate cash boxes + open-ended running ad campaigns.
-- Run once in the Supabase SQL editor (project gvnpixjkcmbrdfefbamr). Safe to re-run.
--
-- 1) Cash boxes: two new USD cash accounts next to cash_usd:
--      cash_funding_usd     — money received for Meta ad funding; tops up / pays the company card.
--      cash_production_usd  — filming, video and package payments.
--    rwa2_post accepts both as cash_account everywhere cash_usd was accepted, and when a
--    receipt/ad payment arrives without cash_account it picks the box:
--      ad_payment / ad_receipt / ad_refund, or receipt from an ads-only customer -> funding box
--      receipt (contract or regular customer)                                  -> production box
--    New ops: cash_transfer (box <-> box, box <-> bank_usd card top-up, cash_usd -> box)
--             cash_box_opening (owner, once: split the current cash_usd between the boxes).
--    History stays as is: old journals keep cash_usd.
--
-- 2) Running managed campaigns (kind campaign, managed_funding:true, status active):
--    rwa2_save_funding_campaign records each spend snapshot (observed_on + observed_spend,
--    daily_budget) in spend_history. New op ad_interim_bill bills the spend up to a snapshot
--    (spend delta + fee_pct) while the campaign stays open; the next interim bill and the
--    final close bill only the delta, so nothing is billed twice.
--
-- The live rwa2_post contains operations that are not in this repo, so it is NOT replaced:
-- this script copies the live function to rwa2.post_base (widening only its cash-account
-- lists) and installs public.rwa2_post as a thin wrapper that handles the new ops and
-- delegates everything else unchanged. rwa2_save_funding_campaign is replaced only if the
-- live body is exactly the one from supabase-funding-tracking-v1.sql (md5 guard).
begin;

insert into rwa2.accounts(code,name,kind,currency) values
 ('cash_funding_usd','صندوق التمويل الإعلاني (دولار)','asset','USD'),
 ('cash_production_usd','صندوق الإنتاج والباقات (دولار)','asset','USD')
on conflict(code) do nothing;
insert into rwa2.accounts(code,name,kind) values('ad_media_unreconciled','تمويل مصروف — مصدر الدفع قيد المطابقة','liability') on conflict(code) do nothing;

-- Guard: only replace rwa2_save_funding_campaign when the live body is the reviewed one.
do $guard$
declare src text;
begin
 select prosrc into src from pg_proc where oid=to_regprocedure('public.rwa2_save_funding_campaign(jsonb)');
 if src is null then raise exception 'rwa2_save_funding_campaign غير موجودة؛ طبّق supabase-funding-tracking-v1.sql أولاً';end if;
 if src not like '%rwa2:running-funding-v1%' and md5(replace(src,E'\r',''))<>'336ec1c13df2b9857b7d76821dc05192' then
  raise exception 'rwa2_save_funding_campaign في القاعدة تختلف عن نسخة المستودع (md5 %). أرسل نصها قبل تطبيق هذا الملف', md5(replace(src,E'\r',''));
 end if;
end $guard$;

-- Copy the live rwa2_post to rwa2.post_base once, adding the boxes to its cash-account lists.
do $copy$
declare def text; patched text;
begin
 if to_regprocedure('rwa2.post_base(jsonb)') is not null then return; end if;
 def:=pg_get_functiondef('public.rwa2_post(jsonb)'::regprocedure);
 -- cash_account validation: ca not in (...)
 patched:=regexp_replace(def,'(ca\s+not\s+in\s*\()',E'\\1''cash_funding_usd'',''cash_production_usd'',','gi');
 if patched=def then raise exception 'لم يُعثر على فحص حساب النقد في rwa2_post الحالية'; end if;
 def:=patched;
 -- non-negative cash check and any other cash-account list that starts with cash_usd
 patched:=regexp_replace(def,'(account\s+in\s*\()(''cash_usd'')',E'\\1''cash_funding_usd'',''cash_production_usd'',\\2','gi');
 if patched=def then raise exception 'لم يُعثر على فحص رصيد النقد في rwa2_post الحالية'; end if;
 def:=patched;
 patched:=regexp_replace(def,'FUNCTION\s+public\.rwa2_post\(','FUNCTION rwa2.post_base(','i');
 if patched=def then raise exception 'تعذر نسخ rwa2_post'; end if;
 execute patched;
end $copy$;
revoke all on function rwa2.post_base(jsonb) from public,anon,authenticated;

create or replace function rwa2.assert_cash() returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from (select account,sum(sum(debit-credit)) over(partition by account order by jj.date) as book,sum(sum(coalesce(native_amount,debit-credit))) over(partition by account order by jj.date) as native from rwa2.lines l join rwa2.journals jj on jj.id=l.journal_id where account in ('cash_funding_usd','cash_production_usd','cash_usd','cash_syp','bank_usd') group by account,jj.date) balances where balances.book<-0.005 or balances.native<-0.005) then raise exception 'رصيد النقد غير كافٍ؛ راجع الجرد أو سجل التمويل أولاً';end if;
end $$;
revoke all on function rwa2.assert_cash() from public,anon,authenticated;

-- Spend already billed while a managed campaign was running (live interim bills only).
create or replace function rwa2.interim_billed(cp uuid, out spent numeric, out fee numeric) language sql stable security definer set search_path='' as $$
 select coalesce(sum(case when l.account='ad_media_unreconciled' then l.credit-l.debit else 0 end),0),
        coalesce(sum(case when l.account='ad_income' then l.credit-l.debit else 0 end),0)
 from rwa2.lines l join rwa2.journals a on a.id=l.journal_id
 where a.op='ad_interim_bill' and a.payload->>'campaign_id'=cp::text
   and not exists(select 1 from rwa2.journals rv where rv.reversal_of=a.id)
$$;
revoke all on function rwa2.interim_billed(uuid) from public,anon,authenticated;

create or replace function public.rwa2_post(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $fn$
-- rwa2:cash-boxes-v1 wrapper around rwa2.post_base
declare
 r text:=rwa2.role(); v_op text:=p->>'op'; j uuid; dt date; note text:=p->>'note';
 amt numeric; amt2 numeric; fa text; ta text; box text; cp uuid; party uuid; doc rwa2.records; orig rwa2.journals;
 spent numeric; pct numeric; b_spent numeric; b_fee numeric; d_spent numeric; d_fee numeric; through date; total numeric; used numeric;
 usd_cash constant text[]:=array['cash_usd','cash_funding_usd','cash_production_usd','bank_usd'];
begin
 if v_op is null or v_op not in ('cash_transfer','cash_box_opening','ad_interim_bill') then
  if v_op='reverse' then
   select * into orig from rwa2.journals where id=nullif(p->>'reference_id','')::uuid;
   if found and orig.op='ad_interim_bill' and exists(select 1 from rwa2.records where id=nullif(orig.payload->>'campaign_id','')::uuid and data->>'status'='closed') then
    raise exception 'التمويل منتهي ومحسوب على أساس الفواتير الجزئية؛ لا تعكس فاتورة جزئية بعد الإغلاق';
   end if;
  end if;
  if coalesce(p->>'cash_account','')='' and v_op in ('receipt','ad_payment','ad_receipt','ad_refund') then
   if v_op<>'receipt' then box:='cash_funding_usd';
   elsif nullif(p->>'contract_id','') is not null then box:='cash_production_usd';
   elsif exists(select 1 from rwa2.records where id=nullif(p->>'party_id','')::uuid and kind='customer' and data->>'service_mode'='ads_only') then box:='cash_funding_usd';
   else box:='cash_production_usd';end if;
   p:=p||jsonb_build_object('cash_account',box);
  end if;
  return rwa2.post_base(p);
 end if;

 if auth.uid() is null or r is null or r not in ('owner','finance') then raise exception 'لا توجد صلاحية مالية';end if;
 j:=nullif(p->>'id','')::uuid; dt:=nullif(p->>'date','')::date;
 if j is null or dt is null or nullif(trim(note),'') is null then raise exception 'التاريخ والوصف ومعرف العملية مطلوبون';end if;
 perform pg_advisory_xact_lock(72622026);
 select * into orig from rwa2.journals where id=j;
 if found then
  if orig.payload<>p then raise exception 'معرف العملية مستخدم ببيانات مختلفة';end if;
  return jsonb_build_object('ok',true,'id',j,'duplicate',true);
 end if;
 if exists(select 1 from rwa2.periods where month=to_char(dt,'YYYY-MM') and closed) then raise exception 'الفترة مقفلة';end if;

 if v_op='cash_transfer' then
  amt:=rwa2.amount(p->>'amount'); fa:=p->>'from_account'; ta:=p->>'to_account';
  if fa is null or ta is null or fa=ta or not (fa=any(usd_cash)) or not (ta=any(usd_cash)) then raise exception 'حدد صندوقين مختلفين بالدولار';end if;
  insert into rwa2.journals(id,op,date,note,payload,created_by) values(j,v_op,dt,note,p,auth.uid());
  perform rwa2.add_line(j,ta,amt,0,null,null,null,null,amt,'USD');
  perform rwa2.add_line(j,fa,0,amt,null,null,null,null,-amt,'USD');

 elsif v_op='cash_box_opening' then
  if r<>'owner' then raise exception 'تقسيم الصندوق الافتتاحي للمالك';end if;
  if exists(select 1 from rwa2.journals a where a.op='cash_box_opening' and not exists(select 1 from rwa2.journals rv where rv.reversal_of=a.id)) then raise exception 'التقسيم الافتتاحي مسجل سابقاً؛ استخدم التحويل بين الصناديق';end if;
  amt:=round(coalesce(nullif(p->>'funding_amount','')::numeric,0),2); amt2:=round(coalesce(nullif(p->>'production_amount','')::numeric,0),2);
  if amt<0 or amt2<0 or amt+amt2<=0 or amt+amt2>100000000 then raise exception 'حدد مبلغ كل صندوق';end if;
  insert into rwa2.journals(id,op,date,note,payload,created_by) values(j,v_op,dt,note,p,auth.uid());
  if amt>0 then perform rwa2.add_line(j,'cash_funding_usd',amt,0,null,null,null,null,amt,'USD');end if;
  if amt2>0 then perform rwa2.add_line(j,'cash_production_usd',amt2,0,null,null,null,null,amt2,'USD');end if;
  perform rwa2.add_line(j,'cash_usd',0,amt+amt2,null,null,null,null,-(amt+amt2),'USD');

 else -- ad_interim_bill
  cp:=nullif(p->>'campaign_id','')::uuid;
  select * into doc from rwa2.records where id=cp and kind='campaign' and coalesce((data->>'managed_funding')::boolean,false) for update;
  if not found then raise exception 'حدد تمويلاً من شاشة متابعة التمويل';end if;
  if doc.data->>'status'<>'active' then raise exception 'الفوترة الجزئية للتمويل النشط فقط؛ المنتهي يُعتمد من شاشة المتابعة';end if;
  party:=(doc.data->>'customer_id')::uuid;
  spent:=round(coalesce(nullif(p->>'spent','')::numeric,0),2);
  if spent<=0 then raise exception 'حدد الصرف التراكمي حتى تاريخ اللقطة';end if;
  if spent>round(coalesce(nullif(doc.data->>'observed_spend','')::numeric,0),2) then raise exception 'المبلغ يتجاوز آخر صرف مسجل؛ سجّل لقطة الصرف أولاً';end if;
  through:=coalesce(nullif(p->>'through_date','')::date,nullif(doc.data->>'observed_on','')::date,dt);
  if through>dt then raise exception 'تاريخ اللقطة بعد تاريخ الفاتورة';end if;
  pct:=coalesce(nullif(doc.data->>'fee_pct','')::numeric,0);
  select x.spent,x.fee into b_spent,b_fee from rwa2.interim_billed(cp) x;
  d_spent:=spent-b_spent;
  if d_spent<=0 then raise exception 'هذا الصرف مفوتر سابقاً؛ لا يوجد فرق جديد';end if;
  d_fee:=greatest(0,round(spent*pct/100,2)-b_fee);
  insert into rwa2.journals(id,op,date,note,payload,created_by) values(j,v_op,dt,note,p,auth.uid());
  perform rwa2.add_line(j,'receivable',d_spent+d_fee,0,party,null,cp);
  perform rwa2.add_line(j,'ad_media_unreconciled',0,d_spent,party,null,cp);
  if d_fee>0 then perform rwa2.add_line(j,'ad_income',0,d_fee,party,null,cp);end if;
 end if;

 select coalesce(sum(debit),0),coalesce(sum(credit),0) into total,used from rwa2.lines where journal_id=j;
 if total<=0 or total<>used then raise exception 'القيد غير متوازن';end if;
 perform rwa2.assert_cash();
 insert into rwa2.audit(user_id,action,record_id,data) values(auth.uid(),'post_'||v_op,j,jsonb_build_object('amount',total));
 return jsonb_build_object('ok',true,'id',j);
end $fn$;
revoke all on function public.rwa2_post(jsonb) from public,anon;
grant execute on function public.rwa2_post(jsonb) to authenticated;

-- Managed funding save: spend snapshots + interim-aware completion.
create or replace function public.rwa2_save_funding_campaign(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
-- rwa2:running-funding-v1
declare
 r text:=rwa2.role(); rid uuid:=coalesce(nullif(p->>'id','')::uuid,gen_random_uuid());
 d jsonb:=p->'data'; old rwa2.records; party uuid; st text;
 spent numeric; pct numeric; fee numeric; total numeric; dt date; j uuid; billed rwa2.journals;
 hist jsonb; hist_entry jsonb; daily numeric; ib_spent numeric:=0; ib_fee numeric:=0; settled boolean:=false;
 d_spent numeric; d_fee numeric;
begin
 if auth.uid() is null or coalesce(r,'') not in ('owner','finance') then raise exception 'لا توجد صلاحية مالية'; end if;
 if jsonb_typeof(d) is distinct from 'object' then raise exception 'بيانات التمويل غير صالحة';end if;
 perform pg_advisory_xact_lock(72622026);
 select * into old from rwa2.records where id=rid for update;
 if found then
  if old.kind<>'campaign' or not coalesce((old.data->>'managed_funding')::boolean,false) then raise exception 'هذا ليس سجل متابعة تمويل';end if;
  if old.version<>coalesce((p->>'version')::int,0) then raise exception 'السجل تغير؛ أعد التحميل قبل الحفظ';end if;
  select x.spent,x.fee into ib_spent,ib_fee from rwa2.interim_billed(rid) x;
 end if;
 party:=nullif(d->>'customer_id','')::uuid;
 if party is null or not exists(select 1 from rwa2.records where id=party and kind='customer') then raise exception 'حدد الزبون';end if;
 if nullif(trim(d->>'name'),'') is null then raise exception 'وصف الإعلان مطلوب';end if;
 st:=coalesce(d->>'status','active');if st='paused' then st:='closed';end if;
 if st not in ('active','closed','pending','draft','cancelled') then raise exception 'حالة تمويل غير صالحة';end if;
 spent:=round(coalesce(nullif(d->>'observed_spend','')::numeric,0),2);
 pct:=coalesce(nullif(d->>'fee_pct','')::numeric,0);
 daily:=round(coalesce(nullif(d->>'daily_budget','')::numeric,0),2);
 if spent<0 or spent>100000000 or spent::text in ('NaN','Infinity','-Infinity') or pct<0 or pct>100 or pct::text in ('NaN','Infinity','-Infinity') or daily<0 or daily>1000000 or daily::text in ('NaN','Infinity','-Infinity') then raise exception 'المبلغ أو النسبة غير صالح';end if;
 if nullif(d->>'end_date','') is not null and st<>'closed' then raise exception 'تاريخ الانتهاء يتطلب حالة منتهي';end if;
 if nullif(d->>'end_date','')::date < nullif(d->>'ad_date','')::date then raise exception 'نهاية التمويل قبل بدايته';end if;
 if nullif(d->>'ad_date','') is not null then perform (d->>'ad_date')::date;end if;
 if nullif(d->>'observed_on','') is not null then perform (d->>'observed_on')::date;end if;
 if ib_spent>0 then
  if party::text is distinct from old.data->>'customer_id' or pct is distinct from coalesce(nullif(old.data->>'fee_pct','')::numeric,0) then raise exception 'للتمويل فواتير جزئية؛ الزبون والنسبة ثابتان';end if;
  if spent<ib_spent then raise exception 'الصرف أقل من المفوتر جزئياً (%)؛ التصحيح بقيد عكسي للفاتورة الجزئية',ib_spent;end if;
  if st in ('pending','draft','cancelled') then raise exception 'للتمويل فواتير جزئية؛ أغلقه بحالة منتهي أو اعكس الفواتير أولاً';end if;
 end if;
 fee:=case when st='closed' then round(spent*pct/100,2) else 0 end; total:=case when st='closed' then spent+fee else 0 end;
 select * into billed from rwa2.journals where op='ad_completed' and payload->>'campaign_id'=rid::text order by created_at limit 1;
 settled:=billed.id is not null or (old.id is not null and old.data->>'status'='closed' and ib_spent>0);
 if settled then
  if st<>'closed' or party::text is distinct from old.data->>'customer_id' or spent is distinct from (old.data->>'observed_spend')::numeric or pct is distinct from (old.data->>'fee_pct')::numeric or nullif(d->>'billing_date','')::date is distinct from coalesce(billed.date,nullif(old.data->>'billing_date','')::date) then raise exception 'الحساب معتمد؛ المبالغ والزبون وتاريخ القيد ثابتة. التصحيح بقيد عكسي مستقل';end if;
 end if;
 hist:=coalesce(old.data->'spend_history','[]'::jsonb);
 if old.id is null or spent is distinct from (old.data->>'observed_spend')::numeric or st is distinct from old.data->>'status' or nullif(d->>'observed_on','') is distinct from nullif(old.data->>'observed_on','') then
  hist_entry:=jsonb_build_object('at',now(),'on',nullif(d->>'observed_on',''),'spent',spent,'status',st,'source',coalesce(d->>'source_status',st));
  if daily>0 then hist_entry:=hist_entry||jsonb_build_object('daily_budget',daily);end if;
  hist:=hist||jsonb_build_array(hist_entry);
 end if;
 d:=d||jsonb_build_object('managed_funding',true,'status',st,'observed_spend',spent,'spent',spent,'budget',spent,'fee_pct',pct,'pricing_mode','percent','value',pct,'fee',fee,'total',total,'spend_history',hist,'interim_billed_spent',ib_spent,'interim_billed_fee',ib_fee);
 if daily>0 then d:=d||jsonb_build_object('daily_budget',daily);else d:=d-'daily_budget';end if;
 if st='closed' and not settled then
  if spent<=0 then raise exception 'الصرف النهائي يجب أن يكون موجباً';end if;
  dt:=coalesce(nullif(d->>'billing_date','')::date,(now() at time zone 'Asia/Damascus')::date);
  if exists(select 1 from rwa2.periods where month=to_char(dt,'YYYY-MM') and closed) then raise exception 'الفترة مقفلة';end if;
  d_spent:=spent-ib_spent; d_fee:=fee-ib_fee;
  if d_fee<0 then d_fee:=0;end if;
  if d_spent+d_fee>0 then
   j:=gen_random_uuid();
   d:=d||jsonb_build_object('billing_date',dt,'completion_journal_id',j);
  else
   d:=(d||jsonb_build_object('billing_date',dt))-'completion_journal_id';
  end if;
 elsif billed.id is not null then d:=d||jsonb_build_object('billing_date',billed.date,'completion_journal_id',billed.id);
 elsif settled then d:=(d||jsonb_build_object('billing_date',old.data->>'billing_date'))-'completion_journal_id';
 else d:=d-'billing_date'-'completion_journal_id';end if;
 insert into rwa2.records(id,kind,data,created_by) values(rid,'campaign',d,auth.uid())
 on conflict(id) do update set data=excluded.data,version=rwa2.records.version+1,updated_at=now();
 if j is not null then
  insert into rwa2.journals(id,op,date,note,payload,created_by) values(j,'ad_completed',dt,'تمويل منتهي: '||(d->>'name'),jsonb_build_object('campaign_id',rid,'party_id',party,'amount',d_spent+d_fee,'spent',d_spent,'fee',d_fee,'total_spent',spent,'interim_spent',ib_spent,'interim_fee',ib_fee,'source','managed_funding_completion'),auth.uid());
  if d_spent+d_fee>0 then perform rwa2.add_line(j,'receivable',d_spent+d_fee,0,party,null,rid);end if;
  if d_spent>0 then perform rwa2.add_line(j,'ad_media_unreconciled',0,d_spent,party,null,rid);end if;
  if d_fee>0 then perform rwa2.add_line(j,'ad_income',0,d_fee,party,null,rid);end if;
 end if;
 insert into rwa2.audit(user_id,action,record_id,data) values(auth.uid(),'save_funding_campaign',rid,jsonb_build_object('status',st,'spent',spent,'fee',fee,'journal_id',j,'interim_spent',ib_spent));
 return jsonb_build_object('ok',true,'id',rid,'journal_id',coalesce(j,billed.id));
end $fn$;
revoke all on function public.rwa2_save_funding_campaign(jsonb) from public,anon;
grant execute on function public.rwa2_save_funding_campaign(jsonb) to authenticated;

commit;
notify pgrst, 'reload schema';
