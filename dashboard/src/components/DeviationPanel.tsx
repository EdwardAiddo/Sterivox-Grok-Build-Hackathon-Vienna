import { formatCount, formatTime, likelihoodWidth, normalizeCapa, normalizeCauses, splitReport } from '../lib/format'
import type { Deviation, Limit, Reading, Zone } from '../lib/types'
import { QaSignOff } from './QaSignOff'
import { ReportMarkdown } from './ReportMarkdown'
import { StatusMark } from './StatusMark'

export function DeviationPanel({
  deviation,
  zone,
  reading,
  limit,
  onSign,
  onBack,
}: {
  deviation: Deviation
  zone: Zone | undefined
  reading: Reading | undefined
  limit: Limit | undefined
  onSign: (id: string, status: 'approved' | 'rejected', signedBy: string) => Promise<string | null>
  onBack: () => void
}) {
  const report = splitReport(deviation.report_markdown)
  const causes = normalizeCauses(deviation.root_causes)
  const capa = normalizeCapa(deviation.capa)
  const title =
    report.title ??
    `${zone ? `Grade ${zone.grade} ` : ''}excursion at ${zone?.name ?? deviation.zone_id}`

  return (
    <div className="deviation">
      <div className="deviation-main">
        <button type="button" className="text-btn" onClick={onBack}>
          Deviations
        </button>
        <p className="crumb">
          {deviation.id}
          {zone ? ` · Grade ${zone.grade} · ${zone.name}` : ''}
        </p>
        <h1>{title}</h1>
        {reading ? (
          <p className={`reading-fact tone-${reading.status.toLowerCase()}`}>
            <StatusMark status={reading.status} />
            {formatTime(reading.taken_at)} · {formatCount(reading.um_0_5)} /m³ ≥ 0.5 µm · {formatCount(reading.um_5)} /m³ ≥ 5 µm · {reading.status}
            {limit?.action_0_5um != null ? ` · action ${formatCount(limit.action_0_5um)}` : ''}
          </p>
        ) : null}

        <article className="card statement">
          <h2>Operator statement</h2>
          {deviation.operator_statement ? (
            <blockquote>{deviation.operator_statement}</blockquote>
          ) : (
            <p className="empty">No operator statement on this deviation yet.</p>
          )}
        </article>

        {report.body ? (
          <ReportMarkdown markdown={report.body} />
        ) : (
          <article className="card">
            <h2>Report</h2>
            <p className="empty">No report markdown yet. It appears here when the draft is written.</p>
          </article>
        )}

        <article className="card causes">
          <h2>Root causes</h2>
          {causes.length === 0 ? (
            <p className="empty">No root causes stored on the record.</p>
          ) : (
            <ol>
              {causes.map((cause, index) => (
                <li key={`${cause.label}-${index}`}>
                  <div className="cause-head">
                    <strong>
                      {String.fromCharCode(65 + (index % 26))} · {cause.label}
                    </strong>
                    {cause.likelihood ? <span>{cause.likelihood}</span> : null}
                  </div>
                  <div className="bar" aria-hidden="true">
                    <span style={{ width: `${likelihoodWidth(cause.likelihood)}%` }} />
                  </div>
                  {cause.detail ? <p>{cause.detail}</p> : null}
                </li>
              ))}
            </ol>
          )}
        </article>

        <article className="card">
          <h2>CAPA</h2>
          {capa.length === 0 ? (
            <p className="empty">No CAPA stored on the record.</p>
          ) : (
            <ul className="capa">
              {capa.map((item, index) => (
                <li key={`${item.kind}-${index}`}>
                  <span>{item.kind}</span>
                  <p>{item.text}</p>
                </li>
              ))}
            </ul>
          )}
          {deviation.batch_decision ? (
            <p className="batch">
              Batch decision on file: <strong>{deviation.batch_decision}</strong>
            </p>
          ) : null}
        </article>
      </div>
      <QaSignOff deviation={deviation} onSign={onSign} />
    </div>
  )
}
