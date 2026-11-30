// The scripted checks of one live case (#18): how it ended at the hub, and
// what its records hold at the sandbox, read back by remote id and by our
// identifier. Problems and reasons name steps, resources and fields, never values.
import type { LiveCase, StepName } from './cases.js';
import type { CaseView, StepView } from './hub-api.js';
import { SandboxUnavailable, type FhirRecord, type SandboxReads } from './sandbox-reads.js';

/** What the checks of one case found. */
export interface Judgement {
  /** Mismatches and failures: any makes the case `fail`. */
  problems: string[];
  /** What could not be checked because the sandbox did not answer: any (and no problem) makes it `inconclusive`. */
  unavailable: string[];
  /** The hub's steps the case needs that this hub doesn't have: any makes it `skipped`. */
  missingSteps: StepName[];
}

/** Steps whose remote record is the visit's Encounter. */
const ENCOUNTER_STEPS: readonly StepName[] = ['create_visit', 'update_visit'];
/** Step states in which a step may still complete without an operator. */
const MOVING = new Set(['ready', 'in_flight', 'retry_wait', 'blocked']);

/** How a case's steps ended at the hub, before anything is read back. */
export function judgeAtHub(liveCase: LiveCase, view: CaseView): Judgement {
  const steps = new Map(view.steps.map((s) => [s.step, s]));
  const missingSteps = liveCase.steps.filter((name) => !steps.has(name));
  const problems: string[] = [];
  const unavailable: string[] = [];
  if (missingSteps.length > 0) return { problems, unavailable, missingSteps };

  for (const name of liveCase.steps) {
    const step = steps.get(name);
    if (!step) continue;
    if (step.state === 'dead_lettered' && step.deadLetterReason === 'RETRIES_EXHAUSTED') {
      // Every attempt failed transiently: the sandbox was unavailable, which is no mismatch (#18). Never replayed.
      unavailable.push(`dead-lettered at ${name}: RETRIES_EXHAUSTED`);
    } else if (step.state === 'dead_lettered') {
      // Never replayed: a dead-lettered case is recorded as it is (#18).
      problems.push(`dead-lettered at ${name}: ${step.deadLetterReason ?? 'no reason'}`);
    } else if (MOVING.has(step.state)) {
      unavailable.push(`${name} still ${step.state} when waiting ended`);
    } else if (step.state !== 'completed') {
      problems.push(`${name} ended ${step.state}`);
    } else {
      if (step.attemptLog.length === 0) problems.push(`${name} completed without a recorded attempt`);
      if (step.remote === null) problems.push(`${name} completed without a remote record`);
    }
  }
  const createVisit = steps.get('create_visit');
  const lookup = createVisit?.attemptLog.at(-1)?.lookupMethods.patient;
  if (createVisit?.state === 'completed' && lookup !== liveCase.expected.patientLookup) {
    problems.push(`create_visit found the patient by ${lookup ?? 'nothing'}, expected ${liveCase.expected.patientLookup}`);
  }
  return { problems, unavailable, missingSteps };
}

/** The remote id each completed step of the case stored. */
export function remoteIds(liveCase: LiveCase, view: CaseView): Partial<Record<StepName, string>> {
  const ids: Partial<Record<StepName, string>> = {};
  for (const name of liveCase.steps) {
    const remote = view.steps.find((s) => s.step === name)?.remote;
    if (remote) ids[name] = remote.id;
  }
  return ids;
}

/** Where our identifiers live: the sandbox Organization's `{org}` in each system. */
const systems = (org: string) => ({
  encounter: `http://sys-ids.kemkes.go.id/encounter/${org}`,
  prescription: `http://sys-ids.kemkes.go.id/prescription/${org}`,
  condition: `http://sys-ids.kemkes.go.id/condition/${org}`,
});

/**
 * Reads back every record the case's completed steps stored: a GET by its
 * remote id, and a search by our identifier that must find exactly it; then
 * checks what it holds. Adds to `judgement`.
 */
