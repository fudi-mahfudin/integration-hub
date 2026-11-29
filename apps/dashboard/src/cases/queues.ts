import type { CaseQuery, CaseSummary } from '../hub/hub-client';

/** The Cases screen's queue selector, in its order (#21). */
export const QUEUES = {
  all: 'All',
  needs_action: 'Needs action',
  stalled: 'Stalled',
  waiting: 'Waiting',
  active: 'Active',
  completed: 'Completed',
  abandoned: 'Abandoned',
} as const;

/** One of the Cases screen's queues. */
export type Queue = keyof typeof QUEUES;

const isQueue = (value: string): value is Queue => Object.hasOwn(QUEUES, value);

/** The queue a URL's `queue` parameter names; All when it names none. */
export function parseQueue(value: string | undefined): Queue {
  return value !== undefined && isQueue(value) ? value : 'all';
}

/**
 * The case list reads that make up `queue`, in the order they are shown.
 * Needs action is dead-lettered or stalled; the hub filters by one at a time,
 * so it is two reads, dead-lettered first.
 */
export function queueQueries(queue: Queue): CaseQuery[] {
  switch (queue) {
    case 'all':
      return [{}];
    case 'needs_action':
      return [{ status: 'dead_lettered' }, { stalled: true }];
    case 'stalled':
      return [{ stalled: true }];
    default:
      return [{ status: queue }];
  }
}

/** A duration as its two largest units: `1d 2h`, `3h 5m`, `10m`, `<1m`. */
export function age(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return minutes > 0 ? `${mins}m` : '<1m';
}

/** What happens next to a case, in a few words: what it waits for, its dead-letter reason, or its current step. */
export function whatsNext(c: CaseSummary): string {
  if (c.status === 'waiting' && c.waitingFor !== null) return `waiting for ${c.waitingFor}`;
  if (c.status === 'dead_lettered' && c.deadLetterReason !== null) return c.deadLetterReason;
  return c.currentStep ?? c.status;
}

/** The parts of a case list item's second line (#21): source · what's next · stalled age · last change, as of `now`. */
export function listLine(c: CaseSummary, now: Date): string[] {
  const since = (iso: string) => age(now.getTime() - Date.parse(iso));
  return [
    c.source,
    whatsNext(c),
    ...(c.stalled && c.waitingSince !== null ? [`stalled ${since(c.waitingSince)}`] : []),
    `changed ${since(c.updatedAt)} ago`,
  ];
}
