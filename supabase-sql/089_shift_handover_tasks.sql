-- Requires 032, 034 and the existing shift-hours helpers.
-- Redeploy send-push-notifications and send-shift-checklist-reminders after applying.
begin;

alter table public.shift_checklists add column if not exists shift_starts_at timestamptz;
alter table public.shift_checklists add column if not exists shift_ends_at timestamptz;
alter table public.shift_checklists add column if not exists auto_completed boolean not null default false;
create index if not exists shift_checklists_auto_finish_idx on public.shift_checklists(shift_ends_at) where status='active';

create table if not exists public.shift_handover_messages (
  id bigint generated always as identity primary key,
  sender_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  department_key text not null references public.departments(key) on delete cascade,
  branch text,
  position_key text,
  tasks jsonb not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  unique(sender_id,request_id),
  check(jsonb_typeof(tasks)='array' and jsonb_array_length(tasks)<=20),
  check(char_length(note)<=4000)
);
create table if not exists public.shift_handover_receipts (
  id bigint generated always as identity primary key,
  message_id bigint not null references public.shift_handover_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  accepted_at timestamptz,
  checklist_id bigint references public.shift_checklists(id) on delete set null,
  unique(message_id,user_id),
  check(ends_at>starts_at)
);
create index if not exists shift_handover_receipts_user_idx on public.shift_handover_receipts(user_id,ends_at);
create index if not exists shift_handover_receipts_expiry_idx on public.shift_handover_receipts(ends_at);
alter table public.shift_handover_messages enable row level security;
alter table public.shift_handover_receipts enable row level security;
revoke all on public.shift_handover_messages,public.shift_handover_receipts from public,anon,authenticated;

create or replace function public._checklist_position_key(p_position text,p_department text)
returns text language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce((select c.position_value from public.department_position_catalog c
    where c.department_key=p_department and (c.position_value=p_position or c.label=p_position)
    order by c.position_value limit 1),nullif(lower(btrim(p_position)),''));
$$;

-- The date of the start, not today's date, identifies a night across midnight.
create or replace function public._checklist_shift_window(p_user uuid,p_at timestamptz,p_next boolean default false)
returns table(starts_at timestamptz,ends_at timestamptz)
language sql stable security definer set search_path=public,pg_temp as $$
  with shifts as (
    select (d::date+case when h.night_hours=0 then time '08:00' else time '20:00' end) at time zone 'Europe/Moscow' s,
      (d::date+case when h.night_hours=0 then 0 else 1 end+
        case when h.night_hours=0 then case when h.day_hours<=8 then time '17:00' else time '20:00' end else time '08:00' end)
        at time zone 'Europe/Moscow' e
    from generate_series((p_at at time zone 'Europe/Moscow')::date-1,
      (p_at at time zone 'Europe/Moscow')::date+3,interval '1 day') d
    cross join lateral public.shift_hours_on_date(p_user,d::date) h
    where h.leave_code is null and ((h.night_hours=0 and h.day_hours in (7,7.2,8,10,11))
      or (((h.day_hours=2 and h.night_hours=2) or (h.day_hours in (3,4) and h.night_hours=7))
        and exists(select 1 from public.shift_hours_on_date(p_user,d::date+1) tail
          where tail.leave_code is null and ((tail.day_hours in (1,2) and tail.night_hours=5)
            or (tail.day_hours in (3,4) and tail.night_hours=7)))))
  )
  select s,e from shifts where case when p_next then s>=p_at else s<=p_at and e>p_at end
  order by s limit 1;
$$;

