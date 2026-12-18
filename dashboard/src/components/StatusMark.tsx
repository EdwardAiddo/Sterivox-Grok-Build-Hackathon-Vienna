import type { ReadingStatus } from '../lib/types'

export function StatusMark({ status }: { status: ReadingStatus }) {
  if (status === 'ALERT') {
    return (
      <svg className="mark" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M6 1.2 11 10.2H1L6 1.2Z" fill="currentColor" />
      </svg>
    )
  }
  if (status === 'ACTION') {
    return (
      <svg className="mark" viewBox="0 0 12 12" aria-hidden="true">
        <circle cx="6" cy="6" r="4.2" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg className="mark" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="2" y="2" width="8" height="8" rx="1.2" fill="currentColor" />
    </svg>
  )
}
