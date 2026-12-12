-- Etsy Studio MVP database schema
-- Run in Supabase SQL Editor after reviewing.
-- Every business record is scoped to auth.uid() through RLS.
-- Images remain in Google Drive; this schema stores metadata and links.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_etsy_studio on auth.users;
create trigger on_auth_user_created_etsy_studio
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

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

do $$
declare tbl text;
begin
  foreach tbl in array array[
    'profiles','batches','products','task_groups','image_assets',
    'product_assets','qa_reviews','qa_issues','skills','custom_statuses','activity_logs'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('drop policy if exists %I on public.%I', tbl || '_select_own', tbl);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid())', tbl || '_select_own', tbl);
    execute format('drop policy if exists %I on public.%I', tbl || '_insert_own', tbl);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid())', tbl || '_insert_own', tbl);
    execute format('drop policy if exists %I on public.%I', tbl || '_update_own', tbl);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', tbl || '_update_own', tbl);
    execute format('drop policy if exists %I on public.%I', tbl || '_delete_own', tbl);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = auth.uid())', tbl || '_delete_own', tbl);
  end loop;
end $$;

do $$
declare tbl text;
begin
  foreach tbl in array array[
    'profiles','batches','products','task_groups','image_assets',
    'product_assets','qa_reviews','skills'
  ]
  loop
    execute format('drop trigger if exists %I on public.%I', tbl || '_set_updated_at', tbl);
    execute format(
      'create trigger %I before update on public.%I for each row execute procedure public.set_updated_at()',
      tbl || '_set_updated_at', tbl
    );
  end loop;
end $$;

-- Soft deletion is represented by deleted_at.
-- A scheduled 30-day purge is intentionally deferred to a later phase.
