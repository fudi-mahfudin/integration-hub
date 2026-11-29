import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootHub, type BootedHub } from './support/boot-hub.js';
import { bootWorker, type BootedWorker } from './support/boot-worker.js';
import { postEvent, waitForCase, type CaseView } from './support/events.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';
import { expectAtMostOneStepInMotion } from './support/invariants.js';
import {
  type BootedMock,
  bootMock,
  CONDITION_SYSTEM,
  createConditionAtMock,
  WORLD_DIAGNOSIS,
  WORLD_SOURCE_API_KEY,
  worldEnv,
  worldVisit,
  worldVisitEvents,
} from './support/satusehat.js';

const settled = (v: CaseView) => ['completed', 'dead_lettered'].includes(v.status);

describe('record diagnosis: a visit.finished records the visit’s diagnosis as a Condition before update visit (ADR 0009)', () => {
  let mock: BootedMock;
  let database: FreshDatabase;
  let hub: BootedHub;
  let worker: BootedWorker;

  beforeAll(async () => {
    mock = await bootMock();
    database = await createFreshDatabase();
    const env = worldEnv(mock.baseUrl, database.url);
    hub = await bootHub(env);
    worker = await bootWorker(env);
  });

  // The mock is never reset here (a reset revokes the worker's token); each test uses a fresh visit id.
  afterAll(async () => {
    await worker?.close();
    await hub?.close();
    await database?.drop();
    await mock?.close();
  });

  const send = (body: unknown) => postEvent(hub.baseUrl, { apiKey: WORLD_SOURCE_API_KEY, body });

  it('creates one Condition with the sent ICD-10 diagnosis on the visit’s Encounter, pinned patient, and stores its remote identifier', async () => {
    const { visit, events } = worldVisitEvents();
    let location: string | null = null;
    for (const event of events) location = (await send(event)).headers.get('location');

    const view = await waitForCase(hub.baseUrl, location, settled, { apiKey: WORLD_SOURCE_API_KEY });

    const encounterId = view.steps[0]?.remote?.id;
    const posts = (await mock.client.log({ visitKey: visit.visitId, resourceType: 'Condition' })).filter((e) => e.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.response.status).toBe(201);
    expect(posts[0]?.request.body).toEqual({
      resourceType: 'Condition',
      identifier: [{ system: CONDITION_SYSTEM, value: visit.visitId }],
      clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active', display: 'Active' }] },
      category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'encounter-diagnosis', display: 'Encounter Diagnosis' }] }],
      code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10', code: 'J00', display: 'Acute nasopharyngitis [common cold]' }] },
      subject: { reference: `Patient/${worldVisit.patient.ihsNumber}` },
      encounter: { reference: `Encounter/${encounterId}` },
      // The visit's finishedAt, 09:00:00.500+07:00, in UTC to the second.
      recordedDate: '2026-03-02T02:00:00+00:00',
    });
    const conditionId = Object(posts[0]?.response.body).id;
    expect(view.status).toBe('completed');
    expect(view.steps[3]).toMatchObject({
      step: 'record_diagnosis',
      state: 'completed',
      remote: { type: 'Condition', id: conditionId, version: '1' },
      pins: { patientIhsNumber: worldVisit.patient.ihsNumber, diagnosis: WORLD_DIAGNOSIS },
    });
    expect(view.steps[3]?.attemptLog).toEqual([expect.objectContaining({ outcome: 'completed', httpStatus: 201, violations: [] })]);
    expectAtMostOneStepInMotion(view);
  });

  it('adopts a Condition already at SATUSEHAT under the visit’s condition identifier, sending no create of its own', async () => {
    const { visit, events } = worldVisitEvents();
    const finished = events.at(-1);
    let location: string | null = null;
    for (const event of events.slice(0, -1)) location = (await send(event)).headers.get('location');
    const dispensed = await waitForCase(hub.baseUrl, location, (v) => v.steps[2]?.state === 'completed', { apiKey: WORLD_SOURCE_API_KEY });
    const conditionId = await createConditionAtMock(mock.baseUrl, dispensed.steps[0]?.remote?.id ?? '', visit.visitId);

    await send(finished);
    const view = await waitForCase(hub.baseUrl, location, settled, { apiKey: WORLD_SOURCE_API_KEY });

    expect(view.status).toBe('completed');
    expect(view.steps[3]).toMatchObject({ state: 'completed', remote: { type: 'Condition', id: conditionId } });
    expect(view.steps[3]?.attemptLog).toEqual([expect.objectContaining({ outcome: 'completed', httpStatus: 200 })]);
    const created = (await mock.client.log({ visitKey: visit.visitId, resourceType: 'Condition' })).filter((e) => e.effect === 'created');
    expect(created).toHaveLength(1);
    expect(await mock.client.report()).toMatchObject({ duplicates: [] });
  });

  it('holds record diagnosis behind the dispense: a visit.finished that arrives early leaves both its steps blocked', async () => {
    const { events } = worldVisitEvents();
    const [started, prescription, , finished] = events;
    const location = (await send(started)).headers.get('location');
    await send(prescription);
    await send(finished);

    const view = await waitForCase(hub.baseUrl, location, (v) => v.steps[1]?.state === 'completed', { apiKey: WORLD_SOURCE_API_KEY });

    expect(view).toMatchObject({ status: 'waiting', waitingFor: 'drug.dispensed' });
    expect(view.steps.map((s) => s.state)).toEqual(['completed', 'completed', 'awaiting_event', 'blocked', 'blocked']);
  });
});