export async function judgeAtSandbox(liveCase: LiveCase, view: CaseView, organizationId: string, reads: SandboxReads, judgement: Judgement): Promise<void> {
  const steps = new Map(view.steps.map((s) => [s.step, s]));
  const done = (name: StepName): StepView | undefined => {
    const step = steps.get(name);
    return step?.state === 'completed' && step.remote ? step : undefined;
  };
  const sys = systems(organizationId);
  const prescriptionId = `${liveCase.visitId}-RX`;
  const { expected } = liveCase;
  const { problems } = judgement;

  const check = async (what: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      if (err instanceof SandboxUnavailable) judgement.unavailable.push(`${what}: ${err.message}`);
      else problems.push(`${what}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const readBack = async (type: string, id: string, system: string, value: string): Promise<FhirRecord | null> => {
    const record = await reads.read(type, id);
    if (record === null) {
      problems.push(`${type}: GET by remote id found nothing`);
      return null;
    }
    const found = await reads.searchIdentifier(type, system, value);
    if (found.length !== 1) problems.push(`${type}: the identifier search found ${found.length} records, expected exactly 1`);
    else if (found[0]?.id !== id) problems.push(`${type}: the identifier search found another record than the stored one`);
    return record;
  };
  const expectRef = (type: string, field: string, actual: unknown, reference: string) => {
    if (actual !== reference) problems.push(`${type}.${field} is not the expected reference`);
  };

  const encounterStep = ENCOUNTER_STEPS.map(done).findLast((s) => s !== undefined);
  const condition = done('record_diagnosis');
  if (encounterStep?.remote) {
    const id = encounterStep.remote.id;
    await check('Encounter', async () => {
      const encounter = await readBack('Encounter', id, sys.encounter, liveCase.visitId);
      if (!encounter) return;
      expectRef('Encounter', 'subject', ref(encounter.subject), `Patient/${expected.patientIhsNumber}`);
      expectRef('Encounter', 'participant.individual', ref(first(encounter.participant), 'individual'), `Practitioner/${expected.prescriberIhsNumber}`);
      if (done('update_visit')) {
        if (encounter.status !== 'finished') problems.push('Encounter.status is not finished after update visit');
        if (condition?.remote) expectRef('Encounter', 'diagnosis.condition', ref(first(encounter.diagnosis), 'condition'), `Condition/${condition.remote.id}`);
      }
    });
  }
  if (condition?.remote) {
    const id = condition.remote.id;
    await check('Condition', async () => {
      const record = await readBack('Condition', id, sys.condition, liveCase.visitId);
      if (!record) return;
      expectRef('Condition', 'subject', ref(record.subject), `Patient/${expected.patientIhsNumber}`);
      if (code(record.code) !== 'J00') problems.push('Condition.code is not the diagnosis sent');
    });
  }
  const request = done('submit_prescription');
  if (request?.remote) {
    const id = request.remote.id;
    await check('MedicationRequest', async () => {
      const record = await readBack('MedicationRequest', id, sys.prescription, prescriptionId);
      if (!record) return;
      expectRef('MedicationRequest', 'subject', ref(record.subject), `Patient/${expected.patientIhsNumber}`);
      expectRef('MedicationRequest', 'requester', ref(record.requester), `Practitioner/${expected.prescriberIhsNumber}`);
      if (medicationCode(record) !== expected.prescribedKfaCode) problems.push('MedicationRequest medication is not the prescribed KFA code');
    });
  }
  const dispense = done('submit_dispense');
  if (dispense?.remote) {
    const id = dispense.remote.id;
    await check('MedicationDispense', async () => {
      const record = await readBack('MedicationDispense', id, sys.prescription, prescriptionId);
      if (!record) return;
      expectRef('MedicationDispense', 'subject', ref(record.subject), `Patient/${expected.patientIhsNumber}`);
      expectRef('MedicationDispense', 'performer.actor', ref(first(record.performer), 'actor'), `Practitioner/${expected.pharmacistIhsNumber}`);
      if (medicationCode(record) !== expected.dispensedKfaCode) problems.push('MedicationDispense medication is not the dispensed KFA code');
      const substitution = field(record, 'substitution');
      const substituted = field(substitution, 'wasSubstituted') === true;
      if (substituted !== expected.substitution) problems.push(`MedicationDispense.substitution.wasSubstituted is ${substituted}, expected ${expected.substitution}`);
      if (expected.substitution && code(field(substitution, 'type')) !== 'G') problems.push('MedicationDispense.substitution.type is not G');
    });
  }
}

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null && name in value ? (value as Record<string, unknown>)[name] : undefined; // an object checked just above
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : undefined;
}

/** `value.reference`, or `value[inner].reference`. */
function ref(value: unknown, inner?: string): unknown {
  return field(inner === undefined ? value : field(value, inner), 'reference');
}

/** The first coding's code of a CodeableConcept. */
function code(concept: unknown): unknown {
  return field(first(field(concept, 'coding')), 'code');
}

/** The KFA code of the contained Medication a MedicationRequest or MedicationDispense references. */
function medicationCode(record: FhirRecord): unknown {
  const reference = ref(record.medicationReference);
  const contained = Array.isArray(record.contained) ? record.contained : [];
  const medication = contained.find((c) => typeof reference === 'string' && `#${String(field(c, 'id'))}` === reference);
  return code(field(medication, 'code'));
}
