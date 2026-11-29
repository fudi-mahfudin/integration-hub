import { CASE_STATUSES, DIVERGENCE_CLASSES, STEP_NAMES, type CaseStatus, type DivergenceClass, type StepName } from '../hub/hub-client';
import type { PrometheusClient, Sample } from '../prometheus';

/*
 * The Integration status screen's numbers (#21), read from Prometheus with
 * instant queries over three windows, using the metric catalogue of #15, #17
 * and #41 (apps/hub/src/observability/metrics.ts). "Now" is the last minute:
 * Prometheus scrapes every 5s, so a minute holds a dozen scrapes.
 */

/** The three windows each number is shown over. */
const WINDOWS = { now: '1m', hour: '1h', day: '24h' } as const;
type Window = keyof typeof WINDOWS;

/** One number over each window; null when Prometheus has no value for it. */
export type Windowed = Record<Window, number | null>;

/** The ingest table: how `POST /v1/events` is going. */
export interface IngestStatus {
  /** Source events accepted per second: `202`s less duplicate ingests, which are answered `202` too. */
  acceptedPerSecond: Windowed;
  /** The 95th percentile of ingest request durations, in seconds. */
  p95Seconds: Windowed;
  /** Ingest requests rejected, over the window. */
  rejections: Windowed;
  /** Duplicate ingests, over the window. */
  duplicates: Windowed;
}

/** One row of the steps table: is work flowing through the step? */
export interface StepStatus {
  step: StepName;
  /** The share of the step's attempts over the last hour that succeeded; null when it had none. */
  successRateHour: number | null;
  /** How long the step's oldest claimable outbox entry has been claimable, now, in seconds. */
  outboxLagSeconds: number | null;
  /** The step's outbox entries a worker may claim now. */
  claimable: number | null;
  /** The step's dead letters over the last hour and the last 24h. */
  deadLetters: { hour: number; day: number };
}

/** A SATUSEHAT platform API, as the metrics label it (`upstream`). */
export type PlatformApi = 'fhir' | 'kfa' | 'auth';
const PLATFORM_APIS: PlatformApi[] = ['fhir', 'kfa', 'auth'];
/** The platform APIs a worker rate-limits: not the token endpoint (#13). */
const RATE_LIMITED: ReadonlySet<PlatformApi> = new Set(['fhir', 'kfa']);

/** A circuit breaker's state. */
export type BreakerState = 'closed' | 'half_open' | 'open';
/** `circuit_breaker_state`'s values, in order: 0 closed, 1 half-open, 2 open. */
const BREAKER_STATES: BreakerState[] = ['closed', 'half_open', 'open'];

/** Which bucket a worker's rate limiter takes its turns from: the shared one in Redis, or its own while Redis is unreachable. */
export type LimiterMode = 'redis' | 'local_fallback';
const isLimiterMode = (value: string | undefined): value is LimiterMode => value === 'redis' || value === 'local_fallback';

/** One row of the platform APIs table: is SATUSEHAT the problem? */
export interface PlatformApiStatus {
  api: PlatformApi;
  /** The 95th percentile of request durations, in seconds. */
  p95Seconds: Windowed;
  /** The share of requests that failed other than with 429: 4xx, 5xx, timeout or network. */
  errorShare: Windowed;
  /** The share of requests answered 429. */
  tooManyRequestsShare: Windowed;
  /** Each worker's breaker, as last scraped (a breaker lives in one worker's memory), by worker `instance`. */
  breakers: { worker: string; state: BreakerState }[];
  /** How often a breaker opened, over every worker, in the last 24h. */
  opensDay: number;
  /** The bucket modes each worker's waits for a turn came from in the last minute; null for an API not rate-limited. */
  limiterModes: { worker: string; modes: LimiterMode[] }[] | null;
}

/**
 * The hub service's database gauges, as of its last scrape: null until
 * Prometheus has scraped the hub service.
 */
export interface CaseGauges {
  byStatus: Record<CaseStatus, number | null>;
  /** Waiting cases past the stalled threshold. */
  stalled: number | null;
  /** How long the longest-dead-lettered case has been, in seconds; 0 when none is. */
  oldestDeadLetterAgeSeconds: number | null;
}

/**
 * The latest completed reconciliation run as the hub service's gauges show
 * it: not always the latest run, which may be queued, running, failed or
 * interrupted since.
 */
export interface CompletedRunGauges {
  /** When it ended, ISO 8601 UTC. */
  endedAt: string;
  /** Its divergences, by class. */
  divergencesByClass: Partial<Record<DivergenceClass, number>>;
}

