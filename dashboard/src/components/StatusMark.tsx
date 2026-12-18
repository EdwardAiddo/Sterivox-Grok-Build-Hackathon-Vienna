import { Check, OctagonAlert, TriangleAlert } from 'lucide-react'
import type { ReadingStatus } from '../lib/types'

export function StatusMark({ status }: { status: ReadingStatus }) {
  const Icon = status === 'ACTION' ? OctagonAlert : status === 'ALERT' ? TriangleAlert : Check
  return <Icon className="mark" aria-hidden="true" strokeWidth={2.25} />
}
