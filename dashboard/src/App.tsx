import { useEffect, useMemo, useState } from 'react'
import { CleanroomCall } from './components/CleanroomCall'
import { Clock } from './components/Clock'
import { DeviationAlert } from './components/DeviationAlert'
import { DeviationPanel } from './components/DeviationPanel'
import { EventFeed } from './components/EventFeed'
import { GlossaryRow } from './components/GlossaryChip'
import { NowStrip } from './components/NowStrip'
import { RlsNotice } from './components/RlsNotice'
import { RoomMap } from './components/RoomMap'
import { EmptyLine, StatePlate } from './components/StatePlate'
import { StatusPill } from './components/StatusPill'
import { TrendChart } from './components/TrendChart'
import { ViewModeToggle } from './components/ViewModeToggle'
import { Tabs, TabsList, TabsTrigger } from './components/ui/tabs'
import { Tooltip } from './components/ui/tooltip'
import { attachSquircles } from './components/squircles'
import { useDashboard } from './hooks/useDashboard'
import { formatCount, formatDuration, formatTime, latestByZone } from './lib/format'
import { useViewMode } from './lib/view-mode'
import type { Deviation, Limit, Reading, Zone } from './lib/types'
import { deviationHeadline, liveLabel, liveTip, navLabel } from './lib/voice'
import './index.css'

type Screen = 'live' | 'deviations' | 'readings' | 'limits'

