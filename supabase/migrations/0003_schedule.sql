-- Fault Lines: run scans and exploit checks from Supabase, so nothing depends on a computer being on.
-- Vercel's free plan only runs scheduled jobs once a day, so Supabase's scheduler calls the app instead.
-- Run once in the Supabase SQL editor, after 0001 and 0002, with YOUR-APP and YOUR_FAULT_LINES_TOKEN replaced.
-- (This replaces the commented detection block at the end of 0002.)

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Every 15 minutes: scan the next 5 wallets whose scan is missing or over a day old. A call with
-- nothing due spends no Zerion requests; once the daily allowance is used up, calls fail until it resets.
select cron.schedule(
  'fault-lines-scan',
  '*/15 * * * *',
  $$ select net.http_post(
       url := 'https://YOUR-APP.vercel.app/api/scan',
       headers := '{"content-type": "application/json", "x-fault-lines-token": "YOUR_FAULT_LINES_TOKEN"}'::jsonb,
       body := '{"stale": true, "size": 5}'::jsonb,
       timeout_milliseconds := 60000
     ) $$
);

-- Every 15 minutes, offset by 7: a detection check. The app skips a run if the last one was less than
-- DETECT_INTERVAL_MINUTES ago. Each run costs (watched tokens + 1) Zerion requests.
select cron.schedule(
  'fault-lines-detect',
  '7-59/15 * * * *',
  $$ select net.http_post(
       url := 'https://YOUR-APP.vercel.app/api/detect',
       headers := '{"content-type": "application/json", "x-fault-lines-token": "YOUR_FAULT_LINES_TOKEN"}'::jsonb,
       body := '{}'::jsonb,
       timeout_milliseconds := 60000
     ) $$
);

-- To stop them: select cron.unschedule('fault-lines-scan'); select cron.unschedule('fault-lines-detect');
