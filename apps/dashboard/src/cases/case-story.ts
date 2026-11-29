import type { CaseView, ReasonClass, StepName } from '../hub/hub-client';
import { reasonClassOf } from './reason-class';

/** A record at SATUSEHAT, by type, id and `meta.versionId`. */
export interface RemoteRecord {
  type: string;
  id: string;
  version: string | null;
}

/** One line of a case's timeline. `at` is ISO 8601 UTC. */
export type TimelineEntry =
  | { kind: 'case_opened'; at: string }
  | { kind: 'event_received'; at: string; eventType: string; duplicates: number; traceId: string | null }
  | { kind: 'rejected'; at: string; eventType: string; code: string }
  | {
      kind: 'attempt';
      at: string;
      step: StepName;
      attempt: number;
      outcome: string;
      errorCode: string | null;
      httpStatus: number | null;
      durationMs: number;
      /** The record the step stored, on the attempt that completed it. */
      remote: RemoteRecord | null;
    }
  /** More than `COLLAPSE_AFTER` transient attempts of one step in a row, as one line; `since` is when the first ended. */
  | { kind: 'transient_run'; at: string; since: string; step: StepName; count: number; firstAttempt: number; lastAttempt: number }
  | { kind: 'dead_lettered'; at: string; step: StepName; reason: string; reasonClass: ReasonClass | null }
  | { kind: 'replayed'; at: string; step: StepName; reason: string; note: string | null }
  | { kind: 'abandoned'; at: string; note: string; previousStatus: string };

/** A run of transient attempts longer than this is collapsed into one line (#21). */
const COLLAPSE_AFTER = 3;

/** Attempt outcomes that end an attempt without an outcome of the step's own: the step is tried again. */
const TRANSIENT_OUTCOMES = new Set(['failed', 'attempt_budget_exceeded', 'lease_expired', 'worker_shutdown', 'discarded']);

type AttemptEntry = Extract<TimelineEntry, { kind: 'attempt' }>;
const isTransient = (e: TimelineEntry): e is AttemptEntry => e.kind === 'attempt' && e.errorCode === null && TRANSIENT_OUTCOMES.has(e.outcome);

/**
 * A case's whole story on one timeline, newest first (#21): when it opened,
 * the events it accepted (with duplicate ingests and trace id), ingest
 * rejections, every attempt, dead letters with their class, operator replays
 * and abandonment. Runs of more than 3 transient attempts are collapsed.
 */
export function caseTimeline(view: CaseView): TimelineEntry[] {
  // Oldest first; entries at one instant keep this order, so a dead letter follows its attempt.
  const entries: TimelineEntry[] = [];
  const opened = view.events[0]?.receivedAt;
  if (opened !== undefined) entries.push({ kind: 'case_opened', at: opened });
  for (const e of view.events) entries.push({ kind: 'event_received', at: e.receivedAt, eventType: e.type, duplicates: e.duplicates, traceId: e.traceId });
  for (const r of view.rejections) entries.push({ kind: 'rejected', at: r.rejectedAt, eventType: r.eventType, code: r.code });
  for (const step of view.steps) {
    const lastCompleted = step.attemptLog.findLast((a) => a.outcome === 'completed');
    for (const a of step.attemptLog) {
      entries.push({
        kind: 'attempt',
        at: a.endedAt,
        step: step.step,
        attempt: a.attempt,
        outcome: a.outcome,
        errorCode: a.errorCode,
        httpStatus: a.httpStatus,
        durationMs: Date.parse(a.endedAt) - Date.parse(a.startedAt),
        remote: a === lastCompleted ? step.remote : null,
      });
      if (a.errorCode !== null) entries.push({ kind: 'dead_lettered', at: a.endedAt, step: step.step, reason: a.errorCode, reasonClass: reasonClassOf(a.errorCode) });
    }
  }
  for (const r of view.replays) entries.push({ kind: 'replayed', at: r.replayedAt, step: r.step, reason: r.reason, note: r.note });
  if (view.abandonment) {
    entries.push({ kind: 'abandoned', at: view.abandonment.abandonedAt, note: view.abandonment.note, previousStatus: view.abandonment.previousStatus });
  }

  const newestFirst = entries
    .map((entry, order) => ({ entry, order }))
    .sort((a, b) => Date.parse(b.entry.at) - Date.parse(a.entry.at) || b.order - a.order)
    .map(({ entry }) => entry);
  return collapseTransientRuns(newestFirst);
}

/** Replaces each run of more than `COLLAPSE_AFTER` adjacent transient attempts of one step with one line. */
function collapseTransientRuns(newestFirst: TimelineEntry[]): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  let run: AttemptEntry[] = [];
  const flush = () => {
    const [newest] = run;
    const oldest = run.at(-1);
    if (run.length > COLLAPSE_AFTER && newest && oldest) {
      out.push({ kind: 'transient_run', at: newest.at, since: oldest.at, step: newest.step, count: run.length, firstAttempt: oldest.attempt, lastAttempt: newest.attempt });
    } else {
      out.push(...run);
    }
    run = [];
  };
  for (const entry of newestFirst) {
    if (isTransient(entry) && (run[0] === undefined || run[0].step === entry.step)) {
      run.push(entry);
      continue;
    }
    flush();
    if (isTransient(entry)) run.push(entry);
    else out.push(entry);
  }
  flush();
  return out;
}

/** One step as "What was sent" shows it. */
export interface SentStep {
  step: StepName;
  state: string;
  attempts: number;
  remote: RemoteRecord | null;
  /** The values the step pinned, in the order the hub gives them; IHS numbers masked. */
  pins: { name: string; value: string }[];
  /** How the step's latest attempt found each person: `ihs_number`, `nik`, `mother_nik_birth_date` or `name_birth_date_gender`. */
  lookupMethods: Record<string, string>;
}

/**
 * An IHS number with all but its first and last two characters hidden, so
 * an operator can tell two apart without the dashboard showing either (#21).
 * A value too short to keep anything is hidden whole.
 */
export function maskIhsNumber(value: string): string {
  if (value.length <= 4) return '•'.repeat(value.length);
  return `${value.slice(0, 2)}${'•'.repeat(value.length - 4)}${value.slice(-2)}`;
}

/** A pin holding a person's IHS number: every pin named `…IhsNumber` (docs/api.md, `steps[].pins`). */
const isIhsNumberPin = (name: string) => name.endsWith('IhsNumber');

/** Each step's attempts, remote record and pinned values, as "What was sent" shows them. */
export function whatWasSent(view: CaseView): SentStep[] {
  return view.steps.map((s) => ({
    step: s.step,
    state: s.state,
    attempts: s.attempts,
    remote: s.remote,
    pins: Object.entries(s.pins ?? {}).map(([name, value]) => ({
      name,
      value: typeof value === 'string' ? (isIhsNumberPin(name) ? maskIhsNumber(value) : value) : JSON.stringify(value),
    })),
    lookupMethods: s.attemptLog.at(-1)?.lookupMethods ?? {},
  }));
}

/** A record a completed step left at SATUSEHAT, which abandoning the case leaves in place (ADR 0007). */
export interface RecordLeft extends RemoteRecord {
  step: StepName;
}

/** The records `view`'s completed steps left at SATUSEHAT: what the Abandon… modal lists. */
export function recordsLeftAtSatusehat(view: CaseView): RecordLeft[] {
  return view.steps.flatMap((s) => (s.state === 'completed' && s.remote ? [{ step: s.step, ...s.remote }] : []));
}
