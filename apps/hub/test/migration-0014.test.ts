import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { bootHub, type BootedHub } from './support/boot-hub.js';
import { bootWorker, type BootedWorker } from './support/boot-worker.js';
import { adminRequest, getCase, waitForCase, caseViewSchema, type CaseView } from './support/events.js';
import { createDatabaseMigratedTo, type PartlyMigratedDatabase } from './support/fresh-database.js';
import { expectAtMostOneStepInMotion } from './support/invariants.js';
import { SEEDED_DEAD_LETTER_REASON, SEEDED_DISPENSE_DEAD_LETTER_REASON, seedCaseAt0013, type PreDiagnosisCase, type UpdateVisitStateAt0013 } from './support/pre-diagnosis-cases.js';
import { bootMock, WORLD_SOURCE_API_KEY, worldEnv, type BootedMock } from './support/satusehat.js';

const STEP_NAMES = ['create_visit', 'submit_prescription', 'submit_dispense', 'record_diagnosis', 'update_visit'];

describe('migration 0014 on a database with cases in it: record diagnosis joins every case as step 4 (#93, ADR 0009)', () => {
  let mock: BootedMock;
  let database: PartlyMigratedDatabase;
  let hub: BootedHub;
  const seeded = new Map<UpdateVisitStateAt0013, PreDiagnosisCase>();
  const states: UpdateVisitStateAt0013[] = ['awaiting_event', 'blocked', 'blocked_behind_dead_letter', 'ready', 'in_flight', 'retry_wait', 'dead_lettered', 'completed', 'abandoned'];

  beforeAll(async () => {
    mock = await bootMock();
    database = await createDatabaseMigratedTo('0013_lookup_sources');
    for (const state of states) seeded.set(state, await seedCaseAt0013(database.url, state));
    await database.migrateToLatest();
    // No worker: the cases stay as the migration left them.
    hub = await bootHub(worldEnv(mock.baseUrl, database.url));
  });

  afterAll(async () => {
    await hub?.close();
    await database?.drop();
    await mock?.close();
  });

  const viewOf = async (state: UpdateVisitStateAt0013): Promise<CaseView> => {
    const res = await getCase(hub.baseUrl, caseOf(state).caseId, WORLD_SOURCE_API_KEY);
    expect(res.status).toBe(200);
    return caseViewSchema.parse(await res.json());
  };
  const caseOf = (state: UpdateVisitStateAt0013): PreDiagnosisCase => {
    const kase = seeded.get(state);
    if (!kase) throw new Error(`no case was seeded with update visit ${state}`);
    return kase;
  };
  const listRowOf = async (state: UpdateVisitStateAt0013) => {
    const res = await adminRequest(hub.baseUrl, 'GET', `v1/cases?visitId=${encodeURIComponent(caseOf(state).visitId)}`);
    expect(res.status).toBe(200);
    const { cases } = z.object({ cases: z.array(z.object({ status: z.string(), currentStep: z.string().nullable(), deadLetterReason: z.string().nullable() })) }).parse(await res.json());
    expect(cases).toHaveLength(1);
    return cases[0];
  };
  const recordDiagnosis = (view: CaseView) => view.steps[3];
  const updateVisit = (view: CaseView) => view.steps[4];

  it('gives every case five steps in order, record diagnosis fourth', async () => {
    for (const state of states) {
      const view = await viewOf(state);
      expect(view.steps.map((s) => s.step)).toEqual(STEP_NAMES);
      expect(recordDiagnosis(view)).toMatchObject({ eventType: 'visit.finished', attempts: 0, attemptLog: [], remote: null, pins: null });
    }
  });

  it('a case waiting for its visit.finished waits for it at both steps', async () => {
    const view = await viewOf('awaiting_event');

    expect(view).toMatchObject({ status: 'waiting', waitingFor: 'visit.finished', currentStep: 'record_diagnosis' });
    expect(view.steps.map((s) => s.state)).toEqual(['completed', 'completed', 'completed', 'awaiting_event', 'awaiting_event']);
    expect(await listRowOf('awaiting_event')).toMatchObject({ status: 'waiting', currentStep: 'record_diagnosis' });
  });

  it('a blocked update visit leaves both steps blocked behind the dispense', async () => {
    const view = await viewOf('blocked');

    expect(view).toMatchObject({ status: 'waiting', waitingFor: 'drug.dispensed', currentStep: 'submit_dispense' });
    expect(view.steps.map((s) => s.state)).toEqual(['completed', 'completed', 'awaiting_event', 'blocked', 'blocked']);
    expect(await listRowOf('blocked')).toMatchObject({ status: 'waiting', currentStep: 'submit_dispense' });
  });

  it('a case dead-lettered at an earlier step stays dead-lettered there, both steps blocked behind it', async () => {
    const view = await viewOf('blocked_behind_dead_letter');

    expect(view).toMatchObject({ status: 'dead_lettered', currentStep: 'submit_dispense', deadLetterReason: SEEDED_DISPENSE_DEAD_LETTER_REASON });
    expect(view.deadLetteredSince).not.toBeNull();
    expect(view.steps.map((s) => s.state)).toEqual(['completed', 'completed', 'dead_lettered', 'blocked', 'blocked']);
    expect(await listRowOf('blocked_behind_dead_letter')).toMatchObject({
      status: 'dead_lettered',
      currentStep: 'submit_dispense',
      deadLetterReason: SEEDED_DISPENSE_DEAD_LETTER_REASON,
    });
  });

  it.each(['ready', 'in_flight', 'retry_wait'] as const)('an update visit that was %s is blocked behind a ready record diagnosis, the case still active', async (state) => {
    const view = await viewOf(state);

    expect(view).toMatchObject({ status: 'active', currentStep: 'record_diagnosis', deadLetterReason: null });
    expect(recordDiagnosis(view)).toMatchObject({ state: 'ready', deadLetterReason: null, availableAt: null });
    expect(updateVisit(view)).toMatchObject({ state: 'blocked', deadLetterReason: null, availableAt: null });
    expectAtMostOneStepInMotion(view);
    expect(await listRowOf(state)).toMatchObject({ status: 'active', currentStep: 'record_diagnosis' });
  });

  it('a dead-lettered case is active again: record diagnosis ready, update visit blocked with its dead-letter reason cleared', async () => {
    const view = await viewOf('dead_lettered');

    expect(view).toMatchObject({ status: 'active', currentStep: 'record_diagnosis', deadLetterReason: null, reasonClass: null, deadLetteredSince: null });
    expect(recordDiagnosis(view)).toMatchObject({ state: 'ready', deadLetterReason: null });
    expect(updateVisit(view)).toMatchObject({ state: 'blocked', deadLetterReason: null });
    expect(await listRowOf('dead_lettered')).toMatchObject({ status: 'active', currentStep: 'record_diagnosis', deadLetterReason: null });
  });

  it('clears the lease of an update visit that was in flight', async () => {
    // No interface shows a lease; read the step row itself.
    const leases = await query<{ lease_token: string | null; lease_expires_at: Date | null; claimed_at: Date | null }>(
      database.url,
      'select lease_token, lease_expires_at, claimed_at from step where case_id = $1 and seq = 5',
      [caseOf('in_flight').caseId],
    );

    expect(leases).toEqual([{ lease_token: null, lease_expires_at: null, claimed_at: null }]);
  });

  it('a completed case stays completed, its record diagnosis completed with no remote record', async () => {
    const view = await viewOf('completed');

    expect(view).toMatchObject({ status: 'completed', currentStep: null });
    expect(view.steps.map((s) => s.state)).toEqual(['completed', 'completed', 'completed', 'completed', 'completed']);
    expect(recordDiagnosis(view)).toMatchObject({ remote: null, pins: null });
    expect(updateVisit(view)?.remote).toMatchObject({ type: 'Encounter', version: '2' });
    expect(await listRowOf('completed')).toMatchObject({ status: 'completed', currentStep: null });
  });

  it('an abandoned case stays abandoned, both steps abandoned', async () => {
    const view = await viewOf('abandoned');

    expect(view).toMatchObject({ status: 'abandoned', abandonment: { previousStatus: 'waiting', waitingFor: 'visit.finished' } });
    expect(view.steps.map((s) => s.state)).toEqual(['completed', 'completed', 'completed', 'abandoned', 'abandoned']);
    expect(await listRowOf('abandoned')).toMatchObject({ status: 'abandoned' });
  });

  it('moves update visit’s attempts and replays to step 5 unchanged', async () => {
    const view = await viewOf('dead_lettered');

    expect(view.replays).toEqual([{ step: 'update_visit', reason: SEEDED_DEAD_LETTER_REASON, note: 'retry once', replayedAt: expect.any(String) }]);
    expect(updateVisit(view)?.attempts).toBe(2);
    expect(updateVisit(view)?.attemptLog).toEqual([
      expect.objectContaining({ attempt: 1, outcome: 'dead_lettered', errorCode: SEEDED_DEAD_LETTER_REASON, httpStatus: 200 }),
      expect.objectContaining({ attempt: 2, outcome: 'dead_lettered', errorCode: SEEDED_DEAD_LETTER_REASON, httpStatus: 200 }),
    ]);
    expect(updateVisit(await viewOf('retry_wait'))?.attemptLog).toEqual([expect.objectContaining({ attempt: 1, outcome: 'failed', httpStatus: 503 })]);
    expect(updateVisit(await viewOf('completed'))?.attemptLog).toEqual([expect.objectContaining({ attempt: 1, outcome: 'completed', httpStatus: 200 })]);
    for (const state of states) expect(recordDiagnosis(await viewOf(state))?.attemptLog).toEqual([]);
  });

  it('leaves the attempt log append-only again', async () => {
    // The trigger is the database's own guard; no interface changes an attempt row.
    const { caseId } = caseOf('dead_lettered');

    await expect(query(database.url, 'update attempt set http_status = 500 where case_id = $1 and seq = 5', [caseId])).rejects.toThrow(
      'the attempt log is append-only: UPDATE on attempt is not allowed',
    );
    await expect(query(database.url, 'delete from attempt where case_id = $1', [caseId])).rejects.toThrow('the attempt log is append-only: DELETE on attempt is not allowed');
  });
});

