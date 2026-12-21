create or replace function public.owner_get_database_tables()
returns table(table_name text,total_bytes bigint,heap_bytes bigint,index_bytes bigint,database_percent numeric,measured_at timestamptz)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare size_bytes bigint;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  if not public.is_owner() then raise exception 'ACCESS_DENIED'; end if;
  size_bytes := pg_database_size(current_database());
  return query select c.relname::text,pg_total_relation_size(c.oid),pg_table_size(c.oid),pg_indexes_size(c.oid),
    round(pg_total_relation_size(c.oid)::numeric * 100 / greatest(size_bytes,1),2),statement_timestamp()
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','m')
  order by pg_total_relation_size(c.oid) desc,c.relname limit 8;
end;
$$;
revoke all on function public.owner_get_database_tables() from public, anon, authenticated;
grant execute on function public.owner_get_database_tables() to authenticated;
