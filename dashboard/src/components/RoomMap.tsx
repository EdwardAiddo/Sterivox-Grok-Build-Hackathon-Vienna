import { useRef } from 'react'
import { formatCount, latestByZone } from '../lib/format'
import type { Limit, Reading, ReadingStatus, Zone } from '../lib/types'
import { CountUp } from './CountUp'
import { gsap, useGSAP } from './gsap'
import { StatusMark } from './StatusMark'

const PLACED = ['PREP-C', 'FILL-ROOM', 'FL-02-needle', 'FL-02-stopper', 'CORRIDOR-D', 'AIRLOCK-B'] as const

const PLAN_LABEL: Record<string, string> = {
  'FL-02-needle': 'RABS needle zone',
  'FL-02-stopper': 'Stopper bowl',
  'FILL-ROOM': 'Fill room',
  'AIRLOCK-B': 'Airlock',
  'PREP-C': 'Prep',
  'CORRIDOR-D': 'Corridor',
}

export function RoomMap({
  zones,
  readings,
  limits,
}: {
  zones: Zone[]
  readings: Reading[]
  limits: Limit[]
}) {
  const latest = latestByZone(readings)
  const byId = new Map(zones.map((zone) => [zone.id, zone]))
  const placed = new Set<string>(PLACED)
  const extras = zones.filter((zone) => !placed.has(zone.id))
  const hasFloor = zones.some((zone) => placed.has(zone.id))

  return (
    <section className="plate map-plate" aria-labelledby="floor-title">
      <header className="plate-head">
        <h2 id="floor-title">Fill Suite 2</h2>
        <p className="legend">
          <span><StatusMark status="OK" /> OK</span>
          <span><StatusMark status="ALERT" /> Alert</span>
          <span><StatusMark status="ACTION" /> Action</span>
        </p>
      </header>
      {zones.length === 0 ? <p className="empty">Each room appears when the suite can be read.</p> : null}
      {!hasFloor && zones.length > 0 ? (
        <div className="extra-zones">
          {zones.map((zone) => (
            <ZoneTile key={zone.id} zone={zone} reading={latest.get(zone.id)} limits={limits} />
          ))}
        </div>
      ) : null}
      {hasFloor ? (
        <>
          <div className="plan" role="group" aria-label="Floor plan of Fill Suite 2">
            <ZoneTile zone={byId.get('PREP-C')} reading={latest.get('PREP-C')} limits={limits} className="room-prep" />
            <div className="fill-shell">
              <ZoneTile zone={byId.get('FILL-ROOM')} reading={latest.get('FILL-ROOM')} limits={limits} className="room-fill" />
              <div className="rabs">
                <p className="rabs-label">RABS</p>
                <ZoneTile zone={byId.get('FL-02-needle')} reading={latest.get('FL-02-needle')} limits={limits} />
                <ZoneTile zone={byId.get('FL-02-stopper')} reading={latest.get('FL-02-stopper')} limits={limits} />
              </div>
            </div>
            <ZoneTile zone={byId.get('AIRLOCK-B')} reading={latest.get('AIRLOCK-B')} limits={limits} className="room-airlock" />
            <ZoneTile zone={byId.get('CORRIDOR-D')} reading={latest.get('CORRIDOR-D')} limits={limits} className="room-corridor" />
          </div>
          {extras.length > 0 ? (
            <div className="extra-zones">
              {extras.map((zone) => (
                <ZoneTile key={zone.id} zone={zone} reading={latest.get(zone.id)} limits={limits} />
              ))}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function roomTitle(zone: Zone): string {
  const planned = PLAN_LABEL[zone.id]
  if (!zone.name || zone.name === zone.id) return planned ?? zone.id
  return zone.name
}

function ZoneTile({
  zone,
  reading,
  limits,
  className = '',
}: {
  zone: Zone | undefined
  reading: Reading | undefined
  limits: Limit[]
  className?: string
}) {
  const ref = useRef<HTMLElement>(null)
  const status: ReadingStatus | 'unknown' = reading?.status ?? 'unknown'

  useGSAP(() => {
    const ring = ref.current?.querySelector('.action-ring')
    if (!ring || status !== 'ACTION') return
    const mm = gsap.matchMedia()
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.fromTo(
        ring,
        { autoAlpha: 0.95, scale: 1 },
        { autoAlpha: 0.28, scale: 1.035, duration: 1.6, ease: 'sine.inOut', repeat: -1, yoyo: true },
      )
    })
    return () => mm.revert()
  }, { scope: ref, dependencies: [status] })

  if (!zone) return null
  const limit = limits.find((item) => item.grade === zone.grade)
  const limitText = limit?.action_0_5um != null ? `action ${formatCount(limit.action_0_5um)}` : 'no count limit'
  const title = roomTitle(zone)

  return (
    <article ref={ref} className={`room status-${status} ${className}`}>
      {status === 'ACTION' ? <span className="action-ring" aria-hidden="true" /> : null}
      <div>
        <h3>{title}</h3>
        <p className="grade">Grade {zone.grade}</p>
      </div>
      <div className="room-read">
        <p className="count">
          {reading ? (
            <>
              <CountUp value={reading.um_0_5} />
              <span className="unit">/m³</span>
            </>
          ) : (
            <span className="unit">No reading</span>
          )}
        </p>
        <p className={`status-line tone-${status}`}>
          {reading ? <StatusMark status={reading.status} /> : null}
          {reading ? reading.status : 'Waiting'}
          <span> · {limitText}</span>
        </p>
      </div>
    </article>
  )
}