describe('migration 0014: a migrated case whose visit.finished has no diagnosis (#93, ADR 0009)', () => {
  let mock: BootedMock;
  let database: PartlyMigratedDatabase;
  let hub: BootedHub;
  let worker: BootedWorker;
  let kase: PreDiagnosisCase;

  beforeAll(async () => {
    mock = await bootMock();
    database = await createDatabaseMigratedTo('0013_lookup_sources');
    kase = await seedCaseAt0013(database.url, 'ready');
    await database.migrateToLatest();
    const env = worldEnv(mock.baseUrl, database.url);
    hub = await bootHub(env);
    worker = await bootWorker(env);
  });

  afterAll(async () => {
    await worker?.close();
    await hub?.close();
    await database?.drop();
    await mock?.close();
  });

  it('dead-letters record diagnosis PAYLOAD_INVALID at Condition.code when a worker runs it, sending nothing', async () => {
    const view = await waitForCase(hub.baseUrl, `/v1/cases/${kase.caseId}`, (v) => v.status === 'dead_lettered', { apiKey: WORLD_SOURCE_API_KEY });

    expect(view).toMatchObject({ status: 'dead_lettered', currentStep: 'record_diagnosis', deadLetterReason: 'PAYLOAD_INVALID' });
    expect(view.steps.map((s) => s.state)).toEqual(['completed', 'completed', 'completed', 'dead_lettered', 'blocked']);
    expect(view.steps[3]?.attemptLog).toEqual([
      expect.objectContaining({ attempt: 1, outcome: 'dead_lettered', errorCode: 'PAYLOAD_INVALID', httpStatus: null, violations: [expect.objectContaining({ path: 'Condition.code' })] }),
    ]);
    const conditions = await mock.client.log({ visitKey: kase.visitId, resourceType: 'Condition' });
    expect(conditions).toEqual([]);
  });
});

/** Runs one statement on the database at `databaseUrl` and resolves to its rows. */
async function query<Row extends pg.QueryResultRow>(databaseUrl: string, statement: string, values: unknown[]): Promise<Row[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return (await client.query<Row>(statement, values)).rows;
  } finally {
    await client.end();
  }
}
