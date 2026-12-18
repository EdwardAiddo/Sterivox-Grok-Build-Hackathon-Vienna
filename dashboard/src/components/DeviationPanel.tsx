import { formatCount, formatTime, likelihoodWidth, normalizeCapa, normalizeCauses, splitReport } from '../lib/format'
import { useViewMode } from '../lib/view-mode'
import type { Deviation, Limit, Reading, Zone } from '../lib/types'
import { deviationHeadline } from '../lib/voice'
import { GlossaryChip } from './GlossaryChip'
import { LimitBar } from './LimitBar'
import { NowStrip } from './NowStrip'
import { QaSignOff } from './QaSignOff'
import { ReportMarkdown } from './ReportMarkdown'
import { EmptyLine } from './StatePlate'
import { StatusPill } from './StatusPill'

export function DeviationPanel({
  deviation,
  zone,
  reading,
  limit,
  onSign,
  onBack,
  onJoin,
}: {
  deviation: Deviation
  zone: Zone | undefined
  reading: Reading | undefined
  limit: Limit | undefined
  onSign: (id: string, status: 'approved' | 'rejected', signedBy: string) => Promise<string | null>
  onBack: () => void
  onJoin?: () => void
}) {
  const { guided } = useViewMode()
  const report = splitReport(deviation.report_markdown)
  const causes = normalizeCauses(deviation.root_causes)
  const capa = normalizeCapa(deviation.capa)
  const headline = deviationHeadline(deviation, zone, reading, limit)

  return (
    <div className="deviation">
      <div className="deviation-main">
        <button type="button" className="text-btn" onClick={onBack}>
          {guided ? 'Back to investigations' : 'Back to deviations'}
        </button>
        {guided ? null : (
          <p className="crumb">
            {deviation.id}
            {zone ? ` · Grade ${zone.grade} · ${zone.name}` : ''}
          </p>
        )}
        <h1>{headline}</h1>
        {guided ? null : report.title ? <p className="crumb">{report.title}</p> : null}
        {guided ? <NowStrip deviation={deviation} /> : null}
        {onJoin ? (
          <button type="button" className="join-call join-call-block" onClick={onJoin}>
            Join cleanroom call
          </button>
        ) : null}
        {reading ? (
          <div className="plate reading-plate">
            <p className="reading-fact">
              <StatusPill status={reading.status} />
              {guided
                ? `${formatTime(reading.taken_at)} · ${formatCount(reading.um_5)} larger particles`
                : `${formatTime(reading.taken_at)} · ${formatCount(reading.um_0_5)} /m³ ≥ 0.5 µm · ${formatCount(reading.um_5)} /m³ ≥ 5 µm`}
            </p>
            <LimitBar
              value={reading.um_0_5}
              alert={limit?.alert_0_5um ?? null}
              action={limit?.action_0_5um ?? null}
              status={reading.status}
            />
          </div>
        ) : null}

        <article className="plate statement">
          <h2>Operator statement</h2>
          {deviation.operator_statement ? (
            <blockquote>
              <p>{deviation.operator_statement}</p>
              {reading ? <footer>{reading.operator_id}</footer> : null}
            </blockquote>
          ) : (
            <EmptyLine>{guided ? 'The operator has not added a statement yet.' : 'No operator statement on this deviation yet.'}</EmptyLine>
          )}
        </article>

        {report.body ? (
          <ReportMarkdown markdown={report.body} reveal={deviation.status === 'draft_ready'} />
        ) : (
          <article className="plate">
            <h2>Report</h2>
            <EmptyLine>{guided ? 'The draft appears here once it is written.' : 'No report yet. It appears here when the draft is written.'}</EmptyLine>
          </article>
        )}

        <article className="plate causes">
          <h2>{guided ? 'Possible reasons' : 'Root causes'}</h2>
          {causes.length === 0 ? (
            <EmptyLine>{guided ? 'No possible reasons are stored on this record yet.' : 'No root causes stored on the record.'}</EmptyLine>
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

        <article className="plate">
          <h2 className="heading-with-chip">
            CAPA
            {guided ? <GlossaryChip term="CAPA" text="The fix for this event, plus the change that keeps it from happening again." /> : null}
          </h2>
          {capa.length === 0 ? (
            <EmptyLine>{guided ? 'No fix is stored on this record yet.' : 'No CAPA stored on the record.'}</EmptyLine>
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
