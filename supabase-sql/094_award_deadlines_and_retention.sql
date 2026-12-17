-- Apply after 092 and 093. Private historical reasons are not made public.
begin;
create table if not exists public.staff_award_history (
  kind text not null check(kind in ('month','year')),
  period_start date not null,
  winners jsonb not null,
  primary key(kind,period_start)
);
alter table public.staff_award_history enable row level security;
revoke all on public.staff_award_history from public,anon,authenticated;

create or replace function public._staff_award_now()
returns timestamptz language sql volatile set search_path=public,pg_temp as $$ select clock_timestamp() $$;

create or replace function public._staff_award_deadline(p_kind text,p_start date)
returns timestamptz language plpgsql immutable set search_path=public,pg_temp as $$
declare d date;
begin
  if p_kind is null or p_kind not in ('month','year') or p_start is null or p_start<>date_trunc(p_kind,p_start)::date then raise exception 'INVALID_AWARD_PERIOD'; end if;
  d:=case when p_kind='year' then make_date(extract(year from p_start)::integer,12,29)
    when p_start=date '2026-12-01' then date '2026-12-28'
    else (p_start+interval '1 month'-interval '1 day')::date end;
  return (d+time '12:00') at time zone 'Europe/Moscow';
end $$;

create or replace function public._staff_award_latest(p_kind text)
returns date language plpgsql volatile set search_path=public,pg_temp as $$
declare s date:=date_trunc(p_kind,public._staff_award_now() at time zone 'Europe/Moscow')::date;
begin
  if public._staff_award_now()>=public._staff_award_deadline(p_kind,s) then return s; end if;
  return (s-case when p_kind='month' then interval '1 month' else interval '1 year' end)::date;
end $$;

create or replace function public._staff_award_portraits(p_result jsonb)
returns jsonb language sql stable set search_path=public,pg_temp as $$
  select jsonb_set(p_result,'{winners}',coalesce((select jsonb_agg(w||jsonb_build_object('avatar_url',p.avatar_url) order by n)
    from jsonb_array_elements(p_result->'winners') with ordinality t(w,n)
    left join public.profiles p on p.user_id=(w->>'user_id')::uuid),'[]'::jsonb))
$$;

create or replace function public._staff_award_result(p_kind text,p_start date)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_result jsonb; v_top integer; v_total integer; v_winners jsonb;
begin
  if public._staff_award_now()<public._staff_award_deadline(p_kind,p_start) then raise exception 'AWARD_NOT_CLOSED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('staff-award:'||p_kind||p_start,0));
  select result into v_result from public.staff_award_results where kind=p_kind and period_start=p_start;
  if found then return public._staff_award_portraits(v_result); end if;
  select count(*)::integer into v_total from public.staff_award_ballots where kind=p_kind and period_start=p_start;
  select coalesce(max(n),0)::integer into v_top from (
    select count(*) n from public.staff_award_ballots where kind=p_kind and period_start=p_start group by nominee_id) t;
  select coalesce(jsonb_agg(jsonb_build_object('user_id',p.user_id,'display_name',p.display_name,'avatar_url',p.avatar_url,
    'department_name',coalesce(d.name,'Без отдела'),'votes',t.n) order by p.display_name,p.user_id),'[]') into v_winners
    from (select nominee_id,count(*)::integer n from public.staff_award_ballots where kind=p_kind and period_start=p_start group by nominee_id) t
    join public.profiles p on p.user_id=t.nominee_id
    left join lateral(select department_key from public.department_members where user_id=p.user_id order by created_at,department_key limit 1) m on true
    left join public.departments d on d.key=m.department_key where t.n=v_top;
  v_result:=jsonb_build_object('kind',p_kind,'period_start',p_start,'period_end',
    (p_start+case when p_kind='month' then interval '1 month' else interval '1 year' end)::date,
    'reveal_at',public._staff_award_deadline(p_kind,p_start),'total_votes',v_total,'top_votes',v_top,'winners',v_winners);
  insert into public.staff_award_results(kind,period_start,result) values(p_kind,p_start,v_result);
  return public._staff_award_portraits(v_result);
end $$;

create or replace function public._staff_awards_maintain()
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r record; v_result jsonb; k text;
begin
  -- Serialize cleanup with other cleanup requests; voting uses its own period lock.
  perform pg_advisory_xact_lock(hashtextextended('staff-award:maintenance',0));
  foreach k in array array['month','year'] loop
    perform public._staff_award_result(k,public._staff_award_latest(k));
  end loop;
  for r in select kind,period_start from (
    select kind,period_start from public.staff_award_ballots union select kind,period_start from public.staff_award_results
  ) t where period_start<public._staff_award_latest(kind) order by kind,period_start loop
    v_result:=public._staff_award_result(r.kind,r.period_start);
    insert into public.staff_award_history(kind,period_start,winners)
      select r.kind,r.period_start,jsonb_agg(jsonb_build_object('display_name',w->>'display_name'))
      from jsonb_array_elements(v_result->'winners') w having count(*)>0
      on conflict(kind,period_start) do nothing;
    delete from public.staff_award_ballots where kind=r.kind and period_start=r.period_start;
    delete from public.staff_award_results where kind=r.kind and period_start=r.period_start;
  end loop;
end $$;

create or replace function public.staff_awards_result(p_kind text,p_period_start date)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  if p_kind is null or p_kind not in ('month','year') or p_period_start is null then raise exception 'INVALID_AWARD_PERIOD'; end if;
  if p_period_start>public._staff_award_latest(p_kind) then raise exception 'AWARD_NOT_CLOSED'; end if;
  if p_period_start<>public._staff_award_latest(p_kind) then raise exception 'AWARD_RESULT_EXPIRED'; end if;
  perform public._staff_awards_maintain();
  return public._staff_award_result(p_kind,p_period_start);