/** Everything the Integration status screen shows from Prometheus. */
export interface IntegrationStatus {
  cases: CaseGauges;
  /** Null until a run has completed, or before the hub service is scraped. */
  lastCompletedRun: CompletedRunGauges | null;
  /** One row per platform API: FHIR, KFA, then the token endpoint. */
  platformApis: PlatformApiStatus[];
  ingest: IngestStatus;
  /** One row per step, in step order. */
  steps: StepStatus[];
}

/** The first series' value: a sum of counters with no series has counted nothing, so 0. */
const counted = (samples: Sample[]) => samples[0]?.value ?? 0;
/** The first series' value; null when there is none. */
const measured = (samples: Sample[]) => samples[0]?.value ?? null;

/** The value of each series by its `label`. */
const byLabel = (samples: Sample[], label: string) => new Map(samples.flatMap((s) => (s.labels[label] === undefined ? [] : [[s.labels[label], s.value] as const])));

/** A number for each window, each given by `valueOf`. */
const perWindow = (valueOf: (w: Window) => number | null): Windowed => ({ now: valueOf('now'), hour: valueOf('hour'), day: valueOf('day') });

/** The series `promqlOf(range)` gives over each window. */
async function readWindows(prometheus: PrometheusClient, promqlOf: (range: string) => string): Promise<Record<Window, Sample[]>> {
  const [now, hour, day] = await Promise.all([WINDOWS.now, WINDOWS.hour, WINDOWS.day].map((range) => prometheus.query(promqlOf(range))));
  // Promise.all over three queries gives three answers.
  return { now: now ?? [], hour: hour ?? [], day: day ?? [] };
}

/** Reads `promqlOf(range)` over each window, each series' value by its `upstream` label. */
async function windowedByUpstream(prometheus: PrometheusClient, promqlOf: (range: string) => string): Promise<Record<Window, Map<string, number | null>>> {
  const samples = await readWindows(prometheus, promqlOf);
  return { now: byLabel(samples.now, 'upstream'), hour: byLabel(samples.hour, 'upstream'), day: byLabel(samples.day, 'upstream') };
}

/** Reads `promqlOf(range)` over each window, each value taken by `valueOf`. */
async function windowed(prometheus: PrometheusClient, promqlOf: (range: string) => string, valueOf: (samples: Sample[]) => number | null): Promise<Windowed> {
  const samples = await readWindows(prometheus, promqlOf);
  return perWindow((w) => valueOf(samples[w]));
}

/** The 95th percentile of histogram `bucket` over a range, per `by` labels. */
const p95 = (bucket: string, by: string[]) => (range: string) => `histogram_quantile(0.95, sum by (${['le', ...by].join(', ')}) (rate(${bucket}[${range}])))`;

/** The ingest table. */
async function readIngest(prometheus: PrometheusClient): Promise<IngestStatus> {
  const [answered202, duplicateRate, p95Seconds, rejections, duplicates] = await Promise.all([
    windowed(prometheus, (r) => `sum(rate(ingest_request_duration_seconds_count{status="202"}[${r}]))`, counted),
    windowed(prometheus, (r) => `sum(rate(ingest_duplicates_total[${r}]))`, counted),
    windowed(prometheus, p95('ingest_request_duration_seconds_bucket', []), measured),
    windowed(prometheus, (r) => `sum(increase(ingest_rejections_total[${r}]))`, counted),
    windowed(prometheus, (r) => `sum(increase(ingest_duplicates_total[${r}]))`, counted),
  ]);
  // Both are counted (0 without series); rates of two scrapes can disagree slightly, so never below 0.
  const acceptedPerSecond = perWindow((w) => Math.max(0, (answered202[w] ?? 0) - (duplicateRate[w] ?? 0)));
  return { acceptedPerSecond, p95Seconds, rejections, duplicates };
}

async function readSteps(prometheus: PrometheusClient): Promise<StepStatus[]> {
  const perStep = async (promql: string) => byLabel(await prometheus.query(promql), 'step');
  const [succeeded, attempted, lag, claimable, deadHour, deadDay] = await Promise.all([
    perStep('sum by (step) (increase(step_attempts_total{outcome="success"}[1h]))'),
    perStep('sum by (step) (increase(step_attempts_total[1h]))'),
    perStep('max by (step) (outbox_lag_seconds)'),
    perStep('max by (step) (outbox_claimable_steps)'),
    perStep('sum by (step) (increase(steps_dead_lettered_total[1h]))'),
    perStep('sum by (step) (increase(steps_dead_lettered_total[24h]))'),
  ]);
  return STEP_NAMES.map((step) => {
    const attempts = attempted.get(step) ?? 0;
    return {
      step,
      successRateHour: attempts > 0 ? (succeeded.get(step) ?? 0) / attempts : null,
      outboxLagSeconds: lag.get(step) ?? null,
      claimable: claimable.get(step) ?? null,
      deadLetters: { hour: deadHour.get(step) ?? 0, day: deadDay.get(step) ?? 0 },
    };
  });
}

