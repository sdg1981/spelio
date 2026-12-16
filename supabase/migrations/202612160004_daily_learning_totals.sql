-- Apply as one transaction. Keep all existing RPC signatures and grants.
-- No combinations of platform, material and practice type in storage or reports.
create table public.learning_daily (
  day date not null,
  dimension text not null check (dimension in ('all','kind','platform','material')),
  bucket text not null,
  started bigint not null,
  completed bigint not null,
  words bigint not null,
  attempts bigint,
  recalls bigint,
  primary key (day, dimension, bucket)
);
create table public.engagement_daily (
  day date not null,
  measure text not null,
  threshold integer not null,
  hits bigint not null,
  primary key (day, measure, threshold)
);
-- Only cached clients use undated UUIDv4. No content, counts or learner key.
create table public.legacy_learning_retries (
  digest bytea primary key,
  expires date not null
);
alter table public.learning_daily enable row level security;
alter table public.engagement_daily enable row level security;
alter table public.legacy_learning_retries enable row level security;
revoke all on public.learning_daily, public.engagement_daily, public.legacy_learning_retries
  from public, anon, authenticated, service_role;

alter table public.engagement_receipts drop constraint engagement_receipts_id_check,
  add constraint engagement_receipts_id_check check (id::text ~ '^[0-9a-f-]{14}[48]...-[89ab]');

-- Check on insertion only. Progress/finish can only update a still-open row.
create function public.check_learning_retry() returns trigger
language plpgsql set search_path = '' as $$
declare
  utc_now timestamp := clock_timestamp() at time zone 'UTC';
  today integer := utc_now::date - date '1970-01-01';
  prefix text := left(new.id::text, 8);
begin
  if substr(new.id::text,15,1) = '8' then
    if prefix <> lpad(to_hex(today),8,'0') and not (
      prefix = lpad(to_hex(today-1),8,'0') and
      (tg_table_name = 'learning_sessions' or utc_now::time < time '00:05')
    ) then return null; end if;
  elsif exists (select from public.legacy_learning_retries
                where digest = sha256(uuid_send(new.id))) then
    return null;
  end if;
  return new;
end $$;
revoke all on function public.check_learning_retry from public, anon, authenticated, service_role;
create trigger learning_retry before insert on public.learning_sessions
  for each row execute function public.check_learning_retry();
create trigger engagement_retry before insert on public.engagement_receipts
  for each row execute function public.check_learning_retry();

-- A single definition for live reporting and closing days. Only whole-day
-- totals carry recall counts. Preserve NULL for days with no measured reviews.
create view public.learning_open_daily with (security_invoker = true) as
select day,
  case when grouping(kind) = 0 then 'kind'
       when grouping(platform) = 0 then 'platform'
       when grouping(material) = 0 then 'material' else 'all' end as dimension,
  coalesce(kind,platform,material,'') as bucket,
  count(*) as started, count(*) filter (where completed) as completed, sum(words) as words,
  case when grouping(kind,platform,material) = 7 then sum(review_attempts) end as attempts,
  case when grouping(kind,platform,material) = 7 then sum(review_recalls) end as recalls
from public.learning_sessions
group by day, grouping sets ((), (kind), (platform), (material))
having grouping(material) = 1 or material is not null;
revoke all on public.learning_open_daily from public, anon, authenticated, service_role;

create function public.close_learning_days() returns void
language plpgsql set search_path = '' as $$
declare
  utc_now timestamp := clock_timestamp() at time zone 'UTC';
  today date := utc_now::date;
  session_cutoff date := today - 1;
  receipt_cutoff date := (utc_now - interval '5 minutes')::date;
begin
  -- Briefly serialize writers and overlapping runs. Readers see either
  -- side of the commit. A failed insert rolls back the entire move.
  lock table public.learning_sessions, public.engagement_receipts in share row exclusive mode;

  insert into public.legacy_learning_retries
    select sha256(uuid_send(id)), day + 3 from (
      select id,day from public.learning_sessions where day < session_cutoff
      union all
      select id,day from public.engagement_receipts where day < receipt_cutoff
    ) old where day > today - 3 and substr(id::text,15,1) = '4'
    on conflict do nothing;

  insert into public.learning_daily
    select * from public.learning_open_daily where day < session_cutoff;
  delete from public.learning_sessions where day < session_cutoff;

  -- Lifetime hits already advanced transactionally at ingestion.
  insert into public.engagement_daily
    select day,measure,threshold,count(*) from public.engagement_receipts
    where day < receipt_cutoff group by day,measure,threshold;
  delete from public.engagement_receipts where day < receipt_cutoff;

  delete from public.legacy_learning_retries where expires <= today;
  delete from public.learning_daily where day < today - 89;
  delete from public.engagement_daily where day < today - 89;
end $$;
revoke all on function public.close_learning_days from public, anon, authenticated, service_role;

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
      where b.dimension = 'material' and b.started >= 5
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

create or replace function public.engagement_report(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
begin
  if (auth.jwt()->'app_metadata'->'learning_admin') is distinct from 'true'::jsonb then
    raise insufficient_privilege;
  end if;
  if p_days is null or p_days not in (7,30,90) then raise invalid_parameter_value; end if;
  return (
    with history as (
      select * from public.engagement_daily
      union all
      select day,measure,threshold,count(*) from public.engagement_receipts group by day,measure,threshold
    ), recent as (
      select measure,threshold,sum(hits) as hits from history
      where day between today - (p_days - 1) and today group by measure, threshold
    )
    select jsonb_build_object(
      'first', min(t.first_day),
      'rows', coalesce(jsonb_agg(jsonb_build_object(
        'measure', t.measure, 'threshold', t.threshold,
        'period', coalesce(r.hits,0), 'total', t.hits
      )), '[]'::jsonb)
    ) from public.engagement_totals t left join recent r using (measure, threshold)
  );
end $$;

-- Replace both raw purges, backfill immediately and retry missed runs hourly.
select cron.unschedule(jobid) from cron.job
  where jobname in ('purge-learning-sessions','purge-engagement-receipts')
    and database = current_database() and username = current_user;
select public.close_learning_days();
select cron.schedule('close-learning-days','10 * * * *','select public.close_learning_days()');
