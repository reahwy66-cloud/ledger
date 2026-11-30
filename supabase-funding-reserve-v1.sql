-- Prepaid ad funding: reserve the planned budget + fee from the customer's
-- unallocated credit while the campaign is active, and settle the receivable
-- from that credit when the campaign closes.
--
-- * The reservation is NOT a journal. It is computed from active campaigns
--   that have reserve_credit=true: planned_budget + round(planned_budget*fee_pct/100,2).
--   Nothing is posted, so nothing has to be reversed when the plan changes.
-- * On close, the completion journal (op ad_completed) gets two extra lines:
--   Dr customer_credit / Cr receivable (campaign_id set), for
--   least(total, customer credit - other active campaigns' reservations).
--   They live in the same journal, so reversing the completion also restores
--   the credit. Contract receivables (content packages) are never touched.
-- Run after supabase-funding-tracking-v1.sql. Safe to re-run.

create or replace function rwa2.funding_reserved(party uuid, except_campaign uuid default null)
returns numeric language sql stable security definer set search_path='' as $$
 select coalesce(sum(round(b+round(b*pct/100,2),2)),0) from (
  select coalesce(nullif(data->>'planned_budget','')::numeric,0) b, coalesce(nullif(data->>'fee_pct','')::numeric,0) pct
  from rwa2.records
  where kind='campaign' and coalesce((data->>'managed_funding')::boolean,false)
   and coalesce((data->>'reserve_credit')::boolean,false) and data->>'status'='active'
   and data->>'customer_id'=party::text and (except_campaign is null or id<>except_campaign)
 ) x where b>0
$$;
revoke all on function rwa2.funding_reserved(uuid,uuid) from public,anon,authenticated;

insert into rwa2.accounts(code,name,kind) values('ad_media_unreconciled','تمويل مصروف — مصدر الدفع قيد المطابقة','liability') on conflict(code) do nothing;
create or replace function public.rwa2_save_funding_campaign(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 r text:=rwa2.role(); rid uuid:=coalesce(nullif(p->>'id','')::uuid,gen_random_uuid());
 d jsonb:=p->'data'; old rwa2.records; party uuid; st text;
 spent numeric; pct numeric; fee numeric; total numeric; dt date; j uuid; billed rwa2.journals;
 hist jsonb; hist_entry jsonb;
 planned numeric; reserve boolean; credit_avail numeric; applied numeric:=0;
begin
 if auth.uid() is null or coalesce(r,'') not in ('owner','finance') then raise exception 'لا توجد صلاحية مالية'; end if;
 if jsonb_typeof(d) is distinct from 'object' then raise exception 'بيانات التمويل غير صالحة';end if;
 perform pg_advisory_xact_lock(72622026);
 select * into old from rwa2.records where id=rid for update;
 if found then
  if old.kind<>'campaign' or not coalesce((old.data->>'managed_funding')::boolean,false) then raise exception 'هذا ليس سجل متابعة تمويل';end if;
  if old.version<>coalesce((p->>'version')::int,0) then raise exception 'السجل تغير؛ أعد التحميل قبل الحفظ';end if;
 end if;
 party:=nullif(d->>'customer_id','')::uuid;
 if party is null or not exists(select 1 from rwa2.records where id=party and kind='customer') then raise exception 'حدد الزبون';end if;
 if nullif(trim(d->>'name'),'') is null then raise exception 'وصف الإعلان مطلوب';end if;
 st:=coalesce(d->>'status','active');if st='paused' then st:='closed';end if;
 if st not in ('active','closed','pending','draft','cancelled') then raise exception 'حالة تمويل غير صالحة';end if;
 spent:=round(coalesce(nullif(d->>'observed_spend','')::numeric,0),2);
 pct:=coalesce(nullif(d->>'fee_pct','')::numeric,0);
 if spent<0 or spent>100000000 or spent::text in ('NaN','Infinity','-Infinity') or pct<0 or pct>100 or pct::text in ('NaN','Infinity','-Infinity') then raise exception 'المبلغ أو النسبة غير صالح';end if;
 planned:=round(coalesce(nullif(d->>'planned_budget','')::numeric,0),2);
 reserve:=coalesce(nullif(d->>'reserve_credit','')::boolean,false);
 if planned<0 or planned>100000000 or planned::text in ('NaN','Infinity','-Infinity') then raise exception 'الميزانية المخططة غير صالحة';end if;
 if reserve and planned<=0 and st='active' then raise exception 'حدد الميزانية المخططة لحجزها من الرصيد المقدم';end if;
 if nullif(d->>'end_date','') is not null and st<>'closed' then raise exception 'تاريخ الانتهاء يتطلب حالة منتهي';end if;
 if nullif(d->>'end_date','')::date < nullif(d->>'ad_date','')::date then raise exception 'نهاية التمويل قبل بدايته';end if;
 if nullif(d->>'ad_date','') is not null then perform (d->>'ad_date')::date;end if;
 if nullif(d->>'observed_on','') is not null then perform (d->>'observed_on')::date;end if;
 fee:=case when st='closed' then round(spent*pct/100,2) else 0 end; total:=case when st='closed' then spent+fee else 0 end;
 select * into billed from rwa2.journals where op='ad_completed' and payload->>'campaign_id'=rid::text order by created_at limit 1;
 if billed.id is not null then
  if st<>'closed' or party::text is distinct from old.data->>'customer_id' or spent is distinct from (old.data->>'observed_spend')::numeric or pct is distinct from (old.data->>'fee_pct')::numeric or nullif(d->>'billing_date','')::date is distinct from billed.date or reserve is distinct from coalesce(nullif(old.data->>'reserve_credit','')::boolean,false) then raise exception 'الحساب معتمد؛ المبالغ والزبون وتاريخ القيد ثابتة. التصحيح بقيد عكسي مستقل';end if;
 end if;
 hist:=coalesce(old.data->'spend_history','[]'::jsonb);
 if old.id is null or spent is distinct from (old.data->>'observed_spend')::numeric or st is distinct from old.data->>'status' then
  hist_entry:=jsonb_build_object('at',now(),'spent',spent,'status',st,'source',coalesce(d->>'source_status',st));
  hist:=hist||jsonb_build_array(hist_entry);
 end if;
 d:=d||jsonb_build_object('managed_funding',true,'status',st,'observed_spend',spent,'spent',spent,'budget',spent,'fee_pct',pct,'pricing_mode','percent','value',pct,'fee',fee,'total',total,'spend_history',hist,'planned_budget',planned,'reserve_credit',reserve);
 if st='closed' and billed.id is null then
  if spent<=0 then raise exception 'الصرف النهائي يجب أن يكون موجباً';end if;
  dt:=coalesce(nullif(d->>'billing_date','')::date,(now() at time zone 'Asia/Damascus')::date);
  if exists(select 1 from rwa2.periods where month=to_char(dt,'YYYY-MM') and closed) then raise exception 'الفترة مقفلة';end if;
  j:=gen_random_uuid();
  if reserve then
   select coalesce(sum(credit-debit),0) into credit_avail from rwa2.lines where account='customer_credit' and party_id=party;
   applied:=round(greatest(least(total,credit_avail-rwa2.funding_reserved(party,rid)),0),2);
  end if;
  d:=d||jsonb_build_object('billing_date',dt,'completion_journal_id',j,'credit_applied',applied);
 elsif billed.id is not null then d:=d||jsonb_build_object('billing_date',billed.date,'completion_journal_id',billed.id,'credit_applied',coalesce(nullif(old.data->>'credit_applied','')::numeric,0));
 else d:=d-'billing_date'-'completion_journal_id'-'credit_applied';end if;
 insert into rwa2.records(id,kind,data,created_by) values(rid,'campaign',d,auth.uid())
 on conflict(id) do update set data=excluded.data,version=rwa2.records.version+1,updated_at=now();
 if j is not null then
  insert into rwa2.journals(id,op,date,note,payload,created_by) values(j,'ad_completed',dt,'تمويل منتهي: '||(d->>'name'),jsonb_build_object('campaign_id',rid,'party_id',party,'amount',total,'spent',spent,'fee',fee,'credit_applied',applied,'source','managed_funding_completion'),auth.uid());
  perform rwa2.add_line(j,'receivable',total,0,party,null,rid);
  perform rwa2.add_line(j,'ad_media_unreconciled',0,spent,party,null,rid);
  if fee>0 then perform rwa2.add_line(j,'ad_income',0,fee,party,null,rid);end if;
  -- settle from prepaid credit inside the same journal: one reversal undoes both
  if applied>0 then
   perform rwa2.add_line(j,'customer_credit',applied,0,party,null,rid);
   perform rwa2.add_line(j,'receivable',0,applied,party,null,rid);
  end if;
 end if;
 insert into rwa2.audit(user_id,action,record_id,data) values(auth.uid(),'save_funding_campaign',rid,jsonb_build_object('status',st,'spent',spent,'fee',fee,'journal_id',j,'reserve_credit',reserve,'planned_budget',planned,'credit_applied',applied));
 return jsonb_build_object('ok',true,'id',rid,'journal_id',coalesce(j,billed.id),'credit_applied',applied);
end $fn$;
revoke all on function public.rwa2_save_funding_campaign(jsonb) from public,anon;
grant execute on function public.rwa2_save_funding_campaign(jsonb) to authenticated;
