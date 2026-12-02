-- Extend the existing allowed norms; do not rewrite profile values or historical snapshots.
begin;
alter table public.profiles drop constraint if exists profiles_weekly_hours_check;
alter table public.profiles add constraint profiles_weekly_hours_check
  check (weekly_hours is null or weekly_hours in (35, 36, 40));
comment on column public.profiles.weekly_hours is
  'Explicit weekly norm: 35, 36 or 40. Female Chateau profiles with NULL/40 use 36; explicit 35 takes priority.';
do $$
declare signature text; definition text;
begin
  foreach signature in array array[
    'public.validate_profile_write()',
    'public.owner_update_user_profile(uuid,text,text,text,text,text,date,numeric)',
    'public.owner_update_user_profile_v2(uuid,text,text,text,text,text,date,numeric,numeric)',
    'public.leader_update_department_user(uuid,jsonb)'
  ] loop
    if to_regprocedure(signature) is null then continue; end if;
    definition := pg_get_functiondef(to_regprocedure(signature));
    definition := replace(replace(definition, '(35, 40)', '(35, 36, 40)'), '(35,40)', '(35,36,40)');
    if position('when p_weekly_hours = 36 then 36' in definition) = 0 then
      definition := replace(definition, 'when p_weekly_hours = 35 then 35',
        'when p_weekly_hours = 35 then 35 when p_weekly_hours = 36 then 36');
    end if;
    execute definition;
  end loop;
end $$;
commit;
