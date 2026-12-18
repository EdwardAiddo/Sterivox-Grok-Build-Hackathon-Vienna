import { Check } from 'lucide-react'
import type { Deviation } from '../lib/types'

export function NowStrip({ deviation }: { deviation: Deviation }) {
  const drafted =
    Boolean(deviation.report_markdown) ||
    deviation.status === 'draft_ready' ||
    deviation.status === 'approved' ||
    deviation.status === 'rejected'
  const reported = Boolean(deviation.operator_statement) || drafted
  const signed = deviation.status === 'approved'
  const steps = [
    { label: 'Operator reported', done: reported, current: !reported },
    { label: 'AI drafted the report', done: drafted, current: reported && !drafted },
    { label: 'QA signs', done: signed, current: drafted && deviation.status !== 'approved' },
  ]

  return (
    <section className="now-strip" aria-label="What happens now">
      <h2>What happens now</h2>
      <ol>
        {steps.map((step, index) => (
          <li
            key={step.label}
            className={step.done ? 'done' : step.current ? 'current' : 'todo'}
            aria-current={step.current ? 'step' : undefined}
          >
            <span className="now-index" aria-hidden="true">
              {step.done ? <Check size={14} strokeWidth={2.5} /> : index + 1}
            </span>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
