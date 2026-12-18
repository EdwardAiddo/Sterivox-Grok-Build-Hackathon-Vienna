import { useRef } from 'react'
import { formatCount, formatTime } from '../lib/format'
import type { Deviation, Reading, Zone } from '../lib/types'
import { gsap, useGSAP } from './gsap'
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
  const listRef = useRef<HTMLOListElement>(null)
  const known = useRef<Set<string>>(new Set())
  const primed = useRef(false)
  const names = new Map(zones.map((zone) => [zone.id, zone.name]))
  const items = buildFeed(readings, deviations, names).slice(0, 12)
  const itemKey = items.map((item) => item.id).join('|')

  useGSAP(() => {
    const root = listRef.current
    if (!root) return
    const rows = [...root.querySelectorAll<HTMLElement>('[data-feed]')]
    if (!primed.current) {
      rows.forEach((row) => known.current.add(row.dataset.feed ?? ''))
      primed.current = true
      return
    }
    const unseen = rows.filter((row) => !known.current.has(row.dataset.feed ?? ''))
    unseen.forEach((row) => known.current.add(row.dataset.feed ?? ''))
    if (unseen.length === 0) return
    const mm = gsap.matchMedia()
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(unseen, {
        y: -14,
        autoAlpha: 0,
        duration: 0.42,
        stagger: 0.05,
        ease: 'power2.out',
      })
    })
    return () => mm.revert()
  }, { scope: listRef, dependencies: [itemKey], revertOnUpdate: true })

  useGSAP(() => {
    if (!flashId || !listRef.current) return
    const row = listRef.current.querySelector<HTMLElement>(`[data-feed="${CSS.escape(flashId)}"]`)
    if (!row) return
    const mm = gsap.matchMedia()
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.fromTo(row, { backgroundColor: '#f6d5d1' }, { backgroundColor: 'rgba(246, 213, 209, 0)', duration: 1.15, ease: 'power2.out' })
    })
    return () => mm.revert()
  }, { scope: listRef, dependencies: [flashId] })

  return (
    <section className="plate feed-plate" aria-labelledby="feed-title">
      <header className="plate-head">
        <h2 id="feed-title">Live events</h2>
      </header>
      {items.length === 0 ? (
        <p className="empty">Readings and deviations show up here as they are written.</p>
      ) : (
        <ol className="feed" ref={listRef} aria-live="polite">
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
              <li key={item.id} data-feed={item.id}>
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
