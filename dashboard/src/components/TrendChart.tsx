import { useEffect, useRef, useState } from 'react'
import { formatCount, formatTime } from '../lib/format'
import { useViewMode } from '../lib/view-mode'
import type { Limit, Reading, Zone } from '../lib/types'
import { zoneShortName } from '../lib/voice'
import { EmptyLine } from './StatePlate'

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
  const { guided } = useViewMode()
  const windowLabel = inWindow.length >= 2 ? (guided ? 'the last 2 hours' : 'last 2 hours') : guided ? 'the latest checks on file' : 'latest readings on file'
  const place = zone ? (guided ? zoneShortName(zone) : zone.name) : 'Particles'

  return (
    <section className="plate chart-plate">
      <header className="plate-head">
        <h2>
          {guided ? `${place}: particles at 0.5 µm, ${windowLabel}` : `${place} · ≥ 0.5 µm, ${windowLabel}`}
        </h2>
        <p className="legend">
          <span className="tone-action">{guided ? 'limit' : 'action'} {limit?.action_0_5um != null ? formatCount(limit.action_0_5um) : '—'}</span>
          <span className="tone-alert">{guided ? 'early warning' : 'alert'} {limit?.alert_0_5um != null ? formatCount(limit.alert_0_5um) : '—'}</span>
        </p>
      </header>
      {series.length < 2 ? (
        <EmptyLine>
          {guided ? 'Two air checks are needed before this room can draw a line.' : 'Two readings are needed before this zone can draw a line.'}
        </EmptyLine>
      ) : (
        <Chart series={series} action={limit?.action_0_5um ?? null} alert={limit?.alert_0_5um ?? null} />
      )}
    </section>
  )
}

function Chart({ series, action, alert }: { series: Reading[]; action: number | null; alert: number | null }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(920)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(320, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const height = 240
  const pad = { l: 58, r: 92, t: 14, b: 30 }
  const max = Math.max(...series.map((reading) => reading.um_0_5), action ?? 0, alert ?? 0, 1) * 1.15
  const t0 = new Date(series[0].taken_at).getTime()
  const t1 = Math.max(new Date(series[series.length - 1].taken_at).getTime(), t0 + 1)
  const x = (reading: Reading) => pad.l + ((new Date(reading.taken_at).getTime() - t0) / (t1 - t0)) * (width - pad.l - pad.r)
  const y = (value: number) => pad.t + (1 - value / max) * (height - pad.t - pad.b)
  const line = series.map((reading, index) => `${index === 0 ? 'M' : 'L'} ${x(reading).toFixed(1)} ${y(reading.um_0_5).toFixed(1)}`).join(' ')
  const area = `${line} L ${x(series[series.length - 1]).toFixed(1)} ${y(0)} L ${x(series[0]).toFixed(1)} ${y(0)} Z`
  const last = series[series.length - 1]
  const left = pad.l
  const right = width - pad.r

  const yTicks = [0, 0.25, 0.5, 0.75].map((step) => Math.round((max * step) / 500) * 500)
  const timeTicks: number[] = []
  const half = 30 * 60 * 1000
  for (let t = Math.ceil(t0 / half) * half; t <= t1; t += half) timeTicks.push(t)
  const tx = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (right - pad.l)
  const hovered = hover != null ? series[hover] : null

  return (
    <div className="chart-wrap" ref={wrap}>
      <svg className="chart" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Particle counts over time" onMouseLeave={() => setHover(null)}>
        {alert != null ? <rect x={left} width={right - left} y={y(alert)} height={y(0) - y(alert)} className="band-ok" /> : null}
        {alert != null && action != null ? <rect x={left} width={right - left} y={y(action)} height={y(alert) - y(action)} className="band-alert" /> : null}
        {action != null ? <rect x={left} width={right - left} y={pad.t} height={y(action) - pad.t} className="band-action" /> : null}
        {yTicks.map((value) => (
          <g key={value}>
            <line x1={left} x2={right} y1={y(value)} y2={y(value)} className="grid-line" />
            <text x={left - 8} y={y(value) + 4} textAnchor="end" className="axis">{formatCount(value)}</text>
          </g>
        ))}
        {timeTicks.map((t) => (
          <text key={t} x={tx(t)} y={height - 8} textAnchor="middle" className="axis">
            {new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </text>
        ))}
        {action != null ? (
          <g>
            <line x1={left} x2={right} y1={y(action)} y2={y(action)} className="limit-action" />
            <text x={right + 6} y={y(action) + 4} className="axis tone-action-text">limit {formatCount(action)}</text>
          </g>
        ) : null}
        {alert != null ? (
          <g>
            <line x1={left} x2={right} y1={y(alert)} y2={y(alert)} className="limit-alert" />
            <text x={right + 6} y={y(alert) + 4} className="axis tone-alert-text">warning {formatCount(alert)}</text>
          </g>
        ) : null}
        <path d={area} className="series-area" />
        <path d={line} className="series" pathLength={1} />
        {series.map((reading, index) => (
          <circle
            key={reading.id ?? index}
            cx={x(reading)}
            cy={y(reading.um_0_5)}
            r={index === series.length - 1 ? 6 : hover === index ? 5 : 3.5}
            className={reading.status === 'OK' ? 'dot ok' : 'dot hot'}
            onMouseEnter={() => setHover(index)}
          >
            <title>{`${formatTime(reading.taken_at)} · ${formatCount(reading.um_0_5)} particles`}</title>
          </circle>
        ))}
        {last.status !== 'OK' ? <circle cx={x(last)} cy={y(last.um_0_5)} r={6} className="last-halo" /> : null}
        <text x={x(last)} y={y(last.um_0_5) - 12} textAnchor="end" className={last.status === 'OK' ? 'value-label' : 'value-label hot'}>
          {formatCount(last.um_0_5)}
        </text>
        {hovered ? (
          <text x={Math.min(x(hovered) + 10, right - 4)} y={Math.max(y(hovered.um_0_5) - 10, pad.t + 12)} className="value-label">
            {formatTime(hovered.taken_at)} · {formatCount(hovered.um_0_5)}
          </text>
        ) : null}
      </svg>
    </div>
  )
}
