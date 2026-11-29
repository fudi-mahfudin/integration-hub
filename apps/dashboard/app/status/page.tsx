import type { ReactNode } from 'react';
import { age } from '@/src/cases/queues';
import { CASE_STATUSES, type ReconciliationRun } from '@/src/hub/hub-client';
import { logWarning } from '@/src/log';
import { PrometheusError } from '@/src/prometheus';
import { dashboard } from '@/src/server';
import { readIntegrationStatus, type IntegrationStatus, type Windowed } from '@/src/status/integration-status';
import { StatusBadge, STEP_LABEL, time } from '../cases/labels';

/** Every request reads Prometheus and the hub afresh. */
export const dynamic = 'force-dynamic';

/** The divergence classes a reconciliation run reports (docs/api.md), in its order. */
const DIVERGENCE_CLASSES = ['REMOTE_MISSING', 'REMOTE_UNEXPECTED', 'REMOTE_DUPLICATE', 'REMOTE_ID_MISMATCH', 'FIELD_MISMATCH'];

const dash = '—';
const seconds = (v: number | null) => (v === null ? dash : v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
const percent = (v: number | null) => (v === null ? dash : `${(v * 100).toFixed(v > 0 && v < 0.01 ? 2 : 1)}%`);
const perSecond = (v: number | null) => (v === null ? dash : v.toFixed(2));
/** A count over a window: `increase()` extrapolates, so it is rounded to a whole number. */
const count = (v: number | null) => (v === null ? dash : String(Math.round(v)));
/** A gauge of seconds: seconds under a minute, else its two largest units. */
const duration = (v: number | null) => (v === null ? dash : v < 60 ? `${Math.round(v)} s` : age(v * 1000));

function WindowRow({ label, value, format }: { label: string; value: Windowed; format: (v: number | null) => string }) {
  return (
    <tr>
      <td>{label}</td>
      <td className="num">{format(value.now)}</td>
      <td className="num">{format(value.hour)}</td>
      <td className="num">{format(value.day)}</td>
    </tr>
  );
}

/** One number over the three windows, in one cell: `now · 1h · 24h`. */
const triple = (value: Windowed, format: (v: number | null) => string) => [value.now, value.hour, value.day].map(format).join(' · ');

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function PrometheusTables({ status }: { status: IntegrationStatus }) {
  const { ingest, steps, platformApis, cases } = status;
  return (
    <>
      <Section title="Ingest">
        <table>
          <thead>
            <tr>
              <th />
              <th className="num">now (1m)</th>
              <th className="num">1h</th>
              <th className="num">24h</th>
            </tr>
          </thead>
          <tbody>
            <WindowRow label="Accepted / s" value={ingest.acceptedPerSecond} format={perSecond} />
            <WindowRow label="p95" value={ingest.p95Seconds} format={seconds} />
            <WindowRow label="Rejections" value={ingest.rejections} format={count} />
            <WindowRow label="Duplicates" value={ingest.duplicates} format={count} />
          </tbody>
        </table>
      </Section>
      <Section title="Steps">
        <table>
          <thead>
            <tr>
              <th>Step</th>
              <th className="num">Success rate (1h)</th>
              <th className="num">Outbox lag</th>
              <th className="num">Claimable</th>
              <th className="num">Dead letters 1h · 24h</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((s) => (
              <tr key={s.step}>
                <td>{STEP_LABEL[s.step]}</td>
                <td className="num">{percent(s.successRateHour)}</td>
                <td className="num">{duration(s.outboxLagSeconds)}</td>
                <td className="num">{count(s.claimable)}</td>
                <td className="num">
                  {count(s.deadLetters.hour)} · {count(s.deadLetters.day)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Platform APIs (upstreams)">
        <table>
          <thead>
            <tr>
              <th>API</th>
              <th className="num">p95 now · 1h · 24h</th>
              <th className="num">Error % now · 1h · 24h</th>
              <th className="num">429 % now · 1h · 24h</th>
              <th>Breaker per worker</th>
              <th className="num">Opens 24h</th>
              <th>Limiter mode (1m)</th>
            </tr>
          </thead>
          <tbody>
            {platformApis.map((p) => (
              <tr key={p.api}>
                <td className="mono">{p.api}</td>
                <td className="num">{triple(p.p95Seconds, seconds)}</td>
                <td className="num">{triple(p.errorShare, percent)}</td>
                <td className="num">{triple(p.tooManyRequestsShare, percent)}</td>
                <td className="small">
                  {p.breakers.length === 0
                    ? 'no worker scraped'
                    : p.breakers.map((b) => (
                        <div key={b.worker}>
                          <span className="mono mut">{b.worker}</span> <span className={`breaker-${b.state}`}>{b.state.replace('_', '-')}</span>
                        </div>
                      ))}
                </td>
                <td className="num">{count(p.opensDay)}</td>
                <td className="small">
                  {p.limiterModes === null
                    ? 'not rate-limited'
                    : p.limiterModes.length === 0
                      ? 'no calls'
                      : p.limiterModes.map((l) => (
                          <div key={l.worker}>
                            <span className="mono mut">{l.worker}</span> <span className={l.modes.includes('local_fallback') ? 'amber' : ''}>{l.modes.join(', ')}</span>
                          </div>
                        ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Cases">
        <table>
          <tbody>
            {CASE_STATUSES.map((s) => (
              <tr key={s}>
                <td>
                  <StatusBadge status={s} />
                </td>
                <td className="num">{count(cases.byStatus[s])}</td>
              </tr>
            ))}
            <tr>
              <td>Stalled</td>
              <td className="num">{count(cases.stalled)}</td>
            </tr>
            <tr>
              <td>Oldest dead letter</td>
              <td className="num">{cases.oldestDeadLetterAgeSeconds === 0 ? 'none' : duration(cases.oldestDeadLetterAgeSeconds)}</td>
            </tr>
          </tbody>
        </table>
      </Section>
    </>
  );
}

function ReconciliationSummary({ run, divergencesByClass }: { run: ReconciliationRun | null; divergencesByClass: Record<string, number> | null }) {
  if (run === null) return <p className="mut">No reconciliation run has been requested yet.</p>;
  const { counts } = run;
  return (
    <>
      <p>
        <b>{run.status.replaceAll('_', ' ')}</b> ({run.trigger}),{' '}
        {run.endedAt === null ? `requested ${time(run.requestedAt)}, not finished` : `finished ${time(run.endedAt)}`}
        {run.error === null ? null : <span className="err small"> {run.error}</span>}
      </p>
      <p className="small">
        {counts.cases} cases: {counts.clean + counts.divergent} checked ({counts.clean} clean, {counts.divergent} divergent), {counts.skipped} skipped,{' '}
        {counts.unchecked} unchecked
      </p>
      {divergencesByClass === null ? (
        <p className="small mut">Divergences per class are unknown: Prometheus did not answer.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Divergences of the latest completed run, by class</th>
              <th className="num">Count</th>
            </tr>
          </thead>
          <tbody>
            {DIVERGENCE_CLASSES.map((cls) => (
              <tr key={cls}>
                <td className="mono">{cls}</td>
                <td className="num">{count(divergencesByClass[cls] ?? null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/**
 * The Integration status screen (#21): numbers, not charts, read from
 * Prometheus by the dashboard's server, now and over 1h and 24h, with the
 * latest reconciliation run from the hub and a link to Grafana for history.
 */
export default async function StatusPage() {
  const { hub, prometheus, config } = dashboard();
  const [status, run] = await Promise.all([
    readIntegrationStatus(prometheus).catch((e: unknown) => {
      if (!(e instanceof PrometheusError)) throw e;
      // The screen still shows the reconciliation run from the hub, and says the metrics are unavailable.
      logWarning('could not read the integration status from Prometheus', { error: e.message });
      return e;
    }),
    hub.latestReconciliationRun(),
  ]);
  const grafana = new URL('d/hub-overview', config.grafanaUrl).href;
  return (
    <div className="pad">
      <div className="row">
        <h2 className="grow">Integration status</h2>
        <a href={grafana} target="_blank" rel="noreferrer">
          History beyond 24h in Grafana →
        </a>
      </div>
      {status instanceof PrometheusError ? (
        <div className="err">Prometheus did not answer, so the metrics are unavailable: {status.message}</div>
      ) : null}
      <div className="status-grid">
        {status instanceof PrometheusError ? null : <PrometheusTables status={status} />}
        <Section title="Latest reconciliation run">
          <ReconciliationSummary run={run} divergencesByClass={status instanceof PrometheusError ? null : status.cases.divergencesByClass} />
        </Section>
      </div>
      <p className="small mut">
        Now is the last minute; Prometheus scrapes the hub service and each worker every 5s. A dash means Prometheus has no value
        (no traffic, or the process was not scraped).
      </p>
    </div>
  );
}
