-- Remove only the unwanted catalog entry; preserve profiles and the audit history.
begin;
delete from public.department_position_catalog
where position_value = 'Гандон' or label = 'Гандон';
commit;
