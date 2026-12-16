-- Run after the migration in a disposable PostgreSQL database only.
begin;
truncate public.learning_sessions;
set local role authenticated;
do $$ begin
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
rollback;
