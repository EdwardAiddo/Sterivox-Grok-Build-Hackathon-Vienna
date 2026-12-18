import { useEffect, useMemo, useState } from 'react'
import { DeviationPanel } from './components/DeviationPanel'
import { EventFeed } from './components/EventFeed'
import { RlsNotice } from './components/RlsNotice'
import { RoomMap } from './components/RoomMap'
import { StatusMark } from './components/StatusMark'
import { TrendChart } from './components/TrendChart'
import { useDashboard } from './hooks/useDashboard'
import { formatCount, formatDuration, formatTime, latestByZone } from './lib/format'
import type { Deviation, Reading, Zone } from './lib/types'
import './index.css'

type Screen = 'live' | 'deviations' | 'readings' | 'limits'

export default function App() {
  const data = useDashboard()
  const route = useRoute()
  const screen = route.screen
  const selected = data.deviations.find((item) => item.id === route.deviationId) ?? null

  function go(path: string) {
    window.location.hash = path
  }

  const banner = useMemo(
    () => pickBanner(data.deviations, data.readings, data.zones),
    [data.deviations, data.readings, data.zones],
  )
  const chartZone = useMemo(() => {
    const action = [...latestByZone(data.readings).values()].find((reading) => reading.status === 'ACTION')
    const zoneId = action?.zone_id ?? 'FL-02-needle'
    return data.zones.find((zone) => zone.id === zoneId) ?? data.zones[0]
  }, [data.readings, data.zones])

  return (
    <div className="app">
      <header className="topbar">
        <p className="brand">Sterivox</p>
        <nav className="nav" aria-label="Primary">
          {(['live', 'deviations', 'readings', 'limits'] as Screen[]).map((item) => (
            <button
              key={item}
              type="button"
              aria-current={screen === item ? 'page' : undefined}
              onClick={() => go(item === 'live' ? '/live' : `/${item}`)}
            >
              {item === 'live' ? 'Live' : item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </nav>
        <div className="spacer">
          <p className={`live-state ${data.live}`}>
            <span className="pulse" />
            {data.live === 'live' ? 'Live' : data.live === 'connecting' ? 'Connecting' : 'Polling'}
          </p>
          <p className="chip">Fill Suite 2 · demo data</p>
          <p className="chip strong">QA manager</p>
        </div>
      </header>

      <main className="page">
        {data.error && data.rlsBlocked ? <RlsNotice detail={data.error} /> : null}
        {data.error && !data.rlsBlocked ? (
          <section className="card">
            <h2>Cannot reach Supabase</h2>
            <p>{data.error}</p>
          </section>
        ) : null}
        {!data.error && data.emptySuspectedRls ? (
          <RlsNotice detail="Zones came back empty. With row level security on and no select policy, the anon key receives an empty set rather than an error." />
        ) : null}
        {data.loading && !data.error ? <p className="loading">Loading Fill Suite 2…</p> : null}

        {screen === 'live' && !data.loading ? (
          <LiveScreen
            zones={data.zones}
            readings={data.readings}
            deviations={data.deviations}
            limits={data.limits}
            flashId={data.flashId}
            banner={banner}
            chartZone={chartZone}
            onOpen={(id) => go(`/deviations/${id}`)}
          />
        ) : null}

        {screen === 'deviations' && !data.loading && !route.deviationId ? (
          <DeviationList deviations={data.deviations} zones={data.zones} readings={data.readings} onOpen={(id) => go(`/deviations/${id}`)} />
        ) : null}

        {screen === 'deviations' && selected ? (
          <DeviationPanel
            deviation={selected}
            zone={data.zones.find((zone) => zone.id === selected.zone_id)}
            reading={data.readings.find((reading) => reading.id === selected.reading_id)}
            limit={data.limits.find((limit) => limit.grade === data.zones.find((zone) => zone.id === selected.zone_id)?.grade)}
            onSign={data.sign}
            onBack={() => go('/deviations')}
          />
        ) : null}

        {screen === 'deviations' && !data.loading && route.deviationId && !selected && !data.error ? (
          <section className="card">
            <h1>Deviation not on file</h1>
            <p className="empty">{route.deviationId} is not in the current list.</p>
            <button type="button" className="btn ghost" onClick={() => go('/deviations')}>
              Back to deviations
            </button>
          </section>
        ) : null}

        {screen === 'readings' && !data.loading ? (
          <ReadingsTable readings={data.readings} zones={data.zones} />
        ) : null}
        {screen === 'limits' && !data.loading ? <LimitsTable limits={data.limits} /> : null}
      </main>
      <footer className="footer">Code decides, Grok writes, a human signs.</footer>
    </div>
  )
}

function LiveScreen({
  zones,
  readings,
  deviations,
  limits,
  flashId,
  banner,
  chartZone,
  onOpen,
}: {
  zones: Zone[]
  readings: Reading[]
  deviations: Deviation[]
  limits: import('./lib/types').Limit[]
  flashId: string | null
  banner: Banner | null
  chartZone: Zone | undefined
  onOpen: (id: string) => void
}) {
  const latest = latestByZone(readings)
  const within = [...latest.values()].filter((reading) => reading.status === 'OK').length
  const alerts = [...latest.values()].filter((reading) => reading.status === 'ALERT').length
  const actions = [...latest.values()].filter((reading) => reading.status === 'ACTION').length
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const today = readings.filter((reading) => new Date(reading.taken_at) >= start)
  const voice = today.filter((reading) => reading.source === 'voice').length
  const voicePct = today.length === 0 ? 0 : Math.round((voice / today.length) * 100)
  const open = deviations.filter((item) => item.status === 'open' || item.status === 'draft_ready')
  const draftLag = draftLatency(deviations, readings)
  const chartLimit = limits.find((limit) => limit.grade === chartZone?.grade)

  return (
    <>
      {banner ? (
        <div className={`banner tone-${banner.tone}`}>
          <StatusMark status={banner.tone === 'alert' ? 'ALERT' : 'ACTION'} />
          <p>{banner.text}</p>
          <button type="button" onClick={() => onOpen(banner.id)}>
            {banner.draft ? 'Open draft report' : 'Open deviation'}
          </button>
        </div>
      ) : null}
      <section className="metrics">
        <article className="card metric">
          <p className="label">Readings today</p>
          <p className="value">{formatCount(today.length)}</p>
          <p className="sub">{voicePct}% logged by voice</p>
        </article>
        <article className="card metric">
          <p className="label">Zones within limits</p>
          <p className="value">
            {within} <span>of {zones.length}</span>
          </p>
          <p className="sub">
            {alerts} alert · {actions} action
          </p>
        </article>
        <article className="card metric">
          <p className="label">Open deviations</p>
          <p className={`value ${open.length > 0 ? 'bad' : ''}`}>{open.length}</p>
          <p className="sub">{open.some((item) => item.status === 'draft_ready') ? 'awaiting QA signature' : 'none waiting on QA'}</p>
        </article>
        <article className="card metric">
          <p className="label">Reading → draft report</p>
          <p className="value">{draftLag ?? '—'}</p>
          <p className="sub">from the reading that opened it</p>
        </article>
      </section>
      <div className="live-grid">
        <RoomMap zones={zones} readings={readings} limits={limits} />
        <EventFeed readings={readings} deviations={deviations} zones={zones} flashId={flashId} onOpen={onOpen} />
      </div>
      <TrendChart
        zone={chartZone}
        readings={readings.filter((reading) => reading.zone_id === chartZone?.id)}
        limit={chartLimit}
      />
    </>
  )
}

function DeviationList({
  deviations,
  zones,
  readings,
  onOpen,
}: {
  deviations: Deviation[]
  zones: Zone[]
  readings: Reading[]
  onOpen: (id: string) => void
}) {
  const names = new Map(zones.map((zone) => [zone.id, zone.name]))
  return (
    <section className="card">
      <h1>Deviations</h1>
      {deviations.length === 0 ? (
        <p className="empty">No deviations yet. An action reading from the line opens one here.</p>
      ) : (
        <ul className="dev-list">
          {deviations.map((deviation) => {
            const reading = readings.find((item) => item.id === deviation.reading_id)
            return (
              <li key={deviation.id}>
                <button type="button" onClick={() => onOpen(deviation.id)}>
                  <span className={`badge status-${deviation.status}`}>{deviation.status.replace('_', ' ')}</span>
                  <strong>{deviation.id}</strong>
                  <span>{names.get(deviation.zone_id) ?? deviation.zone_id}</span>
                  <span>{reading ? `${reading.status} · ${formatCount(reading.um_0_5)} /m³` : 'no linked reading'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function ReadingsTable({ readings, zones }: { readings: Reading[]; zones: Zone[] }) {
  const names = new Map(zones.map((zone) => [zone.id, zone.name]))
  return (
    <section className="card">
      <h1>Readings</h1>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Zone</th>
              <th>≥ 0.5 µm</th>
              <th>≥ 5 µm</th>
              <th>Status</th>
              <th>Operator</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {readings.slice(0, 80).map((reading) => (
              <tr key={reading.id} className={reading.status === 'ACTION' ? 'row-action' : undefined}>
                <td>{formatTime(reading.taken_at)}</td>
                <td>{names.get(reading.zone_id) ?? reading.zone_id}</td>
                <td>{formatCount(reading.um_0_5)}</td>
                <td>{formatCount(reading.um_5)}</td>
                <td className={`tone-${reading.status.toLowerCase()}`}>
                  <StatusMark status={reading.status} /> {reading.status}
                </td>
                <td>{reading.operator_id}</td>
                <td>{reading.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function LimitsTable({ limits }: { limits: import('./lib/types').Limit[] }) {
  return (
    <section className="card">
      <h1>Limits</h1>
      <p className="hint">EU GMP Annex 1 (2022), in operation. Alert limits are the site early warning.</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Grade</th>
              <th>Alert ≥ 0.5 µm</th>
              <th>Action ≥ 0.5 µm</th>
              <th>Action ≥ 5 µm</th>
            </tr>
          </thead>
          <tbody>
            {limits.map((limit) => (
              <tr key={limit.grade}>
                <td>Grade {limit.grade}</td>
                <td>{limit.alert_0_5um == null ? '—' : formatCount(limit.alert_0_5um)}</td>
                <td>{limit.action_0_5um == null ? '—' : formatCount(limit.action_0_5um)}</td>
                <td>{limit.action_5um == null ? '—' : formatCount(limit.action_5um)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

type Banner = { id: string; text: string; tone: 'action' | 'alert'; draft: boolean }

function pickBanner(deviations: Deviation[], readings: Reading[], zones: Zone[]): Banner | null {
  const open = deviations.filter((item) => item.status === 'open' || item.status === 'draft_ready')
  if (open.length === 0) return null
  const ranked = [...open].sort((a, b) => score(b, readings) - score(a, readings) || (a.created_at < b.created_at ? 1 : -1))
  const deviation = ranked[0]
  const reading = readings.find((item) => item.id === deviation.reading_id)
  const zone = zones.find((item) => item.id === deviation.zone_id)
  const tone = reading?.status === 'ALERT' ? 'alert' : 'action'
  const where = zone ? `Grade ${zone.grade} ${zone.name}` : deviation.zone_id
  const count = reading ? ` at ${formatCount(reading.um_0_5)} /m³` : ''
  const ready = deviation.status === 'draft_ready' ? ' Report draft ready for review.' : ' Investigation still open.'
  return {
    id: deviation.id,
    tone,
    draft: deviation.status === 'draft_ready',
    text: `${tone.toUpperCase()} · ${deviation.id} ${where}${count}.${ready}`,
  }
}

function score(deviation: Deviation, readings: Reading[]): number {
  const reading = readings.find((item) => item.id === deviation.reading_id)
  return (deviation.status === 'draft_ready' ? 2 : 0) + (reading?.status === 'ACTION' ? 2 : reading?.status === 'ALERT' ? 1 : 0)
}

function draftLatency(deviations: Deviation[], readings: Reading[]): string | null {
  const drafts = deviations.filter((item) => item.report_markdown && item.reading_id)
  const latest = drafts[0]
  if (!latest?.reading_id) return null
  const reading = readings.find((item) => item.id === latest.reading_id)
  if (!reading) return null
  return formatDuration(new Date(latest.created_at).getTime() - new Date(reading.taken_at).getTime())
}

function useRoute(): { screen: Screen; deviationId: string | null } {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    if (!window.location.hash) window.location.hash = '/live'
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  const path = hash.replace(/^#/, '') || '/live'
  const parts = path.split('/').filter(Boolean)
  const head = parts[0]
  const screen: Screen = head === 'deviations' || head === 'readings' || head === 'limits' ? head : 'live'
  return { screen, deviationId: screen === 'deviations' ? parts[1] ?? null : null }
}
