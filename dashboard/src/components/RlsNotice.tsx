import { DASHBOARD_RLS_SQL } from '../lib/rls'

export function RlsNotice({ detail }: { detail: string }) {
  return (
    <section className="plate rls">
      <h2>Anon access is blocked</h2>
      <p>{detail}</p>
      <p>Run this in the Supabase SQL editor. Keep the service role off the dashboard.</p>
      <pre>{DASHBOARD_RLS_SQL}</pre>
    </section>
  )
}
