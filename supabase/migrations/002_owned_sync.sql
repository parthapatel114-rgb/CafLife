-- Apply after 001_caffeine.sql. Old clients keep their existing RPCs.
-- New clients bind every write to the journal they opened. RLS still governs reads.
begin;
-- PL/pgSQL defers table resolution until the first save. Fail at install
-- time instead of accepting a broken RPC on pre-receipt installations.
do $$
begin
  if to_regclass('public.mutation_receipts') is null
     or to_regprocedure('public.valid_record(text,jsonb)') is null
     or to_regprocedure('public.mutate_record(uuid,uuid,text,jsonb,bigint,boolean)') is null then
    raise exception 'Apply 001_caffeine.sql before 002_owned_sync.sql, including on legacy databases';
  end if;
end;
$$;
create or replace function public.save_journal_entry(
  journal_owner uuid, mutation_id uuid, record_id uuid, record_kind text,
  record_data jsonb, expected_revision bigint, is_deleted boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  response jsonb;
  current_row public.records;
begin
  if uid is null or uid is distinct from journal_owner then
    raise exception 'Session changed' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  select m.result into response from public.mutation_receipts m
    where m.owner_id=uid and m.mutation_id=save_journal_entry.mutation_id;
  if found then
    -- Replays must never silently acknowledge a subsequent edit on another device.
    if (response#>>'{record,id}')::uuid is distinct from record_id then
      raise exception 'Invalid mutation';
    end if;
    select * into current_row from public.records r where r.owner_id=uid and r.id=record_id;
    return jsonb_build_object(
      'conflict', current_row.revision is distinct from (response#>>'{record,revision}')::bigint,
      'record', case when current_row.id is null then null else to_jsonb(current_row)-'owner_id'-'updated_at' end
    );
  end if;
  response := public.mutate_record(mutation_id,record_id,record_kind,record_data,expected_revision,is_deleted);
  if (response->>'conflict')::boolean then return response; end if;
  if is_deleted then
    update public.records r set data='{}'::jsonb where r.owner_id=uid and r.id=record_id;
    response := jsonb_set(response,'{record,data}','{}'::jsonb);
  end if;
  -- Keep replay metadata, not another copy of each personal journal entry.
  update public.mutation_receipts m set result=response #- '{record,data}'
    where m.owner_id=uid and m.mutation_id=save_journal_entry.mutation_id;
  return response;
end;
$$;
create or replace function public.delete_journal_account(journal_owner uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or auth.uid() is distinct from journal_owner then
    raise exception 'Session changed' using errcode='42501';
  end if;
  perform public.delete_my_account();
end;
$$;
revoke all on function public.save_journal_entry(uuid,uuid,uuid,text,jsonb,bigint,boolean) from public,anon;
grant execute on function public.save_journal_entry(uuid,uuid,uuid,text,jsonb,bigint,boolean) to authenticated;
revoke all on function public.delete_journal_account(uuid) from public,anon;
grant execute on function public.delete_journal_account(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
