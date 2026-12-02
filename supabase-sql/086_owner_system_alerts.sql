-- Deploy the updated send-push-notifications function before applying this file.
begin;
alter table public.user_notifications add column if not exists owner_system_push_claimed_at timestamptz;
create table if not exists public.owner_client_error_throttle (
  user_id uuid not null references auth.users(id) on delete cascade,
  fingerprint text not null, notified_at timestamptz not null,
  primary key(user_id,fingerprint)
);
create table if not exists public.owner_system_push_dispatch_state (
  singleton boolean primary key check(singleton), queued_at timestamptz not null
);
alter table public.owner_client_error_throttle enable row level security;
alter table public.owner_system_push_dispatch_state enable row level security;
revoke all on public.owner_client_error_throttle, public.owner_system_push_dispatch_state from public, anon, authenticated;

create or replace function public.claim_owner_system_push(p_type text, p_user_id uuid, p_limit integer)
returns table(id bigint,user_id uuid,title text,body text,url text)
language sql volatile security definer set search_path = public, pg_temp as $$
  with pending as (
    select n.id from public.user_notifications n join public.profiles p on p.user_id=n.user_id and p.role='owner'
    where p_type in ('owner_client_error','owner_user_registered') and n.type=p_type
      and n.push_sent_at is null and n.expires_at>now() and (p_user_id is null or n.user_id=p_user_id)
      and (n.owner_system_push_claimed_at is null or n.owner_system_push_claimed_at<now()-interval '3 minutes')
    order by n.created_at,n.id limit greatest(1,least(20,coalesce(p_limit,10))) for update of n skip locked
  )
  update public.user_notifications n set owner_system_push_claimed_at=now() from pending where pending.id=n.id
  returning n.id,n.user_id,n.title,n.body,n.url;
$$;
revoke all on function public.claim_owner_system_push(text,uuid,integer) from public, anon, authenticated;
grant execute on function public.claim_owner_system_push(text,uuid,integer) to service_role;

create or replace function public.notify_owner_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_name text;
begin
  if coalesce(to_jsonb(new)->>'is_anonymous','false')='true' then return new; end if;
  v_name := nullif(left(regexp_replace(coalesce(new.raw_user_meta_data->>'display_name',''),'[[:cntrl:]]',' ','g'),120),'');
  insert into public.user_notifications(user_id,actor_user_id,type,title,body,url,expires_at)
    select p.user_id,new.id,'owner_user_registered','Новый пользователь ALVISA SALARY',
      case when v_name is null then 'Зарегистрирован новый аккаунт. Откройте список пользователей.'
        else 'Зарегистрирован новый аккаунт: ' || v_name || '. Откройте список пользователей.' end,
      'owner-users.html',now()+interval '7 days' from public.profiles p where p.role='owner';
  return new;
exception when others then raise warning 'OWNER_NEW_USER_ALERT_FAILED [%]',sqlstate; return new;
end $$;

create or replace function public.notify_owner_critical_client_error()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_fingerprint text; v_claimed uuid; v_name text;
begin
  if new.kind not in ('window_error','unhandled_rejection','critical') then return new; end if;
  if new.message ~* 'abort(error|ed)?|failed to fetch|network(error| request)?|load failed|timeout|timed out|NO_SESSION|ERR_(INTERNET_DISCONNECTED|NETWORK_CHANGED|CONNECTION|NAME_NOT_RESOLVED)' then return new; end if;
  v_fingerprint := md5(new.kind || ':' || coalesce(new.page,'') || ':' || left(new.message,180));
  delete from public.owner_client_error_throttle where notified_at<now()-interval '7 days';
  insert into public.owner_client_error_throttle(user_id,fingerprint,notified_at) values(new.user_id,v_fingerprint,now())
    on conflict(user_id,fingerprint) do update set notified_at=excluded.notified_at
    where owner_client_error_throttle.notified_at<now()-interval '15 minutes' returning user_id into v_claimed;
  if v_claimed is null then return new; end if;
  select nullif(btrim(display_name),'') into v_name from public.profiles where user_id=new.user_id;
  insert into public.user_notifications(user_id,actor_user_id,type,title,body,url,expires_at)
    select p.user_id,new.user_id,'owner_client_error','Критическая ошибка на сайте',
      coalesce(v_name,'Сотрудник') || ': произошёл необработанный сбой. Подробности доступны в журнале ошибок.',
      'owner.html',now()+interval '7 days' from public.profiles p where p.role='owner';
  return new;