async function readPlatformApis(prometheus: PrometheusClient): Promise<PlatformApiStatus[]> {
  const count = (filter: string) => (r: string) => `sum by (upstream) (rate(upstream_request_duration_seconds_count${filter}[${r}]))`;
  const [p95Seconds, all, errors, tooMany, breakerSeries, opens, limiterSeries] = await Promise.all([
    windowedByUpstream(prometheus, p95('upstream_request_duration_seconds_bucket', ['upstream'])),
    windowedByUpstream(prometheus, count('')),
    windowedByUpstream(prometheus, count('{status_class!~"2xx|429"}')),
    windowedByUpstream(prometheus, count('{status_class="429"}')),
    prometheus.query('circuit_breaker_state'),
    prometheus.query('sum by (upstream) (increase(circuit_breaker_opens_total[24h]))'),
    prometheus.query('sum by (upstream, instance, mode) (increase(rate_limiter_wait_seconds_count[1m])) > 0'),
  ]);
  const share = (part: Record<Window, Map<string, number | null>>, api: PlatformApi): Windowed =>
    perWindow((w) => {
      const total = all[w].get(api) ?? 0;
      return total > 0 ? (part[w].get(api) ?? 0) / total : null;
    });
  const workersOf = (series: Sample[], api: PlatformApi) =>
    series.filter((s) => s.labels.upstream === api && s.labels.instance !== undefined).toSorted((a, b) => (a.labels.instance ?? '').localeCompare(b.labels.instance ?? ''));

  return PLATFORM_APIS.map((api) => {
    const limiterModes = new Map<string, LimiterMode[]>();
    for (const s of workersOf(limiterSeries, api)) {
      const { instance, mode } = s.labels;
      if (instance !== undefined && isLimiterMode(mode)) limiterModes.set(instance, [...(limiterModes.get(instance) ?? []), mode].sort());
    }
    return {
      api,
      p95Seconds: perWindow((w) => p95Seconds[w].get(api) ?? null),
      errorShare: share(errors, api),
      tooManyRequestsShare: share(tooMany, api),
      breakers: workersOf(breakerSeries, api).flatMap((s) => {
        const state = BREAKER_STATES[s.value ?? -1];
        return s.labels.instance === undefined || state === undefined ? [] : [{ worker: s.labels.instance, state }];
      }),
      opensDay: byLabel(opens, 'upstream').get(api) ?? 0,
      limiterModes: RATE_LIMITED.has(api) ? [...limiterModes].map(([worker, modes]) => ({ worker, modes })) : null,
    };
  });
}

async function readCaseGauges(prometheus: PrometheusClient): Promise<CaseGauges> {
  const [cases, stalled, oldest] = await Promise.all([
    prometheus.query('cases'),
    prometheus.query('cases_stalled'),
    prometheus.query('cases_dead_lettered_oldest_age_seconds'),
  ]);
  const byStatus = byLabel(cases, 'status');
  return {
    // A key for every status, from CASE_STATUSES.
    byStatus: Object.fromEntries(CASE_STATUSES.map((status) => [status, byStatus.get(status) ?? null])) as Record<CaseStatus, number | null>,
    stalled: measured(stalled),
    oldestDeadLetterAgeSeconds: measured(oldest),
  };
}

const isDivergenceClass = (value: string): value is DivergenceClass => DIVERGENCE_CLASSES.some((c) => c === value);

async function readLastCompletedRun(prometheus: PrometheusClient): Promise<CompletedRunGauges | null> {
  const [endedAt, divergences] = await Promise.all([
    prometheus.query('reconciliation_last_completed_timestamp_seconds'),
    prometheus.query('reconciliation_divergences'),
  ]);
  // The hub service shows the timestamp only once a run has completed (docs/api.md, /metrics).
  const endedSeconds = measured(endedAt);
  if (endedSeconds === null) return null;
  const divergencesByClass: Partial<Record<DivergenceClass, number>> = {};
  for (const [cls, n] of byLabel(divergences, 'class')) if (isDivergenceClass(cls)) divergencesByClass[cls] = n ?? 0;
  return { endedAt: new Date(endedSeconds * 1000).toISOString(), divergencesByClass };
}

/**
 * The Integration status screen's numbers, read from Prometheus now. Throws
 * a PrometheusError when Prometheus doesn't answer a query.
 */
export async function readIntegrationStatus(prometheus: PrometheusClient): Promise<IntegrationStatus> {
  const [ingest, steps, platformApis, cases, lastCompletedRun] = await Promise.all([
    readIngest(prometheus),
    readSteps(prometheus),
    readPlatformApis(prometheus),
    readCaseGauges(prometheus),
    readLastCompletedRun(prometheus),
  ]);
  return { ingest, steps, platformApis, cases, lastCompletedRun };
}