create or replace function public._checklist_handover_targets(p_sender uuid,p_department text,p_end timestamptz)
returns table(user_id uuid,starts_at timestamptz,ends_at timestamptz)
language sql stable security definer set search_path=public,pg_temp as $$
  with candidates as (
    select distinct m.user_id,w.starts_at,w.ends_at
    from public.department_members m join public.profiles p on p.user_id=m.user_id
    join public.profiles sender on sender.user_id=p_sender
    cross join lateral public._checklist_shift_window(m.user_id,p_end,true) w
    where m.department_key=p_department and m.user_id<>p_sender
      and not public.is_shift_handover_manager_position(p.position)
      and not exists(select 1 from public.department_editors e where e.user_id=m.user_id and e.department_key=p_department and e.is_leader)
      and (p_department='egais' or (nullif(btrim(sender.branch),'') is not null
        and lower(btrim(p.branch))=lower(btrim(sender.branch))
        and public._checklist_position_key(p.position,p_department)=public._checklist_position_key(sender.position,p_department)))
      and w.starts_at<=p_end+interval '36 hours'
  ) select * from candidates where candidates.starts_at=(select min(c.starts_at) from candidates c);
$$;

create or replace function public._checklist_receipt_allowed(p_message bigint,p_user uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.shift_handover_messages m
    join public.department_members dm on dm.department_key=m.department_key and dm.user_id=p_user
    join public.profiles p on p.user_id=p_user
    join public.shift_handover_receipts r on r.message_id=m.id and r.user_id=p_user
    cross join lateral public._checklist_shift_window(p_user,r.starts_at) w
    where m.id=p_message and w.starts_at=r.starts_at and w.ends_at=r.ends_at and (m.department_key='egais' or
      (lower(btrim(p.branch))=lower(btrim(m.branch)) and public._checklist_position_key(p.position,m.department_key)=m.position_key)));
$$;

create or replace function public._complete_shift_checklist(p_id bigint,p_auto boolean default false)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.shift_checklists%rowtype; n integer; done integer; recipients integer:=0;
begin
  select * into r from public.shift_checklists where id=p_id for update;
  if not found then raise exception 'CHECKLIST_NOT_FOUND'; end if;
  if r.status='completed' then return to_jsonb(r)||jsonb_build_object('handover_recipients',0); end if;
  select count(*),count(*) filter(where value->>'done'='true') into n,done from jsonb_array_elements(r.items);
  update public.shift_checklists set status='completed',completed_at=case when p_auto then r.shift_ends_at else now() end,
    completed_count=done,total_count=n,completion_percent=case when n>0 then round(done*100.0/n)::integer else 0 end,
    auto_completed=p_auto,reminders_enabled=false,next_reminder_at=null where id=p_id returning * into r;
  if r.shift_ends_at is not null and r.shift_ends_at>now()-interval '2 hours' then
    insert into public.user_notifications(user_id,actor_user_id,department_key,type,title,body,url,expires_at)
      select t.user_id,r.user_id,r.department_key,'shift_handover_ready','Смена передана',
        'Коллега сдал смену. Проверьте чек-лист и передачу по смене.','checklist.html',t.ends_at
      from public._checklist_handover_targets(r.user_id,r.department_key,r.shift_ends_at) t;
    get diagnostics recipients=row_count;
  end if;
  return to_jsonb(r)||jsonb_build_object('handover_recipients',recipients);
end $$;

create or replace function public._complete_due_shift_checklists(p_user uuid default null)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare r record; n integer:=0;
begin
  for r in select id from public.shift_checklists where status='active' and shift_ends_at<=now()
    and (p_user is null or user_id=p_user) order by shift_ends_at limit 500 for update skip locked
  loop perform public._complete_shift_checklist(r.id,true); n:=n+1; end loop;
  return n;
end $$;

create or replace function public._bind_checklist_shift()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare w record;
begin
  if tg_op='INSERT' and new.status='active' and new.shift_ends_at is null then
    select * into w from public._checklist_shift_window(new.user_id,new.started_at);
    if not found then
      select * into w from public._checklist_shift_window(new.user_id,new.started_at,true)
        where starts_at<=new.started_at+interval '2 hours';
    end if;
    if found then new.shift_starts_at:=w.starts_at; new.shift_ends_at:=w.ends_at; end if;
  end if;
  if tg_op='UPDATE' and old.status='active' and new.status='active' and old.shift_ends_at<=now() then
    raise exception 'SHIFT_ENDED';
  end if;
  return new;
