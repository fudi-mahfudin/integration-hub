import { afterEach, describe, expect, it } from 'vitest';
import { createPrometheusClient, PrometheusError } from '../src/prometheus';
import { readIntegrationStatus } from '../src/status/integration-status';
import { scalar, startFakePrometheus, type FakePrometheus, type FakeSeries } from './support/fake-prometheus';

/** The window a query reads, by its range selector: `[1m]` is now. */
const windowOf = (query: string) => (query.includes('[24h]') ? 'day' : query.includes('[1h]') ? 'hour' : 'now');

describe('the Integration status screen, read from Prometheus', () => {
  let prometheus: FakePrometheus | undefined;
  afterEach(async () => {
    await prometheus?.close();
    prometheus = undefined;
  });

  const statusFrom = async (answer: (query: string) => FakeSeries[] | number) => {
    prometheus = await startFakePrometheus(answer);
    return readIntegrationStatus(createPrometheusClient(prometheus.baseUrl));
  };

  it('the ingest table: accepted/s (202s less duplicates), p95, rejections and duplicates, now, over 1h and over 24h', async () => {
    const byWindow = { now: 1, hour: 10, day: 100 };
    const status = await statusFrom((q) => {
      const n = byWindow[windowOf(q)];
      if (q.includes('ingest_request_duration_seconds_count') && q.includes('status="202"')) return scalar(5 * n);
      if (q.includes('ingest_duplicates_total') && q.includes('rate(')) return scalar(n);
      if (q.includes('ingest_request_duration_seconds_bucket')) return scalar(0.01 * n);
      if (q.includes('ingest_rejections_total')) return scalar(3 * n);
      if (q.includes('ingest_duplicates_total') && q.includes('increase(')) return scalar(7 * n);
      return [];
    });

    expect(status.ingest).toEqual({
      acceptedPerSecond: { now: 4, hour: 40, day: 400 },
      p95Seconds: { now: 0.01, hour: 0.1, day: 1 },
      rejections: { now: 3, hour: 30, day: 300 },
      duplicates: { now: 7, hour: 70, day: 700 },
    });
  });

  it('the steps table: success rate over 1h, outbox lag and claimable steps now, dead letters over 1h and 24h, for each of the five steps', async () => {
    const perStep = (values: Record<string, number>): FakeSeries[] => Object.entries(values).map(([step, v]) => ({ labels: { step }, value: String(v) }));
    const status = await statusFrom((q) => {
      if (q.includes('step_attempts_total') && q.includes('outcome="success"')) return perStep({ create_visit: 9, submit_prescription: 3 });
      if (q.includes('step_attempts_total')) return perStep({ create_visit: 10, submit_prescription: 4, submit_dispense: 0 });
      if (q.includes('outbox_lag_seconds')) return perStep({ create_visit: 0, submit_prescription: 12.5, submit_dispense: 0, record_diagnosis: 0, update_visit: 0 });
      if (q.includes('outbox_claimable_steps')) return perStep({ create_visit: 0, submit_prescription: 3, submit_dispense: 0, record_diagnosis: 0, update_visit: 0 });
      if (q.includes('steps_dead_lettered_total')) return perStep(windowOf(q) === 'day' ? { submit_prescription: 5 } : { submit_prescription: 1 });
      return [];
    });

    expect(status.steps).toEqual([
      { step: 'create_visit', successRateHour: 0.9, outboxLagSeconds: 0, claimable: 0, deadLetters: { hour: 0, day: 0 } },
      { step: 'submit_prescription', successRateHour: 0.75, outboxLagSeconds: 12.5, claimable: 3, deadLetters: { hour: 1, day: 5 } },
      { step: 'submit_dispense', successRateHour: null, outboxLagSeconds: 0, claimable: 0, deadLetters: { hour: 0, day: 0 } },
      { step: 'record_diagnosis', successRateHour: null, outboxLagSeconds: 0, claimable: 0, deadLetters: { hour: 0, day: 0 } },
      { step: 'update_visit', successRateHour: null, outboxLagSeconds: 0, claimable: 0, deadLetters: { hour: 0, day: 0 } },
    ]);
  });

  it('the platform APIs table: p95, error and 429 shares over each window; breaker state per worker; opens over 24h; limiter mode per worker', async () => {
    const fhir = (value: number, labels: Record<string, string> = {}): FakeSeries => ({ labels: { upstream: 'fhir', ...labels }, value: String(value) });
    const worker1 = 'host.docker.internal:3002';
    const worker2 = 'host.docker.internal:3003';
    const status = await statusFrom((q) => {
      const hour = windowOf(q) === 'hour';
      if (q.includes('upstream_request_duration_seconds_bucket')) return hour ? [fhir(0.2)] : [];
      if (q.includes('upstream_request_duration_seconds_count') && q.includes('status_class="429"')) return hour ? [fhir(1)] : [];
      if (q.includes('upstream_request_duration_seconds_count') && q.includes('status_class!~')) return hour ? [fhir(3)] : [];
      if (q.includes('upstream_request_duration_seconds_count')) return hour ? [fhir(20)] : [];
      if (q.includes('circuit_breaker_state')) {
        return [fhir(0, { instance: worker1 }), fhir(2, { instance: worker2 }), { labels: { upstream: 'kfa', instance: worker1 }, value: '1' }];
      }
      if (q.includes('circuit_breaker_opens_total')) return [fhir(4)];
      if (q.includes('rate_limiter_wait_seconds_count')) return [fhir(12, { instance: worker1, mode: 'redis' }), fhir(3, { instance: worker2, mode: 'local_fallback' })];
      return [];
    });

    const [fhirRow, kfaRow, authRow] = status.platformApis;
    expect(status.platformApis.map((p) => p.api)).toEqual(['fhir', 'kfa', 'auth']);
    expect(fhirRow).toEqual({
      api: 'fhir',
      p95Seconds: { now: null, hour: 0.2, day: null },
      errorShare: { now: null, hour: 0.15, day: null },
      tooManyRequestsShare: { now: null, hour: 0.05, day: null },
      breakers: [
        { worker: worker1, state: 'closed' },
        { worker: worker2, state: 'open' },
      ],
      opensDay: 4,
      limiterModes: [
        { worker: worker1, modes: ['redis'] },
        { worker: worker2, modes: ['local_fallback'] },
      ],
    });
    expect(kfaRow).toMatchObject({ breakers: [{ worker: worker1, state: 'half_open' }], opensDay: 0, limiterModes: [] });
    // The token endpoint is not rate-limited (#13).
    expect(authRow).toMatchObject({ breakers: [], limiterModes: null });
  });

  it("the hub service's gauges: cases by status, stalled, the oldest dead letter's age, and the latest completed run's divergences by class with when it ended", async () => {
    const status = await statusFrom((q) => {
      if (q.startsWith('cases_stalled')) return scalar(2);
      if (q.startsWith('cases_dead_lettered_oldest_age_seconds')) return scalar(5400);
      if (q.startsWith('cases')) return ['waiting', 'active', 'dead_lettered', 'completed', 'abandoned'].map((s, i) => ({ labels: { status: s }, value: String(i * 10) }));
      if (q.startsWith('reconciliation_divergences')) return [{ labels: { class: 'FIELD_MISMATCH' }, value: '3' }, { labels: { class: 'REMOTE_MISSING' }, value: '0' }];
      if (q.startsWith('reconciliation_last_completed_timestamp_seconds')) return scalar(1772416803.12);
      return [];
    });

    expect(status.cases).toEqual({
      byStatus: { waiting: 0, active: 10, dead_lettered: 20, completed: 30, abandoned: 40 },
      stalled: 2,
      oldestDeadLetterAgeSeconds: 5400,
    });
    // The divergences are of the latest completed run, which need not be the latest run: they carry when it ended.
    expect(status.lastCompletedRun).toEqual({ endedAt: '2026-03-02T02:00:03.120Z', divergencesByClass: { FIELD_MISMATCH: 3, REMOTE_MISSING: 0 } });
  });

  it("before the hub service is scraped, its gauges are null: unknown, not 0", async () => {
    const status = await statusFrom(() => []);

    expect(status.cases).toEqual({
      byStatus: { waiting: null, active: null, dead_lettered: null, completed: null, abandoned: null },
      stalled: null,
      oldestDeadLetterAgeSeconds: null,
    });
    expect(status.lastCompletedRun).toBeNull();
  });

  it('Prometheus not answering is a PrometheusError naming it', async () => {
    const refused = await statusFrom(() => 503).catch((e: unknown) => e);

    expect(refused).toBeInstanceOf(PrometheusError);
    expect(refused).toMatchObject({ message: expect.stringContaining('answered HTTP 503') });
  });

  it('a latency with no traffic (NaN, or no series) is null, not 0; a counter with no series has counted nothing, so 0', async () => {
    const status = await statusFrom((q) => (q.includes('ingest_request_duration_seconds_bucket') && windowOf(q) === 'now' ? scalar('NaN') : []));

    expect(status.ingest.p95Seconds).toEqual({ now: null, hour: null, day: null });
    expect(status.ingest.rejections).toEqual({ now: 0, hour: 0, day: 0 });
    expect(status.ingest.acceptedPerSecond).toEqual({ now: 0, hour: 0, day: 0 });
  });
});
