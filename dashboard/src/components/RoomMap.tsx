import { formatCount, latestByZone } from '../lib/format'
import type { Limit, Reading, ReadingStatus, Zone } from '../lib/types'
import { StatusMark } from './StatusMark'

const PLACED = new Set(['PREP-C', 'FILL-ROOM', 'FL-02-needle', 'FL-02-stopper', 'CORRIDOR-D', 'AIRLOCK-B'])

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
  const extras = zones.filter((zone) => !PLACED.has(zone.id))
  const hasFloor = zones.some((zone) => PLACED.has(zone.id))

  return (
    <section className="card map-card">
      <header className="card-head">
        <h2>Room map · Fill Suite 2</h2>
        <p className="legend">
          <span className="tone-ok"><StatusMark status="OK" /> OK</span>
          <span className="tone-alert"><StatusMark status="ALERT" /> Alert</span>
          <span className="tone-action"><StatusMark status="ACTION" /> Action</span>
        </p>
      </header>
      {zones.length === 0 ? <p className="empty">Each zone gets a tile once readings can be read.</p> : null}
      {!hasFloor && zones.length > 0 ? (
        <div className="extra-zones">
          {zones.map((zone) => (
            <ZoneTile key={zone.id} zone={zone} reading={latest.get(zone.id)} limits={limits} />
          ))}
        </div>
      ) : null}
      {hasFloor ? (
        <>
          <div className="floor">
            <ZoneTile zone={byId.get('PREP-C')} reading={latest.get('PREP-C')} limits={limits} className="prep" />
            <div className="suite">
              <ZoneTile zone={byId.get('FILL-ROOM')} reading={latest.get('FILL-ROOM')} limits={limits} className="wide" />
              <div className="rabs">
                <p className="rabs-label">RABS · filling line FL-02 · grade A</p>
                <ZoneTile zone={byId.get('FL-02-needle')} reading={latest.get('FL-02-needle')} limits={limits} />
                <ZoneTile zone={byId.get('FL-02-stopper')} reading={latest.get('FL-02-stopper')} limits={limits} />
              </div>
            </div>
            <ZoneTile zone={byId.get('CORRIDOR-D')} reading={latest.get('CORRIDOR-D')} limits={limits} className="corridor wide" />
            <ZoneTile zone={byId.get('AIRLOCK-B')} reading={latest.get('AIRLOCK-B')} limits={limits} className="airlock" />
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
  if (!zone) return null
  const status: ReadingStatus | 'unknown' = reading?.status ?? 'unknown'
  const limit = limits.find((item) => item.grade === zone.grade)
  const limitText =
    limit?.action_0_5um != null ? `limit ${formatCount(limit.action_0_5um)}` : 'no Annex 1 count limit'

  return (
    <article className={`tile ${status} ${className}`}>
      <div>
        <h3>{zone.name}</h3>
        <p className="grade">Grade {zone.grade}</p>
      </div>
      <div className="tile-read">
        <p className="count">
          {reading ? (
            <>
              {formatCount(reading.um_0_5)}
              <span className="unit">/m³</span>
            </>
          ) : (
            <span className="unit">No reading</span>
          )}
        </p>
        <p className={`status-line tone-${status}`}>
          {reading ? <StatusMark status={reading.status} /> : null}
          {reading ? reading.status : 'waiting'}
          <span> · {limitText}</span>
        </p>
      </div>
    </article>
  )
}