end $$;
drop trigger if exists bind_checklist_shift on public.shift_checklists;
create trigger bind_checklist_shift before insert or update on public.shift_checklists
for each row execute function public._bind_checklist_shift();

-- Preserve the existing start RPC body, but serialize it with task acceptance.
do $$ begin
  if to_regprocedure('public._start_my_shift_checklist_legacy(jsonb,boolean)') is null then
    alter function public.start_my_shift_checklist(jsonb,boolean) rename to _start_my_shift_checklist_legacy;
  end if;
end $$;
create or replace function public.start_my_shift_checklist(p_items jsonb,p_reminders_enabled boolean default true)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('shift-checklist:'||auth.uid()::text,0));
  perform public._complete_due_shift_checklists(auth.uid());
  r:=public._start_my_shift_checklist_legacy(p_items,p_reminders_enabled);
  return (select to_jsonb(c) from public.shift_checklists c where c.id=(r->>'id')::bigint);
end $$;

create or replace function public.finish_my_shift_checklist(p_checklist_id bigint)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  if not exists(select 1 from public.shift_checklists where id=p_checklist_id and user_id=auth.uid()) then
    raise exception 'CHECKLIST_NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended('shift-checklist:'||auth.uid()::text,0));
  return public._complete_shift_checklist(p_checklist_id,exists(select 1 from public.shift_checklists where id=p_checklist_id and shift_ends_at<=now()));
end $$;

create or replace function public.get_my_shift_checklist_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  perform public._complete_due_shift_checklists(auth.uid());
  return jsonb_build_object('active',(select to_jsonb(c) from public.shift_checklists c where c.user_id=auth.uid() and status='active' limit 1),
    'latest_completed',(select to_jsonb(c) from public.shift_checklists c where c.user_id=auth.uid() and status='completed' order by completed_at desc,id desc limit 1));
end $$;

create or replace function public.get_my_shift_handovers()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare dept text; w record;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  select department_key into dept from public.department_members where user_id=auth.uid() order by created_at limit 1;
  select * into w from public._checklist_shift_window(auth.uid(),now());
  return jsonb_build_object('can_send',dept is not null and w.ends_at is not null,'shift_ends_at',w.ends_at,
    'incoming',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'sender_name',p.display_name,'tasks',m.tasks,'note',m.note,
      'starts_at',r.starts_at,'ends_at',r.ends_at,'accepted_at',r.accepted_at) order by m.created_at,r.id)
    from public.shift_handover_receipts r join public.shift_handover_messages m on m.id=r.message_id
      join public.profiles p on p.user_id=m.sender_id
    where r.user_id=auth.uid() and r.ends_at>now() and public._checklist_receipt_allowed(m.id,auth.uid())), '[]'::jsonb));
end $$;

