-- Fault Lines storage (Postgres, e.g. Neon's free plan). Applied by `node scripts/db-setup.mjs`;
-- safe to run again. Only the server reads or writes these tables, through DATABASE_URL.

-- the watched wallets
create table if not exists fault_lines_watchlist (
  id uuid primary key default gen_random_uuid(),
  org text not null,
  address text not null unique check (address ~ '^0x[0-9a-f]{40}$'),
  kind text not null default 'treasury' check (kind in ('treasury', 'user')),
  source text not null default 'manual',
  created_at timestamptz not null default now()
);

-- cached Zerion and DefiLlama responses (wallet scans, approvals, quota), keyed like "snap:0x…"
create table if not exists fault_lines_cache (
  key text primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);

-- small JSON documents: watched tokens, latest checks, alerts, leads, published reports
create table if not exists fault_lines_docs (
  kind text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (kind, id)
);
