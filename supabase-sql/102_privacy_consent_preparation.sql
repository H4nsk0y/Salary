-- PREPARATION ONLY. Does not activate consent collection or delete existing data.
-- Apply only after review. Publish approved documents and register their exact text
-- in privacy_documents before activating a version. This is not a health-data consent.
begin;

create table public.privacy_documents (
  version text primary key check (version ~ '^[a-zA-Z0-9._-]{1,80}$'),
  purpose text not null check (purpose = 'ordinary_account_data'),
  policy_text text not null check (length(btrim(policy_text)) >= 100),
  consent_text text not null check (length(btrim(consent_text)) >= 100),
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index privacy_one_active_version on public.privacy_documents (purpose) where active;

create table public.privacy_consent_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  version text not null references public.privacy_documents(version),
  decision text not null check (decision in ('accepted', 'withdrawn')),
  source text not null check (source in ('registration', 'account', 'request')),
  recorded_at timestamptz not null default clock_timestamp()
);
create index privacy_consent_user_version on public.privacy_consent_events(user_id,version,recorded_at desc);

create table public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('access','correction','withdrawal','erasure')),
  details text not null default '' check (length(details) <= 2000),
  status text not null default 'pending' check (status in ('pending','processing','completed')),
  created_at timestamptz not null default clock_timestamp()
);
create index privacy_requests_queue on public.privacy_requests(status,created_at);

alter table public.privacy_documents enable row level security;
alter table public.privacy_consent_events enable row level security;
alter table public.privacy_requests enable row level security;
revoke all on public.privacy_documents, public.privacy_consent_events, public.privacy_requests from public, anon, authenticated;
grant select on public.privacy_consent_events, public.privacy_requests to authenticated;
create policy privacy_events_self on public.privacy_consent_events for select to authenticated using (user_id = auth.uid());
create policy privacy_requests_self on public.privacy_requests for select to authenticated using (user_id = auth.uid());

create function public.privacy_document_immutable() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.version is distinct from old.version or new.purpose is distinct from old.purpose
    or new.policy_text is distinct from old.policy_text or new.consent_text is distinct from old.consent_text
    or new.created_at is distinct from old.created_at then
    raise exception 'PRIVACY_DOCUMENT_IMMUTABLE';
  end if;
  return new;
end $$;
create trigger privacy_document_immutable before update on public.privacy_documents
for each row execute function public.privacy_document_immutable();
revoke all on function public.privacy_document_immutable() from public, anon, authenticated;

create function public.my_privacy_consent(p_version text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare decision text;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  select e.decision into decision from public.privacy_consent_events e
    where e.user_id = auth.uid() and e.version = p_version order by e.recorded_at desc limit 1;
  return jsonb_build_object('accepted',coalesce(decision = 'accepted',false));
end $$;

create function public.record_privacy_consent(p_version text) returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare version_found text;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,102));
  select d.version into version_found from public.privacy_documents d where d.version = p_version and d.active for share;
  if version_found is null then raise exception 'PRIVACY_VERSION_INACTIVE'; end if;
  if not (public.my_privacy_consent(p_version)->>'accepted')::boolean then
    insert into public.privacy_consent_events(user_id,version,decision,source)
      values(auth.uid(),p_version,'accepted','account');
  end if;
end $$;

create function public.capture_registration_privacy_consent() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare active_version text;
begin
  select d.version into active_version from public.privacy_documents d where d.active for share;
  if active_version is null then return new; end if;
  if new.raw_user_meta_data->>'pd_consent_given' is distinct from 'true'
    or new.raw_user_meta_data->>'pd_consent_version' is distinct from active_version then
    raise exception 'PRIVACY_CONSENT_REQUIRED';
  end if;
  insert into public.privacy_consent_events(user_id,version,decision,source)
    values(new.id,active_version,'accepted','registration');
  return new;
end $$;
create trigger capture_registration_privacy_consent after insert on auth.users
for each row execute function public.capture_registration_privacy_consent();
revoke all on function public.capture_registration_privacy_consent() from public, anon, authenticated;

create function public.submit_privacy_request(p_kind text, p_details text default '') returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare request_id uuid; version_found text;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  if p_kind is null or p_kind not in ('access','correction','withdrawal','erasure')
    or length(coalesce(p_details,'')) > 2000 then raise exception 'INVALID_PRIVACY_REQUEST'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,102));
  -- Retry after a lost response must not create another pending request.
  select r.id into request_id from public.privacy_requests r
    where r.user_id=auth.uid() and r.kind=p_kind and r.status='pending'
      and r.details=coalesce(p_details,'') order by r.created_at desc limit 1;
  if request_id is not null then return request_id; end if;
  if (select count(*) from public.privacy_requests r where r.user_id=auth.uid()
    and r.created_at>now()-interval '1 day') >= 10 then raise exception 'PRIVACY_REQUEST_RATE_LIMIT'; end if;
  insert into public.privacy_requests(user_id,kind,details) values(auth.uid(),p_kind,coalesce(p_details,'')) returning id into request_id;
  if p_kind='withdrawal' then
    for version_found in select d.version from public.privacy_documents d loop
      if (public.my_privacy_consent(version_found)->>'accepted')::boolean then
        insert into public.privacy_consent_events(user_id,version,decision,source)
          values(auth.uid(),version_found,'withdrawn','request');
      end if;
    end loop;
  end if;
  return request_id;
end $$;

revoke all on function public.my_privacy_consent(text), public.record_privacy_consent(text), public.submit_privacy_request(text,text) from public, anon;
grant execute on function public.my_privacy_consent(text), public.record_privacy_consent(text), public.submit_privacy_request(text,text) to authenticated;

-- No owner-facing client access is granted to the request queue. Until an inbox
-- is reviewed, the operator processes requests through the administrative DB UI.
-- An erasure request never invokes deleteUser or removes application records.
commit;
