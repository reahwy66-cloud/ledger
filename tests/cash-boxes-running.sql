-- Run in the Supabase SQL editor after supabase-cash-boxes-running-funding-v1.sql. Everything is rolled back.
begin;
select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='owner' and active limit 1),true);
do $test$
declare
 p uuid; ads uuid:=gen_random_uuid(); reg uuid:=gen_random_uuid(); cp uuid:=gen_random_uuid(); cp2 uuid:=gen_random_uuid();
 base_f numeric; base_p numeric; base_c numeric; base_b numeric; d jsonb; v int; j uuid; i1 uuid:=gen_random_uuid(); i2 uuid:=gen_random_uuid(); failed boolean;
 bal text:='select coalesce(sum(debit-credit),0) from rwa2.lines where account=$1';
 due numeric;
begin
 select id into p from rwa2.records where kind='partner' limit 1;
 if p is null then p:=gen_random_uuid(); perform public.rwa2_save_record(jsonb_build_object('id',p,'kind','partner','data',jsonb_build_object('name','TEST partner')));end if;
 execute bal into base_f using 'cash_funding_usd'; execute bal into base_p using 'cash_production_usd'; execute bal into base_c using 'cash_usd'; execute bal into base_b using 'bank_usd';
 -- money into cash_usd so the opening split has something to divide
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','contribution','date','2026-11-29','note','TEST cash','party_id',p,'amount',300,'cash_account','cash_usd'));

 -- 1. opening split (once)
 if exists(select 1 from rwa2.journals a where a.op='cash_box_opening' and not exists(select 1 from rwa2.journals rv where rv.reversal_of=a.id)) then raise exception 'live data already split; adjust test';end if;
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','cash_box_opening','date','2026-11-29','note','TEST split','funding_amount',100,'production_amount',200));
 if (select sum(debit-credit) from rwa2.lines where account='cash_funding_usd')<>base_f+100 or (select sum(debit-credit) from rwa2.lines where account='cash_production_usd')<>base_p+200 or (select sum(debit-credit) from rwa2.lines where account='cash_usd')<>base_c then raise exception 'opening split wrong';end if;
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','cash_box_opening','date','2026-11-29','note','TEST split again','funding_amount',1,'production_amount',0));exception when others then failed:=true;end;
 if not failed then raise exception 'second opening split allowed';end if;

 -- 2. receipt defaults
 perform public.rwa2_save_record(jsonb_build_object('id',ads,'kind','customer','data',jsonb_build_object('name','TEST ads only','service_mode','ads_only')));
 perform public.rwa2_save_record(jsonb_build_object('id',reg,'kind','customer','data',jsonb_build_object('name','TEST regular')));
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','receipt','date','2026-11-29','note','TEST ads receipt','party_id',ads,'amount',40));
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','receipt','date','2026-11-29','note','TEST regular receipt','party_id',reg,'amount',60));
 if (select sum(debit-credit) from rwa2.lines where account='cash_funding_usd')<>base_f+140 or (select sum(debit-credit) from rwa2.lines where account='cash_production_usd')<>base_p+260 then raise exception 'receipt default box wrong';end if;

 -- 3. box spending is limited by that box
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','expense','date','2026-11-29','note','TEST too much','amount',base_f+141,'cash_account','cash_funding_usd','expense_account','operating_cost'));exception when others then failed:=sqlerrm like '%رصيد النقد%';end;
 if not failed then raise exception 'box overdraft allowed';end if;
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','expense','date','2026-11-29','note','TEST filming','amount',10,'cash_account','cash_production_usd','expense_account','production_cost'));

 -- 4. transfers
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','cash_transfer','date','2026-11-29','note','TEST card top-up','amount',50,'from_account','cash_funding_usd','to_account','bank_usd'));
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','cash_transfer','date','2026-11-29','note','TEST box move','amount',20,'from_account','cash_production_usd','to_account','cash_funding_usd'));
 if (select sum(debit-credit) from rwa2.lines where account='bank_usd')<>base_b+50 or (select sum(debit-credit) from rwa2.lines where account='cash_funding_usd')<>base_f+110 or (select sum(debit-credit) from rwa2.lines where account='cash_production_usd')<>base_p+230 then raise exception 'transfer balances wrong';end if;
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','cash_transfer','date','2026-11-29','note','TEST same','amount',1,'from_account','bank_usd','to_account','bank_usd'));exception when others then failed:=true;end;
 if not failed then raise exception 'same-box transfer allowed';end if;
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','cash_transfer','date','2026-11-29','note','TEST syp','amount',1,'from_account','cash_syp','to_account','bank_usd'));exception when others then failed:=true;end;
 if not failed then raise exception 'SYP transfer allowed';end if;

 -- 5. running campaign: snapshots + interim bills + close bills only the delta
 d:=jsonb_build_object('name','TEST running','customer_id',ads,'managed_funding',true,'status','active','observed_spend',14.85,'fee_pct',25,'daily_budget',5,'ad_date','2026-11-20','observed_on','2026-11-23');
 perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',0,'data',d));
 perform public.rwa2_post(jsonb_build_object('id',i1,'op','ad_interim_bill','date','2026-11-23','note','TEST interim 1','campaign_id',cp,'spent',14.85,'through_date','2026-11-23'));
 if (select sum(debit-credit) from rwa2.lines where account='receivable' and campaign_id=cp)<>18.56 then raise exception 'interim 1 wrong';end if;
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','ad_interim_bill','date','2026-11-23','note','TEST interim dup','campaign_id',cp,'spent',14.85));exception when others then failed:=true;end;
 if not failed then raise exception 'double interim billing allowed';end if;
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','ad_interim_bill','date','2026-11-23','note','TEST over snapshot','campaign_id',cp,'spent',20));exception when others then failed:=true;end;
 if not failed then raise exception 'billing above the snapshot allowed';end if;
 select data,version into d,v from rwa2.records where id=cp;
 failed:=false;begin perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',v,'data',d||jsonb_build_object('observed_spend',10)));exception when others then failed:=true;end;
 if not failed then raise exception 'snapshot below billed allowed';end if;
 failed:=false;begin perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',v,'data',d||jsonb_build_object('fee_pct',30)));exception when others then failed:=true;end;
 if not failed then raise exception 'fee change after interim allowed';end if;
 perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',v,'data',d||jsonb_build_object('observed_spend',33.21,'observed_on','2026-11-27')));
 select data,version into d,v from rwa2.records where id=cp;
 if jsonb_array_length(d->'spend_history')<>2 or d->'spend_history'->1->>'on'<>'2026-11-27' or (d->>'interim_billed_spent')::numeric<>14.85 then raise exception 'snapshot history wrong: %',d->'spend_history';end if;
 perform public.rwa2_post(jsonb_build_object('id',i2,'op','ad_interim_bill','date','2026-11-27','note','TEST interim 2','campaign_id',cp,'spent',33.21,'through_date','2026-11-27'));
 -- 33.21 * 1.25 = 33.21 + 8.30 = 41.51
 if (select sum(debit-credit) from rwa2.lines where account='receivable' and campaign_id=cp)<>41.51 then raise exception 'interim 2 wrong';end if;
 -- payment of a running campaign goes to the funding box by default
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','ad_payment','date','2026-11-28','note','TEST pay','campaign_id',cp,'amount',18.56));
 if (select sum(debit-credit) from rwa2.lines where account='cash_funding_usd')<>base_f+128.56 then raise exception 'ad_payment default box wrong';end if;
 -- reverse the latest interim, bill again: still no double billing
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','reverse','date','2026-11-28','note','TEST undo interim 2','reference_id',i2));
 if (select sum(debit-credit) from rwa2.lines where account='receivable' and campaign_id=cp)<>0 then raise exception 'reverse interim wrong';end if;
 select data,version into d,v from rwa2.records where id=cp;
 perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',v,'data',d||jsonb_build_object('status','closed','observed_spend',40,'billing_date','2026-11-29')));
 select data into d from rwa2.records where id=cp;
 j:=(d->>'completion_journal_id')::uuid;
 -- 40 * 1.25 = 50 total; 18.56 billed in interim 1, so the close bills 31.44
 if (select sum(debit-credit) from rwa2.lines where journal_id=j and account='receivable')<>31.44 then raise exception 'close delta wrong';end if;
 if (select sum(credit-debit) from rwa2.lines where campaign_id=cp and account='ad_income')<>10 or (select sum(credit-debit) from rwa2.lines where campaign_id=cp and account='ad_media_unreconciled')<>40 then raise exception 'close totals wrong';end if;
 select sum(debit-credit) into due from rwa2.lines where account='receivable' and campaign_id=cp;
 if due<>31.44 then raise exception 'campaign due wrong %',due;end if;
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','reverse','date','2026-11-29','note','TEST undo interim 1','reference_id',i1));exception when others then failed:=true;end;
 if not failed then raise exception 'interim reversal after close allowed';end if;

 -- 6. close exactly at the billed snapshot: no zero journal, record frozen
 d:=jsonb_build_object('name','TEST running 2','customer_id',reg,'managed_funding',true,'status','active','observed_spend',10,'fee_pct',20,'observed_on','2026-11-25');
 perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp2,'version',0,'data',d));
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','ad_interim_bill','date','2026-11-25','note','TEST interim only','campaign_id',cp2,'spent',10));
 select data,version into d,v from rwa2.records where id=cp2;
 perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp2,'version',v,'data',d||jsonb_build_object('status','closed','billing_date','2026-11-29')));
 if exists(select 1 from rwa2.journals where op='ad_completed' and payload->>'campaign_id'=cp2::text) then raise exception 'zero close journal';end if;
 select data,version into d,v from rwa2.records where id=cp2;
 if d->>'status'<>'closed' or (select sum(debit-credit) from rwa2.lines where account='receivable' and campaign_id=cp2)<>12 then raise exception 'interim-only close wrong';end if;
 failed:=false;begin perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp2,'version',v,'data',d||jsonb_build_object('observed_spend',15)));exception when others then failed:=true;end;
 if not failed then raise exception 'closed interim campaign editable';end if;

 -- 7. permissions
 perform set_config('request.jwt.claim.sub','575ac263-2962-4519-a46d-21ff98e3cfb3',true);
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','cash_transfer','date','2026-11-29','note','TEST partner','amount',1,'from_account','cash_funding_usd','to_account','bank_usd'));exception when others then failed:=true;end;
 if not failed then raise exception 'partner transfer allowed';end if;
 perform set_config('request.jwt.claim.sub','',true);
 failed:=false;begin perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','ad_interim_bill','date','2026-11-29','note','TEST anon','campaign_id',cp,'spent',1));exception when others then failed:=true;end;
 if not failed then raise exception 'anonymous post allowed';end if;
 if has_function_privilege('authenticated','rwa2.post_base(jsonb)','EXECUTE') then raise exception 'base function exposed';end if;
 if exists(select 1 from rwa2.lines group by journal_id having sum(debit)<>sum(credit)) then raise exception 'unbalanced ledger';end if;
end $test$;
set constraints all immediate;
select 'PASS: cash boxes, opening split, default boxes, transfers, interim billing, close delta, permissions' as result;
rollback;
