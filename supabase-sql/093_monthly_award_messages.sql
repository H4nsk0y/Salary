-- Publish only monthly explanations submitted after the new publication notice.
-- Previously private ballots and all annual explanations remain private.
begin;
alter table public.staff_award_ballots add column if not exists reason_public boolean not null default false;

create or replace function public._staff_award_reset_public_reason()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin new.reason_public:=false; return new; end $$;
drop trigger if exists staff_award_reset_public_reason on public.staff_award_ballots;
create trigger staff_award_reset_public_reason before insert or update of reason,nominee_id,request_id
  on public.staff_award_ballots for each row execute function public._staff_award_reset_public_reason();

create or replace function public.staff_awards_vote_v2(p_kind text,p_period_start date,p_nominee_id uuid,p_reason text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare saved jsonb;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  saved:=public.staff_awards_vote(p_kind,p_period_start,p_nominee_id,p_reason,p_request_id);
  update public.staff_award_ballots set reason_public=(p_kind='month')
    where voter_id=auth.uid() and kind=p_kind and period_start=p_period_start and request_id=p_request_id;
  return saved;
end $$;

create or replace function public.staff_awards_month_messages(p_period_start date)
returns setof jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  result:=public._staff_award_result('month',p_period_start);
  return query select jsonb_build_object('text',t.reason,'nominee_name',t.name) from (
    select distinct b.reason,w->>'display_name' name from public.staff_award_ballots b
    join jsonb_array_elements(result->'winners') w on (w->>'user_id')::uuid=b.nominee_id
    where b.kind='month' and b.period_start=p_period_start and b.reason_public
  ) t order by md5(t.reason||t.name);
end $$;
revoke all on function public._staff_award_reset_public_reason() from public,anon,authenticated;
revoke all on function public.staff_awards_vote_v2(text,date,uuid,text,uuid),public.staff_awards_month_messages(date) from public,anon;
grant execute on function public.staff_awards_vote_v2(text,date,uuid,text,uuid),public.staff_awards_month_messages(date) to authenticated;
notify pgrst,'reload schema';
commit;
