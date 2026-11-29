import type { CaseSummary, DeadLetterGroup, ReasonClass } from '../hub/hub-client';

/** Since when a dead-lettered case has been: `deadLetteredSince`, which the hub gives every dead-lettered case; its last change otherwise. */
export function deadLetteredAt(c: CaseSummary): string {
  return c.deadLetteredSince ?? c.updatedAt;
}


/** The dead-lettered cases of one reason code, oldest dead letter first. */
export interface ReasonGroup {
  reason: string;
  reasonClass: ReasonClass;
  /** How many cases the group shows. */
  count: number;
  /** When the group's longest-dead-lettered case was dead-lettered. */
  oldestSince: string;
  cases: CaseSummary[];
}

/** The reason groups of one reason class. */
export interface ClassGroup {
  reasonClass: ReasonClass;
  groups: ReasonGroup[];
}

/** The reason classes in the order the screen shows them (#21). */
const CLASS_ORDER: ReasonClass[] = ['replayable', 'source_data'];

/**
 * The Dead-letter screen's groups (#21): by reason class, replayable first,
 * then by reason code in the summary's order, each case oldest first. The
 * summary and the case list are two reads, so the counts are the cases
 * listed: a case dead-lettered between them gets a group of its own reason,
 * and a group emptied by a replay between them is left out. Classes with no
 * case are left out.
 */
export function groupDeadLetters(summary: DeadLetterGroup[], deadLettered: CaseSummary[]): ClassGroup[] {
  const byReason = new Map<string, CaseSummary[]>();
  for (const c of deadLettered) {
    // A dead-lettered case always has a reason; a row without one is not shown as dead-lettered.
    if (c.deadLetterReason === null) continue;
    byReason.set(c.deadLetterReason, [...(byReason.get(c.deadLetterReason) ?? []), c]);
  }
  const classOf = new Map(summary.map((g) => [g.reason, g.class]));
  const order = [...summary.map((g) => g.reason), ...[...byReason.keys()].filter((r) => !classOf.has(r)).sort()];

  const groups: ReasonGroup[] = [];
  for (const reason of order) {
    const cases = (byReason.get(reason) ?? []).toSorted((a, b) => Date.parse(deadLetteredAt(a)) - Date.parse(deadLetteredAt(b)));
    const [oldest] = cases;
    if (oldest === undefined) continue;
    // The hub classes every reason it gives (docs/api.md#dead-letter-reasons); replay is never refused by class.
    const reasonClass = classOf.get(reason) ?? oldest.reasonClass ?? 'replayable';
    groups.push({ reason, reasonClass, count: cases.length, oldestSince: deadLetteredAt(oldest), cases });
  }
  return CLASS_ORDER.map((reasonClass) => ({ reasonClass, groups: groups.filter((g) => g.reasonClass === reasonClass) })).filter((c) => c.groups.length > 0);
}
