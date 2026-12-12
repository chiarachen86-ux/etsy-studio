-- The private conversation URL is configured per account, never hard-coded in public code.
begin;
alter table public.profiles add column if not exists analysis_chat_url text;
commit;
