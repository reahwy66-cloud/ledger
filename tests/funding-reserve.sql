-- Manual check for supabase-funding-reserve-v1.sql (runs inside a rolled-back transaction).
begin;
select set_config('request.jwt.claim.sub','0d031567-ef3a-427f-b929-b5a52b78c8e4',true);
do $test$
declare cid uuid:=gen_random_uuid(); cp uuid:=gen_random_uuid(); ct uuid:=gen_random_uuid(); d jsonb; v integer; j uuid; v_credit numeric; v_due numeric;
begin
 perform public.rwa2_save_record(jsonb_build_object('id',cid,'kind','customer','data',jsonb_build_object('name','TEST reserve rollback')));
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','receipt','date','2026-11-30','note','TEST prepaid ads','party_id',cid,'amount',65,'cash_account','cash_usd'));
 d:=jsonb_build_object('name','TEST reserve','customer_id',cid,'managed_funding',true,'status','active','observed_spend',0,'fee_pct',30,'ad_date','2026-11-30','reserve_credit',true);
 begin
  perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',0,'data',d));
  raise exception 'reserve without budget allowed';
 exception when others then if sqlerrm='reserve without budget allowed' then raise;end if;end;
 d:=d||jsonb_build_object('planned_budget',10);
 perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',0,'data',d));
 if exists(select 1 from rwa2.journals where payload->>'campaign_id'=cp::text) then raise exception 'Reservation posted a journal';end if;
 if rwa2.funding_reserved(cid)<>13 then raise exception 'Reserved should be 13, got %',rwa2.funding_reserved(cid);end if;
 select data,version into d,v from rwa2.records where id=cp;
 d:=d||jsonb_build_object('status','closed','observed_spend',8.4,'billing_date','2026-12-03');
 perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',v,'data',d));
 select data into d from rwa2.records where id=cp; j:=(d->>'completion_journal_id')::uuid;
 if (d->>'credit_applied')::numeric<>10.92 then raise exception 'credit_applied wrong: %',d->>'credit_applied';end if;
 if (select sum(debit-credit) from rwa2.lines where journal_id=j)<>0 then raise exception 'Unbalanced completion';end if;
 if rwa2.funding_reserved(cid)<>0 then raise exception 'Reservation not released';end if;
 select coalesce(sum(credit-debit),0) into v_credit from rwa2.lines where account='customer_credit' and party_id=cid;
 select coalesce(sum(debit-credit),0) into v_due from rwa2.lines where account='receivable' and campaign_id=cp;
 if v_credit<>54.08 or v_due<>0 then raise exception 'credit % due %',v_credit,v_due;end if;
 select version into v from rwa2.records where id=cp;
 begin
  perform public.rwa2_save_funding_campaign(jsonb_build_object('id',cp,'version',v,'data',d||jsonb_build_object('reserve_credit',false)));
  raise exception 'reserve flag changed after billing';
 exception when others then if sqlerrm='reserve flag changed after billing' then raise;end if;end;
 perform public.rwa2_post(jsonb_build_object('id',gen_random_uuid(),'op','reverse','date','2026-12-04','note','TEST reverse','reference_id',j));
 select coalesce(sum(credit-debit),0) into v_credit from rwa2.lines where account='customer_credit' and party_id=cid;
 if v_credit<>65 then raise exception 'Reversal did not restore credit: %',v_credit;end if;
end $test$;
rollback;
