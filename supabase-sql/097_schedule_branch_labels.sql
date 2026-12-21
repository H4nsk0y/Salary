-- Preserve the existing authorization and result shape; add only the allowed employee's branch.
create or replace function public.list_department_shift_overview_v2(
  p_department_key text default null, p_start_date date default current_date, p_days integer default 2
)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('branch', p.branch)
    order by s.target_date, s.display_name, s.user_id), '[]'::jsonb)
  from public.list_department_shift_overview(p_department_key, p_start_date, p_days) s
  left join public.profiles p on p.user_id = s.user_id;
$$;
revoke all on function public.list_department_shift_overview_v2(text,date,integer) from public, anon, authenticated;
grant execute on function public.list_department_shift_overview_v2(text,date,integer) to authenticated;
