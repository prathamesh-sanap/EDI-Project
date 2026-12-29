-- Run this in Supabase SQL editor (or via migrations) before using the app.

create table if not exists public.users (
  email text primary key,
  name text,
  google_refresh_token text,
  google_access_token text,
  google_token_expiry timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.deadlines (
  id uuid primary key default gen_random_uuid(),
  user_email text not null references public.users(email) on delete cascade,
  source text not null check (source in ('gmail','screenshot')),
  source_id text, -- gmail message id (for dedupe)
  source_link text,
  title text not null,
  due_at timestamptz not null,
  timezone text,
  description text,
  confidence numeric,
  status text not null default 'pending' check (status in ('pending','approved','added','dismissed')),
  calendar_event_id text,
  created_at timestamptz not null default now()
);

create index if not exists deadlines_user_email_idx on public.deadlines(user_email);
create index if not exists deadlines_user_status_idx on public.deadlines(user_email, status);
-- Prevent duplicate imports of the same Gmail message for the same user
create unique index if not exists deadlines_user_source_msg_uidx
  on public.deadlines(user_email, source, source_id)
  where source_id is not null;

-- Note: This app uses the Supabase SERVICE ROLE key from server-side code only.
-- Do NOT expose the service role key to the browser. RLS can remain enabled;
-- the service role bypasses it for server operations.
alter table public.users enable row level security;
alter table public.deadlines enable row level security;
