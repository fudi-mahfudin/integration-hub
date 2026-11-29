import type { Kysely } from 'kysely';
import type { RecordDiagnosisPins } from '../cases/pins.js';
import type { Database } from '../db/database.js';
import { readVisitFinished } from '../ingestion/event-schema.js';
import type { ClaimedStep } from '../outbox/outbox.js';
import type { SatusehatClient } from '../satusehat/client.js';
import { visitConditionResource } from '../satusehat/resources.js';
import { validateStepPayload } from '../validation/validation.js';
import { readCompletedCreateVisit } from './completed-steps.js';
import { AttemptFailed, newAttemptFacts, rejected, type AttemptFacts, type StepOutcome } from './step-outcome.js';

/** What record diagnosis reads and calls. */
export interface RecordDiagnosisDeps {
  db: Kysely<Database>;
  satusehat: SatusehatClient;
}

type RecordDiagnosisAttempt = AttemptFacts & { valuesUsed: Partial<RecordDiagnosisPins> };

/**
 * One attempt at record diagnosis (#83, ADR 0009): builds the Condition of
 * the diagnosis the recorded `visit.finished` carries, on the Encounter and
 * patient create visit stored and pinned, and has the Validation module
 * check it; then search-then-create (ADR 0005) under the visit's
 * `condition/{org}` identifier: one match is adopted, none is created, more
 * than one dead-letters. A `visit.finished` recorded before diagnoses were
 * required has none, which step-time validation rejects. A completed attempt
 * pins the patient and the diagnosis, which update visit references.
 */
export async function recordDiagnosis(deps: RecordDiagnosisDeps, step: ClaimedStep): Promise<StepOutcome> {
  const attempt: RecordDiagnosisAttempt = newAttemptFacts();
  try {
    return await attemptRecordDiagnosis(deps, step, attempt);
  } catch (err) {
    throw new AttemptFailed(attempt, { cause: err });
  }
}

async function attemptRecordDiagnosis(deps: RecordDiagnosisDeps, step: ClaimedStep, attempt: RecordDiagnosisAttempt): Promise<StepOutcome> {
  const { db, satusehat } = deps;
  const { envelope } = await db
    .selectFrom('source_event')
    .select('envelope')
    .where('case_id', '=', step.caseId)
    .where('type', '=', 'visit.finished')
    .executeTakeFirstOrThrow();
  const { finishedAt, diagnosis } = readVisitFinished(envelope);
  const visit = await readCompletedCreateVisit(db, step);
  const patient = visit.pins.patientIhsNumber;
  attempt.valuesUsed.patientIhsNumber = patient;
  if (diagnosis) attempt.valuesUsed.diagnosis = diagnosis;

  const identifier = { organizationId: step.organizationId, visitId: step.visitId };
  const condition = diagnosis === null ? null : visitConditionResource({ identifier, encounter: visit.encounter, patient, diagnosis, finishedAt });
  attempt.violations = validateStepPayload({ step: 'record_diagnosis', organizationId: step.organizationId, missingMappings: [], condition });
  // Validation reports a missing Condition, so a null one never gets past here.
  if (attempt.violations.length > 0 || condition === null || diagnosis === null) return rejected(attempt);

  const pins: RecordDiagnosisPins = { patientIhsNumber: patient, diagnosis };
  const existing = await satusehat.findConditions(identifier);
  // The client resolves a search only on 200 and a create only on 201; any other status throws.
  attempt.httpStatus = 200;
  const [adopted] = existing;
  if (existing.length > 1) return { deadLettered: 'REMOTE_RECORD_AMBIGUOUS', attempt };
  if (adopted) return { completed: adopted.remote, pins, attempt };

  const created = await satusehat.createCondition(condition);
  attempt.httpStatus = 201;
  return { completed: created, pins, attempt };
}
