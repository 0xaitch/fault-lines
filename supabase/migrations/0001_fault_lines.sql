-- Fault Lines: watchlist and cached scans. Run once in the Supabase SQL editor.
-- Only the server (service role key) reads or writes these tables; RLS is on with no policies,
-- so the public anon key can't touch them.

create table if not exists fault_lines_watchlist (
  id uuid primary key default gen_random_uuid(),
  org text not null,
  address text not null unique check (address ~ '^0x[0-9a-f]{40}$'),
  kind text not null default 'treasury' check (kind in ('treasury', 'user')),
  source text not null default 'manual',
  created_at timestamptz not null default now()
);

create table if not exists fault_lines_cache (
  key text primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);

alter table fault_lines_watchlist enable row level security;
alter table fault_lines_cache enable row level security;
