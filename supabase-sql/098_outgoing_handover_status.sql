-- No message text, account IDs or expired receipt details are exposed to the sender.
create or replace function public.get_my_outgoing_shift_handovers()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', m.id, 'created_at', m.created_at,
    'recipients', (select coalesce(jsonb_agg(jsonb_build_object(
      'name', p.display_name, 'accepted_at', r.accepted_at, 'ends_at', r.ends_at)
      order by p.display_name, r.id), '[]'::jsonb)
      from public.shift_handover_receipts r join public.profiles p on p.user_id = r.user_id
      where r.message_id = m.id and r.ends_at > now()
        and public._checklist_receipt_allowed(m.id, r.user_id))
    ) order by m.created_at desc, m.id desc)
    from public.shift_handover_messages m
    where m.sender_id = auth.uid()
      and exists(select 1 from public.department_members dm where dm.user_id = auth.uid() and dm.department_key = m.department_key)
      and exists(select 1 from public.shift_handover_receipts r where r.message_id = m.id and r.ends_at > now()
        and public._checklist_receipt_allowed(m.id, r.user_id))), '[]'::jsonb);
end;
$$;
revoke all on function public.get_my_outgoing_shift_handovers() from public, anon, authenticated;
grant execute on function public.get_my_outgoing_shift_handovers() to authenticated;
