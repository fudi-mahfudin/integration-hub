import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { world, worldDrugDispensed, worldPrescriptionWritten, worldVisit, worldVisitFinished, worldVisitStarted } from './satusehat.js';

/**
 * The states update visit could be in at migration 0013, before record
 * diagnosis existed. `blocked` is update visit with its `visit.finished` in,
 * waiting behind a dispense not yet received; `abandoned` is a case an
 * operator abandoned while it waited for its `visit.finished`.
 * `blocked_behind_dead_letter` is update visit blocked behind a submit
 * dispense that was dead-lettered, so the case is dead-lettered at step 3.
 */
export type UpdateVisitStateAt0013 =
  | 'awaiting_event'
  | 'blocked'
  | 'blocked_behind_dead_letter'
  | 'ready'
  | 'in_flight'
  | 'retry_wait'
  | 'dead_lettered'
  | 'completed'
  | 'abandoned';

/** A case seeded at 0013: its id and its visit id. */
export interface PreDiagnosisCase {
  caseId: string;
  visitId: string;
}

/** The reason a seeded dead-lettered update visit was dead-lettered for, before and after its replay. */
export const SEEDED_DEAD_LETTER_REASON = 'REMOTE_RECORD_MISSING';

/** The reason the submit dispense of a `blocked_behind_dead_letter` case was dead-lettered for. */
export const SEEDED_DISPENSE_DEAD_LETTER_REASON = 'MAPPING_MISSING';

const createVisitPins = {
  patientIhsNumber: worldVisit.patient.ihsNumber,
  practitionerIhsNumber: worldVisit.physician.ihsNumber,
  locationId: worldVisit.location.id,
};

/**
 * Seeds one world-source case into a database at migration 0013, as the hub
 * of that schema left it: four steps, create visit and submit prescription
 * completed, submit dispense completed unless update visit is blocked, and
 * update visit in `updateVisit`, with the attempts and replay it would have
 * logged. Written with plain SQL: the hub that wrote this schema is gone,
 * and today's hub refuses to run on it (#43). Its `visit.finished`, recorded
 * before diagnoses were required, carries no diagnosis.
 */
export async function seedCaseAt0013(databaseUrl: string, updateVisit: UpdateVisitStateAt0013): Promise<PreDiagnosisCase> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('begin');
    const seeded = await seed(client, updateVisit);
    await client.query('commit');
    return seeded;
  } catch (err) {
    await client.query('rollback');
    throw new Error(`seeding a case with update visit ${updateVisit} at migration 0013 failed`, { cause: err });
  } finally {
    await client.end();
  }
}