exception when others then raise warning 'OWNER_CLIENT_ERROR_ALERT_FAILED [%]',sqlstate; return new;
end $$;
revoke all on function public.notify_owner_new_user(),public.notify_owner_critical_client_error() from public, anon, authenticated;
drop trigger if exists alvisa_notify_owner_new_user on auth.users;
create trigger alvisa_notify_owner_new_user after insert on auth.users for each row execute function public.notify_owner_new_user();
drop trigger if exists alvisa_notify_owner_critical_error on public.client_error_logs;
create trigger alvisa_notify_owner_critical_error after insert on public.client_error_logs for each row execute function public.notify_owner_critical_client_error();

create or replace function public._queue_owner_system_push()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_type text; v_url text; v_key text; v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null or not exists(select 1 from pg_extension where extname='pg_net') then return; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('owner-system-push',0)) then return; end if;
  if exists(select 1 from public.owner_system_push_dispatch_state where queued_at>now()-interval '20 seconds') then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name='alvisa_egais_reminder_project_url' limit 1;
  select decrypted_secret into v_key from vault.decrypted_secrets where name='alvisa_egais_reminder_anon_key' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name='alvisa_egais_cron_secret' limit 1;
  if nullif(v_url,'') is null or nullif(v_key,'') is null or nullif(v_secret,'') is null then return; end if;
  for v_type in select distinct n.type from public.user_notifications n join public.profiles p on p.user_id=n.user_id and p.role='owner'
    where n.type in ('owner_client_error','owner_user_registered') and n.push_sent_at is null and n.expires_at>now()
      and (n.owner_system_push_claimed_at is null or n.owner_system_push_claimed_at<now()-interval '3 minutes')
  loop
    perform net.http_post(url:=rtrim(v_url,'/') || '/functions/v1/send-push-notifications',
      headers:=jsonb_build_object('Content-Type','application/json','apikey',v_key,'Authorization','Bearer ' || v_key,'x-cron-secret',v_secret),
      body:=jsonb_build_object('type',v_type,'allUsers',true,'limit',20),timeout_milliseconds:=15000);
  end loop;
  insert into public.owner_system_push_dispatch_state(singleton,queued_at) values(true,now())
    on conflict(singleton) do update set queued_at=excluded.queued_at;
end $$;
create or replace function public._dispatch_owner_system_push()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin perform public._queue_owner_system_push(); return new;
exception when others then raise warning 'OWNER_SYSTEM_PUSH_QUEUE_FAILED [%]',sqlstate; return new;
end $$;
revoke all on function public._queue_owner_system_push(),public._dispatch_owner_system_push() from public, anon, authenticated;
drop trigger if exists alvisa_dispatch_owner_system_push on public.user_notifications;
create trigger alvisa_dispatch_owner_system_push after insert on public.user_notifications for each row
  when(new.type in ('owner_client_error','owner_user_registered')) execute function public._dispatch_owner_system_push();
do $$
declare v_job bigint;
begin
  if to_regclass('cron.job') is null then raise notice 'OWNER_SYSTEM_PUSH_RETRY_REQUIRES_PG_CRON'; return; end if;
  for v_job in select jobid from cron.job where jobname='alvisa-owner-system-push' loop perform cron.unschedule(v_job); end loop;
  perform cron.schedule('alvisa-owner-system-push','* * * * *','select public._queue_owner_system_push();');
end $$;
commit;