create or replace function public.send_my_shift_handover(p_request_id uuid,p_tasks jsonb,p_note text default '')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare dept text; w record; msg bigint; n integer; task jsonb; prof public.profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('send-handover:'||auth.uid()::text,0));
  select id into msg from public.shift_handover_messages where sender_id=auth.uid() and request_id=p_request_id;
  if found then return jsonb_build_object('id',msg,'recipients',(select count(*) from public.shift_handover_receipts where message_id=msg)); end if;
  if p_request_id is null or p_tasks is null or jsonb_typeof(p_tasks)<>'array' then raise exception 'INVALID_HANDOVER'; end if;
  if jsonb_array_length(p_tasks)>20 or char_length(coalesce(p_note,''))>4000 or
    (jsonb_array_length(p_tasks)=0 and nullif(btrim(p_note),'') is null) then raise exception 'INVALID_HANDOVER'; end if;
  for task in select value from jsonb_array_elements(p_tasks) loop
    if jsonb_typeof(task)<>'string' or char_length(btrim(task#>>'{}')) not between 1 and 160 then raise exception 'INVALID_HANDOVER'; end if;
  end loop;
  if (select count(*) from public.shift_handover_messages where sender_id=auth.uid() and created_at>now()-interval '1 hour')>=10 then raise exception 'HANDOVER_RATE_LIMIT'; end if;
  select department_key into dept from public.department_members where user_id=auth.uid() order by created_at limit 1;
  select * into w from public._checklist_shift_window(auth.uid(),now());
  if dept is null or w.ends_at is null then raise exception 'HANDOVER_NO_CURRENT_SHIFT'; end if;
  select * into prof from public.profiles where user_id=auth.uid();
  insert into public.shift_handover_messages(sender_id,request_id,department_key,branch,position_key,tasks,note)
    values(auth.uid(),p_request_id,dept,prof.branch,public._checklist_position_key(prof.position,dept),p_tasks,coalesce(btrim(p_note),'')) returning id into msg;
  insert into public.shift_handover_receipts(message_id,user_id,starts_at,ends_at)
    select msg,t.user_id,t.starts_at,t.ends_at from public._checklist_handover_targets(auth.uid(),dept,w.ends_at) t;
  get diagnostics n=row_count;
  if n=0 then raise exception 'HANDOVER_NO_RECIPIENTS'; end if;
  insert into public.user_notifications(user_id,actor_user_id,department_key,type,title,body,url,expires_at)
    select r.user_id,auth.uid(),dept,'shift_handover_ready','Передача по смене',
      case when jsonb_array_length(p_tasks)>0 then 'Для вашей смены переданы новые задания. Откройте чек-лист и примите их.'
        else 'Коллега передал информацию для вашей смены. Откройте чек-лист.' end,'checklist.html',r.ends_at
    from public.shift_handover_receipts r where message_id=msg;
  return jsonb_build_object('id',msg,'recipients',n,'department_key',dept);
end $$;

create or replace function public.accept_my_shift_handover(p_receipt_id bigint)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.shift_handover_receipts%rowtype; m public.shift_handover_messages%rowtype;
  c public.shift_checklists%rowtype; items jsonb;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('shift-checklist:'||auth.uid()::text,0));
  select * into r from public.shift_handover_receipts where id=p_receipt_id and user_id=auth.uid() for update;
  if not found or r.ends_at<=now() or not public._checklist_receipt_allowed(r.message_id,auth.uid()) then raise exception 'HANDOVER_NOT_AVAILABLE'; end if;
  if r.starts_at>now() then raise exception 'HANDOVER_SHIFT_NOT_STARTED'; end if;
  if r.accepted_at is not null then return public.get_my_shift_checklist_state(); end if;
  select * into m from public.shift_handover_messages where id=r.message_id;
  perform public._complete_due_shift_checklists(auth.uid());
  select * into c from public.shift_checklists where user_id=auth.uid() and status='active' for update;
  if found and (c.shift_starts_at is distinct from r.starts_at or c.shift_ends_at is distinct from r.ends_at) then raise exception 'HANDOVER_OTHER_SHIFT_ACTIVE'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id','handover-'||r.id||'-'||t.ordinality,'text',t.value,
    'done',false,'source','custom') order by t.ordinality),'[]'::jsonb) into items
    from jsonb_array_elements_text(m.tasks) with ordinality t(value,ordinality);
  if jsonb_array_length(items)>0 then
    if c.id is null then
      insert into public.shift_checklists(user_id,department_key,department_name,items,reminders_enabled,next_reminder_at,shift_starts_at,shift_ends_at)
        values(auth.uid(),m.department_key,(select name from public.departments where key=m.department_key),items,true,now()+interval '3 hours',r.starts_at,r.ends_at) returning * into c;
    else
      if jsonb_array_length(c.items)+jsonb_array_length(items)>40 then raise exception 'HANDOVER_CHECKLIST_FULL'; end if;
      update public.shift_checklists set items=c.items||items where id=c.id returning * into c;
    end if;
  end if;
  update public.shift_handover_receipts set accepted_at=now(),checklist_id=c.id where id=r.id;
  return public.get_my_shift_checklist_state();
end $$;

-- Preserve accepted tasks and their latest completion marks when an older tab saves.
create or replace function public._preserve_received_checklist_items()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare item jsonb;
begin
  if new.status='active' then
    for item in select value from jsonb_array_elements(old.items) where value->>'id' like 'handover-%' loop
      if not exists(select 1 from jsonb_array_elements(new.items) e where e->>'id'=item->>'id') then new.items:=new.items||jsonb_build_array(item); end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists preserve_received_checklist_items on public.shift_checklists;