end $$;

create or replace function public.staff_awards_context()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare k text; v_start date; v_end date; v_own jsonb; v_periods jsonb:='[]'; v_now timestamptz:=public._staff_award_now();
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  perform public._staff_awards_maintain();
  foreach k in array array['month','year'] loop
    v_start:=date_trunc(k,v_now at time zone 'Europe/Moscow')::date;
    v_end:=(v_start+case when k='month' then interval '1 month' else interval '1 year' end)::date;
    select jsonb_build_object('nominee_id',b.nominee_id,'display_name',p.display_name,'reason',b.reason,'changes',b.changes)
      into v_own from public.staff_award_ballots b join public.profiles p on p.user_id=b.nominee_id
      where b.voter_id=auth.uid() and b.kind=k and b.period_start=v_start;
    v_periods:=v_periods||jsonb_build_array(jsonb_build_object('kind',k,'period_start',v_start,'period_end',v_end,
      'reveal_at',public._staff_award_deadline(k,v_start),'closed',v_now>=public._staff_award_deadline(k,v_start),
      'own',v_own,'previous_result',public._staff_award_result(k,public._staff_award_latest(k))));
  end loop;
  return jsonb_build_object('server_now',v_now,'eligible',exists(select 1 from public.department_members where user_id=auth.uid()),'periods',v_periods);
end $$;

-- Preserve the existing vote contract, adding authoritative deadline enforcement.
create or replace function public.staff_awards_vote(p_kind text,p_period_start date,p_nominee_id uuid,p_reason text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_start date; v_reason text:=regexp_replace(btrim(coalesce(p_reason,'')),'[[:space:]]+',' ','g'); v_old public.staff_award_ballots%rowtype;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  if not exists(select 1 from public.department_members where user_id=auth.uid()) then raise exception 'AWARD_MEMBERSHIP_REQUIRED'; end if;
  if p_kind is null or p_kind not in ('month','year') or p_period_start is null then raise exception 'INVALID_AWARD_PERIOD'; end if;
  perform pg_advisory_xact_lock(hashtextextended('staff-award:'||p_kind||p_period_start,0));
  v_start:=date_trunc(p_kind,public._staff_award_now() at time zone 'Europe/Moscow')::date;
  if p_period_start<>v_start then raise exception 'AWARD_PERIOD_CHANGED'; end if;
  if public._staff_award_now()>=public._staff_award_deadline(p_kind,p_period_start)
    or exists(select 1 from public.staff_award_results where kind=p_kind and period_start=p_period_start) then raise exception 'AWARD_CLOSED'; end if;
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
    update public.staff_award_ballots set nominee_id=p_nominee_id,reason=v_reason,changes=changes+1,request_id=p_request_id,updated_at=public._staff_award_now()
      where voter_id=auth.uid() and kind=p_kind and period_start=v_start;
  else
    insert into public.staff_award_ballots(voter_id,kind,period_start,nominee_id,reason,request_id)
      values(auth.uid(),p_kind,v_start,p_nominee_id,v_reason,p_request_id);
  end if;
  return (select jsonb_build_object('nominee_id',b.nominee_id,'display_name',p.display_name,'reason',b.reason,'changes',b.changes)
    from public.staff_award_ballots b join public.profiles p on p.user_id=b.nominee_id where b.voter_id=auth.uid() and b.kind=p_kind and b.period_start=v_start);
end $$;

create or replace function public.staff_awards_vote_v3(p_kind text,p_period_start date,p_nominee_id uuid,p_reason text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare saved jsonb; repeated boolean;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('staff-award:'||p_kind||p_period_start,0));
  select exists(select 1 from public.staff_award_ballots where voter_id=auth.uid() and kind=p_kind and period_start=p_period_start and request_id=p_request_id) into repeated;
  saved:=public.staff_awards_vote(p_kind,p_period_start,p_nominee_id,p_reason,p_request_id);
  if not repeated then update public.staff_award_ballots set reason_public=true
    where voter_id=auth.uid() and kind=p_kind and period_start=p_period_start and request_id=p_request_id; end if;
  return saved;
end $$;

create or replace function public.staff_awards_messages(p_kind text,p_period_start date)
returns setof jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  result:=public.staff_awards_result(p_kind,p_period_start);
  return query select jsonb_build_object('text',t.reason,'nominee_name',t.name) from (
    select distinct b.reason,w->>'display_name' name from public.staff_award_ballots b
    join jsonb_array_elements(result->'winners') w on (w->>'user_id')::uuid=b.nominee_id
    where b.kind=p_kind and b.period_start=p_period_start and b.reason_public
  ) t order by md5(t.reason||t.name);
end $$;
create or replace function public.staff_awards_month_messages(p_period_start date)
returns setof jsonb language sql security definer set search_path=public,pg_temp as $$
  select * from public.staff_awards_messages('month',p_period_start)
$$;

revoke all on function public._staff_award_now(),public._staff_award_deadline(text,date),public._staff_award_latest(text),
  public._staff_award_portraits(jsonb),public._staff_award_result(text,date),public._staff_awards_maintain() from public,anon,authenticated;
revoke all on function public.staff_awards_vote_v3(text,date,uuid,text,uuid),public.staff_awards_messages(text,date) from public,anon;
grant execute on function public.staff_awards_vote_v3(text,date,uuid,text,uuid),public.staff_awards_messages(text,date) to authenticated;

-- Cleanup also runs when results are requested. Cron keeps it bounded without visitors.
do $$ begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('staff-awards-maintenance','5 9 * * *','select public._staff_awards_maintain()');
  end if;
end $$;
select public._staff_awards_maintain();
notify pgrst,'reload schema';
commit;
