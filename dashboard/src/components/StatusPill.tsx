import { useViewMode } from '../lib/view-mode'
import { statusLabel, statusTone, type MarkStatus } from '../lib/voice'
import { StatusMark } from './StatusMark'

export function StatusPill({ status }: { status: MarkStatus }) {
  const { mode } = useViewMode()
  return (
    <span className={`status-pill tone-${statusTone(status)}`}>
      <StatusMark status={status} />
      <span>{statusLabel(status, mode)}</span>
    </span>
  )
}
