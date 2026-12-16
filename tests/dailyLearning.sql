-- Disposable local database after 202612160005, with the catalogue seeded.
begin;
truncate public.learning_sessions, public.learning_daily, public.engagement_totals,
  public.engagement_receipts, public.engagement_daily, public.legacy_learning_retries;
set local request.jwt.claims = '{"app_metadata":{"learning_admin":true}}';
do $$
declare
  d date := (now() at time zone 'UTC')::date;
  launch uuid := gen_random_uuid();
  receipt uuid := gen_random_uuid();
  current_id uuid := (lpad(to_hex(d - date '1970-01-01'),8,'0') || '-1234-8123-9123-123456789abc')::uuid;
  stale uuid := (lpad(to_hex(d - date '1970-01-01' - 3),8,'0') || '-1234-8123-9123-123456789abc')::uuid;
  list_id text := (select id from public.word_lists where is_active order by id limit 1);
  before_close jsonb;
  n integer;
  actor text;
begin
  foreach actor in array array['anon','authenticated','service_role'] loop
    assert not has_function_privilege(actor,'public.close_learning_days()','EXECUTE');
    assert not has_table_privilege(actor,'public.learning_daily','SELECT,INSERT,UPDATE,DELETE');
    assert not has_table_privilege(actor,'public.learning_open_daily','SELECT');
    assert not has_table_privilege(actor,'public.engagement_daily','SELECT,INSERT,UPDATE,DELETE');
    assert not has_table_privilege(actor,'public.legacy_learning_retries','SELECT,INSERT,UPDATE,DELETE');
  end loop;
  assert list_id is not null;
  perform public.record_review_learning(launch,'start','web',list_id,0,3,0,0);
  update public.learning_sessions set day=d-1 where id=launch;
  perform public.close_learning_days();
  perform public.record_review_learning(launch,'complete','web',list_id,3,3,2,1);
  assert public.learning_report(7)->>'completed' = '1';
  update public.learning_sessions set day=d-2 where id=launch;
  perform public.record_engagement_milestone(receipt,'days',1);
  update public.engagement_receipts set day=d-2 where id=receipt;

  foreach n in array array[0,6,7,29,30,89,90] loop
    insert into public.learning_sessions(id,day,kind,platform,material,total,words,completed)
      values(gen_random_uuid(),d-n,'library','android',list_id,2,1,false);
    perform public.record_engagement_milestone(gen_random_uuid(),'days',1);
    update public.engagement_receipts set day=d-n where day=d;
  end loop;
  -- Restore a live receipt so each report combines both sources.
  perform public.record_engagement_milestone(current_id,'days',1);
  perform public.record_engagement_milestone(current_id,'days',1);
  assert public.learning_report(7)->'popular'->0->>'started' = '3';
  assert public.learning_report(30)->'popular'->0->>'started' = '5';
  assert (public.learning_report(90)->>'recallRate')::numeric = 50;
  assert public.learning_report(90)->>'words' = '9';
  assert public.engagement_report(90)->'rows'->0->>'total' = '9';
  select jsonb_agg(jsonb_build_array(public.learning_report(i),public.engagement_report(i)) order by i)
    into before_close from unnest(array[7,30,90]) i;

  -- Simulate a failed second rollup. Neither the first move nor the deletes commit.
  insert into public.engagement_daily values(d-2,'days',1,1);
  begin
    perform public.close_learning_days();
    raise exception 'expected conflict';
  exception when unique_violation then null; end;
  assert exists(select from public.learning_sessions where id=launch);
  assert not exists(select from public.learning_daily);
  delete from public.engagement_daily;
  perform public.close_learning_days();
  perform public.close_learning_days();
  assert (select count(*)=1 from public.learning_sessions);
  assert (select count(*)=1 from public.engagement_receipts);
  assert (select min(day)=d-89 from public.learning_daily);
  assert (select min(day)=d-89 from public.engagement_daily);
  assert not exists(select from public.learning_daily where dimension <> 'all' and attempts is not null);

  -- A late update cannot reopen a closed session. Cached UUIDs get a short replay guard.
  perform public.record_review_learning(launch,'start','web',list_id,0,3,0,0);
  perform public.record_review_learning(launch,'complete','web',list_id,3,3,3,3);
  perform public.record_engagement_milestone(receipt,'days',1);
  perform public.record_engagement_milestone(stale,'days',1);
  perform public.record_learning(stale,'start','library','web',list_id,0,2);
  assert before_close = (select jsonb_agg(jsonb_build_array(public.learning_report(i),public.engagement_report(i)) order by i)
    from unnest(array[7,30,90]) i);
  update public.legacy_learning_retries set expires=d;
  perform public.close_learning_days();
  assert not exists(select from public.legacy_learning_retries);
  perform public.record_engagement_milestone(stale,'days',1);
  assert (select hits=9 from public.engagement_totals);
  perform public.record_learning(current_id,'start','library','web',list_id,0,2);
  assert (select count(*)=2 from public.learning_sessions);

  -- Simulate original submissions from three days ago, then replay the
  -- identical codes after both raw records have actually been deleted.
  update public.learning_sessions set id=stale,day=d-3 where id=current_id;
  update public.engagement_receipts set id=stale,day=d-3 where id=current_id;
  perform public.close_learning_days();
  assert not exists(select from public.legacy_learning_retries);
  perform public.record_engagement_milestone(stale,'days',1);
  perform public.record_learning(stale,'start','library','web',list_id,0,2);
  assert not exists(select from public.learning_sessions where id=stale);
  assert not exists(select from public.engagement_receipts where id=stale);
  assert (select hits=9 from public.engagement_totals);
  -- One-start library lists compete for the nine places after the most used list.
  insert into public.learning_sessions(id,day,kind,platform,material,total)
    select gen_random_uuid(),d-4,'library','web',id,2 from public.word_lists
    where is_active and id <> list_id order by name,id limit 10;
  assert (select count(*)=10 from public.learning_sessions where material <> list_id);
  perform public.close_learning_days();
  assert jsonb_array_length(public.learning_report(7)->'popular') = 10;
  assert public.learning_report(7)->'popular'->0->>'started' = '4';
  assert public.learning_report(7)->'popular'->9->>'started' = '1';
  assert public.learning_report(7)->'popular'->9->>'label' = (
    select name from public.word_lists where is_active and id <> list_id order by name,id offset 8 limit 1
  );
end $$;
rollback;
