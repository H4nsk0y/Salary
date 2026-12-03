create table if not exists public.page_performance_daily (
  day date not null default current_date,
  page text not null,
  phase text not null,
  device text not null check (device in ('mobile', 'desktop')),
  outcome text not null check (outcome in ('ok', 'failed')),
  samples bigint not null default 0,
  total_ms bigint not null default 0,
  max_ms integer not null default 0,
  slow_samples bigint not null default 0,
  primary key (day, page, phase, device, outcome)
);
alter table public.page_performance_daily enable row level security;
revoke all on public.page_performance_daily from public, anon, authenticated;

create or replace function public.report_page_performance(p_page text, p_device text, p_samples jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare item jsonb; duration integer; phase_name text; result_name text;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_page is null or p_page not in ('index','calculator','help','support','updates','budget-help','timesheet-training','screen-saver','table','admin','profile','settings','budget','budget-archive','schedule','checklist','checklist-history','owner','owner-users','owner-analytics','owner-ideas','owner-status','schedule-lab')
    or p_device is null or p_device not in ('mobile','desktop')
    or jsonb_typeof(p_samples) is distinct from 'array' then raise exception 'INVALID_PERFORMANCE_BATCH'; end if;
  if jsonb_array_length(p_samples) > 6 then raise exception 'INVALID_PERFORMANCE_BATCH'; end if;
  for item in select value from jsonb_array_elements(p_samples) loop
    if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'ms') is distinct from 'number'
      or coalesce(item->>'phase','') not in ('shell','profile','data','render','ready','api')
      or coalesce(item->>'outcome','') not in ('ok','failed')
      or item - array['phase','ms','outcome'] <> '{}'::jsonb then raise exception 'INVALID_PERFORMANCE_SAMPLE'; end if;
  end loop;
  -- Drop competing optional reports and cap daily volume instead of storing user identifiers for throttling.
  if not pg_try_advisory_xact_lock(20261203, 87) then return; end if;
  delete from public.page_performance_daily where day < current_date - 13;
  if coalesce((select sum(samples) from public.page_performance_daily where day = current_date),0) >= 20000 then return; end if;
  for item in select value from jsonb_array_elements(p_samples) loop
    duration := least(120000, greatest(0, (item->>'ms')::numeric))::integer;
    phase_name := item->>'phase'; result_name := item->>'outcome';
    insert into public.page_performance_daily as existing (day,page,phase,device,outcome,samples,total_ms,max_ms,slow_samples)
      values (current_date,p_page,phase_name,p_device,result_name,1,duration,duration,case when duration >= 3000 then 1 else 0 end)
    on conflict (day,page,phase,device,outcome) do update set
      samples = existing.samples + 1, total_ms = existing.total_ms + excluded.total_ms,
      max_ms = greatest(existing.max_ms,excluded.max_ms), slow_samples = existing.slow_samples + excluded.slow_samples;
  end loop;
end $$;

create or replace function public.owner_page_performance(p_days integer default 7)
returns table (page text, phase text, device text, outcome text, samples bigint, avg_ms numeric, max_ms integer, slow_samples bigint)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_owner() then raise exception 'OWNER_REQUIRED'; end if;
  return query select d.page,d.phase,d.device,d.outcome,sum(d.samples)::bigint,
    round(sum(d.total_ms)::numeric / greatest(sum(d.samples),1),0),max(d.max_ms),sum(d.slow_samples)::bigint
    from public.page_performance_daily d
    where d.day >= current_date - least(14,greatest(1,coalesce(p_days,7))) + 1
    group by d.page,d.phase,d.device,d.outcome order by 6 desc;
end $$;
revoke all on function public.report_page_performance(text,text,jsonb) from public, anon;
revoke all on function public.owner_page_performance(integer) from public, anon;
grant execute on function public.report_page_performance(text,text,jsonb) to authenticated;
grant execute on function public.owner_page_performance(integer) to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'cleanup-page-performance') then
      perform cron.schedule('cleanup-page-performance','20 2 * * *',
        'delete from public.page_performance_daily where day < current_date - 13');
    end if;
  end if;
end $$;
notify pgrst, 'reload schema';
