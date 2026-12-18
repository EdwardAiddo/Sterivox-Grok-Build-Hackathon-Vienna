import { useRef } from 'react'
import type { Deviation } from '../lib/types'
import { gsap, useGSAP } from './gsap'

const STEPS = [
  {
    id: 'waiting',
    label: 'Waiting for readings',
    next: 'Keep this screen open. A room that goes over its particle limit opens an investigation.',
  },
  {
    id: 'investigating',
    label: 'Deviation opened, AI investigating',
    next: 'Wait for the draft. Open it as soon as it is ready to read.',
  },
  {
    id: 'draft',
    label: 'Draft ready: review and sign',
    next: 'Open the draft, read it, and sign it with your name.',
  },
] as const

function stepIndex(deviations: Deviation[]): 0 | 1 | 2 {
  const active = deviations.filter((item) => item.status === 'open' || item.status === 'draft_ready')
  if (active.length === 0) return 0
  if (active.some((item) => item.status === 'draft_ready' || Boolean(item.report_markdown))) return 2
  return 1
}

export function NowStrip({ deviations }: { deviations: Deviation[] }) {
  const root = useRef<HTMLElement>(null)
  const index = stepIndex(deviations)
  const step = STEPS[index]

  useGSAP(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce || !root.current) return
    const current = root.current.querySelector('.current')
    const next = root.current.querySelector('.guide-next')
    const tween = { duration: 0.26, ease: 'sterivox', clearProps: 'transform,opacity,visibility' }
    if (current) gsap.fromTo(current, { y: 6, autoAlpha: 0.35 }, { ...tween, y: 0, autoAlpha: 1 })
    if (next) gsap.fromTo(next, { y: 4, autoAlpha: 0 }, { ...tween, duration: 0.24, y: 0, autoAlpha: 1 })
  }, { scope: root, dependencies: [step.id] })

  return (
    <section ref={root} className="now-strip" aria-label="What's happening">
      <div>
        <h2>What's happening</h2>
        <p className="guide-next">
          <span>What to do next. </span>
          {step.next}
        </p>
      </div>
      <ol>
        {STEPS.map((item, itemIndex) => {
          const done = itemIndex < index
          const current = itemIndex === index
          return (
            <li
              key={item.id}
              className={done ? 'done' : current ? 'current' : 'todo'}
              aria-current={current ? 'step' : undefined}
            >
              <span className="now-index" aria-hidden="true">
                {itemIndex + 1}
              </span>
              <span>{item.label}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
