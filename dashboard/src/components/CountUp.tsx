import { useRef } from 'react'
import { formatCount } from '../lib/format'
import { gsap, useGSAP } from './gsap'

export function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const from = useRef(value)

  useGSAP(() => {
    const el = ref.current
    if (!el) return
    const start = from.current
    const state = { n: start }
    const mm = gsap.matchMedia()
    mm.add(
      {
        reduce: '(prefers-reduced-motion: reduce)',
        motion: '(prefers-reduced-motion: no-preference)',
      },
      (context) => {
        gsap.to(state, {
          n: value,
          duration: context.conditions?.reduce || start === value ? 0 : 0.24,
          ease: 'power2.out',
          onUpdate: () => {
            el.textContent = formatCount(Math.round(state.n))
          },
        })
      },
    )
    from.current = value
    return () => mm.revert()
  }, { dependencies: [value] })

  return (
    <span ref={ref} className="count-up">
      {formatCount(value)}
    </span>
  )
}
