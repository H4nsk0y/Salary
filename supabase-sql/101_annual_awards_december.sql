begin;

create or replace function public._guard_annual_award_season()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.kind='year' and extract(month from public._staff_award_now() at time zone 'Europe/Moscow')<>12 then
    raise exception 'AWARD_YEAR_NOT_OPEN';
  end if;
  return new;
end $$;
revoke all on function public._guard_annual_award_season() from public,anon,authenticated;
drop trigger if exists annual_award_season_guard on public.staff_award_ballots;
create trigger annual_award_season_guard before insert or update on public.staff_award_ballots
for each row execute function public._guard_annual_award_season();

notify pgrst,'reload schema';
commit;
