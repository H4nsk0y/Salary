-- Private author history and owner replies; existing ideas and statuses are preserved.
begin;

create table if not exists public.project_idea_replies (
  id bigint generated always as identity primary key,
  idea_id bigint not null references public.project_ideas(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  reply_text text not null check(char_length(btrim(reply_text)) between 1 and 4000),
  request_id uuid not null unique,
  created_at timestamptz not null default now()
);
create index if not exists project_idea_replies_idea_idx on public.project_idea_replies(idea_id,id);
alter table public.project_idea_replies enable row level security;
revoke all on public.project_idea_replies from public,anon,authenticated;

create or replace function public._project_idea_replies_json(p_idea_id bigint)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'text',r.reply_text,'created_at',r.created_at) order by r.id),'[]')
  from public.project_idea_replies r where r.idea_id=p_idea_id;
$$;

create or replace function public.get_my_project_ideas(p_before_id bigint default null,p_limit integer default 30)
returns setof jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  return query select jsonb_build_object('id',i.id,'idea_text',i.idea_text,'status',i.status,
    'created_at',i.created_at,'reviewed_at',i.reviewed_at,'replies',public._project_idea_replies_json(i.id))
    from public.project_ideas i where i.user_id=auth.uid() and (p_before_id is null or i.id<p_before_id)
    order by i.id desc limit greatest(1,least(coalesce(p_limit,30),100));
end $$;

create or replace function public.get_my_project_idea(p_idea_id bigint)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  return (select jsonb_build_object('id',i.id,'idea_text',i.idea_text,'status',i.status,
    'created_at',i.created_at,'reviewed_at',i.reviewed_at,'replies',public._project_idea_replies_json(i.id))
    from public.project_ideas i where i.id=p_idea_id and i.user_id=auth.uid());
end $$;

create or replace function public.owner_list_project_ideas_with_positions(p_status text default null)
returns setof jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'ACCESS_DENIED'; end if;
  return query select to_jsonb(i)||jsonb_build_object('replies',public._project_idea_replies_json(i.id),'position_proposal',
    case when p.idea_id is not null then jsonb_build_object('department',d.name,'name',p.position_name,'approved',p.approved_at is not null) end)
    from public.owner_list_project_ideas(p_status) i
    left join public.department_position_proposals p on p.idea_id=i.id
    left join public.departments d on d.key=p.department_key
    order by case i.status when 'new' then 1 when 'reviewed' then 2 else 3 end,i.created_at desc,i.id desc;
end $$;

create or replace function public.owner_reply_project_idea(p_idea_id bigint,p_reply_text text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare idea public.project_ideas%rowtype; reply public.project_idea_replies%rowtype; v_text text:=btrim(coalesce(p_reply_text,''));
begin
  if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'ACCESS_DENIED'; end if;
  if char_length(v_text) not between 1 and 4000 or p_request_id is null then raise exception 'INVALID_IDEA_REPLY'; end if;
  -- One request token is retried after network failures, never posted twice.
  perform pg_advisory_xact_lock(hashtextextended('idea-reply:'||p_request_id::text,0));
  select * into reply from public.project_idea_replies where request_id=p_request_id;
  if found then
    if reply.idea_id<>p_idea_id or reply.reply_text<>v_text or reply.author_id is distinct from auth.uid() then raise exception 'REPLY_REQUEST_CONFLICT'; end if;
    return jsonb_build_object('id',reply.id,'text',reply.reply_text,'created_at',reply.created_at);
  end if;
  select * into idea from public.project_ideas where id=p_idea_id for update;
  if not found then raise exception 'IDEA_NOT_FOUND'; end if;
  insert into public.project_idea_replies(idea_id,author_id,reply_text,request_id)
    values(p_idea_id,auth.uid(),v_text,p_request_id) returning * into reply;
  update public.project_ideas set status=case when status='new' then 'reviewed' else status end,
    reviewed_at=coalesce(reviewed_at,now()) where id=p_idea_id;
  insert into public.user_notifications(user_id,actor_user_id,type,title,body,url,expires_at)
    values(idea.user_id,auth.uid(),'project_idea_reviewed','Ответ на вашу заявку',
      'Владелец ответил на заявку №'||idea.id||'. Ответ доступен в разделе «Мои заявки».',
      'my-ideas.html#idea-'||idea.id,now()+interval '30 days');
  return jsonb_build_object('id',reply.id,'text',reply.reply_text,'created_at',reply.created_at);
end $$;

revoke all on function public._project_idea_replies_json(bigint) from public,anon,authenticated;
revoke all on function public.get_my_project_idea(bigint),public.get_my_project_ideas(bigint,integer),public.owner_reply_project_idea(bigint,text,uuid),
  public.owner_list_project_ideas_with_positions(text) from public,anon;
grant execute on function public.get_my_project_idea(bigint),public.get_my_project_ideas(bigint,integer),public.owner_reply_project_idea(bigint,text,uuid),
  public.owner_list_project_ideas_with_positions(text) to authenticated;
notify pgrst,'reload schema';
commit;
