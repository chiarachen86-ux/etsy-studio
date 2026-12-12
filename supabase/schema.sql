-- Etsy Studio MVP database schema (parser-friendly version)
-- Run this entire file in Supabase SQL Editor.
-- This version intentionally avoids CREATE FUNCTION, triggers, and DO blocks.
-- Every business record is scoped to auth.uid() through RLS.
-- Images remain in Google Drive; this database stores metadata and links.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  doc_url text,
  status text not null default '待开始',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null,
  name text not null,
  product_type text,
  description text,
  generation_method text,
  folder_url text,
  source_url text,
  template_url text,
  font_url text,
  current_stage text not null default '待准备',
  status text not null default '未开始',
  notes text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  constraint products_batch_owner_fk
    foreign key (batch_id, user_id)
    references public.batches(id, user_id) on delete cascade
);

create table if not exists public.task_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null,
  image_type text not null,
  planned_count integer not null default 0 check (planned_count >= 0),
  skill_name text,
  dependency text,
  status text not null default '待开始',
  output_folder_url text,
  notes text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  constraint task_groups_product_owner_fk
    foreign key (product_id, user_id)
    references public.products(id, user_id) on delete cascade
);

create table if not exists public.image_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null,
  task_group_id uuid,
  image_name text not null,
  drive_file_id text,
  drive_url text,
  preview_url text,
  status text not null default '待检查',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  constraint image_assets_product_owner_fk
    foreign key (product_id, user_id)
    references public.products(id, user_id) on delete cascade,
  constraint image_assets_task_owner_fk
    foreign key (task_group_id, user_id)
    references public.task_groups(id, user_id)
);

create table if not exists public.product_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null,
  asset_type text not null default '参考素材',
  display_name text,
  drive_file_id text,
  drive_url text,
  preview_url text,
  mime_type text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  constraint product_assets_product_owner_fk
    foreign key (product_id, user_id)
    references public.products(id, user_id) on delete cascade
);

create table if not exists public.qa_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  image_asset_id uuid not null,
  result text not null default '待检查',
  subject_proportion text not null default '待检查',
  font_match text not null default '待检查',
  product_shape text not null default '待检查',
  text_accuracy text not null default '待检查',
  material_perspective text not null default '待检查',
  composition text not null default '待检查',
  issue_summary text,
  rework_count integer not null default 0 check (rework_count >= 0),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  constraint qa_reviews_image_owner_fk
    foreign key (image_asset_id, user_id)
    references public.image_assets(id, user_id) on delete cascade
);

create table if not exists public.qa_issues (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  qa_review_id uuid not null,
  issue_type text not null,
  description text not null,
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint qa_issues_review_owner_fk
    foreign key (qa_review_id, user_id)
    references public.qa_reviews(id, user_id) on delete cascade
);

create table if not exists public.skills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  category text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.custom_statuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  label text not null,
  color text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, entity_type, label)
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists batches_user_created_idx on public.batches(user_id, created_at desc);
create index if not exists products_user_batch_idx on public.products(user_id, batch_id);
create index if not exists task_groups_user_product_idx on public.task_groups(user_id, product_id);
create index if not exists image_assets_user_product_idx on public.image_assets(user_id, product_id);
create index if not exists product_assets_user_product_idx on public.product_assets(user_id, product_id);
create index if not exists qa_reviews_user_image_idx on public.qa_reviews(user_id, image_asset_id);
create index if not exists activity_logs_user_created_idx on public.activity_logs(user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.batches enable row level security;
alter table public.products enable row level security;
alter table public.task_groups enable row level security;
alter table public.image_assets enable row level security;
alter table public.product_assets enable row level security;
alter table public.qa_reviews enable row level security;
alter table public.qa_issues enable row level security;
alter table public.skills enable row level security;
alter table public.custom_statuses enable row level security;
alter table public.activity_logs enable row level security;

drop policy if exists profiles_owner_all on public.profiles;
create policy profiles_owner_all on public.profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists batches_owner_all on public.batches;
create policy batches_owner_all on public.batches for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists products_owner_all on public.products;
create policy products_owner_all on public.products for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists task_groups_owner_all on public.task_groups;
create policy task_groups_owner_all on public.task_groups for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists image_assets_owner_all on public.image_assets;
create policy image_assets_owner_all on public.image_assets for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists product_assets_owner_all on public.product_assets;
create policy product_assets_owner_all on public.product_assets for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists qa_reviews_owner_all on public.qa_reviews;
create policy qa_reviews_owner_all on public.qa_reviews for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists qa_issues_owner_all on public.qa_issues;
create policy qa_issues_owner_all on public.qa_issues for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists skills_owner_all on public.skills;
create policy skills_owner_all on public.skills for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists custom_statuses_owner_all on public.custom_statuses;
create policy custom_statuses_owner_all on public.custom_statuses for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists activity_logs_owner_all on public.activity_logs;
create policy activity_logs_owner_all on public.activity_logs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.batches to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select, insert, update, delete on public.task_groups to authenticated;
grant select, insert, update, delete on public.image_assets to authenticated;
grant select, insert, update, delete on public.product_assets to authenticated;
grant select, insert, update, delete on public.qa_reviews to authenticated;
grant select, insert, update, delete on public.qa_issues to authenticated;
grant select, insert, update, delete on public.skills to authenticated;
grant select, insert, update, delete on public.custom_statuses to authenticated;
grant select, insert, update, delete on public.activity_logs to authenticated;

-- Profile rows and updated_at values will be managed by the frontend in this MVP.
-- Soft deletion uses deleted_at. A scheduled 30-day purge is deferred.
