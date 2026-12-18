-- Cleanroom call rooms shared by the operator tablet and the QA dashboard.
-- Run this once in the Supabase SQL editor (or `supabase db query`).
-- The operator server writes with the service role. The dashboard anon key only reads.

create table if not exists public.call_rooms (
  id bigint generated always as identity primary key,
  room_name text not null unique,
  status text not null default 'active' check (status in ('active', 'ended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.call_rooms is
  'LiveKit room the Fill Suite 2 operator is in. QA joins the row with status active.';

alter table public.call_rooms enable row level security;
alter table public.call_rooms force row level security;

grant select on public.call_rooms to anon, authenticated;

drop policy if exists call_rooms_read on public.call_rooms;
create policy call_rooms_read on public.call_rooms
  for select
  to anon, authenticated
  using (true);

create index if not exists call_rooms_active_created_idx
  on public.call_rooms (created_at desc)
  where status = 'active';

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'call_rooms'
  ) then
    alter publication supabase_realtime add table public.call_rooms;
  end if;
end $$;
