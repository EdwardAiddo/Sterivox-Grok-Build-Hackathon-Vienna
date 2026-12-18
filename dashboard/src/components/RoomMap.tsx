import { Component, lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { formatCount, latestByZone } from '../lib/format'
import { useViewMode } from '../lib/view-mode'
import type { Deviation, Limit, Reading, ReadingStatus, Zone } from '../lib/types'
import { gradeSentence, openDeviation, zoneShortName } from '../lib/voice'
import { CountUp } from './CountUp'
import { EmptyLine } from './StatePlate'
import { gsap, useGSAP } from './gsap'
import { StatusPill } from './StatusPill'
import { Tooltip } from './ui/tooltip'

const SuiteScene = lazy(() => import('./SuiteScene'))
const VIEW_KEY = 'sterivox-3d'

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
  deviations,
  onOpen,
}: {
  zones: Zone[]
  readings: Reading[]
  limits: Limit[]
  deviations: Deviation[]
  onOpen: (id: string) => void
}) {
  const { guided } = useViewMode()
  const [solid, setSolid] = useState(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'on'
    } catch {
      return false
    }
  })
  const [broken, setBroken] = useState<string | null>(null)
  const [reduceMotion, setReduceMotion] = useState(false)
  const latest = latestByZone(readings)

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const apply = () => setReduceMotion(media.matches)
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])

  function remember(on: boolean) {
    try {
      localStorage.setItem(VIEW_KEY, on ? 'on' : 'off')
    } catch {
      /* the toggle still applies for this visit */
    }
  }

  function toggleSolid() {
    const next = !(solid && !broken)
    setBroken(null)
    setSolid(next)
    remember(next)
  }
  const byId = new Map(zones.map((zone) => [zone.id, zone]))
  const placed = new Set<string>(PLACED)
  const extras = zones.filter((zone) => !placed.has(zone.id))
  const hasFloor = zones.some((zone) => placed.has(zone.id))

  return (
    <section className="plate map-plate" aria-labelledby="floor-title">
      <header className="plate-head">
        <div>
          <h2 id="floor-title">{guided ? 'Air cleanliness check' : 'Fill Suite 2'}</h2>
          {guided ? <p className="map-place">Fill Suite 2</p> : null}
        </div>
        <div className="map-tools">
          <button type="button" className="view-toggle" aria-pressed={solid && broken === null} onClick={toggleSolid}>
            3D view
          </button>
        <p className="legend">
          <StatusPill status="OK" />
          <StatusPill status="ALERT" />
          <StatusPill status="ACTION" />
        </p>
        </div>
      </header>
      {broken ? <EmptyLine>The 3D view did not start. The floor plan is still here.</EmptyLine> : null}
      {solid && broken === null ? (
        <SceneBoundary onFail={() => { setBroken('failed'); setSolid(false); remember(false) }}>
          <Suspense fallback={<p className="map-place">Opening the 3D view.</p>}>
            <div className="suite-stage">
              <SuiteScene
                zones={zones}
                readings={readings}
                deviations={deviations}
                onOpen={onOpen}
                reduceMotion={reduceMotion}
              />
            </div>
          </Suspense>
        </SceneBoundary>
      ) : null}
      {!solid || broken !== null ? (<>
      {zones.length === 0 ? <EmptyLine>Each room appears when the suite can be read.</EmptyLine> : null}
      {!hasFloor && zones.length > 0 ? (
        <div className="extra-zones">
          {zones.map((zone) => (
            <ZoneTile
              key={zone.id}
              zone={zone}
              reading={latest.get(zone.id)}
              limits={limits}
              deviation={openDeviation(deviations, zone.id)}
              onOpen={onOpen}
            />
          ))}
        </div>
      ) : null}
      {hasFloor ? (
        <>
          <div className="plan" role="group" aria-label="Floor plan of Fill Suite 2">
            <ZoneTile
              zone={byId.get('PREP-C')}
              reading={latest.get('PREP-C')}
              limits={limits}
              deviation={byId.get('PREP-C') ? openDeviation(deviations, 'PREP-C') : undefined}
              onOpen={onOpen}
              className="room-prep"
            />
            <div className="fill-shell">
              <ZoneTile
                zone={byId.get('FILL-ROOM')}
                reading={latest.get('FILL-ROOM')}
                limits={limits}
                deviation={byId.get('FILL-ROOM') ? openDeviation(deviations, 'FILL-ROOM') : undefined}
                onOpen={onOpen}
                className="room-fill"
              />
              <div className="rabs">
                <p className="rabs-label">RABS</p>
                <ZoneTile
                  zone={byId.get('FL-02-needle')}
                  reading={latest.get('FL-02-needle')}
                  limits={limits}
                  deviation={byId.get('FL-02-needle') ? openDeviation(deviations, 'FL-02-needle') : undefined}
                  onOpen={onOpen}
                />
                <ZoneTile
                  zone={byId.get('FL-02-stopper')}
                  reading={latest.get('FL-02-stopper')}
                  limits={limits}
                  deviation={byId.get('FL-02-stopper') ? openDeviation(deviations, 'FL-02-stopper') : undefined}
                  onOpen={onOpen}
                />
              </div>
            </div>
            <ZoneTile
              zone={byId.get('AIRLOCK-B')}
              reading={latest.get('AIRLOCK-B')}
              limits={limits}
              deviation={byId.get('AIRLOCK-B') ? openDeviation(deviations, 'AIRLOCK-B') : undefined}
              onOpen={onOpen}
              className="room-airlock"
            />
            <ZoneTile
              zone={byId.get('CORRIDOR-D')}
              reading={latest.get('CORRIDOR-D')}
              limits={limits}
              deviation={byId.get('CORRIDOR-D') ? openDeviation(deviations, 'CORRIDOR-D') : undefined}
              onOpen={onOpen}
              className="room-corridor"
            />
          </div>
          {extras.length > 0 ? (
            <div className="extra-zones">
              {extras.map((zone) => (
                <ZoneTile
                  key={zone.id}
                  zone={zone}
                  reading={latest.get(zone.id)}
                  limits={limits}
                  deviation={openDeviation(deviations, zone.id)}
                  onOpen={onOpen}
                />
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      </>) : null}
    </section>
  )
}

class SceneBoundary extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(): void {
    this.props.onFail()
  }

  render() {
    if (this.state.failed) return null
    return this.props.children
  }
}

function roomTitle(zone: Zone, guided: boolean): string {
  if (guided) return zoneShortName(zone)
  const planned = PLAN_LABEL[zone.id]
  if (!zone.name || zone.name === zone.id) return planned ?? zone.id
  return zone.name
}

function ZoneTile({
  zone,
  reading,
  limits,
  deviation,
  onOpen,
  className = '',
}: {
  zone: Zone | undefined
  reading: Reading | undefined
  limits: Limit[]
  deviation: Deviation | undefined
  onOpen: (id: string) => void
  className?: string
}) {
  const ref = useRef<HTMLElement>(null)
  const { guided } = useViewMode()
  const status: ReadingStatus | 'waiting' = reading?.status ?? 'waiting'

  useGSAP(() => {
    const ring = ref.current?.querySelector('.action-ring')
    if (!ring || status !== 'ACTION') return
    const mm = gsap.matchMedia()
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.fromTo(
        ring,
        { autoAlpha: 0.95, scale: 1 },
        { autoAlpha: 0.28, scale: 1.035, duration: 1.6, ease: 'sterivox', repeat: -1, yoyo: true },
      )
    })
    return () => mm.revert()
  }, { scope: ref, dependencies: [status] })

  if (!zone) return null
  const limit = limits.find((item) => item.grade === zone.grade)
  const cap = limit?.action_0_5um
  const limitText = cap == null ? (guided ? 'no particle limit' : 'no count limit') : guided ? `max ${formatCount(cap)}` : `action ${formatCount(cap)}`
  const title = roomTitle(zone, guided)
  const classNames = `room status-${status === 'waiting' ? 'unknown' : status.toLowerCase()} ${className}`

  function keepGrade(event: MouseEvent | KeyboardEvent) {
    event.stopPropagation()
  }

  return (
    <article ref={ref} className={classNames}>
      {status === 'ACTION' ? <span className="action-ring" aria-hidden="true" /> : null}
      {deviation ? (
        <button type="button" className="room-hit" aria-label={`Open ${title}`} onClick={() => onOpen(deviation.id)} />
      ) : null}
      <div>
        <h3>{title}</h3>
        <Tooltip label={gradeSentence(zone.grade)}>
          <button type="button" className="grade-tip" onClick={keepGrade} onKeyDown={keepGrade}>
            Grade {zone.grade}
          </button>
        </Tooltip>
      </div>
      <div className="room-read">
        <p className="count">
          {reading ? (
            <>
              <CountUp value={reading.um_0_5} />
              <span className="unit">{guided ? 'particles' : '/m³'}</span>
            </>
          ) : (
            <span className="unit">No reading</span>
          )}
        </p>
        <p className="status-line">
          <StatusPill status={status} />
          <span>{limitText}</span>
        </p>
      </div>
    </article>
  )
}
