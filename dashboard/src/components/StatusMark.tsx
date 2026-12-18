import { BadgeCheck, Check, Clock, FileText, OctagonAlert, Search, TriangleAlert, XCircle } from 'lucide-react'
import type { MarkStatus } from '../lib/voice'

const ICONS = {
  OK: Check,
  ALERT: TriangleAlert,
  ACTION: OctagonAlert,
  open: Search,
  draft_ready: FileText,
  approved: BadgeCheck,
  rejected: XCircle,
  waiting: Clock,
} as const

export function StatusMark({ status }: { status: MarkStatus }) {
  const Icon = ICONS[status]
  return <Icon className="mark" aria-hidden="true" strokeWidth={2.25} />
}
