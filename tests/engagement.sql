-- Disposable local database only. Test the migration in a transaction.
begin;
set local request.jwt.claims = '{}';
truncate public.engagement_receipts, public.engagement_totals, public.engagement_daily;
set local role anon;
do $$ begin
  begin perform public.engagement_report(7); raise exception 'anonymous report';
  exception when insufficient_privilege then null; end;
  begin perform public.record_engagement_milestone(gen_random_uuid(),'days',1);
    raise exception 'anonymous write';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
do $$ begin
  begin perform public.engagement_report(7); raise exception 'unauthorised report';
  exception when insufficient_privilege then null; end;
  begin perform public.record_engagement_milestone(gen_random_uuid(),'days',1);
    raise exception 'authenticated write';
  exception when insufficient_privilege then null; end;
  begin perform * from public.engagement_receipts; raise exception 'raw read';
  exception when insufficient_privilege then null; end;
  begin perform * from public.engagement_totals; raise exception 'direct aggregate read';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims = '{"app_metadata":{"learning_admin":true}}';
do $$ begin
  assert public.engagement_report(7)->'rows' = '[]'::jsonb;
  begin perform public.engagement_report(10); raise exception 'invalid window';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
set local role service_role;
do $$ declare
  event_id uuid := gen_random_uuid();
begin
  perform public.record_engagement_milestone(event_id,'days',1);
  perform public.record_engagement_milestone(event_id,'days',1);
  perform public.record_engagement_milestone(event_id,'sessions',1);
  begin perform public.record_engagement_milestone(gen_random_uuid(),'days',20);
    raise exception 'invalid threshold';
  exception when check_violation then null; end;
  begin perform public.record_engagement_milestone(gen_random_uuid(),'word',1);
    raise exception 'invalid measure';
  exception when check_violation then null; end;
end $$;
reset role;
do $$ declare
  today date := (now() at time zone 'UTC')::date;
  n integer;
  r jsonb;
begin
  assert (select count(*) from public.engagement_receipts) = 1;
  assert (select hits from public.engagement_totals) = 1;
  foreach n in array array[6,7,29,30,89,90] loop
    perform public.record_engagement_milestone(gen_random_uuid(),'days',1);
    update public.engagement_receipts set day = today - n where day = today;
  end loop;
  update public.engagement_totals set first_day = today - 90;
  perform public.record_engagement_milestone(gen_random_uuid(),'days',1);
  -- Two receipts were moved to day 6 on the first pass.
  r := public.engagement_report(7);
  assert r->>'first' = (today - 90)::text and r->'rows'->0->>'period' = '3';
  assert public.engagement_report(30)->'rows'->0->>'period' = '5';
  assert public.engagement_report(90)->'rows'->0->>'period' = '7';
  delete from public.engagement_receipts where day < today - 89;
  assert public.engagement_report(90)->'rows'->0->>'total' = '8';
  perform public.record_engagement_milestone(gen_random_uuid(),'sessions',50);
  assert jsonb_array_length(public.engagement_report(7)->'rows') = 2;
end $$;
rollback;
