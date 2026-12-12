-- Atomic UI writes. SECURITY INVOKER keeps the caller's existing RLS and grants.
begin;
alter table public.task_groups add column if not exists completed_count integer not null default 0
  check (completed_count >= 0 and completed_count <= planned_count);
alter table public.image_assets add column if not exists image_type text not null default '其他';

create or replace function public.etsy_apply_changes(operations jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  op jsonb; tbl text; row_data jsonb; cols text; assignments text;
  key_name text; affected integer;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if operations is null or jsonb_typeof(operations) <> 'array' or jsonb_array_length(operations) > 10000 then
    raise exception 'Expected an array of at most 10000 changes';
  end if;
  for op in select value from jsonb_array_elements(operations) loop
    tbl := op->>'table';
    if tbl is null or tbl not in ('profiles','batches','products','task_groups','image_assets',
      'product_assets','qa_reviews','qa_issues','skills','custom_statuses','activity_logs') then
      raise exception 'Unsupported table';
    end if;
    key_name := case when tbl='profiles' then 'user_id' else 'id' end;
    row_data := (op->'row') || jsonb_build_object('user_id',auth.uid());
    if jsonb_typeof(row_data) <> 'object' or row_data->>key_name is null then
      raise exception 'Missing record identity';
    end if;
    if op->>'action' = 'delete' then
      execute format('delete from public.%I where %I=$1 and user_id=auth.uid()',tbl,key_name)
        using (row_data->>key_name)::uuid;
      get diagnostics affected = row_count;
      if affected <> 1 then raise exception 'Record unavailable or not owned by caller' using errcode='42501'; end if;
    elsif op->>'action' in ('insert','update') then
      if exists (select 1 from jsonb_object_keys(row_data) k where not exists (
        select 1 from information_schema.columns c where c.table_schema='public'
          and c.table_name=tbl and c.column_name=k)) then raise exception 'Unknown field'; end if;
      select string_agg(format('%I',k),',' order by k),
        string_agg(format('%1$I = src.%1$I',k),',' order by k)
          filter(where k not in ('id','user_id','created_at'))
        into cols,assignments from jsonb_object_keys(row_data) k;
      if op->>'action'='insert' then
        execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I,$1)',tbl,cols)
          using row_data;
      else
        if assignments is null then raise exception 'No editable fields'; end if;
        execute format('update public.%1$I as dst set %2$s from jsonb_populate_record(null::public.%1$I,$1) src where dst.%3$I=src.%3$I and dst.user_id=auth.uid()',tbl,assignments,key_name)
          using row_data;
        get diagnostics affected = row_count;
        if affected <> 1 then raise exception 'Record unavailable or not owned by caller' using errcode='42501'; end if;
      end if;
    else raise exception 'Unsupported action'; end if;
  end loop;
end $$;
revoke all on function public.etsy_apply_changes(jsonb) from public, anon;
grant execute on function public.etsy_apply_changes(jsonb) to authenticated;
commit;
