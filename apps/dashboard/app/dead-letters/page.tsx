import { groupDeadLetters } from '@/src/dead-letters/dead-letter-groups';
import { dashboard } from '@/src/server';
import { DeadLetterBoard } from './dead-letter-board';

/** Every request reads the hub afresh: the screen shows the dead letters as they are now. */
export const dynamic = 'force-dynamic';

/**
 * The Dead-letter screen (#21): every dead-lettered case, grouped by reason
 * class, then by reason code, for triage and bulk replay.
 */
export default async function DeadLettersPage() {
  const { hub } = dashboard();
  const [summary, deadLettered] = await Promise.all([hub.deadLetterSummary(), hub.allCases({ status: 'dead_lettered' })]);
  const classes = groupDeadLetters(summary, deadLettered);
  return (
    <div className="pad">
      <h2>Dead-letter</h2>
      {classes.length === 0 ? <p className="mut">No case is dead-lettered.</p> : <DeadLetterBoard classes={classes} now={new Date().toISOString()} />}
    </div>
  );
}
