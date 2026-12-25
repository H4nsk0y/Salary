-- Apply after 094. Candidate proposals never create or modify a ballot.
begin;
lock table public.staff_award_ballots in share row exclusive mode;
-- Keep the before/after fingerprint transaction-local, without creating any table.
do $$ begin
  perform set_config('alvisa.award_ballot_guard',(
    select jsonb_build_object('n',count(*),'digest',md5(coalesce(string_agg(to_jsonb(b)::text,E'\n' order by voter_id,kind,period_start),'')))::text
    from public.staff_award_ballots b),true);
end $$;
create table if not exists public.staff_award_nominees (
  id uuid primary key default gen_random_uuid(),
  profile_user_id uuid unique references public.profiles(user_id) on delete cascade,
  display_name text,
  department_key text references public.departments(key),
  created_at timestamptz not null default now(),
  check ((profile_user_id is not null and id=profile_user_id and display_name is null and department_key is null)
    or (profile_user_id is null and display_name is not null and char_length(btrim(display_name)) between 5 and 200 and department_key is not null))
);
insert into public.staff_award_nominees(id,profile_user_id) select user_id,user_id from public.profiles on conflict do nothing;
alter table public.staff_award_nominees enable row level security;
revoke all on public.staff_award_nominees from public,anon,authenticated;

create or replace function public._staff_award_register_profile()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.staff_award_nominees(id,profile_user_id) values(new.user_id,new.user_id) on conflict do nothing;
  return new;
end $$;
-- Replace only the schema hooks; no profiles or ballots are deleted.
drop trigger if exists staff_award_register_profile on public.profiles;
create trigger staff_award_register_profile after insert on public.profiles for each row execute function public._staff_award_register_profile();
alter table public.staff_award_ballots drop constraint if exists staff_award_ballots_nominee_id_fkey;
alter table public.staff_award_ballots add constraint staff_award_ballots_nominee_id_fkey
  foreign key(nominee_id) references public.staff_award_nominees(id) on delete cascade;

create table if not exists public.staff_award_proposals (
  id uuid primary key default gen_random_uuid(),
  proposed_by uuid not null references auth.users(id) on delete cascade,
  display_name text not null check(char_length(display_name) between 5 and 200),
  department_key text not null references public.departments(key),
  request_id uuid not null,
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  nominee_id uuid references public.staff_award_nominees(id) on delete set null,
  review_note text not null default '' check(char_length(review_note)<=1000),
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique(proposed_by,request_id)
);
create index if not exists staff_award_proposals_pending_idx on public.staff_award_proposals(status,created_at);
create index if not exists staff_award_proposals_author_idx on public.staff_award_proposals(proposed_by,created_at desc);
alter table public.staff_award_proposals enable row level security;
revoke all on public.staff_award_proposals from public,anon,authenticated;

create or replace function public._staff_award_candidate_rows()
returns table(user_id uuid,display_name text,avatar_url text,"position" text,department_key text,department_name text)
language sql stable security definer set search_path=public,pg_temp as $$
  select n.id,coalesce(p.display_name,n.display_name),p.avatar_url,
    case when n.profile_user_id is null then '' else coalesce(c.label,p.position) end,
    d.key,coalesce(d.name,'Без отдела')
  from public.staff_award_nominees n left join public.profiles p on p.user_id=n.profile_user_id
  left join lateral(select m.department_key from public.department_members m where m.user_id=p.user_id order by m.created_at,m.department_key limit 1) m on true
  left join public.departments d on d.key=coalesce(m.department_key,n.department_key)
  left join public.department_position_catalog c on c.department_key=d.key and c.position_value=p.position
  where nullif(btrim(coalesce(p.display_name,n.display_name)),'') is not null
$$;

create or replace function public._staff_award_is_self(p_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select p_id=auth.uid() or exists(
    select 1 from public.staff_award_nominees n join public.profiles p on p.user_id=auth.uid()
    where n.id=p_id and n.profile_user_id is null
      and regexp_replace(lower(replace(btrim(n.display_name),'ё','е')),'[[:space:]]+',' ','g')
        =regexp_replace(lower(replace(btrim(p.display_name),'ё','е')),'[[:space:]]+',' ','g'))
$$;

create or replace function public.staff_awards_candidates()
returns setof jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  return query select to_jsonb(c) from public._staff_award_candidate_rows() c
    where not public._staff_award_is_self(c.user_id) and c.department_key is not null order by c.department_name,c.display_name,c.user_id;
end $$;

create or replace function public.staff_awards_proposal_context()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  return jsonb_build_object('departments',(select coalesce(jsonb_agg(jsonb_build_object('key',key,'name',name) order by name),'[]') from public.departments),
    'candidates',case when public.is_owner() then (select coalesce(jsonb_agg(to_jsonb(c) order by c.department_name,c.display_name),'[]') from public._staff_award_candidate_rows() c where c.department_key is not null) else '[]'::jsonb end,
    'proposals',(select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc),'[]') from (
      select r.id,r.display_name,r.department_key,d.name department_name,r.status,r.nominee_id,r.review_note,r.created_at,
        c.display_name approved_name,c.department_name approved_department_name
      from public.staff_award_proposals r join public.departments d on d.key=r.department_key
      left join public._staff_award_candidate_rows() c on c.user_id=r.nominee_id
      where r.proposed_by=auth.uid() order by r.created_at desc limit 50) t));
