import { HubError, type CaseId, type HubClient } from '../hub/hub-client';

/** What a bulk replay did, case by case. */
export interface BulkReplayOutcome {
  /** Cases the hub resumed from their failed step. */
  replayed: number;
  /** Cases that were no longer dead-lettered (`409 CASE_NOT_DEAD_LETTERED`): replayed by someone else first, or abandoned. Harmless. */
  noLongerDeadLettered: number;
  /** Cases whose replay failed for any other reason, each with what the hub (or the network) said. */
  failed: { caseId: CaseId; error: string }[];
}

/**
 * Replays `caseIds` one after another, each with `POST /v1/cases/{id}/replay`
 * (#21): there is no bulk endpoint, so each case is replayed exactly as from
 * the Cases screen. A case that is no longer dead-lettered is counted apart;
 * any other failure is reported with its case, and the rest still go.
 * `note` says where the replays came from, on each case's timeline.
 */
export async function replayInSequence(hub: HubClient, caseIds: CaseId[], note: string): Promise<BulkReplayOutcome> {
  const outcome: BulkReplayOutcome = { replayed: 0, noLongerDeadLettered: 0, failed: [] };
  for (const caseId of caseIds) {
    try {
      await hub.replay(caseId, note);
      outcome.replayed += 1;
    } catch (e) {
      if (e instanceof HubError && e.code === 'CASE_NOT_DEAD_LETTERED') outcome.noLongerDeadLettered += 1;
      // Reported to the operator with its case; one case's failure says nothing about the next.
      else if (e instanceof Error) outcome.failed.push({ caseId, error: e.message });
      else throw e;
    }
  }
  return outcome;
}
