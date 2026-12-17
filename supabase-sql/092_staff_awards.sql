-- New monthly/yearly voting, separate from retired 031 week/month ballots.
begin;
create table if not exists public.staff_award_ballots (
  voter_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check(kind in ('month','year')),
  period_start date not null,
  nominee_id uuid not null references public.profiles(user_id) on delete cascade,
  reason text not null check(char_length(reason) between 30 and 2000),
  changes integer not null default 0 check(changes between 0 and 1),
  request_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(voter_id,kind,period_start),
  check(voter_id<>nominee_id),
  check(kind='month' or changes=0)
);
create index if not exists staff_award_ballots_period_idx on public.staff_award_ballots(kind,period_start,nominee_id);
create table if not exists public.staff_award_results (
  kind text not null check(kind in ('month','year')),
  period_start date not null,
  result jsonb not null,
  finalized_at timestamptz not null default now(),
  primary key(kind,period_start)
);
alter table public.staff_award_ballots enable row level security;
alter table public.staff_award_results enable row level security;
revoke all on public.staff_award_ballots,public.staff_award_results from public,anon,authenticated;

create or replace function public._staff_award_result(p_kind text,p_start date)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_end date; v_result jsonb; v_top integer; v_total integer; v_winners jsonb;
begin
  if p_kind is null or p_kind not in ('month','year') or p_start is null or p_start<>date_trunc(p_kind,p_start)::date then raise exception 'INVALID_AWARD_PERIOD'; end if;
  if p_start<(date_trunc('year',clock_timestamp() at time zone 'Europe/Moscow')-interval '5 years')::date then raise exception 'INVALID_AWARD_PERIOD'; end if;
  v_end:=(p_start+case when p_kind='month' then interval '1 month' else interval '1 year' end)::date;
  -- The same lock serializes voting with finalization across midnight.
  perform pg_advisory_xact_lock(hashtextextended('staff-award:'||p_kind||p_start,0));
  if v_end>(clock_timestamp() at time zone 'Europe/Moscow')::date then raise exception 'AWARD_NOT_CLOSED'; end if;
  select result into v_result from public.staff_award_results where kind=p_kind and period_start=p_start;
  if found then return v_result; end if;
  select count(*)::integer into v_total from public.staff_award_ballots where kind=p_kind and period_start=p_start;
  select coalesce(max(n),0)::integer into v_top from (
    select count(*) n from public.staff_award_ballots where kind=p_kind and period_start=p_start group by nominee_id
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('user_id',p.user_id,'display_name',p.display_name,'avatar_url',p.avatar_url,
    'department_name',coalesce(d.name,'Без отдела'),'votes',t.n) order by p.display_name,p.user_id),'[]') into v_winners
    from (select nominee_id,count(*)::integer n from public.staff_award_ballots where kind=p_kind and period_start=p_start group by nominee_id) t
    join public.profiles p on p.user_id=t.nominee_id
    left join lateral(select department_key from public.department_members where user_id=p.user_id order by created_at,department_key limit 1) m on true
    left join public.departments d on d.key=m.department_key where t.n=v_top;
  v_result:=jsonb_build_object('kind',p_kind,'period_start',p_start,'period_end',v_end,'total_votes',v_total,'top_votes',v_top,'winners',v_winners);
  insert into public.staff_award_results(kind,period_start,result) values(p_kind,p_start,v_result);
  return v_result;
end $$;

create or replace function public.staff_awards_candidates()
returns setof jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  return query select jsonb_build_object('user_id',p.user_id,'display_name',p.display_name,'avatar_url',p.avatar_url,
    'position',coalesce(c.label,p.position),'department_key',d.key,'department_name',d.name)
    from public.profiles p
    join lateral(select department_key from public.department_members where user_id=p.user_id order by created_at,department_key limit 1) m on true
    join public.departments d on d.key=m.department_key
    left join public.department_position_catalog c on c.department_key=d.key and c.position_value=p.position
    where p.user_id<>auth.uid() and nullif(btrim(p.display_name),'') is not null
    order by d.name,p.display_name,p.user_id;
end $$;