async function seed(client: pg.Client, updateVisit: UpdateVisitStateAt0013): Promise<PreDiagnosisCase> {
  const visit = worldVisitStarted();
  const prescription = worldPrescriptionWritten(visit.visitId);
  const dispense = worldDrugDispensed(prescription);
  const { diagnosis: _sentToday, ...dataWithoutDiagnosis } = worldVisitFinished(visit).data;
  const finished = { ...worldVisitFinished(visit), data: dataWithoutDiagnosis };
  const dispenseReceived = updateVisit !== 'blocked';
  const dispenseDeadLettered = updateVisit === 'blocked_behind_dead_letter';
  const dispensed = dispenseReceived && !dispenseDeadLettered;
  const hadFinished = updateVisit !== 'awaiting_event' && updateVisit !== 'abandoned';

  const status = {
    awaiting_event: 'waiting',
    blocked: 'waiting',
    blocked_behind_dead_letter: 'dead_lettered',
    ready: 'active',
    in_flight: 'active',
    retry_wait: 'active',
    dead_lettered: 'dead_lettered',
    completed: 'completed',
    abandoned: 'abandoned',
  }[updateVisit];
  const waitingFor = updateVisit === 'awaiting_event' ? 'visit.finished' : updateVisit === 'blocked' ? 'drug.dispensed' : null;

  const { rows } = await client.query<{ id: string }>(
    `insert into "case" (source_system_id, organization_id, visit_id, status, opened_at, updated_at, waiting_for, waiting_since, dead_lettered_since)
     values ('simulator', $1, $2, $3, now() - interval '1 hour', now(), $4, case when $4::text is null then null else now() end,
             case when $3 = 'dead_lettered' then now() else null end)
     returning id`,
    [world.organization.id, visit.visitId, status, waitingFor],
  );
  const caseId = rows[0]?.id;
  if (!caseId) throw new Error('inserting the case returned no id');

  const events: { envelope: { type: string; occurredAt: string }; prescriptionId?: string; itemId?: string; visitTime?: string }[] = [
    { envelope: visit, visitTime: visit.data.startedAt },
    { envelope: prescription, prescriptionId: prescription.data.prescriptionId, itemId: 'ITEM-1' },
    ...(dispenseReceived ? [{ envelope: dispense, prescriptionId: prescription.data.prescriptionId, itemId: 'ITEM-1' }] : []),
    ...(hadFinished ? [{ envelope: finished }] : []),
  ];
  for (const [i, e] of events.entries()) {
    await client.query(
      `insert into source_event (case_id, type, occurred_at, envelope, received_at, prescription_id, item_id, visit_time)
       values ($1, $2, $3, $4, now() - interval '1 hour' + make_interval(mins => $5), $6, $7, $8)`,
      [caseId, e.envelope.type, e.envelope.occurredAt, JSON.stringify(e.envelope), i, e.prescriptionId ?? null, e.itemId ?? null, e.visitTime ?? null],
    );
  }

  const encounterId = randomUUID();
  const medicationRequestId = randomUUID();
  const medicationDispenseId = randomUUID();
  const kfaPins = { kfaCode: '92000001', kfaLevel: 92, parent92: null, activeIngredients: [] };
  await insertStep(client, caseId, 1, 'create_visit', 'visit.started', 'completed', {
    attempts: 1,
    remote: ['Encounter', encounterId, '1'],
    pins: createVisitPins,
  });
  await insertStep(client, caseId, 2, 'submit_prescription', 'prescription.written', 'completed', {
    attempts: 1,
    remote: ['MedicationRequest', medicationRequestId, '1'],
    pins: { ...kfaPins, requesterIhsNumber: worldVisit.physician.ihsNumber },
  });
  await insertStep(
    client,
    caseId,
    3,
    'submit_dispense',
    'drug.dispensed',
    dispensed ? 'completed' : dispenseDeadLettered ? 'dead_lettered' : 'awaiting_event',
    dispensed
      ? {
          attempts: 1,
          remote: ['MedicationDispense', medicationDispenseId, '1'],
          pins: { ...kfaPins, kfaCode: '93000001', kfaLevel: 93, parent92: '92000001', pharmacistIhsNumber: worldVisit.pharmacist.ihsNumber },
        }
      : dispenseDeadLettered
        ? { attempts: 1, deadLetterReason: SEEDED_DISPENSE_DEAD_LETTER_REASON }
        : {},
  );
  for (const seq of dispensed ? [1, 2, 3] : [1, 2]) await insertAttempt(client, caseId, seq, 1, 'completed', { httpStatus: 201 });
  if (dispenseDeadLettered) await insertAttempt(client, caseId, 3, 1, 'dead_lettered', { httpStatus: null, errorCode: SEEDED_DISPENSE_DEAD_LETTER_REASON });

  switch (updateVisit) {
    case 'awaiting_event':
    case 'blocked':
    case 'ready':
      await insertStep(client, caseId, 4, 'update_visit', 'visit.finished', updateVisit, {});
      break;
    case 'blocked_behind_dead_letter':
      await insertStep(client, caseId, 4, 'update_visit', 'visit.finished', 'blocked', {});
      break;
    case 'abandoned':
      await insertStep(client, caseId, 4, 'update_visit', 'visit.finished', 'abandoned', {});
      // As abandonCase records them: what the completed steps left at SATUSEHAT.
      await client.query(
        `insert into abandonment (case_id, note, abandoned_at, previous_status, waiting_for, remote_records_left)
         values ($1, 'the visit was never finished', now(), 'waiting', 'visit.finished', $2)`,
        [
          caseId,
          JSON.stringify([
            { step: 'create_visit', type: 'Encounter', id: encounterId, version: '1' },
            { step: 'submit_prescription', type: 'MedicationRequest', id: medicationRequestId, version: '1' },
            { step: 'submit_dispense', type: 'MedicationDispense', id: medicationDispenseId, version: '1' },
          ]),
        ],
      );
      break;
    case 'in_flight':
      await insertStep(client, caseId, 4, 'update_visit', 'visit.finished', 'in_flight', { attempts: 1, leased: true });
      break;
    case 'retry_wait':
      await insertStep(client, caseId, 4, 'update_visit', 'visit.finished', 'retry_wait', { attempts: 1, availableInHours: 1 });
      await insertAttempt(client, caseId, 4, 1, 'failed', { httpStatus: 503 });
      break;
    case 'dead_lettered':
      // Dead-lettered, replayed by an operator, and dead-lettered again.
      await insertStep(client, caseId, 4, 'update_visit', 'visit.finished', 'dead_lettered', { attempts: 2, replayed: true, deadLetterReason: SEEDED_DEAD_LETTER_REASON });
      await insertAttempt(client, caseId, 4, 1, 'dead_lettered', { httpStatus: 200, errorCode: SEEDED_DEAD_LETTER_REASON });
      await client.query(`insert into replay (case_id, seq, reason, note, replayed_at) values ($1, 4, $2, 'retry once', now())`, [caseId, SEEDED_DEAD_LETTER_REASON]);
      await insertAttempt(client, caseId, 4, 2, 'dead_lettered', { httpStatus: 200, errorCode: SEEDED_DEAD_LETTER_REASON });
      break;
    case 'completed':
      await insertStep(client, caseId, 4, 'update_visit', 'visit.finished', 'completed', { attempts: 1, remote: ['Encounter', encounterId, '2'], pins: createVisitPins });
      await insertAttempt(client, caseId, 4, 1, 'completed', { httpStatus: 200 });
      break;
  }
  return { caseId, visitId: visit.visitId };
}

