-- Daybook: run this once in Supabase → SQL Editor → New query.
-- BEFORE RUNNING: replace YOUR-PROJECT-REF (near the bottom) with your project's ref,
-- the part before .supabase.co in your Project URL.

-- 1. Your tasks, projects, labels, filters and settings (one row per item, private to each user)
create table if not exists public.items (
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  id          text not null,
  data        jsonb not null,
  remind_at   timestamptz,
  remind_body text,
  notified_at timestamptz,
  updated_at  timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.items enable row level security;
drop policy if exists "own items" on public.items;
create policy "own items" on public.items for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index if not exists items_remind_at on public.items (remind_at) where remind_at is not null;
alter table public.items replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.items;
exception when duplicate_object then null; end $$;

-- 2. Devices that receive push notifications
create table if not exists public.push_subs (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  sub        jsonb not null,
  ua         text,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "own subs" on public.push_subs;
create policy "own subs" on public.push_subs for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. Server keys for web push (generated automatically by the function; no one else can read them)
create table if not exists public.server_keys (
  id          text primary key,
  public_key  text not null,
  private_key text not null
);
alter table public.server_keys enable row level security;

-- 4. Picks reminders that are due and marks them sent, so each fires once
create or replace function public.claim_due_reminders()
returns table (user_id uuid, id text, remind_body text)
language sql security definer set search_path = public as $$
  update public.items i
     set notified_at = i.remind_at
   where i.remind_at is not null
     and i.remind_at <= now()
     and i.remind_at >  now() - interval '2 hours'
     and (i.notified_at is null or i.notified_at <> i.remind_at)
     and coalesce((i.data->>'done')::boolean, false) = false
  returning i.user_id, i.id, i.remind_body;
$$;
revoke all on function public.claim_due_reminders() from public, anon, authenticated;

-- 5. Check for due reminders every minute
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'daybook-reminders';
select cron.schedule(
  'daybook-reminders',
  '* * * * *',
  $job$
    select net.http_post(
      url     := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/reminders?action=send',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body    := '{}'::jsonb
    );
  $job$
);
