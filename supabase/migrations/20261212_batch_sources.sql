begin;
alter table public.batches add column if not exists source_type text not null default 'document' check(source_type in ('document','folder'));
alter table public.batches add column if not exists folder_url text;
alter table public.batches add column if not exists source_summary jsonb not null default '{}'::jsonb;
commit;
