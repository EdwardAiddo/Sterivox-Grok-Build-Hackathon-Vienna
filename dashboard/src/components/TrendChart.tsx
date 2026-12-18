import { formatCount, formatTime } from '../lib/format'
import type { Limit, Reading, Zone } from '../lib/types'

export function TrendChart({
  zone,
  readings,
  limit,
}: {
  zone: Zone | undefined
  readings: Reading[]
  limit: Limit | undefined
}) {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000
  const inWindow = readings
    .filter((reading) => new Date(reading.taken_at).getTime() >= cutoff)
    .sort((a, b) => (a.taken_at < b.taken_at ? -1 : 1))
  const series = inWindow.length >= 2 ? inWindow : [...readings].sort((a, b) => (a.taken_at < b.taken_at ? -1 : 1)).slice(-16)
  const windowLabel = inWindow.length >= 2 ? 'last 2 hours' : 'latest readings on file'

  return (
    <section className="plate chart-plate">
      <header className="plate-head">
        <h2>
          {zone ? zone.name : 'Particles'} · ≥ 0.5 µm, {windowLabel}
        </h2>
        <p className="legend">
          <span className="tone-action">action {limit?.action_0_5um != null ? formatCount(limit.action_0_5um) : '—'}</span>
          <span className="tone-alert">alert {limit?.alert_0_5um != null ? formatCount(limit.alert_0_5um) : '—'}</span>
        </p>
      </header>
      {series.length < 2 ? (
        <p className="empty">Two readings are needed before this zone can draw a line.</p>
      ) : (
        <Chart series={series} action={limit?.action_0_5um ?? null} alert={limit?.alert_0_5um ?? null} />
      )}
    </section>
  )
}

function Chart({ series, action, alert }: { series: Reading[]; action: number | null; alert: number | null }) {
  const width = 920
  const height = 230
  const pad = { l: 52, r: 16, t: 16, b: 32 }
  const max = Math.max(...series.map((reading) => reading.um_0_5), action ?? 0, alert ?? 0, 1) * 1.12
  const x = (index: number) => pad.l + (index / (series.length - 1)) * (width - pad.l - pad.r)
  const y = (value: number) => pad.t + (1 - value / max) * (height - pad.t - pad.b)
  const path = series.map((reading, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(1)} ${y(reading.um_0_5).toFixed(1)}`).join(' ')
  const last = series[series.length - 1]
  const first = series[0]

  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Particle counts over time">
      {[0.25, 0.5, 0.75, 1].map((step) => (
        <line key={step} x1={pad.l} x2={width - pad.r} y1={y(max * step)} y2={y(max * step)} className="grid-line" />
      ))}
      {action != null ? <line x1={pad.l} x2={width - pad.r} y1={y(action)} y2={y(action)} className="limit-action" /> : null}
      {alert != null ? <line x1={pad.l} x2={width - pad.r} y1={y(alert)} y2={y(alert)} className="limit-alert" /> : null}
      <path d={path} className="series" />
      <circle cx={x(series.length - 1)} cy={y(last.um_0_5)} r="4" className={last.status === 'OK' ? 'dot ok' : 'dot hot'} />
      <text x={pad.l} y={height - 8} className="axis">{formatTime(first.taken_at)}</text>
      <text x={width - pad.r} y={height - 8} textAnchor="end" className="axis hot">
        {formatTime(last.taken_at)} · {formatCount(last.um_0_5)}
      </text>
    </svg>
  )
}
