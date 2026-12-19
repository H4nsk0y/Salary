-- Apply after 052 and 090. Old direct-write clients must refresh after this migration.
begin;

create or replace function public._save_my_timesheet_cas(
  p_year integer,p_month integer,p_payload jsonb,p_expected_payload jsonb,p_actual_only boolean
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_actor uuid:=auth.uid(); v_current jsonb; v_result jsonb; v_exists boolean; v_updated timestamptz;
begin
  if v_actor is null then raise exception 'NO_SESSION'; end if;
  if p_year is null or p_month is null or p_year<2000 or p_year>2100 or p_month<0 or p_month>11 then raise exception 'INVALID_PERIOD'; end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'INVALID_TIMESHEET_PAYLOAD'; end if;
  if p_expected_payload is not null and jsonb_typeof(p_expected_payload)<>'object' then raise exception 'INVALID_EXPECTED_VERSION'; end if;
  if not p_actual_only and not public.can_edit_timesheet(v_actor) then raise exception 'ACCESS_DENIED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(format('%s:%s:%s',v_actor,p_year,p_month),0));
  select payload into v_current from public.timesheets where user_id=v_actor and year=p_year and month=p_month for update;
  v_exists:=found;
  if v_current is distinct from p_expected_payload then raise exception 'TIMESHEET_CONFLICT'; end if;
  if p_actual_only then
    if not v_exists then raise exception 'TIMESHEET_NOT_FOUND'; end if;
    if jsonb_typeof(p_payload->'paySummary'->'actual') is distinct from 'object' then raise exception 'INVALID_ACTUAL_PAYLOAD'; end if;
    v_result:=jsonb_set(coalesce(v_current,'{}'),'{paySummary}',coalesce(v_current->'paySummary','{}')||jsonb_build_object(
      'actual',p_payload->'paySummary'->'actual','status',coalesce(p_payload->'paySummary'->>'status','draft')),true);
  else
    v_result:=p_payload||jsonb_build_object('year',p_year,'month',p_month);
  end if;
  insert into public.timesheets(user_id,year,month,payload) values(v_actor,p_year,p_month,v_result)
    on conflict(user_id,year,month) do update set payload=excluded.payload;
  select payload,updated_at into v_result,v_updated from public.timesheets where user_id=v_actor and year=p_year and month=p_month;
  return jsonb_build_object('payload',v_result,'updated_at',v_updated);
end $$;
revoke all on function public._save_my_timesheet_cas(integer,integer,jsonb,jsonb,boolean) from public,anon,authenticated;

create or replace function public.save_my_timesheet_v2(p_year integer,p_month integer,p_payload jsonb,p_expected_payload jsonb)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
  select public._save_my_timesheet_cas(p_year,p_month,p_payload,p_expected_payload,false)
$$;
create or replace function public.save_my_timesheet_actual_v2(p_year integer,p_month integer,p_payload jsonb,p_expected_payload jsonb)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
  select public._save_my_timesheet_cas(p_year,p_month,p_payload,p_expected_payload,true)
$$;
revoke all on function public.save_my_timesheet_v2(integer,integer,jsonb,jsonb) from public,anon;
revoke all on function public.save_my_timesheet_actual_v2(integer,integer,jsonb,jsonb) from public,anon;
grant execute on function public.save_my_timesheet_v2(integer,integer,jsonb,jsonb) to authenticated;
grant execute on function public.save_my_timesheet_actual_v2(integer,integer,jsonb,jsonb) to authenticated;

create or replace function public.managed_save_department_timesheets_v2(p_department_key text,p_items jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_actor uuid:=auth.uid(); v_department text:=nullif(btrim(p_department_key),''); v_item jsonb;
  v_user uuid; v_year integer; v_month integer; v_expected timestamptz; v_current timestamptz; v_current_payload jsonb;
  v_exists boolean; v_count integer; v_versions jsonb;
begin
  if v_actor is null then raise exception 'NO_SESSION'; end if;
  if v_department is null then raise exception 'DEPARTMENT_REQUIRED'; end if;
  if not public.can_edit_department(v_department) then raise exception 'ACCESS_DENIED'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'INVALID_TIMESHEET_ITEMS'; end if;
  if jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>500 then raise exception 'INVALID_TIMESHEET_ITEMS'; end if;
  for v_item in select value from jsonb_array_elements(p_items) order by value->>'user_id',value->>'year',value->>'month' loop
    if jsonb_typeof(v_item)<>'object' or not(v_item?'expected_updated_at') or not(v_item?'expected_payload') then raise exception 'INVALID_EXPECTED_VERSION'; end if;
    begin
      v_user:=(v_item->>'user_id')::uuid; v_year:=(v_item->>'year')::integer; v_month:=(v_item->>'month')::integer;
      v_expected:=nullif(btrim(v_item->>'expected_updated_at'),'')::timestamptz;
    exception when others then raise exception 'INVALID_EXPECTED_VERSION'; end;
    if v_user is null or v_year is null or v_month is null or v_year<2000 or v_year>2100 or v_month<0 or v_month>11 then raise exception 'INVALID_TIMESHEET_PERIOD'; end if;
    if not exists(select 1 from public.department_members where user_id=v_user and department_key=v_department) then raise exception 'MEMBER_NOT_FOUND'; end if;
    perform pg_advisory_xact_lock(hashtextextended(format('%s:%s:%s',v_user,v_year,v_month),0));
    select updated_at,payload into v_current,v_current_payload from public.timesheets where user_id=v_user and year=v_year and month=v_month for update;
    v_exists:=found;
    if (v_expected is null and v_exists) or (v_expected is not null and not v_exists) or v_current is distinct from v_expected then raise exception 'TIMESHEET_CONFLICT'; end if;
    if coalesce(v_current_payload,'null'::jsonb) is distinct from coalesce(v_item->'expected_payload','null'::jsonb) then raise exception 'TIMESHEET_CONFLICT'; end if;
  end loop;
  v_count:=public.managed_save_department_timesheets(v_department,p_items);
  select coalesce(jsonb_agg(jsonb_build_object('user_id',t.user_id,'updated_at',t.updated_at,'payload',t.payload)),'[]') into v_versions
    from public.timesheets t join jsonb_array_elements(p_items) item on t.user_id=(item->>'user_id')::uuid
      and t.year=(item->>'year')::integer and t.month=(item->>'month')::integer;
  return jsonb_build_object('changed_count',v_count,'versions',v_versions);
end $$;
revoke all on function public.managed_save_department_timesheets_v2(text,jsonb) from public,anon;
grant execute on function public.managed_save_department_timesheets_v2(text,jsonb) to authenticated;

-- No writer reachable by an old cached UI may bypass compare-and-swap.
revoke insert,update on public.timesheets from public,anon,authenticated;
revoke all on function public.managed_save_department_timesheets(text,jsonb) from public,anon,authenticated;
revoke all on function public.save_my_timesheet_actual(integer,integer,jsonb,text) from public,anon,authenticated;
commit;