end $$;

create or replace function public.staff_awards_propose(p_name text,p_department_key text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_name text:=regexp_replace(btrim(coalesce(p_name,'')),'[[:space:]]+',' ','g'); r public.staff_award_proposals%rowtype;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  if not exists(select 1 from public.department_members where user_id=auth.uid()) then raise exception 'AWARD_MEMBERSHIP_REQUIRED'; end if;
  if char_length(v_name) not between 5 and 200 or array_length(string_to_array(v_name,' '),1)<2 or p_request_id is null then raise exception 'AWARD_PROPOSAL_NAME_REQUIRED'; end if;
  if not exists(select 1 from public.departments where key=p_department_key) then raise exception 'AWARD_DEPARTMENT_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('staff-award:proposal:'||auth.uid(),0));
  select * into r from public.staff_award_proposals where proposed_by=auth.uid() and request_id=p_request_id;
  if found then
    if r.display_name<>v_name or r.department_key<>p_department_key then raise exception 'AWARD_REQUEST_CONFLICT'; end if;
    return jsonb_build_object('id',r.id,'status',r.status);
  end if;
  if exists(select 1 from public._staff_award_candidate_rows() c where c.department_key=p_department_key and lower(c.display_name)=lower(v_name)) then raise exception 'AWARD_CANDIDATE_EXISTS'; end if;
  select * into r from public.staff_award_proposals where proposed_by=auth.uid() and status='pending'
    and department_key=p_department_key and lower(display_name)=lower(v_name);
  if found then return jsonb_build_object('id',r.id,'status',r.status); end if;
  if (select count(*) from public.staff_award_proposals where proposed_by=auth.uid() and status='pending')>=5
    or (select count(*) from public.staff_award_proposals where proposed_by=auth.uid() and created_at>clock_timestamp()-interval '1 day')>=20 then raise exception 'AWARD_PROPOSAL_LIMIT'; end if;
  insert into public.staff_award_proposals(proposed_by,display_name,department_key,request_id)
    values(auth.uid(),v_name,p_department_key,p_request_id) returning * into r;
  return jsonb_build_object('id',r.id,'status',r.status);
end $$;

create or replace function public.owner_staff_award_proposals()
returns setof jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'OWNER_REQUIRED'; end if;
  return query select jsonb_build_object('id',r.id,'display_name',r.display_name,'department_key',r.department_key,
    'department_name',d.name,'proposed_by_name',p.display_name,'status',r.status,'created_at',r.created_at)
    from public.staff_award_proposals r join public.departments d on d.key=r.department_key
    left join public.profiles p on p.user_id=r.proposed_by where r.status='pending' order by r.created_at,r.id limit 100;
end $$;

create or replace function public.owner_review_staff_award_proposal(p_id uuid,p_decision text,p_name text,p_department_key text,p_nominee_id uuid default null,p_note text default '')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.staff_award_proposals%rowtype; v_id uuid; v_name text:=regexp_replace(btrim(coalesce(p_name,'')),'[[:space:]]+',' ','g');
begin
  if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'OWNER_REQUIRED'; end if;
  if p_decision is null or p_decision not in ('approved','rejected') or char_length(coalesce(p_note,''))>1000 then raise exception 'AWARD_INVALID_REVIEW'; end if;
  -- Serialize approvals so concurrent proposals can never create identical candidates.
  perform pg_advisory_xact_lock(hashtextextended('staff-award:candidate-review',0));
  select * into r from public.staff_award_proposals where id=p_id for update;
  if not found then raise exception 'AWARD_PROPOSAL_NOT_FOUND'; end if;
  if r.status<>'pending' then
    if r.status<>p_decision then raise exception 'AWARD_PROPOSAL_REVIEWED'; end if;
    return jsonb_build_object('id',r.id,'status',r.status,'nominee_id',r.nominee_id);
  end if;
  if p_decision='approved' then
    if p_nominee_id is not null then
      select c.user_id into v_id from public._staff_award_candidate_rows() c where c.user_id=p_nominee_id and c.department_key is not null;
      if v_id is null then raise exception 'NOMINEE_NOT_FOUND'; end if;
    else
      if char_length(v_name) not between 5 and 200 or array_length(string_to_array(v_name,' '),1)<2 then raise exception 'AWARD_PROPOSAL_NAME_REQUIRED'; end if;
      if not exists(select 1 from public.departments where key=p_department_key) then raise exception 'AWARD_DEPARTMENT_REQUIRED'; end if;
      select c.user_id into v_id from public._staff_award_candidate_rows() c where c.department_key=p_department_key and lower(c.display_name)=lower(v_name) order by c.user_id limit 1;
      if v_id is null then
        insert into public.staff_award_nominees(display_name,department_key) values(v_name,p_department_key) returning id into v_id;
      end if;
    end if;
  end if;
  update public.staff_award_proposals set status=p_decision,nominee_id=v_id,review_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=clock_timestamp() where id=r.id;
  return jsonb_build_object('id',r.id,'status',p_decision,'nominee_id',v_id);
end $$;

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
  select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('votes',t.n) order by c.display_name,c.user_id),'[]') into v_winners
    from (select nominee_id,count(*)::integer n from public.staff_award_ballots where kind=p_kind and period_start=p_start group by nominee_id) t
    join public._staff_award_candidate_rows() c on c.user_id=t.nominee_id where t.n=v_top;
  v_result:=jsonb_build_object('kind',p_kind,'period_start',p_start,'period_end',
    (p_start+case when p_kind='month' then interval '1 month' else interval '1 year' end)::date,
    'reveal_at',public._staff_award_deadline(p_kind,p_start),'total_votes',v_total,'top_votes',v_top,'winners',v_winners);
  insert into public.staff_award_results(kind,period_start,result) values(p_kind,p_start,v_result);
  return public._staff_award_portraits(v_result);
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
    select jsonb_build_object('nominee_id',b.nominee_id,'display_name',c.display_name,'reason',b.reason,'changes',b.changes)
      into v_own from public.staff_award_ballots b join public._staff_award_candidate_rows() c on c.user_id=b.nominee_id
      where b.voter_id=auth.uid() and b.kind=k and b.period_start=v_start;
    v_periods:=v_periods||jsonb_build_array(jsonb_build_object('kind',k,'period_start',v_start,'period_end',v_end,
      'reveal_at',public._staff_award_deadline(k,v_start),'closed',v_now>=public._staff_award_deadline(k,v_start),
      'own',v_own,'previous_result',public._staff_award_result(k,public._staff_award_latest(k))));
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
  v_start:=date_trunc(p_kind,public._staff_award_now() at time zone 'Europe/Moscow')::date;
  if p_period_start<>v_start then raise exception 'AWARD_PERIOD_CHANGED'; end if;
  if public._staff_award_now()>=public._staff_award_deadline(p_kind,p_period_start)
    or exists(select 1 from public.staff_award_results where kind=p_kind and period_start=p_period_start) then raise exception 'AWARD_CLOSED'; end if;
  if char_length(v_reason) not between 30 and 2000 or p_request_id is null then raise exception 'AWARD_REASON_REQUIRED'; end if;
  if public._staff_award_is_self(p_nominee_id) then raise exception 'SELF_VOTE_DENIED'; end if;
  if not exists(select 1 from public._staff_award_candidate_rows() c where c.user_id=p_nominee_id and c.department_key is not null) then raise exception 'NOMINEE_NOT_FOUND'; end if;
  select * into v_old from public.staff_award_ballots where voter_id=auth.uid() and kind=p_kind and period_start=v_start for update;
  if found then
    if v_old.request_id=p_request_id then
      if v_old.nominee_id=p_nominee_id and v_old.reason=v_reason then
        return jsonb_build_object('nominee_id',v_old.nominee_id,'reason',v_old.reason,'changes',v_old.changes,'display_name',(select display_name from public._staff_award_candidate_rows() where user_id=v_old.nominee_id));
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
  return (select jsonb_build_object('nominee_id',b.nominee_id,'display_name',c.display_name,'reason',b.reason,'changes',b.changes)
    from public.staff_award_ballots b join public._staff_award_candidate_rows() c on c.user_id=b.nominee_id where b.voter_id=auth.uid() and b.kind=p_kind and b.period_start=v_start);
end $$;

revoke all on function public._staff_award_register_profile(),public._staff_award_candidate_rows(),public._staff_award_is_self(uuid),public._staff_award_result(text,date) from public,anon,authenticated;
revoke all on function public.staff_awards_proposal_context(),public.staff_awards_propose(text,text,uuid),public.owner_staff_award_proposals(),public.owner_review_staff_award_proposal(uuid,text,text,text,uuid,text) from public,anon;
grant execute on function public.staff_awards_proposal_context(),public.staff_awards_propose(text,text,uuid),public.owner_staff_award_proposals(),public.owner_review_staff_award_proposal(uuid,text,text,text,uuid,text) to authenticated;
do $$
declare v_expected jsonb:=current_setting('alvisa.award_ballot_guard',true)::jsonb; v_actual jsonb;
begin
  select jsonb_build_object('n',count(*),'digest',md5(coalesce(string_agg(to_jsonb(b)::text,E'\n' order by voter_id,kind,period_start),'')))
    into v_actual from public.staff_award_ballots b;
  if v_expected is null or v_expected<>v_actual then raise exception 'AWARD_MIGRATION_BALLOTS_CHANGED'; end if;
end $$;
notify pgrst,'reload schema';
commit;
