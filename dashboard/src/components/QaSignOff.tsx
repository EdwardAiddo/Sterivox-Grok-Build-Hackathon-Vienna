import { useState } from 'react'
import { formatDateTime } from '../lib/format'
import type { Deviation, DeviationStatus } from '../lib/types'
import { useViewMode } from '../lib/view-mode'
import { StatusPill } from './StatusPill'
import { StatusStepper } from './StatusStepper'
import { ConfirmDialog } from './ui/dialog'

const LABELS: Record<DeviationStatus, string> = {
  open: 'Open',
  draft_ready: 'Draft ready',
  approved: 'Approved',
  rejected: 'Rejected',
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
  const [confirm, setConfirm] = useState<'approved' | 'rejected' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const { guided } = useViewMode()
  const ready = deviation.status === 'draft_ready'

  function ask(status: 'approved' | 'rejected') {
    if (!name.trim()) {
      setMessage('Enter the QA name that will sit on the signature.')
      return
    }
    setMessage(null)
    setConfirm(status)
  }

  async function submit(status: 'approved' | 'rejected') {
    const signedBy = name.trim()
    setPending(status)
    setMessage(null)
    const error = await onSign(deviation.id, status, signedBy)
    setPending(null)
    if (error) {
      setMessage(error)
      return
    }
    setConfirm(null)
  }

  const signedBy = name.trim()

  return (
    <aside className="rail">
      <section className="plate signoff">
        <h2>{guided ? 'Quality sign-off' : 'QA sign-off'}</h2>
        <StatusPill status={deviation.status} />
        <StatusStepper status={deviation.status} />
        {ready ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              ask('approved')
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
              Approve
            </button>
            <button className="btn danger" type="button" disabled={pending !== null} onClick={() => ask('rejected')}>
              Reject
            </button>
          </form>
        ) : (
          <p className="hint">
            {deviation.status === 'open'
              ? 'Approve and Reject appear when the draft is ready.'
              : `Signed by ${deviation.signed_by ?? 'QA'}${deviation.signed_at ? ` · ${formatDateTime(deviation.signed_at)}` : ''}.`}
          </p>
        )}
        {message ? <p className="form-error" role="alert">{message}</p> : null}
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
              {LABELS[deviation.status]} by {deviation.signed_by}
            </li>
          ) : null}
        </ol>
      </section>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'rejected' ? 'Reject this deviation?' : 'Approve this deviation?'}
        description={
          confirm === 'rejected'
            ? `This signs ${deviation.id} as rejected by ${signedBy}.`
            : `This signs ${deviation.id} as approved by ${signedBy}.`
        }
        confirmLabel={confirm === 'rejected' ? 'Reject deviation' : 'Approve deviation'}
        tone={confirm === 'rejected' ? 'reject' : 'approve'}
        pending={pending !== null}
        onConfirm={() => {
          if (confirm) void submit(confirm)
        }}
        onOpenChange={(open) => {
          if (!open && pending === null) setConfirm(null)
        }}
      />
    </aside>
  )
}
