-- Dated, owner-only transfers. No accounts, work hours or actual payments are recreated.
begin;
create table if not exists public.employee_transfers (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  effective_on date not null,
  before_terms jsonb not null,
  after_terms jsonb not null,
  status text not null default 'scheduled' check(status in ('scheduled','applied','cancelled','blocked')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  error_code text
);
create unique index if not exists employee_transfers_pending_idx on public.employee_transfers(user_id) where status='scheduled';
create unique index if not exists employee_transfers_date_idx on public.employee_transfers(user_id,effective_on) where status in ('scheduled','applied');
create index if not exists employee_transfers_due_idx on public.employee_transfers(effective_on) where status='scheduled';
alter table public.employee_transfers enable row level security;
revoke all on public.employee_transfers from public,anon,authenticated;

create or replace function public._employee_current_terms(p_user uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('oklad',p.oklad,'position',p.position,'branch',p.branch,'gender',p.gender,
    'weekly_hours',p.weekly_hours,'hazardRate',case when lower(btrim(p.position)) in ('loader','грузчик') then .04 else 0 end,
    'department_key',(select dm.department_key from public.department_members dm where dm.user_id=p_user order by created_at limit 1))
  from public.profiles p where p.user_id=p_user;
$$;

create or replace function public._employee_pay_periods(p_user uuid,p_year integer,p_month integer,p_payload jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare first_change public.employee_transfers%rowtype; d date; last_day date; terms jsonb; previous jsonb;
  result jsonb:='[]'; period_start date; snapshot jsonb;
begin
  if p_year not between 2000 and 2100 or p_month not between 0 and 11 then raise exception 'INVALID_YEAR_MONTH'; end if;
  select * into first_change from public.employee_transfers where user_id=p_user and status in ('scheduled','applied') order by effective_on,id limit 1;
  last_day:=(make_date(p_year,p_month+1,1)+interval '1 month - 1 day')::date;
  if not found or last_day<first_change.effective_on then return '[]'; end if;
  snapshot:=p_payload->'transferMoneySnapshot';
  for d in select generate_series(make_date(p_year,p_month+1,1),last_day,interval '1 day')::date loop
    select after_terms into terms from public.employee_transfers where user_id=p_user and status in ('scheduled','applied') and effective_on<=d order by effective_on desc,id desc limit 1;
    if not found then
      terms:=first_change.before_terms;
      if coalesce(snapshot->>'okladSnapshot','') ~ '^[0-9]+([.][0-9]+)?$' and (snapshot->>'okladSnapshot')::numeric>0 then
        terms:=terms||jsonb_build_object('oklad',(snapshot->>'okladSnapshot')::numeric,
          'hazardRate',coalesce((snapshot->>'hazardRateSnapshot')::numeric,(terms->>'hazardRate')::numeric));
      end if;
    end if;
    if previous is distinct from terms then
      if previous is not null then result:=result||jsonb_build_array(previous||jsonb_build_object('from',period_start,'through',d-1)); end if;
      previous:=terms; period_start:=d;
    end if;
  end loop;
  return result||jsonb_build_array(previous||jsonb_build_object('from',period_start,'through',last_day));
end $$;

create or replace function public._stamp_employee_pay_periods()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare periods jsonb; i integer; dept text;
begin
  if exists(select 1 from public.employee_transfers where user_id=new.user_id and status in ('scheduled','applied')) then
    new.payload:=jsonb_set(coalesce(new.payload,'{}'),'{transferMoneySnapshot}',
      case when tg_op='UPDATE' then coalesce(old.payload->'transferMoneySnapshot',old.payload->'moneySnapshot','{}'::jsonb) else '{}'::jsonb end,true);
  else new.payload:=new.payload-'transferMoneySnapshot'; end if;
  periods:=public._employee_pay_periods(new.user_id,new.year,new.month,new.payload);
  if auth.uid() is not null and auth.uid()<>new.user_id and not coalesce(public.is_owner(),false) and jsonb_array_length(periods)>0 then
    for i in 0..(extract(day from (make_date(new.year,new.month+1,1)+interval '1 month - 1 day'))::integer-1) loop
      if (case when tg_op='INSERT' then
        coalesce((new.payload->'dayHours'->>i)::numeric,0)<>0 or coalesce((new.payload->'nightHours'->>i)::numeric,0)<>0
          or nullif(new.payload->'leaveType'->>i,'') is not null or nullif(new.payload->'shiftComments'->>i,'') is not null
      else (new.payload->'dayHours'->i,new.payload->'nightHours'->i,new.payload->'leaveType'->i,new.payload->'shiftComments'->i)
        is distinct from (old.payload->'dayHours'->i,old.payload->'nightHours'->i,old.payload->'leaveType'->i,old.payload->'shiftComments'->i) end) then
        select p->>'department_key' into dept from jsonb_array_elements(periods) p
          where (p->>'from')::date<=make_date(new.year,new.month+1,i+1) and (p->>'through')::date>=make_date(new.year,new.month+1,i+1);
        if dept is null or not coalesce(public.can_edit_department(dept),false) then raise exception 'TRANSFER_PERIOD_ACCESS_DENIED'; end if;
      end if;
    end loop;
  end if;
  if tg_op='UPDATE' and coalesce(old.payload->'payPeriods','[]') is distinct from periods then
    new.payload:=new.payload#-'{paySummary,calculated}';
  end if;
  if jsonb_array_length(periods)>0 then new.payload:=jsonb_set(coalesce(new.payload,'{}'),'{payPeriods}',periods,true);
  else new.payload:=new.payload-'payPeriods'; end if;
  return new;
end $$;
drop trigger if exists stamp_employee_pay_periods on public.timesheets;
create trigger stamp_employee_pay_periods before insert or update on public.timesheets for each row execute function public._stamp_employee_pay_periods();

create or replace function public._sync_employee_pay_periods(p_user uuid,p_from date)
returns void language sql security definer set search_path=public,pg_temp as $$
  update public.timesheets set payload=payload where user_id=p_user
    and make_date(year,month+1,1)>=date_trunc('month',p_from)::date;
$$;

create or replace function public.get_my_timesheet_pay_periods(p_year integer,p_month integer)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  return public._employee_pay_periods(auth.uid(),p_year,p_month,
    coalesce((select payload from public.timesheets where user_id=auth.uid() and year=p_year and month=p_month),'{}'));
end $$;

-- Protect the dated timeline from ordinary profile/department controls.
create or replace function public._protect_employee_transfer_terms()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if (auth.uid() is not null or coalesce(auth.role(),'') in ('anon','authenticated')) and exists(
    select 1 from public.employee_transfers where user_id=old.user_id and status in ('scheduled','applied')) then
    if tg_table_name='profiles' then
      if (new.oklad,new.position,new.branch,new.weekly_hours) is distinct from (old.oklad,old.position,old.branch,old.weekly_hours) then raise exception 'USE_DATED_TRANSFER'; end if;
    else raise exception 'USE_DATED_TRANSFER'; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists protect_employee_transfer_terms on public.profiles;
create trigger protect_employee_transfer_terms before update on public.profiles for each row execute function public._protect_employee_transfer_terms();
drop trigger if exists protect_employee_transfer_membership on public.department_members;
create trigger protect_employee_transfer_membership before delete or update on public.department_members for each row execute function public._protect_employee_transfer_terms();

create or replace function public.owner_schedule_employee_transfer(p_user_id uuid,p_effective_on date,p_department_key text,p_position text,p_branch text,p_oklad numeric,p_weekly_hours numeric default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare before_terms jsonb; after_terms jsonb; row public.employee_transfers%rowtype;
begin
  if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'ACCESS_DENIED'; end if;
  if p_effective_on is null or p_effective_on<=(now() at time zone 'Europe/Moscow')::date or p_effective_on>(now() at time zone 'Europe/Moscow')::date+366 then raise exception 'INVALID_TRANSFER_DATE'; end if;
  if p_oklad is null or p_oklad<=0 or p_oklad>10000000 then raise exception 'INVALID_OKLAD'; end if;
  if p_branch not in ('chateau_alvisa','alvisa_whisky','alvisa_beverage','alvisa_whisky_distillery','kin_wine_cognac_factory','contract_odyssey') or p_branch is null then raise exception 'INVALID_BRANCH'; end if;
  if p_weekly_hours is not null and p_weekly_hours not in (35,36,40) then raise exception 'INVALID_WEEKLY_HOURS'; end if;
  if not exists(select 1 from public.department_position_catalog where department_key=p_department_key and position_value=p_position and not is_leader_position) then raise exception 'INVALID_TRANSFER_POSITION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('employee-transfer:'||p_user_id::text,0));
  perform 1 from public.profiles where user_id=p_user_id for update;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  if exists(select 1 from public.profiles where user_id=p_user_id and role='owner') then raise exception 'OWNER_ACTION_DENIED'; end if;
  if exists(select 1 from public.employee_transfers where user_id=p_user_id and status='scheduled') then raise exception 'TRANSFER_ALREADY_SCHEDULED'; end if;
  before_terms:=public._employee_current_terms(p_user_id);
  if coalesce((before_terms->>'oklad')::numeric,0)<=0 then raise exception 'OLD_OKLAD_REQUIRED'; end if;
  after_terms:=before_terms||jsonb_build_object('department_key',p_department_key,'position',p_position,'branch',p_branch,'oklad',round(p_oklad,2),
    'weekly_hours',coalesce(p_weekly_hours,(before_terms->>'weekly_hours')::numeric,40),'hazardRate',case when lower(btrim(p_position)) in ('loader','грузчик') then .04 else 0 end);
  insert into public.employee_transfers(user_id,effective_on,before_terms,after_terms,created_by)
    values(p_user_id,p_effective_on,before_terms,after_terms,auth.uid()) returning * into row;
  perform public._sync_employee_pay_periods(p_user_id,p_effective_on);
  perform public._owner_write_audit(auth.uid(),p_user_id,'employee_transfer_scheduled',jsonb_build_object('transfer_id',row.id,'effective_on',p_effective_on,'before',before_terms,'after',after_terms));
  return to_jsonb(row);
end $$;

create or replace function public.owner_list_employee_transfers(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'ACCESS_DENIED'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by effective_on desc,id desc) from public.employee_transfers t where user_id=p_user_id),'[]');
end $$;

create or replace function public.owner_employee_transfer_options()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'ACCESS_DENIED'; end if;
  return jsonb_build_object('positions',coalesce((select jsonb_agg(jsonb_build_object('value',position_value,'label',label,'department_key',department_key) order by department_key,label)
    from public.department_position_catalog where not is_leader_position),'[]'));
end $$;
create or replace function public.owner_cancel_employee_transfer(p_id bigint)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare row public.employee_transfers%rowtype;
begin
  if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'ACCESS_DENIED'; end if;
  select * into row from public.employee_transfers where id=p_id;
  if not found then raise exception 'TRANSFER_NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended('employee-transfer:'||row.user_id::text,0));
  select * into row from public.employee_transfers where id=p_id for update;
  if row.status not in ('scheduled','blocked') or row.effective_on<=(now() at time zone 'Europe/Moscow')::date then raise exception 'TRANSFER_ALREADY_EFFECTIVE'; end if;
  update public.employee_transfers set status='cancelled' where id=p_id;
  perform public._sync_employee_pay_periods(row.user_id,row.effective_on);
  perform public._owner_write_audit(auth.uid(),row.user_id,'employee_transfer_cancelled',jsonb_build_object('transfer_id',row.id));
end $$;

create or replace function public.apply_due_employee_transfers()
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.employee_transfers%rowtype; n integer:=0;
begin
  -- This service/cron entry point must not inherit an end user's JWT context.
  if auth.uid() is not null or coalesce(auth.role(),'') in ('anon','authenticated') then raise exception 'SERVICE_ONLY'; end if;
  for r in select * from public.employee_transfers where status='scheduled' and effective_on<=(now() at time zone 'Europe/Moscow')::date order by effective_on,id limit 500 loop
    perform pg_advisory_xact_lock(hashtextextended('employee-transfer:'||r.user_id::text,0));
    select * into r from public.employee_transfers where id=r.id and status='scheduled' for update skip locked;
    if not found then continue; end if;
    if public._employee_current_terms(r.user_id) is distinct from r.before_terms then
      update public.employee_transfers set status='blocked',error_code='PROFILE_CHANGED' where id=r.id;
      perform public._sync_employee_pay_periods(r.user_id,r.effective_on);
      continue;
    end if;
    update public.profiles set position=r.after_terms->>'position',branch=r.after_terms->>'branch',oklad=(r.after_terms->>'oklad')::numeric,
      weekly_hours=(r.after_terms->>'weekly_hours')::numeric where user_id=r.user_id;
    delete from public.department_members where user_id=r.user_id;
    delete from public.department_editors where user_id=r.user_id and department_key<>r.after_terms->>'department_key';
    insert into public.department_members(user_id,department_key) values(r.user_id,r.after_terms->>'department_key');
    update public.employee_transfers set status='applied',applied_at=now() where id=r.id;
    perform public._owner_write_audit(r.created_by,r.user_id,'employee_transfer_applied',jsonb_build_object('transfer_id',r.id,'effective_on',r.effective_on,'before',r.before_terms,'after',r.after_terms));
    n:=n+1;
  end loop;
  return n;
end $$;

do $$ begin
  if to_regprocedure('public._get_my_app_context_before_transfers()') is null then
    alter function public.get_my_app_context() rename to _get_my_app_context_before_transfers;
  end if;
end $$;
create or replace function public.get_my_app_context()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare ctx jsonb;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  ctx:=public._get_my_app_context_before_transfers();
  return jsonb_set(ctx,'{profile,has_salary_periods}',to_jsonb(exists(select 1 from public.employee_transfers where user_id=auth.uid() and status in ('scheduled','applied'))),true);
end $$;

revoke all on function public._employee_current_terms(uuid),public._employee_pay_periods(uuid,integer,integer,jsonb),public._stamp_employee_pay_periods(),
  public._sync_employee_pay_periods(uuid,date),public._protect_employee_transfer_terms(),public._get_my_app_context_before_transfers(),public.apply_due_employee_transfers() from public,anon,authenticated;
revoke all on function public.owner_schedule_employee_transfer(uuid,date,text,text,text,numeric,numeric),public.owner_list_employee_transfers(uuid),
  public.owner_cancel_employee_transfer(bigint),public.owner_employee_transfer_options(),public.get_my_timesheet_pay_periods(integer,integer),public.get_my_app_context() from public,anon;
grant execute on function public.owner_schedule_employee_transfer(uuid,date,text,text,text,numeric,numeric),public.owner_list_employee_transfers(uuid),
  public.owner_cancel_employee_transfer(bigint),public.owner_employee_transfer_options(),public.get_my_timesheet_pay_periods(integer,integer),public.get_my_app_context() to authenticated;
grant execute on function public.apply_due_employee_transfers() to service_role;
do $$ declare j bigint; begin
  if to_regclass('cron.job') is null then raise notice 'DATED_TRANSFERS_REQUIRE_PG_CRON'; return; end if;
  for j in select jobid from cron.job where jobname='alvisa-employee-transfers' loop perform cron.unschedule(j); end loop;
  perform cron.schedule('alvisa-employee-transfers','* * * * *','select public.apply_due_employee_transfers();');
end $$;
notify pgrst,'reload schema';
commit;
