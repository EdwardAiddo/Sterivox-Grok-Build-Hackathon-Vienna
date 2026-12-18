import { useState } from 'react'
import { formatDateTime } from '../lib/format'
import type { Deviation, DeviationStatus } from '../lib/types'

const LABELS: Record<DeviationStatus, string> = {
  open: 'open',
  draft_ready: 'draft ready',
  approved: 'approved',
  rejected: 'rejected',
}

export function QaSignOff({
  deviation,
  onSign,
}: {
  deviation: Deviation
  onSign: (id: string, status: 'approved' | 'rejected', signedBy: string) => Promise<string | null>
}) {
  const [name, setName] = useState(deviation.signed_by ?? '')
  const [pending, setPending] = useState<'approved' | 'rejected' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const ready = deviation.status === 'draft_ready'

  async function submit(status: 'approved' | 'rejected') {
    const signedBy = name.trim()
    if (!signedBy) {
      setMessage('Enter the QA name that will sit on the signature.')
      return
    }
    setPending(status)
    setMessage(null)
    const error = await onSign(deviation.id, status, signedBy)
    setPending(null)
    setMessage(error)
  }

  return (
    <aside className="rail">
      <section className="card signoff">
        <h2>QA sign-off</h2>
        <p className={`badge status-${deviation.status}`}>{LABELS[deviation.status]}</p>
        {ready ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void submit('approved')
            }}
          >
            <label>
              Name
              <input
                type="text"
                name="signed_by"
                autoComplete="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="QA name"
                required
              />
            </label>
            <button className="btn primary" type="submit" disabled={pending !== null}>
              {pending === 'approved' ? 'Signing…' : 'Approve'}
            </button>
            <button className="btn ghost" type="button" disabled={pending !== null} onClick={() => void submit('rejected')}>
              {pending === 'rejected' ? 'Rejecting…' : 'Reject'}
            </button>
          </form>
        ) : (
          <p className="hint">
            {deviation.status === 'open'
              ? 'Approve and Reject appear when the status is draft ready.'
              : `Signed by ${deviation.signed_by ?? 'QA'}${deviation.signed_at ? ` · ${formatDateTime(deviation.signed_at)}` : ''}.`}
          </p>
        )}
        {message ? <p className="form-error">{message}</p> : null}
        <p className="hint">A draft stays a draft until a person signs it.</p>
      </section>
      <section className="record">
        <h2>On the record</h2>
        <ol>
          <li>
            <time dateTime={deviation.created_at}>{formatDateTime(deviation.created_at)}</time>
            Deviation opened
          </li>
          {deviation.operator_statement ? <li>Operator statement stored</li> : null}
          {deviation.report_markdown ? <li>Report markdown stored</li> : null}
          {deviation.signed_at ? (
            <li>
              <time dateTime={deviation.signed_at}>{formatDateTime(deviation.signed_at)}</time>
              {deviation.status} by {deviation.signed_by}
            </li>
          ) : null}
        </ol>
      </section>
    </aside>
  )
}
