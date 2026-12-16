create or replace function public.learning_report(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
begin
  if (auth.jwt()->'app_metadata'->'learning_admin') is distinct from 'true'::jsonb then
    raise insufficient_privilege;
  end if;
  if p_days is null or p_days not in (7,30,90) then raise invalid_parameter_value; end if;
  return (
    with history as materialized (
      select * from public.learning_daily
      union all select * from public.learning_open_daily
    ), coverage as (
      select min(day) as first_day from history where day between today - 89 and today
    ), period as (
      select * from history where day between today - (p_days - 1) and today
    ), totals as (
      select * from period where dimension = 'all'
    ), daily as (
      select today - n as day, coalesce(t.started,0) as started, coalesce(t.completed,0) as completed
      from generate_series(0,p_days-1) n left join totals t on t.day = today - n
      where today - n >= (select first_day from coverage)
    ), breakdown as (
      select dimension,bucket as label,sum(started) as started,sum(completed) as completed,sum(words) as words
      from period where dimension <> 'all' group by dimension,bucket
    ), popular as (
      select w.name as label,b.started,b.completed,b.words
      from breakdown b join public.word_lists w on w.id = b.label
      where b.dimension = 'material'
      order by b.started desc,w.name,w.id limit 10
    )
    select jsonb_build_object(
      'started',coalesce(sum(started),0),'completed',coalesce(sum(completed),0),'words',coalesce(sum(words),0),
      'rate',round(100.0 * sum(completed) / nullif(sum(started),0),1),
      'reviewAttempts',sum(attempts),'reviewRecalls',sum(recalls),
      'recallRate',round(100.0 * sum(recalls) / nullif(sum(attempts),0),1),
      'first',(select first_day from coverage),'today',today,
      'daily',(select jsonb_agg(d order by day) from daily d),
      'kinds',(select jsonb_agg(to_jsonb(b)-'dimension' order by started desc,label) from breakdown b where dimension='kind'),
      'platforms',(select jsonb_agg(to_jsonb(b)-'dimension' order by started desc,label) from breakdown b where dimension='platform'),
      'popular',(select jsonb_agg(p) from popular p)
    ) from totals
  );
end $$;
