import { caseTimeline, whatWasSent, type TimelineEntry } from '@/src/cases/case-story';
import type { CaseView } from '@/src/hub/hub-client';
import { jaegerCaseSearchUrl } from '@/src/jaeger';
import { AbandonButton, MappingFix, ReplayButton } from './case-actions';
import { ReasonClassBadge, StatusBadge, STEP_LABEL, time } from './labels';

/** The right pane of the Cases screen: one case's header, actions and whole story (#21). */
export function CaseDetail({ view, othersMissingIt, jaegerUiUrl }: { view: CaseView; othersMissingIt: number; jaegerUiUrl: URL }) {
  const recordsLeft = view.steps.flatMap((s) => (s.state === 'completed' && s.remote ? [{ step: s.step, ...s.remote }] : []));
  const abandonable = view.status === 'waiting' || view.status === 'dead_lettered';
  return (
    <div>
      <div className="sticky-header">
        <div className="row">
          <h2 className="grow">
            Visit <span className="mono">{view.visitId}</span> <span className="mut small mono">{view.caseId}</span> <span className="mut small">· {view.source}</span>
          </h2>
          <StatusBadge status={view.status} />
          {view.stalled ? <span className="badge stalled">stalled</span> : null}
        </div>
        {view.status === 'dead_lettered' ? (
          <p className="small">
            Dead-lettered <code>{view.deadLetterReason}</code> {view.reasonClass ? <ReasonClassBadge reasonClass={view.reasonClass} /> : null}
            {view.reasonClass === 'source_data' ? ' The source events themselves are wrong: abandoning is suggested; replay stays available.' : null}
          </p>
        ) : null}
        {view.status === 'waiting' ? (
          <p className="small">
            Waiting for <code>{view.waitingFor}</code> since {view.waitingSince ? time(view.waitingSince) : '?'}
          </p>
        ) : null}
        <div className="row">
          {view.status === 'dead_lettered' ? <ReplayButton caseId={view.caseId} /> : null}
          {abandonable ? <AbandonButton caseId={view.caseId} suggested={view.reasonClass === 'source_data'} recordsLeft={recordsLeft} /> : null}
        </div>
      </div>

      {view.status === 'dead_lettered' && view.missingMapping ? (
        <MappingFix caseId={view.caseId} source={view.source} kind={view.missingMapping.kind} localCode={view.missingMapping.localCode} othersMissingIt={othersMissingIt} />
      ) : null}

      {view.abandonment ? (
        <div className="card">
          <b>Abandoned</b> {time(view.abandonment.abandonedAt)}: “{view.abandonment.note}”
          {view.abandonment.remoteRecordsLeft.length > 0 ? (
            <div className="small mut">
              Left at SATUSEHAT: {view.abandonment.remoteRecordsLeft.map((r) => `${r.type}/${r.id}`).join(', ')}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="row chips">
        {view.steps.map((s) => (
          <span key={s.step} className={`chip st-${s.state}`}>
            {STEP_LABEL[s.step]}: {s.state}
          </span>
        ))}
      </div>

      {view.divergences.length > 0 ? (
        <>
          <h3>Divergences (latest reconciliation run)</h3>
          <table>
            <thead>
              <tr>
                <th>Class</th>
                <th>Step</th>
                <th>Resource</th>
                <th>Field</th>
                <th>Found</th>
                <th>Checked</th>
              </tr>
            </thead>
            <tbody>
              {view.divergences.map((d, i) => (
                <tr key={i}>
                  <td>
                    <code>{d.class}</code>
                  </td>
                  <td>{d.step ?? '—'}</td>
                  <td>{d.resourceType ?? '—'}</td>
                  <td>{d.field ?? '—'}</td>
                  <td className="mono small">{JSON.stringify(d.snapshot)}</td>
                  <td className="small">{time(d.checkedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      <h3>Timeline (newest first)</h3>
      <ol className="timeline">
        {caseTimeline(view).map((entry, i) => (
          <TimelineLine key={i} entry={entry} />
        ))}
      </ol>

      <details>
        <summary>
          <b>What was sent</b>
        </summary>
        <WhatWasSent view={view} />
      </details>

      <p className="small">
        <a href={jaegerCaseSearchUrl(jaegerUiUrl, view.caseId)} target="_blank" rel="noreferrer">
          Traces in Jaeger (tag <code>case.id={view.caseId}</code>)
        </a>
      </p>
    </div>
  );
}

const TONE: Record<TimelineEntry['kind'], string> = {
  case_opened: '',
  event_received: '',
  rejected: 'warn',
  attempt: '',
  transient_run: 'warn',
  dead_lettered: 'bad',
  replayed: 'op',
  abandoned: 'op',
};

function TimelineLine({ entry }: { entry: TimelineEntry }) {
  const tone = entry.kind === 'attempt' ? (entry.outcome === 'completed' ? 'ok' : entry.outcome === 'dead_lettered' ? 'bad' : 'warn') : TONE[entry.kind];
  return (
    <li className={`ev k-${tone}`}>
      <span className="small mut">{time(entry.at)}</span>
      <br />
      <TimelineText entry={entry} />
    </li>
  );
}

function TimelineText({ entry }: { entry: TimelineEntry }) {
  switch (entry.kind) {
    case 'case_opened':
      return <>Case opened</>;
    case 'event_received':
      return (
        <>
          Received <code>{entry.eventType}</code>
          {entry.duplicates > 0 ? <span className="mut"> (+{entry.duplicates} duplicate ingest{entry.duplicates === 1 ? '' : 's'}, answered with its 202)</span> : null}{' '}
          {entry.traceId ? <span className="small mut mono">trace {entry.traceId}</span> : <span className="small mut">not traced</span>}
        </>
      );
    case 'rejected':
      return (
        <>
          Rejected <code>{entry.eventType}</code>: <code>{entry.code}</code>
        </>
      );
    case 'attempt':
      return (
        <>
          {STEP_LABEL[entry.step]} attempt #{entry.attempt}: <code>{entry.outcome}</code> {entry.errorCode ? <code>{entry.errorCode}</code> : null}{' '}
          {entry.httpStatus ?? ''} <span className="small mut">{entry.durationMs} ms</span>
          {entry.remote ? (
            <span className="mono small">
              {' '}
              → {entry.remote.type}/{entry.remote.id}
            </span>
          ) : null}
        </>
      );
    case 'transient_run':
      return (
        <>
          {STEP_LABEL[entry.step]} attempts #{entry.firstAttempt}–#{entry.lastAttempt}: {entry.count} transient failures, collapsed ({time(entry.since)} – {time(entry.at)})
        </>
      );
    case 'dead_lettered':
      return (
        <>
          <b>Dead-lettered</b> at {STEP_LABEL[entry.step]}: <code>{entry.reason}</code> {entry.reasonClass ? <ReasonClassBadge reasonClass={entry.reasonClass} /> : null}
        </>
      );
    case 'replayed':
      return (
        <>
          <b>Operator replay</b> of {STEP_LABEL[entry.step]}, clearing <code>{entry.reason}</code>
          {entry.note ? ` · ${entry.note}` : null}
        </>
      );
    case 'abandoned':
      return (
        <>
          <b>Operator abandoned</b> the case (was {entry.previousStatus}) · “{entry.note}”
        </>
      );
  }
}

function WhatWasSent({ view }: { view: CaseView }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Step</th>
          <th>State</th>
          <th>Attempts</th>
          <th>Remote record</th>
          <th>Pinned values</th>
          <th>Lookup method</th>
        </tr>
      </thead>
      <tbody>
        {whatWasSent(view).map((s) => (
          <tr key={s.step}>
            <td>{STEP_LABEL[s.step]}</td>
            <td>{s.state}</td>
            <td>{s.attempts}</td>
            <td className="mono small">{s.remote ? `${s.remote.type}/${s.remote.id} v${s.remote.version ?? '?'}` : '—'}</td>
            <td className="mono small">
              {s.pins.length > 0
                ? s.pins.map((p) => (
                    <div key={p.name}>
                      {p.name}: {p.value}
                    </div>
                  ))
                : '—'}
            </td>
            <td className="small">
              {Object.entries(s.lookupMethods)
                .map(([person, method]) => `${person}: ${method}`)
                .join(', ') || '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
