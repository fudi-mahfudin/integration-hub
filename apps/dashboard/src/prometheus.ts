import 'server-only';
import { z } from 'zod';
import { logWarning } from './log';

const instantVectorSchema = z.object({
  status: z.literal('success'),
  data: z.object({ result: z.array(z.object({ value: z.tuple([z.number(), z.string()]) })) }),
});

/**
 * Whether any worker's circuit breaker is not closed (half-open or open), as
 * Prometheus last scraped it: breaker state lives only in each worker's
 * memory, so Prometheus is its only aggregate (#21). `circuit_breaker_state`
 * is 0 closed, 1 half-open, 2 open. Null when Prometheus can't say.
 */
export async function anyBreakerNotClosed(prometheusUrl: URL): Promise<boolean | null> {
  const url = new URL('api/v1/query', prometheusUrl);
  url.searchParams.set('query', 'max(circuit_breaker_state)');
  try {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(2_000) });
    if (!res.ok) throw new Error(`Prometheus answered ${res.status}`);
    const [sample] = instantVectorSchema.parse(await res.json()).data.result;
    // No series: no worker has been scraped, so no breaker is known to be anything but closed.
    return sample === undefined ? false : Number(sample.value[1]) > 0;
  } catch (e) {
    // The nav marker is a hint, not a gate: the page still renders, showing the state as unknown.
    logWarning('could not read breaker states from Prometheus', { prometheus: url.origin, error: e instanceof Error ? e.message : String(e) });
    return null;
  }
}
