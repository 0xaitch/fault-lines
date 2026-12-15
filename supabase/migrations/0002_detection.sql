-- Fault Lines, Phase 2: watched tokens, latest checks and alerts, stored as small JSON documents.
-- Run once in the Supabase SQL editor, after 0001_fault_lines.sql.

create table if not exists fault_lines_docs (
  kind text not null,                 -- 'token' | 'check' | 'alert' | 'meta'
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (kind, id)
);
alter table fault_lines_docs enable row level security;   -- server-only, like the other tables

-- Every 15 minutes, ask the deployed app to run a detection check.
-- Vercel's free plan only runs scheduled jobs once a day, so Supabase's scheduler does it instead.
-- 1. In Supabase: Database → Extensions, enable pg_cron and pg_net.
-- 2. Replace the URL and token below, then run this block.
-- Each run costs (watched tokens + 1) Zerion requests; the app skips a run if the last one was
-- less than DETECT_INTERVAL_MINUTES ago, so you can schedule more often than you check.
--
-- select cron.schedule(
--   'fault-lines-detect',
--   '*/15 * * * *',
--   $$ select net.http_post(
--        url := 'https://YOUR-APP.vercel.app/api/detect',
--        headers := '{"content-type": "application/json", "x-fault-lines-token": "YOUR_FAULT_LINES_TOKEN"}'::jsonb,
--        body := '{}'::jsonb
--      ) $$
-- );
--
-- To stop it: select cron.unschedule('fault-lines-detect');
