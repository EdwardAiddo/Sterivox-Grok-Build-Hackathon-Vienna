/** Shown when the anon key cannot read or sign. Do not put the service role in the browser. */
export const DASHBOARD_RLS_SQL = `alter table public.zones enable row level security;
alter table public.limits enable row level security;
alter table public.readings enable row level security;
alter table public.deviations enable row level security;

grant select on public.zones, public.limits, public.readings, public.deviations to anon;
grant update (status, signed_by, signed_at) on public.deviations to anon;

drop policy if exists dashboard_read_zones on public.zones;
create policy dashboard_read_zones on public.zones for select to anon using (true);

drop policy if exists dashboard_read_limits on public.limits;
create policy dashboard_read_limits on public.limits for select to anon using (true);

drop policy if exists dashboard_read_readings on public.readings;
create policy dashboard_read_readings on public.readings for select to anon using (true);

drop policy if exists dashboard_read_deviations on public.deviations;
create policy dashboard_read_deviations on public.deviations for select to anon using (true);

drop policy if exists dashboard_sign_deviations on public.deviations;
create policy dashboard_sign_deviations on public.deviations
  for update to anon
  using (status = 'draft_ready')
  with check (
    status in ('approved', 'rejected')
    and signed_by is not null
    and signed_at is not null
  );`

export function isRlsError(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false
  const message = (error.message ?? '').toLowerCase()
  return (
    error.code === '42501' ||
    message.includes('row-level security') ||
    message.includes('permission denied') ||
    message.includes('not authorized')
  )
}
