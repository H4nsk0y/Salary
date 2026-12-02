begin;
create or replace function public.set_department_member_order(p_department_key text, p_user_ids uuid[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_key text := nullif(btrim(p_department_key), ''); v_count integer; v_unique integer;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  if v_key is null or not public.can_edit_department(v_key) then raise exception 'ACCESS_DENIED'; end if;
  if p_user_ids is null or cardinality(p_user_ids) < 1 then raise exception 'USER_IDS_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('member-order:' || v_key, 0));
  select count(*), count(distinct id) into v_count, v_unique from unnest(p_user_ids) id;
  if v_count <> v_unique then raise exception 'DUPLICATE_USER_IDS'; end if;
  if exists (select 1 from unnest(p_user_ids) id where id is null or not exists (
    select 1 from public.department_members dm where dm.department_key = v_key and dm.user_id = id
  )) then raise exception 'MEMBER_ORDER_MISMATCH'; end if;
  -- Hidden/incomplete profiles keep their slots; only requested members exchange places.
  with ordered as (
    select dm.user_id, row_number() over(order by dm.sort_order nulls last, dm.created_at, dm.user_id) slot
    from public.department_members dm where dm.department_key = v_key
  ), visible_slots as (
    select slot, row_number() over(order by slot) ordinal from ordered where user_id = any(p_user_ids)
  ), requested as (
    select id, ordinality from unnest(p_user_ids) with ordinality r(id, ordinality)
  ), replacement as (
    select requested.id user_id, visible_slots.slot from requested join visible_slots on visible_slots.ordinal = requested.ordinality
    union all select user_id, slot from ordered where not (user_id = any(p_user_ids))
  )
  update public.department_members dm set sort_order = (replacement.slot * 10)::integer
  from replacement where dm.department_key = v_key and dm.user_id = replacement.user_id;
end $$;
revoke all on function public.set_department_member_order(text,uuid[]) from public, anon;
grant execute on function public.set_department_member_order(text,uuid[]) to authenticated;

create or replace function public.managed_list_department_candidates(p_department_key text, p_query text default '')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.can_edit_department(p_department_key) then raise exception 'ACCESS_DENIED'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'display_name', p.display_name,
      'position', p.position, 'branch', p.branch) order by p.display_name, p.user_id)
    from (select p.user_id, p.display_name, p.position, p.branch from public.profiles p
      where p.role = 'user'
        and not exists (select 1 from public.department_members dm where dm.user_id = p.user_id)
        and not exists (select 1 from public.department_editors de where de.user_id = p.user_id)
        and exists (select 1 from public.department_position_catalog c where c.department_key = p_department_key
          and (c.position_value = p.position or c.label = p.position))
        and (nullif(btrim(p_query),'') is null or strpos(lower(coalesce(p.display_name,'') || ' ' || coalesce(p.position,'')), lower(left(btrim(p_query),120))) > 0
          or exists(select 1 from public.department_position_catalog c where c.department_key=p_department_key
            and (c.position_value=p.position or c.label=p.position) and strpos(lower(c.label),lower(left(btrim(p_query),120)))>0))
      order by p.display_name, p.user_id limit 100) p), '[]'::jsonb);
end $$;
create or replace function public.managed_add_department_candidate(p_department_key text, p_user_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_profile public.profiles%rowtype;
begin
  if auth.uid() is null or not public.can_edit_department(p_department_key) then raise exception 'ACCESS_DENIED'; end if;
  if p_user_id is null then raise exception 'USER_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('department-candidate:' || p_user_id::text, 0));
  select * into v_profile from public.profiles where user_id = p_user_id for update;
  if not found or v_profile.role <> 'user' then raise exception 'CANDIDATE_NOT_AVAILABLE'; end if;
  if exists (select 1 from public.department_members dm where dm.user_id = p_user_id)
    or exists (select 1 from public.department_editors de where de.user_id = p_user_id) then raise exception 'CANDIDATE_ALREADY_ASSIGNED'; end if;
  if not exists (select 1 from public.department_position_catalog c where c.department_key = p_department_key
    and (c.position_value = v_profile.position or c.label = v_profile.position)) then raise exception 'CANDIDATE_POSITION_MISMATCH'; end if;
  insert into public.department_members(department_key,user_id) values(p_department_key,p_user_id);
  insert into public.owner_audit_log(actor_user_id,target_user_id,action,details)
    values(auth.uid(),p_user_id,'department_member_added',jsonb_build_object('department_key',p_department_key,'source','department_editor'));
end $$;
revoke all on function public.managed_list_department_candidates(text,text), public.managed_add_department_candidate(text,uuid) from public, anon;
grant execute on function public.managed_list_department_candidates(text,text), public.managed_add_department_candidate(text,uuid) to authenticated;
commit;
