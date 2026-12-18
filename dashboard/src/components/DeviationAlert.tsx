import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useViewMode } from '../lib/view-mode'
import type { Deviation, Limit, Reading, Zone } from '../lib/types'
import { deviationHeadline } from '../lib/voice'
import { gsap } from './gsap'

export function DeviationAlert({
  deviations,
  zones,
  readings,
  limits,
  ready,
}: {
  deviations: Deviation[]
  zones: Zone[]
  readings: Reading[]
  limits: Limit[]
  ready: boolean
}) {
  const seen = useRef<Set<string> | null>(null)
  const wash = useRef<HTMLDivElement>(null)
  const { mode } = useViewMode()
  const zonesRef = useRef(zones)
  const deviationsRef = useRef(deviations)
  const readingsRef = useRef(readings)
  const limitsRef = useRef(limits)
  const modeRef = useRef(mode)

  const key = deviations.map((item) => item.id).join('|')

  useEffect(() => {
    zonesRef.current = zones
    deviationsRef.current = deviations
    readingsRef.current = readings
    limitsRef.current = limits
    modeRef.current = mode
  }, [zones, deviations, readings, limits, mode])

  useEffect(() => {
    if (!ready) return
    const current = deviationsRef.current
    const ids = current.map((item) => item.id)
    if (seen.current === null) {
      seen.current = new Set(ids)
      return
    }
    const fresh = current.filter((item) => !seen.current?.has(item.id))
    seen.current = new Set(ids)
    if (fresh.length === 0) return

    for (const deviation of fresh) {
      const zone = zonesRef.current.find((item) => item.id === deviation.zone_id)
      const reading = readingsRef.current.find((item) => item.id === deviation.reading_id)
      const limit = limitsRef.current.find((item) => item.grade === zone?.grade)
      const guided = modeRef.current === 'guided'
      const where = zone ? `Grade ${zone.grade} ${zone.name}` : deviation.zone_id
      toast(guided ? 'Too many particles: investigation opened' : 'Deviation opened', {
        description: guided ? deviationHeadline(deviation, zone, reading, limit) : `${deviation.id} · ${where}`,
        duration: 7000,
      })
    }

    const plate = wash.current
    if (!plate) return
    const mm = gsap.matchMedia()
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.fromTo(plate, { autoAlpha: 0.16 }, { autoAlpha: 0, duration: 0.9, ease: 'power2.out' })
    })
    return () => mm.revert()
  }, [key, ready])

  return <div ref={wash} className="flash-wash" aria-hidden="true" />
}
