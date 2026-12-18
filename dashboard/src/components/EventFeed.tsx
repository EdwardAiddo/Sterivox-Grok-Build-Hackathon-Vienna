import { useRef } from 'react'
import { formatCount, formatTime } from '../lib/format'
import { useViewMode } from '../lib/view-mode'
import type { Deviation, Limit, Reading, Zone } from '../lib/types'
import { deviationHeadline, zoneShortName, type MarkStatus } from '../lib/voice'
import { gsap, useGSAP } from './gsap'
import { EmptyLine } from './StatePlate'
import { StatusPill } from './StatusPill'

type FeedItem = {
  id: string
  at: string
  text: string
  tone: 'ok' | 'alert' | 'action' | 'info'
  status?: MarkStatus
  deviationId?: string
}

export function EventFeed({
  readings,
  deviations,
  zones,
  limits,
  flashId,
  onOpen,
}: {
  readings: Reading[]
  deviations: Deviation[]
  zones: Zone[]
  limits: Limit[]
  flashId: string | null
  onOpen: (id: string) => void
}) {
  const listRef = useRef<HTMLOListElement>(null)
  const known = useRef<Set<string>>(new Set())
  const primed = useRef(false)
  const { guided } = useViewMode()
  const items = buildFeed(readings, deviations, zones, limits, guided).slice(0, 12)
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
        duration: 0.22,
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
      gsap.fromTo(row, { backgroundColor: '#f6ddd9' }, { backgroundColor: 'rgba(246, 221, 217, 0)', duration: 0.24, ease: 'power2.out' })
    })
    return () => mm.revert()
  }, { scope: listRef, dependencies: [flashId] })

  return (
    <section className="plate feed-plate" aria-labelledby="feed-title">
      <header className="plate-head">
        <h2 id="feed-title">{guided ? 'What just happened' : 'Live events'}</h2>
      </header>
      {items.length === 0 ? (
        <EmptyLine>
          {guided ? 'Air checks and investigations show up here as they are saved.' : 'Readings and deviations show up here as they are written.'}
        </EmptyLine>
      ) : (
        <ol className="feed" ref={listRef} aria-live="polite">
          {items.map((item) => {
            const content = (
              <>
                <time dateTime={item.at}>{formatTime(item.at)}</time>
                <span className={`feed-text tone-${item.tone}`}>
                  {item.status ? <StatusPill status={item.status} /> : null}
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

function buildFeed(readings: Reading[], deviations: Deviation[], zones: Zone[], limits: Limit[], guided: boolean): FeedItem[] {
  const names = new Map(zones.map((zone) => [zone.id, zone.name]))
  const readingItems: FeedItem[] = readings.slice(0, 40).map((reading) => {
    const zone = zones.find((item) => item.id === reading.zone_id)
    const name = guided ? zoneShortName(zone, reading.zone_id) : (names.get(reading.zone_id) ?? reading.zone_id)
    return {
      id: `reading-${reading.id}`,
      at: reading.taken_at,
      tone: reading.status.toLowerCase() as FeedItem['tone'],
      status: reading.status,
      text: guided ? `${name}: ${formatCount(reading.um_0_5)} particles` : `${name} ${formatCount(reading.um_0_5)} /m³`,
    }
  })
  const deviationItems: FeedItem[] = deviations.map((deviation) => {
    const zone = zones.find((item) => item.id === deviation.zone_id)
    const reading = readings.find((item) => item.id === deviation.reading_id)
    const limit = limits.find((item) => item.grade === zone?.grade)
    return {
      id: `deviation-${deviation.id}`,
      at: deviation.signed_at ?? deviation.created_at,
      tone: 'info' as const,
      status: deviation.status,
      deviationId: deviation.id,
      text: guided ? deviationHeadline(deviation, zone, reading, limit) : deviationLabel(deviation),
    }
  })
  return [...readingItems, ...deviationItems].sort((a, b) => (a.at < b.at ? 1 : -1))
}

function deviationLabel(deviation: Deviation): string {
  if (deviation.status === 'approved') return `${deviation.id} approved by ${deviation.signed_by ?? 'QA'}`
  if (deviation.status === 'rejected') return `${deviation.id} rejected by ${deviation.signed_by ?? 'QA'}`
  if (deviation.report_markdown) return `Report drafted for ${deviation.id}`
  if (deviation.operator_statement) return `Operator statement attached to ${deviation.id}`
  return `${deviation.id} opened`
}