create or replace function public.staff_awards_context()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare k text; v_start date; v_end date; v_previous date; v_own jsonb; v_periods jsonb:='[]'; v_now timestamptz:=clock_timestamp();
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  foreach k in array array['month','year'] loop
    v_start:=date_trunc(k,v_now at time zone 'Europe/Moscow')::date;
    v_end:=(v_start+case when k='month' then interval '1 month' else interval '1 year' end)::date;
    v_previous:=(v_start-case when k='month' then interval '1 month' else interval '1 year' end)::date;
    select jsonb_build_object('nominee_id',b.nominee_id,'display_name',p.display_name,'reason',b.reason,'changes',b.changes)
      into v_own from public.staff_award_ballots b join public.profiles p on p.user_id=b.nominee_id
      where b.voter_id=auth.uid() and b.kind=k and b.period_start=v_start;
    v_periods:=v_periods||jsonb_build_array(jsonb_build_object('kind',k,'period_start',v_start,'period_end',v_end,
      'own',v_own,'previous_result',public._staff_award_result(k,v_previous)));
  end loop;
  return jsonb_build_object('server_now',v_now,'eligible',exists(select 1 from public.department_members where user_id=auth.uid()),'periods',v_periods);
end $$;

create or replace function public.staff_awards_vote(p_kind text,p_period_start date,p_nominee_id uuid,p_reason text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_start date; v_reason text:=regexp_replace(btrim(coalesce(p_reason,'')),'[[:space:]]+',' ','g'); v_old public.staff_award_ballots%rowtype;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  if not exists(select 1 from public.department_members where user_id=auth.uid()) then raise exception 'AWARD_MEMBERSHIP_REQUIRED'; end if;
  if p_kind is null or p_kind not in ('month','year') or p_period_start is null then raise exception 'INVALID_AWARD_PERIOD'; end if;
  perform pg_advisory_xact_lock(hashtextextended('staff-award:'||p_kind||p_period_start,0));
  v_start:=date_trunc(p_kind,clock_timestamp() at time zone 'Europe/Moscow')::date;
  if p_period_start<>v_start then raise exception 'AWARD_PERIOD_CHANGED'; end if;
  if char_length(v_reason) not between 30 and 2000 or p_request_id is null then raise exception 'AWARD_REASON_REQUIRED'; end if;
  if p_nominee_id=auth.uid() then raise exception 'SELF_VOTE_DENIED'; end if;
  if not exists(select 1 from public.profiles p join public.department_members m on m.user_id=p.user_id
    where p.user_id=p_nominee_id and nullif(btrim(p.display_name),'') is not null) then raise exception 'NOMINEE_NOT_FOUND'; end if;
  select * into v_old from public.staff_award_ballots where voter_id=auth.uid() and kind=p_kind and period_start=v_start for update;
  if found then
    if v_old.request_id=p_request_id then
      if v_old.nominee_id=p_nominee_id and v_old.reason=v_reason then
        return jsonb_build_object('nominee_id',v_old.nominee_id,'reason',v_old.reason,'changes',v_old.changes,'display_name',(select display_name from public.profiles where user_id=v_old.nominee_id));
      end if;
      raise exception 'AWARD_REQUEST_CONFLICT';
    end if;
    if p_kind='year' then raise exception 'YEAR_VOTE_LOCKED'; end if;
    if v_old.changes>=1 then raise exception 'MONTH_VOTE_LOCKED'; end if;
    if v_old.nominee_id=p_nominee_id then raise exception 'SAME_NOMINEE'; end if;
    update public.staff_award_ballots set nominee_id=p_nominee_id,reason=v_reason,changes=changes+1,request_id=p_request_id,updated_at=clock_timestamp()
      where voter_id=auth.uid() and kind=p_kind and period_start=v_start;
  else
    insert into public.staff_award_ballots(voter_id,kind,period_start,nominee_id,reason,request_id)
      values(auth.uid(),p_kind,v_start,p_nominee_id,v_reason,p_request_id);
  end if;
  return (select jsonb_build_object('nominee_id',b.nominee_id,'display_name',p.display_name,'reason',b.reason,'changes',b.changes)
    from public.staff_award_ballots b join public.profiles p on p.user_id=b.nominee_id where b.voter_id=auth.uid() and b.kind=p_kind and b.period_start=v_start);
end $$;

create or replace function public.staff_awards_result(p_kind text,p_period_start date)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  return public._staff_award_result(p_kind,p_period_start);
end $$;
revoke all on function public._staff_award_result(text,date) from public,anon,authenticated;
revoke all on function public.staff_awards_candidates(),public.staff_awards_context(),public.staff_awards_vote(text,date,uuid,text,uuid),public.staff_awards_result(text,date) from public,anon;
grant execute on function public.staff_awards_candidates(),public.staff_awards_context(),public.staff_awards_vote(text,date,uuid,text,uuid),public.staff_awards_result(text,date) to authenticated;
notify pgrst,'reload schema';
commit;
