import { formatCount } from '../lib/format'
import type { ReadingStatus } from '../lib/types'

export function LimitBar({
  value,
  alert,
  action,
  status,
}: {
  value: number
  alert: number | null
  action: number | null
  status: ReadingStatus
}) {
  const max = Math.max(value, alert ?? 0, action ?? 0, 1) * 1.08
  const pos = (n: number) => `${Math.min(100, (n / max) * 100)}%`
  const summary = [
    `Reading ${formatCount(value)} per cubic metre`,
    alert == null ? null : `alert limit ${formatCount(alert)}`,
    action == null ? null : `action limit ${formatCount(action)}`,
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <div className={`limit-bar status-${status.toLowerCase()}`}>
      <div className="limit-track" role="img" aria-label={summary}>
        <span className="limit-fill" style={{ width: pos(value) }} />
        {alert != null ? <span className="limit-mark alert" style={{ left: pos(alert) }} /> : null}
        {action != null ? <span className="limit-mark action" style={{ left: pos(action) }} /> : null}
      </div>
      <dl className="limit-key">
        <div>
          <dt>Reading</dt>
          <dd>{formatCount(value)} /m³</dd>
        </div>
        <div>
          <dt>Alert</dt>
          <dd>{alert == null ? '—' : `${formatCount(alert)} /m³`}</dd>
        </div>
        <div>
          <dt>Action</dt>
          <dd>{action == null ? '—' : `${formatCount(action)} /m³`}</dd>
        </div>
      </dl>
    </div>
  )
}
