'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { replayInSequence, type BulkReplayOutcome } from '@/src/dead-letters/bulk-replay';
import { caseIdSchema } from '@/src/hub/hub-client';
import { describeIssues } from '@/src/zod-issues';
import { dashboard } from '@/src/server';

/** What a bulk replay answered: what it did case by case, or why it did nothing. */
export type BulkReplayResult = { outcome: BulkReplayOutcome } | { error: string };

// The ids are the ones the page rendered from the hub; the hub checks each again.
const bulkReplayInput = z.object({
  caseIds: z.array(caseIdSchema).min(1, 'must name at least one case').max(10_000, 'must name at most 10000 cases'),
  /** The reason code of the group replayed with "Replay all", or null for a selection. */
  groupReason: z.string().min(1).nullable(),
});

/**
 * Replays dead-lettered cases from the Dead-letter screen (#21): a group's
 * "Replay all" or the operator's selection, one case after another from the
 * dashboard's server. Each replay's note says where it came from, so the
 * case's timeline shows it.
 */
export async function replayDeadLetters(input: { caseIds: string[]; groupReason: string | null }): Promise<BulkReplayResult> {
  const parsed = bulkReplayInput.safeParse(input);
  if (!parsed.success) return { error: describeIssues(parsed.error) };
  const { caseIds, groupReason } = parsed.data;
  const note = groupReason === null ? 'selection replay from the Dead-letter screen' : `group replay of ${groupReason} from the Dead-letter screen`;
  const outcome = await replayInSequence(dashboard().hub, caseIds, note);
  revalidatePath('/', 'layout');
  return { outcome };
}
