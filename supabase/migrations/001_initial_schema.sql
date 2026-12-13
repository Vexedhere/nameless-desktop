-- Nameless Desktop (Nameless Labs)
-- Supabase Schema for User Profiles, Cloud Preferences, and Approved Personal Memories
-- Row Level Security (RLS) restricts every record strictly to auth.uid()

create table if not exists public.nameless_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nameless_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.nameless_memories (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('preference', 'fact', 'workflow', 'context')),
  content text not null,
  source text not null check (source in ('user_approved', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.nameless_profiles enable row level security;
alter table public.nameless_preferences enable row level security;
alter table public.nameless_memories enable row level security;

create policy "Users manage own profile"
  on public.nameless_profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage own preferences"
  on public.nameless_preferences
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage own memories"
  on public.nameless_memories
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