create trigger preserve_received_checklist_items before update on public.shift_checklists
for each row execute function public._preserve_received_checklist_items();

create or replace function public._queue_checklist_handover_push()
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_url text; v_key text; v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null or not exists(select 1 from pg_extension where extname='pg_net') then return; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('checklist-handover-push',0)) then return; end if;
  if not exists(select 1 from public.user_notifications where type='shift_handover_ready' and push_sent_at is null and expires_at>now() and created_at>now()-interval '1 hour') then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name='alvisa_egais_reminder_project_url' limit 1;
  select decrypted_secret into v_key from vault.decrypted_secrets where name='alvisa_egais_reminder_anon_key' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name='alvisa_egais_cron_secret' limit 1;
  if nullif(v_url,'') is null or nullif(v_key,'') is null or nullif(v_secret,'') is null then return; end if;
  perform net.http_post(url:=rtrim(v_url,'/')||'/functions/v1/send-push-notifications',
    headers:=jsonb_build_object('Content-Type','application/json','apikey',v_key,'Authorization','Bearer '||v_key,'x-cron-secret',v_secret),
    body:=jsonb_build_object('type','shift_handover_ready','allUsers',true,'lookbackMinutes',60,'limit',200),timeout_milliseconds:=15000);
exception when others then raise warning 'CHECKLIST_PUSH_QUEUE_FAILED [%]',sqlstate;
end $$;

create or replace function public.maintain_shift_handovers()
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public._complete_due_shift_checklists();
  delete from public.shift_handover_receipts where ends_at<=now();
  delete from public.shift_handover_messages m where not exists(select 1 from public.shift_handover_receipts r where r.message_id=m.id);
  perform public._queue_checklist_handover_push();
end $$;

-- Bind previously opened lists to the shift during which they were started.
update public.shift_checklists c set shift_starts_at=w.starts_at,shift_ends_at=w.ends_at
from (select c.id,w.* from public.shift_checklists c cross join lateral public._checklist_shift_window(c.user_id,c.started_at) w
  where c.status='active' and c.shift_ends_at is null) w where c.id=w.id;

revoke all on function public._checklist_position_key(text,text),public._checklist_shift_window(uuid,timestamptz,boolean),
  public._checklist_handover_targets(uuid,text,timestamptz),public._checklist_receipt_allowed(bigint,uuid),
  public._complete_shift_checklist(bigint,boolean),public._complete_due_shift_checklists(uuid),public._bind_checklist_shift(),
  public._start_my_shift_checklist_legacy(jsonb,boolean),public._preserve_received_checklist_items(),
  public._queue_checklist_handover_push(),public.maintain_shift_handovers() from public,anon,authenticated;
revoke all on function public.get_my_shift_handovers(),public.send_my_shift_handover(uuid,jsonb,text),public.accept_my_shift_handover(bigint),
  public.start_my_shift_checklist(jsonb,boolean),public.get_my_shift_checklist_state(),public.finish_my_shift_checklist(bigint) from public,anon;
grant execute on function public.get_my_shift_handovers(),public.send_my_shift_handover(uuid,jsonb,text),public.accept_my_shift_handover(bigint),
  public.start_my_shift_checklist(jsonb,boolean),public.get_my_shift_checklist_state(),public.finish_my_shift_checklist(bigint) to authenticated;
grant execute on function public.maintain_shift_handovers() to service_role;

do $$ declare j bigint; begin
  if to_regclass('cron.job') is null then raise notice 'SHIFT_HANDOVER_REQUIRES_PG_CRON'; return; end if;
  for j in select jobid from cron.job where jobname='alvisa-shift-handovers' loop perform cron.unschedule(j); end loop;
  perform cron.schedule('alvisa-shift-handovers','* * * * *','select public.maintain_shift_handovers();');
end $$;
notify pgrst,'reload schema';
commit;
