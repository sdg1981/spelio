-- NULL means the launch did not measure recall. Never backfill earlier sessions.
alter table public.learning_sessions
  add column review_attempts integer,
  add column review_recalls integer,
  add constraint valid_review_counts check (
    (review_attempts is null and review_recalls is null) or
    (kind = 'review' and review_attempts is not null and review_recalls is not null
     and review_attempts between 0 and words and review_recalls between 0 and review_attempts)
  );

-- Keep the existing record_learning signature and grants for cached clients.
create function public.record_review_learning(p_id uuid, p_event text, p_platform text,
  p_material text, p_words integer, p_total integer, p_attempts integer, p_recalls integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_event = 'start' and p_words = 0 and p_attempts = 0 and p_recalls = 0 then
    insert into public.learning_sessions(id,kind,platform,material,total,review_attempts,review_recalls)
      values(p_id,'review',p_platform,
        (select id from public.word_lists where id = p_material and is_active),p_total,0,0)
      on conflict (id) do nothing;
  elsif p_event in ('progress','complete') and p_words between 1 and p_total then
    -- Apply one consistent cumulative snapshot, even if messages arrive out of order.
    update public.learning_sessions
      set words = p_words, completed = p_event = 'complete',
          review_attempts = p_attempts, review_recalls = p_recalls
      where id = p_id and total = p_total and kind = 'review' and platform = p_platform
        and not completed and (p_event = 'progress' or p_words = total)
        and (words < p_words or p_event = 'complete')
        and p_attempts between review_attempts and review_attempts + (p_words - words)
        and p_recalls between review_recalls and review_recalls + (p_attempts - review_attempts);
  end if;
end $$;
revoke all on function public.record_review_learning from public, anon, authenticated, service_role;
grant execute on function public.record_review_learning to service_role;

-- CREATE OR REPLACE preserves the existing report permissions and admin check.
create or replace function public.learning_report(p_days integer)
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
      'reviewAttempts', sum(review_attempts), 'reviewRecalls', sum(review_recalls),
      'recallRate', round(100.0 * sum(review_recalls) / nullif(sum(review_attempts),0),1),
      'first', first_day, 'today', today,
      'daily', (select jsonb_agg(d order by day) from daily d),
      'kinds', (select jsonb_agg(k order by started desc) from kinds k),
      'platforms', (select jsonb_agg(p order by started desc) from platforms p),
      'popular', (select jsonb_agg(p) from popular p)
    ) from sessions
  );
end $$;
