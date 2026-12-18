import { formatCount, formatTime } from '../lib/format'
import type { Deviation, Reading, Zone } from '../lib/types'
import { StatusMark } from './StatusMark'

type FeedItem = {
  id: string
  at: string
  text: string
  tone: 'ok' | 'alert' | 'action' | 'info'
  deviationId?: string
}

export function EventFeed({
  readings,
  deviations,
  zones,
  flashId,
  onOpen,
}: {
  readings: Reading[]
  deviations: Deviation[]
  zones: Zone[]
  flashId: string | null
  onOpen: (id: string) => void
}) {
  const names = new Map(zones.map((zone) => [zone.id, zone.name]))
  const items = buildFeed(readings, deviations, names).slice(0, 12)

  return (
    <section className="card feed-card" aria-live="polite">
      <header className="card-head">
        <h2>Live events</h2>
      </header>
      {items.length === 0 ? (
        <p className="empty">Readings and deviations will show up here as they are written.</p>
      ) : (
        <ol className="feed">
          {items.map((item) => {
            const content = (
              <>
                <time dateTime={item.at}>{formatTime(item.at)}</time>
                <span className={`feed-text tone-${item.tone}`}>
                  {item.tone === 'ok' || item.tone === 'alert' || item.tone === 'action' ? (
                    <StatusMark status={item.tone === 'ok' ? 'OK' : item.tone === 'alert' ? 'ALERT' : 'ACTION'} />
                  ) : null}
                  {item.text}
                </span>
              </>
            )
            return (
              <li key={item.id} className={flashId === item.id ? 'flash' : undefined}>
                {item.deviationId ? (
                  <button type="button" className="feed-row" onClick={() => onOpen(item.deviationId!)}>
                    {content}
                  </button>
                ) : (
                  <div className="feed-row">{content}</div>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

function buildFeed(readings: Reading[], deviations: Deviation[], names: Map<string, string>): FeedItem[] {
  const readingItems: FeedItem[] = readings.slice(0, 40).map((reading) => ({
    id: `reading-${reading.id}`,
    at: reading.taken_at,
    tone: reading.status.toLowerCase() as FeedItem['tone'],
    text: `${reading.status} ${names.get(reading.zone_id) ?? reading.zone_id} ${formatCount(reading.um_0_5)} /m³`,
  }))
  const deviationItems: FeedItem[] = deviations.map((deviation) => ({
    id: `deviation-${deviation.id}`,
    at: deviation.signed_at ?? deviation.created_at,
    tone: 'info',
    deviationId: deviation.id,
    text: deviationLabel(deviation),
  }))
  return [...readingItems, ...deviationItems].sort((a, b) => (a.at < b.at ? 1 : -1))
}

function deviationLabel(deviation: Deviation): string {
  if (deviation.status === 'approved') return `${deviation.id} approved by ${deviation.signed_by ?? 'QA'}`
  if (deviation.status === 'rejected') return `${deviation.id} rejected by ${deviation.signed_by ?? 'QA'}`
  if (deviation.report_markdown) return `Report drafted for ${deviation.id}`
  if (deviation.operator_statement) return `Operator statement attached to ${deviation.id}`
  return `${deviation.id} opened`
}
