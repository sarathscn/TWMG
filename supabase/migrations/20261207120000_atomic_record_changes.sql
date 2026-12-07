-- Saves that touch several records (a shared group with its linked transactions and member parties, a
-- category rename that carries into budgets and bills) are applied in one transaction, so a failure part
-- way through leaves nothing half-saved. Runs as the caller: row security and every integrity trigger apply.
create function public.apply_record_changes(target uuid, upserts jsonb, deletes jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare item jsonb;
begin
 if jsonb_typeof(coalesce(upserts,'[]'::jsonb))<>'array' or jsonb_typeof(coalesce(deletes,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(upserts,'[]'::jsonb))+jsonb_array_length(coalesce(deletes,'[]'::jsonb))>500 then
  raise exception 'Too many changes at once.' using errcode='22023';
 end if;
 for item in select value from jsonb_array_elements(coalesce(upserts,'[]'::jsonb)) loop
  insert into public.records(id,profile,kind,data) values(item->>'id',target,item->>'kind',item->'data')
   on conflict(id) do update set data=excluded.data where public.records.profile=target and public.records.kind=excluded.kind;
  -- No row means the id belongs to another profile or another kind of record.
  if not found then raise exception 'You do not have access to this record.' using errcode='42501'; end if;
 end loop;
 for item in select value from jsonb_array_elements(coalesce(deletes,'[]'::jsonb)) loop
  delete from public.records where id=item->>'id' and profile=target and kind=item->>'kind';
 end loop;
end $$;
revoke all on function public.apply_record_changes(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.apply_record_changes(uuid,jsonb,jsonb) to authenticated;
