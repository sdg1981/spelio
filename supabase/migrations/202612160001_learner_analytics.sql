-- One mutable counter per launch. No progress history, request metadata or device key.
create table public.learning_sessions (
  id uuid primary key,
  day date not null default (now() at time zone 'UTC')::date,
  kind text not null check (kind in ('journey','library','review','custom','shared','support','other')),
  platform text not null check (platform in ('web','ios','android','unknown')),
  material text check (material is null or kind <> 'custom'),
  total integer not null check (total between 1 and 11),
  words integer not null default 0 check (words between 0 and total),
  completed boolean not null default false check (not completed or words = total)
);
create index learning_sessions_day on public.learning_sessions(day);
alter table public.learning_sessions enable row level security;
revoke all on table public.learning_sessions from public, anon, authenticated, service_role;

create function public.record_learning(p_id uuid, p_event text, p_kind text, p_platform text,
  p_material text, p_words integer, p_total integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_event = 'start' and p_words = 0 then
    insert into public.learning_sessions(id,kind,platform,material,total)
      values(p_id,p_kind,p_platform,
        (select id from public.word_lists where id = p_material and is_active),p_total)
      on conflict (id) do nothing;
  elsif p_event in ('progress','complete') and p_words between 1 and p_total then
    update public.learning_sessions
      set words = greatest(words,p_words), completed = p_event = 'complete'
      where id = p_id and total = p_total and kind = p_kind and platform = p_platform
        and not completed and (p_event = 'progress' or p_words = total)
        and (words < p_words or p_event = 'complete');
  end if;
end $$;
revoke all on function public.record_learning from public, anon, authenticated;
grant execute on function public.record_learning to service_role;

create function public.learning_report(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
  first_day date;
begin
  if (auth.jwt()->'app_metadata'->'learning_admin') is distinct from 'true'::jsonb then
    raise insufficient_privilege;
  end if;
  if p_days is null or p_days not in (7,30,90) then raise invalid_parameter_value; end if;
  select min(day) into first_day from public.learning_sessions;
  return (
    with sessions as materialized (
      select * from public.learning_sessions where day between today - (p_days - 1) and today
    ), daily as (
      select today - n as day, count(s.id) as started, count(*) filter(where completed) as completed
      from generate_series(0,p_days-1) n left join sessions s on s.day = today - n
      where today - n >= first_day group by n
    ), kinds as (
      select kind as label, count(*) as started, count(*) filter(where completed) as completed, sum(words) as words
      from sessions group by kind
    ), platforms as (
      select platform as label, count(*) as started, count(*) filter(where completed) as completed, sum(words) as words
      from sessions group by platform
    ), popular as (
      select w.name as label, count(*) as started, count(*) filter(where s.completed) as completed, sum(s.words) as words
      from sessions s join public.word_lists w on w.id = s.material
      group by w.id, w.name order by started desc, w.name, w.id limit 10
    )
    select jsonb_build_object(
      'started', count(*), 'completed', count(*) filter(where completed), 'words', coalesce(sum(words),0),
      'rate', round(100.0 * count(*) filter(where completed) / nullif(count(*),0),1),
      'first', first_day, 'today', today,
      'daily', (select jsonb_agg(d order by day) from daily d),
      'kinds', (select jsonb_agg(k order by started desc) from kinds k),
      'platforms', (select jsonb_agg(p order by started desc) from platforms p),
      'popular', (select jsonb_agg(p) from popular p)
    ) from sessions
  );
end $$;
revoke all on function public.learning_report from public, anon, service_role;
grant execute on function public.learning_report to authenticated;

create extension if not exists pg_cron;
select cron.schedule('purge-learning-sessions', '5 0 * * *',
  $$delete from public.learning_sessions where day < (now() at time zone 'UTC')::date - 89$$);
