-- Siren user profiles & synced EQ presets schema
-- Run this migration in the Supabase SQL Editor (or via `supabase db push`).

create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.eq_presets (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_model text not null default 'A3004',
  name text not null,
  bands_json jsonb not null default '[0,0,0,0,0,0,0,0]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists eq_presets_user_updated_idx
  on public.eq_presets (user_id, updated_at desc);

-- Keep updated_at current on row updates
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

drop trigger if exists set_eq_presets_updated_at on public.eq_presets;
create trigger set_eq_presets_updated_at
  before update on public.eq_presets
  for each row execute function public.handle_updated_at();

-- Row Level Security (strictly scoped to the owning user)
alter table public.profiles enable row level security;
alter table public.eq_presets enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = user_id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own"
  on public.profiles for delete
  using (auth.uid() = user_id);

drop policy if exists "eq_presets_select_own" on public.eq_presets;
create policy "eq_presets_select_own"
  on public.eq_presets for select
  using (auth.uid() = user_id);

drop policy if exists "eq_presets_insert_own" on public.eq_presets;
create policy "eq_presets_insert_own"
  on public.eq_presets for insert
  with check (auth.uid() = user_id);

drop policy if exists "eq_presets_update_own" on public.eq_presets;
create policy "eq_presets_update_own"
  on public.eq_presets for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "eq_presets_delete_own" on public.eq_presets;
create policy "eq_presets_delete_own"
  on public.eq_presets for delete
  using (auth.uid() = user_id);