export default function App() {
  const data = useDashboard()
  const { mode, guided } = useViewMode()
  const route = useRoute()
  const [callOpen, setCallOpen] = useState(false)
  useEffect(() => attachSquircles(document.getElementById('root')), [])
  const screen = route.screen
  const selected = data.deviations.find((item) => item.id === route.deviationId) ?? null

  function go(path: string) {
    window.location.hash = path
  }

  const banner = useMemo(
    () => pickBanner(data.deviations, data.readings, data.zones, data.limits),
    [data.deviations, data.readings, data.zones, data.limits],
  )
  const chartZone = useMemo(() => {
    const action = [...latestByZone(data.readings).values()].find((reading) => reading.status === 'ACTION')
    const zoneId = action?.zone_id ?? 'FL-02-needle'
    return data.zones.find((zone) => zone.id === zoneId) ?? data.zones[0]
  }, [data.readings, data.zones])

  return (
    <div className="app">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="topbar">
        <p className="brand">
          <span className="brand-slot">
            {/* SVG logo is added later at public/sterivox-mark.svg */}
            <img className="brand-mark" src="/sterivox-mark.svg" alt="" width={36} height={36} />
          </span>
          Sterivox
        </p>
        <Tabs value={screen} onValueChange={(value) => go(value === 'live' ? '/live' : `/${value}`)}>
          <TabsList className="nav" aria-label="Primary">
            <TabsTrigger className="nav-tab" value="live">
              {navLabel('live', mode)}
            </TabsTrigger>
            <TabsTrigger className="nav-tab" value="deviations">
              {navLabel('deviations', mode)}
            </TabsTrigger>
            <TabsTrigger className="nav-tab" value="readings">
              {navLabel('readings', mode)}
            </TabsTrigger>
            <TabsTrigger className="nav-tab" value="limits">
              {navLabel('limits', mode)}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="top-meta">
          <ViewModeToggle />
          <Tooltip label={liveTip(data.live, mode)}>
            <span className={`live-state ${data.live}`} tabIndex={0}>
              <span className="pulse" aria-hidden="true" />
              {liveLabel(data.live, mode)}
            </span>
          </Tooltip>
          <Clock />
        </div>
      </header>

      <main id="content" className="page">
        {guided ? <NowStrip deviations={data.deviations} /> : null}
        {guided ? <GlossaryRow /> : null}
        {data.error && data.rlsBlocked ? <RlsNotice detail={data.error} /> : null}
        {data.error && !data.rlsBlocked ? (
          <StatePlate
            tone="error"
            title="The suite cannot be read"
            detail={data.error}
          >
            <p className="hint">Refresh the page. Nothing on this screen is written back to the record.</p>
          </StatePlate>
        ) : null}
        {!data.error && data.emptySuspectedRls ? (
          <RlsNotice detail="Zones came back empty. With row level security on and no select policy, the anon key receives an empty set rather than an error." />
        ) : null}
        {data.loading && data.zones.length === 0 && !data.error ? (
          <StatePlate
            tone="loading"
            title="Loading Fill Suite 2"
            detail={guided ? 'Rooms and the latest air checks are on their way.' : 'Zones, limits, and the latest readings are on their way.'}
          />
        ) : null}

        {screen === 'live' && showData(data) ? (
          <LiveScreen
            zones={data.zones}
            readings={data.readings}
            deviations={data.deviations}
            limits={data.limits}
            flashId={data.flashId}
            banner={banner}
            chartZone={chartZone}
            onOpen={(id) => go(`/deviations/${id}`)}
            onJoin={() => setCallOpen(true)}
          />
        ) : null}

        {screen === 'deviations' && showData(data) && !route.deviationId ? (
          <DeviationList
            deviations={data.deviations}
            zones={data.zones}
            readings={data.readings}
            limits={data.limits}
            onOpen={(id) => go(`/deviations/${id}`)}
          />
        ) : null}

        {screen === 'deviations' && selected ? (
          <DeviationPanel
            deviation={selected}
            zone={data.zones.find((zone) => zone.id === selected.zone_id)}
            reading={data.readings.find((reading) => reading.id === selected.reading_id)}
            limit={data.limits.find((limit) => limit.grade === data.zones.find((zone) => zone.id === selected.zone_id)?.grade)}
            onSign={data.sign}
            onBack={() => go('/deviations')}
            onJoin={selected && data.readings.find((reading) => reading.id === selected.reading_id)?.status === 'ACTION' ? () => setCallOpen(true) : undefined}
          />
        ) : null}

        {screen === 'deviations' && showData(data) && route.deviationId && !selected ? (
          <StatePlate
            tone="empty"
            title={guided ? 'That investigation is not on file' : 'Deviation not on file'}
            detail={guided ? 'It is not in the current list.' : `${route.deviationId} is not in the current list.`}
          >
            <button type="button" className="btn ghost" onClick={() => go('/deviations')}>
              {guided ? 'Back to investigations' : 'Back to deviations'}
            </button>
          </StatePlate>
        ) : null}

        {screen === 'readings' && showData(data) ? <ReadingsTable readings={data.readings} zones={data.zones} /> : null}
        {screen === 'limits' && showData(data) ? <LimitsTable limits={data.limits} /> : null}
      </main>
      <DeviationAlert
        deviations={data.deviations}
        zones={data.zones}
        readings={data.readings}
        limits={data.limits}
        ready={!data.loading}
      />
      {callOpen ? <CleanroomCall roomName={data.callRoom?.room_name ?? null} onClose={() => setCallOpen(false)} /> : null}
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
  onJoin,
}: {
  zones: Zone[]
  readings: Reading[]
  deviations: Deviation[]
  limits: Limit[]
  flashId: string | null
  banner: Banner | null
  chartZone: Zone | undefined
  onOpen: (id: string) => void
  onJoin: () => void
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
  const { guided } = useViewMode()

  return (
    <div className="board">
      {banner ? (
        <div className={`banner tone-${banner.tone}`}>
          <StatusPill status={banner.tone === 'alert' ? 'ALERT' : 'ACTION'} />
          <div className="banner-copy">
            <p className="banner-lead">{guided ? (banner.tone === 'action' ? 'Too many particles: investigation opened' : 'Particle count is high. The investigation is open.') : banner.text}</p>
            <p className="banner-headline">{banner.headline}</p>
          </div>
          <div className="banner-actions">
            {banner.action ? (
              <button type="button" className="join-call" onClick={onJoin}>
                Join cleanroom call
              </button>
            ) : null}
            <button type="button" onClick={() => onOpen(banner.id)}>
              {banner.draft ? (guided ? 'Open the draft' : 'Open draft report') : guided ? 'Open the investigation' : 'Open deviation'}
            </button>
          </div>
        </div>
      ) : null}
      <div className="live-split">
        <RoomMap zones={zones} readings={readings} limits={limits} deviations={deviations} onOpen={onOpen} />
        <EventFeed readings={readings} deviations={deviations} zones={zones} limits={limits} flashId={flashId} onOpen={onOpen} />
      </div>
      <section className="readout" aria-label="Suite readout">
        <article>
          <p className="value">{formatCount(today.length)}</p>
          <p className="label">{guided ? 'Air checks today' : 'Readings today'}</p>
          <p className="sub">{voicePct}% {guided ? 'spoken by an operator' : 'logged by voice'}</p>
        </article>
        <article>
          <p className="value">
            {within}
            <span> of {zones.length}</span>
          </p>
          <p className="label">{guided ? 'Rooms within the limit' : 'Zones within limits'}</p>
          <p className="sub">
            {alerts} {guided ? 'early warning' : 'alert'} · {actions} {guided ? 'over limit' : 'action'}
          </p>
        </article>
        <article>
          <p className={`value ${open.length > 0 ? 'bad' : ''}`}>{open.length}</p>
          <p className="label">{guided ? 'Open investigations' : 'Open deviations'}</p>
          <p className="sub">{open.some((item) => item.status === 'draft_ready') ? 'Awaiting QA signature' : 'None waiting on QA'}</p>
        </article>
        <article>
          <p className="value">{draftLag ?? '—'}</p>
          <p className="label">{guided ? 'Check to draft' : 'Reading to draft'}</p>
          <p className="sub">{guided ? 'From the air check that opened it' : 'From the reading that opened it'}</p>
        </article>
      </section>
      <TrendChart
        zone={chartZone}
        readings={readings.filter((reading) => reading.zone_id === chartZone?.id)}
        limit={chartLimit}
      />
    </div>
  )
}

function DeviationList({
  deviations,
  zones,
  readings,
  limits,
  onOpen,
}: {
  deviations: Deviation[]
  zones: Zone[]
  readings: Reading[]
  limits: Limit[]
  onOpen: (id: string) => void
}) {
  const { guided } = useViewMode()
  return (
    <section className="plate">
      <h1>{guided ? 'Investigations' : 'Deviations'}</h1>
      {deviations.length === 0 ? (
        <EmptyLine>
          {guided
            ? 'No investigation is open. A room that goes over its particle limit opens one here.'
            : 'No deviations yet. An action reading from the line opens one here.'}
        </EmptyLine>
      ) : (
        <ul className="dev-list">
          {deviations.map((deviation) => {
            const zone = zones.find((item) => item.id === deviation.zone_id)
            const reading = readings.find((item) => item.id === deviation.reading_id)
            const limit = limits.find((item) => item.grade === zone?.grade)
            return (
              <li key={deviation.id}>
                <button type="button" onClick={() => onOpen(deviation.id)}>
                  <StatusPill status={deviation.status} />
                  <strong className="dev-headline">{deviationHeadline(deviation, zone, reading, limit)}</strong>
                  {guided ? null : <span>{deviation.id}</span>}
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
  const { guided } = useViewMode()
  const names = new Map(zones.map((zone) => [zone.id, zone.name]))
  return (
    <section className="plate">
      <h1>{guided ? 'Air cleanliness check' : 'Readings'}</h1>
      {readings.length === 0 ? (
        <EmptyLine>
          {guided
            ? 'No air check yet. Counts appear here after an operator logs a room.'
            : 'No readings yet. Rows appear here after an operator logs a zone.'}
        </EmptyLine>
      ) : (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>{guided ? 'Room' : 'Zone'}</th>
              <th>{guided ? 'Particles at 0.5 µm' : '≥ 0.5 µm'}</th>
              <th>{guided ? 'Larger particles' : '≥ 5 µm'}</th>
              <th>Status</th>
              <th>Operator</th>
              <th>{guided ? 'How it was logged' : 'Source'}</th>
            </tr>
          </thead>
          <tbody>
            {readings.slice(0, 80).map((reading) => (
              <tr key={reading.id} className={reading.status === 'ACTION' ? 'row-action' : undefined}>
                <td>{formatTime(reading.taken_at)}</td>
                <td>{names.get(reading.zone_id) ?? reading.zone_id}</td>
                <td>{formatCount(reading.um_0_5)}</td>
                <td>{formatCount(reading.um_5)}</td>
                <td>
                  <StatusPill status={reading.status} />
                </td>
                <td>{reading.operator_id}</td>
                <td>{guided ? sourceLabel(reading.source) : reading.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </section>
  )
}

function sourceLabel(source: string): string {
  if (source === 'voice') return 'Spoken'
  if (source === 'manual') return 'Typed'
  return source
}

function LimitsTable({ limits }: { limits: Limit[] }) {
  const { guided } = useViewMode()
  return (
    <section className="plate">
      <h1>{guided ? 'How clean the air must be' : 'Limits'}</h1>
      <p className="hint">
        {guided
          ? 'These numbers come from EU GMP Annex 1 (2022), while the line is running. An early warning sits below the limit that opens an investigation.'
          : 'EU GMP Annex 1 (2022), in operation. Alert limits are the site early warning.'}
      </p>
      {limits.length === 0 ? (
        <EmptyLine>Grade limits appear here once the suite can read them.</EmptyLine>
      ) : (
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
      )}
    </section>
  )
}

type Banner = { id: string; text: string; headline: string; tone: 'action' | 'alert'; draft: boolean; action: boolean }

function pickBanner(deviations: Deviation[], readings: Reading[], zones: Zone[], limits: Limit[]): Banner | null {
  const open = deviations.filter((item) => item.status === 'open' || item.status === 'draft_ready')
  if (open.length === 0) return null
  const ranked = [...open].sort((a, b) => score(b, readings) - score(a, readings) || (a.created_at < b.created_at ? 1 : -1))
  const deviation = ranked[0]
  const reading = readings.find((item) => item.id === deviation.reading_id)
  const zone = zones.find((item) => item.id === deviation.zone_id)
  const limit = limits.find((item) => item.grade === zone?.grade)
  const tone = reading?.status === 'ALERT' ? 'alert' : 'action'
  const where = zone ? `Grade ${zone.grade} ${zone.name}` : deviation.zone_id
  const count = reading ? ` at ${formatCount(reading.um_0_5)} /m³` : ''
  const ready = deviation.status === 'draft_ready' ? ' Report draft ready for review.' : ' Investigation still open.'
  return {
    id: deviation.id,
    tone,
    draft: deviation.status === 'draft_ready',
    action: reading?.status === 'ACTION',
    headline: deviationHeadline(deviation, zone, reading, limit),
    text: `${tone.toUpperCase()} · ${deviation.id} ${where}${count}.${ready}`,
  }
}

function showData(data: { loading: boolean; error: string | null; zones: Zone[]; emptySuspectedRls: boolean }): boolean {
  if (data.emptySuspectedRls) return false
  if (data.loading && data.zones.length === 0) return false
  if (data.error && data.zones.length === 0) return false
  return true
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
