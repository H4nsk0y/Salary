-- A token grants access only to its own public registration context.
create or replace function public.preview_department_invite(p_token text)
returns table (status text, department_name text)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  invitation public.department_invites%rowtype;
  value text := btrim(p_token);
begin
  if value is null or char_length(value) not between 24 and 120 then
    return query select 'not_found'::text, null::text; return;
  end if;
  select i.* into invitation from public.department_invites i where i.token = value;
  if not found then return query select 'not_found'::text, null::text;
  elsif invitation.revoked_at is not null then return query select 'revoked'::text, null::text;
  elsif invitation.expires_at is not null and invitation.expires_at <= now() then return query select 'expired'::text, null::text;
  elsif invitation.max_uses is not null and invitation.used_count >= invitation.max_uses then return query select 'used_up'::text, null::text;
  else
    return query select 'active'::text, d.name::text from public.departments d where d.key = invitation.department_key;
  end if;
end;
$$;
revoke all on function public.preview_department_invite(text) from public, anon, authenticated;
grant execute on function public.preview_department_invite(text) to anon, authenticated;
comment on function public.preview_department_invite(text) is 'Read-only invite status and department label. Does not accept an invite or expose accounts, tokens, usage or membership.';
