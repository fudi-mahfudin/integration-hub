import 'server-only';
import { z } from 'zod';
import { logWarning } from './log';

const instantVectorSchema = z.object({
  status: z.literal('success'),
  data: z.object({ result: z.array(z.object({ metric: z.record(z.string(), z.string()), value: z.tuple([z.number(), z.string()]) })) }),
});

/** One series of an instant query's answer. */
export interface Sample {
  labels: Record<string, string>;
  /** The series' value; null when Prometheus has none to give (`NaN`, as from a quantile of no requests). */
  value: number | null;
}

/** Prometheus did not answer a query, or answered it with an error. */
export class PrometheusError extends Error {
  constructor(message: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = 'PrometheusError';
  }
}

/** Prometheus's HTTP API, as the dashboard reads it: instant queries evaluated now. */
export interface PrometheusClient {
  /** The series `promql` gives, evaluated now (`GET /api/v1/query`). */
  query(promql: string): Promise<Sample[]>;
}

/** A client of the Prometheus at `baseUrl`; each query gives up after 5s. */
export function createPrometheusClient(baseUrl: URL): PrometheusClient {
  return {
    async query(promql) {
      const url = new URL('api/v1/query', baseUrl);
      url.searchParams.set('query', promql);
      let body: unknown;
      try {
        const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5_000) });
        if (!res.ok) throw new Error(`answered HTTP ${res.status}`);
        body = await res.json();
      } catch (e) {
        throw new PrometheusError(`Prometheus at ${url.origin} did not answer the query ${promql}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
      }
      const parsed = instantVectorSchema.safeParse(body);
      if (!parsed.success) throw new PrometheusError(`Prometheus at ${url.origin} answered the query ${promql} with something other than an instant vector`);
      return parsed.data.data.result.map((r) => {
        const value = Number(r.value[1]);
        return { labels: r.metric, value: Number.isFinite(value) ? value : null };
      });
    },
  };
}

/**
 * Whether any worker's circuit breaker is not closed (half-open or open), as
 * Prometheus last scraped it: breaker state lives only in each worker's
 * memory, so Prometheus is its only aggregate (#21). `circuit_breaker_state`
 * is 0 closed, 1 half-open, 2 open. Null when Prometheus can't say.
 */
export async function anyBreakerNotClosed(prometheus: PrometheusClient): Promise<boolean | null> {
  try {
    const [sample] = await prometheus.query('max(circuit_breaker_state)');
    // No series: no worker has been scraped, so no breaker is known to be anything but closed.
    return sample === undefined ? false : (sample.value ?? 0) > 0;
  } catch (e) {
    if (!(e instanceof PrometheusError)) throw e;
    // The nav marker is a hint, not a gate: the page still renders, showing the state as unknown.
    logWarning('could not read breaker states from Prometheus', { error: e.message });
    return null;
  }
}
