import type { ReasonClass } from '../hub/hub-client';

/**
 * The class of each dead-letter reason, as docs/api.md#dead-letter-reasons
 * tables it. The hub gives the class of a case's current reason only; the
 * timeline also shows dead letters a replay has since cleared.
 */
const REASON_CLASS: Record<string, ReasonClass> = {
  MAPPING_MISSING: 'replayable',
  KFA_LEVEL_INVALID: 'replayable',
  RETRIES_EXHAUSTED: 'replayable',
  PLATFORM_FORBIDDEN: 'replayable',
  PATIENT_NOT_FOUND: 'replayable',
  PRACTITIONER_NOT_FOUND: 'replayable',
  PAYLOAD_INVALID: 'replayable',
  REMOTE_RECORD_MISSING: 'replayable',
  REMOTE_RECORD_AMBIGUOUS: 'replayable',
  CONDITION_ON_STALE_ENCOUNTER: 'replayable',
  UNSUPPORTED_THERAPEUTIC_SUBSTITUTION: 'source_data',
  SUBSTITUTION_MISMATCH: 'source_data',
  PATIENT_AMBIGUOUS: 'source_data',
  PRACTITIONER_AMBIGUOUS: 'source_data',
};

/** The class of dead-letter `reason`; null for a code the hub added after this table. */
export function reasonClassOf(reason: string): ReasonClass | null {
  return REASON_CLASS[reason] ?? null;
}
