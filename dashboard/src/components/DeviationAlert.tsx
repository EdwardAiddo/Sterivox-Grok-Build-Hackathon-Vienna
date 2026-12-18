import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import type { Deviation, Zone } from '../lib/types'
import { gsap } from './gsap'

export function DeviationAlert({ deviations, zones }: { deviations: Deviation[]; zones: Zone[] }) {
  const seen = useRef<Set<string> | null>(null)
  const wash = useRef<HTMLDivElement>(null)
  const zonesRef = useRef(zones)
  const deviationsRef = useRef(deviations)
  zonesRef.current = zones
  deviationsRef.current = deviations

  const key = deviations.map((item) => item.id).join('|')

  useEffect(() => {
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
      const where = zone ? `Grade ${zone.grade} ${zone.name}` : deviation.zone_id
      toast('Deviation opened', {
        description: `${deviation.id} · ${where}`,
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
  }, [key])

  return <div ref={wash} className="flash-wash" aria-hidden="true" />
}
