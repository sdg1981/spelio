-- A random ID identifies one submission only. No relationship to learning_sessions.
-- Keep at most ten aggregate rows beyond the receipt retention window.
create table public.engagement_totals (
  measure text not null,
  threshold integer not null,
  first_day date not null,
  hits bigint not null check (hits > 0),
  primary key (measure, threshold),
  check ((measure = 'sessions' and threshold in (1,2,5,10,20,50))
      or (measure = 'days' and threshold in (1,2,5,10)))
);
alter table public.engagement_totals enable row level security;
revoke all on table public.engagement_totals from public, anon, authenticated, service_role;

create table public.engagement_receipts (
  id uuid primary key check (id::text ~ '^[0-9a-f-]{14}4...-[89ab]'),
  day date not null,
  measure text not null,
  threshold integer not null,
  foreign key (measure, threshold) references public.engagement_totals deferrable initially deferred
);
create index engagement_receipts_day on public.engagement_receipts(day);
alter table public.engagement_receipts enable row level security;
revoke all on table public.engagement_receipts from public, anon, authenticated, service_role;

create function public.record_engagement_milestone(p_id uuid, p_measure text, p_threshold integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
begin
  insert into public.engagement_receipts(id, day, measure, threshold)
    values (p_id, today, p_measure, p_threshold)
    on conflict (id) do nothing;
  if found then
    insert into public.engagement_totals as t(measure, threshold, first_day, hits)
      values (p_measure, p_threshold, today, 1)
      on conflict (measure, threshold) do update
      set hits = t.hits + 1, first_day = least(t.first_day, excluded.first_day);
  end if;
end $$;
revoke all on function public.record_engagement_milestone from public, anon, authenticated, service_role;
grant execute on function public.record_engagement_milestone to service_role;

create function public.engagement_report(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
begin
  if (auth.jwt()->'app_metadata'->'learning_admin') is distinct from 'true'::jsonb then
    raise insufficient_privilege;
  end if;
  if p_days is null or p_days not in (7,30,90) then raise invalid_parameter_value; end if;
  return (
    with recent as (
      select measure, threshold, count(*) as hits from public.engagement_receipts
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
revoke all on function public.engagement_report from public, anon, authenticated, service_role;
grant execute on function public.engagement_report to authenticated;

-- pg_cron is installed by 202612160001. Use the same 90 UTC dates.
select cron.schedule('purge-engagement-receipts', '5 0 * * *',
  $$delete from public.engagement_receipts where day < (now() at time zone 'UTC')::date - 89$$);