interface StepColumns {
  attempts?: number;
  remote?: [type: string, id: string, version: string];
  pins?: Record<string, unknown>;
  /** Held under a live lease, claimed just now. */
  leased?: boolean;
  /** For `retry_wait`: claimable again this many hours from now. */
  availableInHours?: number;
  /** Replayed once, after its first attempt. */
  replayed?: boolean;
  deadLetterReason?: string;
}

async function insertStep(client: pg.Client, caseId: string, seq: number, name: string, eventType: string, state: string, columns: StepColumns): Promise<void> {
  await client.query(
    `insert into step (case_id, seq, name, event_type, state, updated_at, attempts, lease_token, lease_expires_at, claimed_at,
                       remote_type, remote_id, remote_version, dead_letter_reason, pins, available_at, attempts_before_replay, replayed_at)
     values ($1, $2, $3, $4, $5, now(), $6,
             case when $7 then gen_random_uuid() end, case when $7 then now() + interval '1 hour' end, case when $7 then now() end,
             $8, $9, $10, $11, $12, now() + make_interval(hours => $13), $14, case when $14 > 0 then now() end)`,
    [
      caseId,
      seq,
      name,
      eventType,
      state,
      columns.attempts ?? 0,
      columns.leased ?? false,
      columns.remote?.[0] ?? null,
      columns.remote?.[1] ?? null,
      columns.remote?.[2] ?? null,
      columns.deadLetterReason ?? null,
      columns.pins === undefined ? null : JSON.stringify(columns.pins),
      columns.availableInHours ?? null,
      columns.replayed ? 1 : 0,
    ],
  );
}

async function insertAttempt(
  client: pg.Client,
  caseId: string,
  seq: number,
  attempt: number,
  outcome: string,
  facts: { httpStatus: number | null; errorCode?: string },
): Promise<void> {
  await client.query(
    `insert into attempt (case_id, seq, attempt, started_at, ended_at, outcome, error_code, http_status, values_used, lookup_methods, violations)
     values ($1, $2, $3, now() - make_interval(mins => 60 - $3), now() - make_interval(mins => 59 - $3), $4, $5, $6, $7, '{}', '[]')`,
    [caseId, seq, attempt, outcome, facts.errorCode ?? null, facts.httpStatus, JSON.stringify({ patientIhsNumber: worldVisit.patient.ihsNumber })],
  );
}
