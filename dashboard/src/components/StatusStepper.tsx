import { useRef } from 'react'
import type { DeviationStatus } from '../lib/types'
import { gsap, useGSAP } from './gsap'

const STEPS = [
  { id: 'open', label: 'Open' },
  { id: 'draft_ready', label: 'Draft ready' },
  { id: 'approved', label: 'Approved' },
] as const

function stepIndex(status: DeviationStatus): number {
  if (status === 'open') return 0
  if (status === 'draft_ready' || status === 'rejected') return 1
  return 2
}

export function StatusStepper({ status }: { status: DeviationStatus }) {
  const ref = useRef<HTMLDivElement>(null)
  const index = stepIndex(status)

  useGSAP(() => {
    const bar = ref.current?.querySelector('.step-bar-fill')
    if (!bar) return
    const mm = gsap.matchMedia()
    mm.add(
      {
        reduce: '(prefers-reduced-motion: reduce)',
        motion: '(prefers-reduced-motion: no-preference)',
      },
      (context) => {
        gsap.fromTo(
          bar,
          { scaleX: 0 },
          {
            scaleX: index / (STEPS.length - 1),
            transformOrigin: 'left center',
            duration: context.conditions?.reduce ? 0 : 0.24,
            ease: 'power2.inOut',
          },
        )
      },
    )
    return () => mm.revert()
  }, { scope: ref, dependencies: [status] })

  return (
    <div ref={ref} className="stepper">
      <p className="stepper-label">Status</p>
      <div className="step-track">
        <div className="step-bar" aria-hidden="true">
          <span className="step-bar-fill" />
        </div>
        <ol>
          {STEPS.map((step, stepNumber) => {
            const state = stepNumber < index ? 'done' : stepNumber === index ? 'current' : 'todo'
            return (
              <li key={step.id} className={state} aria-current={state === 'current' ? 'step' : undefined}>
                <span className="step-dot" aria-hidden="true" />
                <span>{step.label}</span>
              </li>
            )
          })}
        </ol>
      </div>
      {status === 'rejected' ? <p className="step-rejected">Rejected on signature. Approval was not given.</p> : null}
    </div>
  )
}
