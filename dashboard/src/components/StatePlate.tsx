import { OctagonAlert, Search } from 'lucide-react'
import type { ReactNode } from 'react'

export function StatePlate({
  tone,
  title,
  detail,
  children,
}: {
  tone: 'loading' | 'empty' | 'error'
  title: string
  detail: string
  children?: ReactNode
}) {
  return (
    <section className={`plate state-plate tone-${tone}`} aria-busy={tone === 'loading' || undefined} aria-live="polite">
      {tone === 'loading' ? (
        <div className="loading-bars" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : tone === 'error' ? (
        <OctagonAlert className="state-icon" aria-hidden="true" strokeWidth={2.25} />
      ) : (
        <Search className="state-icon" aria-hidden="true" strokeWidth={2.25} />
      )}
      <div>
        <h2>{title}</h2>
        <p>{detail}</p>
        {children}
      </div>
    </section>
  )
}

export function EmptyLine({ children }: { children: ReactNode }) {
  return (
    <p className="empty-state">
      <Search className="mark" aria-hidden="true" strokeWidth={2.25} />
      <span>{children}</span>
    </p>
  )
}
