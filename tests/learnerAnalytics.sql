-- Run after the migration in a disposable PostgreSQL database only.
begin;
truncate public.learning_sessions, public.learning_daily;
set local role authenticated;
do $$ begin
  begin perform public.record_review_learning(gen_random_uuid(),'start','web',null,0,2,0,0);
    raise exception 'authenticated review write';
  exception when insufficient_privilege then null; end;
  begin perform public.learning_report(7); raise exception 'missing admin check';
  exception when insufficient_privilege then null; end;
  begin perform * from public.learning_sessions; raise exception 'exposed records';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.learning_report(7); raise exception 'anonymous report';
  exception when insufficient_privilege then null; end;
  begin perform public.record_learning(gen_random_uuid(),'start','review','web',null,0,2);
    raise exception 'anonymous write';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local request.jwt.claims = '{"app_metadata":{"learning_admin":true}}';
do $$ declare
  sid uuid := gen_random_uuid();
  r jsonb;
  today date := (now() at time zone 'UTC')::date;
begin
  r := public.learning_report(7);
  assert r->>'rate' is null and r->>'started' = '0' and r->>'first' is null;
  begin perform public.learning_report(8); raise exception 'invalid range';
  exception when invalid_parameter_value then null; end;
  perform public.record_learning(sid,'complete','review','web',null,2,2);
  assert not exists(select from public.learning_sessions);
  perform public.record_learning(sid,'start','review','web',null,0,2);
  perform public.record_learning(sid,'progress','review','web',null,2,2);
  perform public.record_learning(sid,'progress','review','web',null,1,2);
  perform public.record_learning(sid,'start','review','web',null,0,2);
  assert (select words = 2 and not completed from public.learning_sessions);
  update public.learning_sessions set day = today - 6;
  perform public.record_learning(sid,'complete','review','web',null,2,2);
  perform public.record_learning(sid,'complete','review','web',null,2,2);
  insert into public.learning_sessions(id,day,kind,platform,total,words,completed)
    select gen_random_uuid(),today - n,'library','ios',1,1,n > 0 from unnest(array[0,7,30,90]) n;
  r := public.learning_report(7);
  assert r->>'started' = '2' and r->>'completed' = '1' and r->>'words' = '3' and (r->>'rate')::numeric = 50;
  assert jsonb_array_length(r->'daily') = 7 and r->'daily'->0->>'completed' = '1';
  assert public.learning_report(30)->>'started' = '3' and public.learning_report(90)->>'started' = '4';
end $$;
-- Older rows stay unmeasured even in a mixed window.
do $$ declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  r jsonb;
begin
  r := public.learning_report(7);
  assert r->>'reviewAttempts' is null and r->>'reviewRecalls' is null and r->>'recallRate' is null;
  assert has_function_privilege('service_role','public.record_review_learning(uuid,text,text,text,integer,integer,integer,integer)','execute');
  assert not has_function_privilege('anon','public.record_review_learning(uuid,text,text,text,integer,integer,integer,integer)','execute');
  perform public.record_review_learning(a,'start','web',null,0,3,0,0);
  r := public.learning_report(7);
  assert r->>'reviewAttempts' = '0' and r->>'reviewRecalls' = '0' and r->>'recallRate' is null;
  perform public.record_review_learning(a,'progress','web',null,1,3,1,0);
  perform public.record_review_learning(a,'progress','web',null,1,3,1,1);
  perform public.record_review_learning(a,'progress','web',null,2,3,2,2);
  assert (public.learning_report(7)->>'recallRate')::numeric = 0;
  perform public.record_review_learning(a,'progress','web',null,3,3,2,1);
  perform public.record_review_learning(a,'progress','web',null,2,3,1,0);
  perform public.record_review_learning(a,'start','web',null,0,3,0,0);
  perform public.record_review_learning(a,'complete','web',null,3,3,2,1);
  perform public.record_review_learning(a,'complete','web',null,3,3,2,1);
  perform public.record_review_learning(b,'start','ios',null,0,1,0,0);
  perform public.record_review_learning(b,'complete','ios',null,1,1,1,1);
  perform public.record_review_learning(b,'progress','ios',null,1,1,1,0);
  r := public.learning_report(7);
  assert r->>'reviewAttempts' = '3' and r->>'reviewRecalls' = '2' and (r->>'recallRate')::numeric = 66.7;
  assert r->>'started' = '4' and r->>'completed' = '3' and r->>'words' = '7';
  update public.learning_sessions set day = day - 7 where id = b;
  assert (public.learning_report(7)->>'recallRate')::numeric = 50;
  assert (public.learning_report(30)->>'recallRate')::numeric = 66.7;
end $$;
rollback;
