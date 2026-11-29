import { MockSatusehatClient } from '@integration-hub/mock-satusehat/client';
import { createMockSatusehat } from '@integration-hub/mock-satusehat/server';
import { DEFAULT_WORLD_PATH, loadWorld } from '@integration-hub/mock-satusehat/world';
import { randomUUID } from 'node:crypto';
import { ADMIN_API_KEY } from './events.js';

/** The world dataset the mock answers from and the location mapping seed points at. */
export const world = await loadWorld(DEFAULT_WORLD_PATH);

/** The API key of the world's source system, registered by `worldEnv`. */
export const WORLD_SOURCE_API_KEY = 'world-source-key';

/** The `encounter/{org}` identifier system of the world's organization. */
export const ENCOUNTER_SYSTEM = `http://sys-ids.kemkes.go.id/encounter/${world.organization.id}`;

/** A mock SATUSEHAT booted for a test. */
export interface BootedMock {
  baseUrl: URL;
  client: MockSatusehatClient;
  close(): Promise<void>;
}

/** Boots the mock SATUSEHAT through its composition root on a random port; its tokens last `tokenExpiresInSeconds` (default 3599). */
export async function bootMock(options: { tokenExpiresInSeconds?: number } = {}): Promise<BootedMock> {
  const mock = await createMockSatusehat(
    {
      host: '127.0.0.1',
      port: 0,
      worldPath: DEFAULT_WORLD_PATH,
      tokenExpiresInSeconds: options.tokenExpiresInSeconds ?? 3599,
      tokenThrottleWindowSeconds: 60,
    },
    { clock: () => new Date() },
  );
  const baseUrl = await mock.listen();
  return { baseUrl, client: new MockSatusehatClient(baseUrl), close: () => mock.close() };
}

/**
 * The environment a hub and worker need to deliver the world's visits to
 * `mock`: one source system, `simulator` (the source the location mapping
 * seed is for), belonging to the world's organization, a fresh database, a
 * fast worker poll, and an IHS-number cache pepper of its own, so no other
 * test run's cache entries are found in the shared Redis.
 */
export function worldEnv(mockBaseUrl: URL, databaseUrl: string): Record<string, string> {
  return {
    DATABASE_URL: databaseUrl,
    HUB_SOURCES: JSON.stringify([
      { id: 'simulator', organizationId: world.organization.id, apiKey: WORLD_SOURCE_API_KEY },
    ]),
    SATUSEHAT_AUTH_URL: new URL('oauth2/v1/', mockBaseUrl).href,
    SATUSEHAT_FHIR_URL: new URL('fhir-r4/v1/', mockBaseUrl).href,
    SATUSEHAT_KFA_URL: new URL('kfa-v2/', mockBaseUrl).href,
    SATUSEHAT_CLIENT_ID: world.organization.clientId,
    SATUSEHAT_CLIENT_SECRET: world.organization.clientSecret,
    WORKER_POLL_INTERVAL_MS: '20',
    HUB_ADMIN_API_KEY: ADMIN_API_KEY,
    // No scheduled reconciliation: its searches would show in the mock's log; a test requests the runs it needs.
    RECONCILIATION_INTERVAL_MS: '0',
    IHS_CACHE_PEPPER: randomUUID(),
  };
}

/** The world records a `worldVisitStarted()` names. */
export const worldVisit = (() => {
  const [patient] = world.patients;
  const physician = world.practitioners.find((p) => p.role === 'physician');
  const pharmacist = world.practitioners.find((p) => p.role === 'pharmacist');
  const [location] = world.locations;
  if (!patient || !physician || !pharmacist || !location) {
    throw new Error('the world dataset needs a patient, a physician, a pharmacist and a location');
  }
  return { patient, physician, pharmacist, location };
})();

/** A `visit.started` for a world patient, physician and location, with a fresh visit id. */
export function worldVisitStarted(data: Record<string, unknown> = {}) {
  const { patient, physician, location } = worldVisit;
  return {
    type: 'visit.started',
    visitId: `V-${randomUUID()}`,
    occurredAt: '2026-03-02T08:00:00+07:00',
    data: {
      patient: { nik: patient.nik, mrn: 'MRN-0001' },
      practitioner: { nik: physician.nik },
      encounterClass: 'AMB',
      locationCode: location.code,
      startedAt: '2026-03-02T08:00:00+07:00',
      ...data,
    },
  };
}

/** The `prescription/{org}` identifier system of the world's organization. */
export const PRESCRIPTION_SYSTEM = `http://sys-ids.kemkes.go.id/prescription/${world.organization.id}`;

/**
 * A single-item `prescription.written` for `visitId`, requested by the world's
 * physician. The default drug code `PCT500` maps to KFA 92000001
 * (Parasetamol 500 mg Tablet) in the drug mapping seed; `item` overrides are
 * shallow-merged into the one item.
 */
export function worldPrescriptionWritten(
  visitId: string,
  overrides: { data?: Record<string, unknown>; item?: Record<string, unknown> } = {},
) {
  return {
    type: 'prescription.written',
    visitId,
    occurredAt: '2026-03-02T08:10:00+07:00',
    data: {
      prescriptionId: `RX-${randomUUID()}`,
      authoredAt: '2026-03-02T08:10:00.750+07:00',
      requester: { nik: worldVisit.physician.nik },
      items: [
        {
          itemId: 'ITEM-1',
          drugCode: 'PCT500',
          quantity: 10,
          dosage: { text: '3 x 1 tablet sesudah makan', timesPerDay: 3, doseAmount: 1, routeCode: 'O' },
          ...overrides.item,
        },
      ],
      ...overrides.data,
    },
  };
}

/**
 * A `drug.dispensed` of `prescription`'s item, handed over by the world's
 * pharmacist with a batch. The default drug code `PCT500-FFA` maps to KFA
 * 93000001, a child of the 92000001 `worldPrescriptionWritten()` prescribes,
 * so it is no substitution; `data` overrides are shallow-merged.
 */
export function worldDrugDispensed(
  prescription: { visitId: string; data: { prescriptionId: string } },
  data: Record<string, unknown> = {},
) {
  return {
    type: 'drug.dispensed',
    visitId: prescription.visitId,
    occurredAt: '2026-03-02T08:30:00+07:00',
    data: {
      prescriptionId: prescription.data.prescriptionId,
      itemId: 'ITEM-1',
      drugCode: 'PCT500-FFA',
      quantity: 10,
      preparedAt: '2026-03-02T08:20:00+07:00',
      handedOverAt: '2026-03-02T08:30:00.900+07:00',
      pharmacist: { nik: worldVisit.pharmacist.nik },
      batch: { lot: 'LOT-2026-001', expiry: '2027-04-24' },
      ...data,
    },
  };
}

/** The diagnosis `worldVisitFinished()` sends: J00, acute nasopharyngitis. */
export const WORLD_DIAGNOSIS = { code: 'J00', display: 'Acute nasopharyngitis [common cold]' };

/** The system of the hub's `condition/{org}` business identifier, for the world's organization. */
export const CONDITION_SYSTEM = `http://sys-ids.kemkes.go.id/condition/${world.organization.id}`;

/** A `visit.finished` for `visit`, an hour after `worldVisitStarted()`'s start; `data` overrides are shallow-merged. */
export function worldVisitFinished(visit: { visitId: string }, data: Record<string, unknown> = {}) {
  return {
    type: 'visit.finished',
    visitId: visit.visitId,
    occurredAt: '2026-03-02T09:00:00+07:00',
    data: { finishedAt: '2026-03-02T09:00:00.500+07:00', diagnosis: WORLD_DIAGNOSIS, ...data },
  };
}

/** POSTs a resource straight to the mock, as another client of the platform would; resolves to the 201 body's id. */
async function createAtMock(mockBaseUrl: URL, resourceType: string, body: unknown): Promise<string> {
  const res = await fetch(new URL(`fhir-r4/v1/${resourceType}`, mockBaseUrl), {
    method: 'POST',
    headers: { authorization: `Bearer ${await mockToken(mockBaseUrl)}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const created: unknown = await res.json();
  const id: unknown = typeof created === 'object' && created !== null && 'id' in created ? created.id : undefined;
  if (res.status !== 201 || typeof id !== 'string') throw new Error(`planting a ${resourceType} answered ${res.status}: ${JSON.stringify(created)}`);
  return id;
}

/** An access token for the world's organization, as another client of the platform would get one. */
async function mockToken(mockBaseUrl: URL): Promise<string> {
  const tokenRes = await fetch(new URL('oauth2/v1/accesstoken?grant_type=client_credentials', mockBaseUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: world.organization.clientId, client_secret: world.organization.clientSecret }),
  });
  const token: unknown = await tokenRes.json();
  if (typeof token !== 'object' || token === null || !('access_token' in token)) {
    throw new Error(`the mock issued no token: ${JSON.stringify(token)}`);
  }
  return String(token.access_token);
}

/**
 * PUTs Encounter `encounter` straight at the mock, as another client of the
 * platform would; resolves to the version it answered with.
 */
export async function updateEncounterAtMock(mockBaseUrl: URL, encounter: { id: string } & Record<string, unknown>): Promise<string> {
  const res = await fetch(new URL(`fhir-r4/v1/Encounter/${encounter.id}`, mockBaseUrl), {
    method: 'PUT',
    headers: { authorization: `Bearer ${await mockToken(mockBaseUrl)}`, 'content-type': 'application/json' },
    body: JSON.stringify(encounter),
  });
  const updated: unknown = await res.json();
  const meta: unknown = typeof updated === 'object' && updated !== null && 'meta' in updated ? updated.meta : undefined;
  const version: unknown = typeof meta === 'object' && meta !== null && 'versionId' in meta ? meta.versionId : undefined;
  if (res.status !== 200 || typeof version !== 'string') throw new Error(`updating an Encounter answered ${res.status}: ${JSON.stringify(updated)}`);
  return version;
}

/** Creates an Encounter for `visitKey` straight at the mock, as another client of the platform would. */
export async function createEncounterAtMock(mockBaseUrl: URL, visitKey: string): Promise<void> {
  const { patient, physician, location } = worldVisit;
  await createAtMock(mockBaseUrl, 'Encounter', {
    resourceType: 'Encounter',
    identifier: [{ system: ENCOUNTER_SYSTEM, value: visitKey }],
    status: 'arrived',
    class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' },
    subject: { reference: `Patient/${patient.ihsNumber}` },
    participant: [{ individual: { reference: `Practitioner/${physician.ihsNumber}` } }],
    period: { start: '2026-03-02T01:00:00+00:00' },
    location: [{ location: { reference: `Location/${location.id}` } }],
    statusHistory: [{ status: 'arrived', period: { start: '2026-03-02T01:00:00+00:00' } }],
    serviceProvider: { reference: `Organization/${world.organization.id}` },
  });
}

/**
 * Creates the J00 Condition of visit `visitKey` on Encounter `encounterId`
 * straight at the mock, under the hub's `condition/{org}` identifier, as an
 * earlier attempt of record diagnosis would have; resolves to its id.
 */
export function createConditionAtMock(mockBaseUrl: URL, encounterId: string, visitKey: string): Promise<string> {
  return createAtMock(mockBaseUrl, 'Condition', {
    resourceType: 'Condition',
    identifier: [{ system: CONDITION_SYSTEM, value: visitKey }],
    clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active', display: 'Active' }] },
    category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'encounter-diagnosis', display: 'Encounter Diagnosis' }] }],
    code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10', ...WORLD_DIAGNOSIS }] },
    subject: { reference: `Patient/${worldVisit.patient.ihsNumber}` },
    encounter: { reference: `Encounter/${encounterId}` },
  });
}

/** A contained Medication's type, non-compound, as SATUSEHAT requires (rule 10031). */
const NON_COMPOUND = {
  url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType',
  valueCodeableConcept: { coding: [{ system: 'http://terminology.kemkes.go.id/CodeSystem/medication-type', code: 'NC', display: 'Non-compound' }] },
};

/** Ten tablets, counted as SATUSEHAT counts drug quantities (rules 10348, 10050). */
const TABLETS = { value: 10, unit: 'TAB', system: 'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm', code: 'TAB' };

/**
 * Creates a MedicationRequest for prescription `prescriptionId` on Encounter
 * `encounterId` straight at the mock, as another client of the platform
 * would; resolves to its id.
 */
export function createMedicationRequestAtMock(mockBaseUrl: URL, encounterId: string, prescriptionId: string): Promise<string> {
  const org = world.organization.id;
  return createAtMock(mockBaseUrl, 'MedicationRequest', {
    resourceType: 'MedicationRequest',
    contained: [{ resourceType: 'Medication', id: 'medication', extension: [NON_COMPOUND], code: { coding: [{ system: 'http://sys-ids.kemkes.go.id/kfa', code: '92000001' }] } }],
    identifier: [
      { system: PRESCRIPTION_SYSTEM, value: prescriptionId },
      { system: `http://sys-ids.kemkes.go.id/prescription-item/${org}`, value: 'ITEM-1' },
    ],
    status: 'completed',
    intent: 'order',
    category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/medicationrequest-category', code: 'community' }] }],
    medicationReference: { reference: '#medication' },
    subject: { reference: `Patient/${worldVisit.patient.ihsNumber}` },
    encounter: { reference: `Encounter/${encounterId}` },
    authoredOn: '2026-03-02T01:10:00+00:00',
    requester: { reference: `Practitioner/${worldVisit.physician.ihsNumber}` },
    dispenseRequest: {
      quantity: TABLETS,
      performer: { reference: `Organization/${org}` },
    },
    substitution: { allowedBoolean: true },
  });
}

/**
 * Creates a MedicationDispense of 93000001 for prescription `prescriptionId`,
 * authorized by MedicationRequest `medicationRequestId` on Encounter
 * `encounterId`, straight at the mock, as another client of the platform
 * would; resolves to its id.
 */
export function createMedicationDispenseAtMock(mockBaseUrl: URL, ids: { encounterId: string; medicationRequestId: string; prescriptionId: string }): Promise<string> {
  const org = world.organization.id;
  return createAtMock(mockBaseUrl, 'MedicationDispense', {
    resourceType: 'MedicationDispense',
    contained: [{ resourceType: 'Medication', id: 'medication', extension: [NON_COMPOUND], code: { coding: [{ system: 'http://sys-ids.kemkes.go.id/kfa', code: '93000001' }] } }],
    identifier: [
      { system: PRESCRIPTION_SYSTEM, value: ids.prescriptionId },
      { system: `http://sys-ids.kemkes.go.id/prescription-item/${org}`, value: 'ITEM-1' },
    ],
    status: 'completed',
    medicationReference: { reference: '#medication' },
    subject: { reference: `Patient/${worldVisit.patient.ihsNumber}` },
    context: { reference: `Encounter/${ids.encounterId}` },
    performer: [{ actor: { reference: `Practitioner/${worldVisit.pharmacist.ihsNumber}` } }],
    authorizingPrescription: [{ reference: `MedicationRequest/${ids.medicationRequestId}` }],
    quantity: TABLETS,
    whenPrepared: '2026-03-02T01:20:00+00:00',
    whenHandedOver: '2026-03-02T01:30:00+00:00',
    substitution: { wasSubstituted: false },
  });
}

/** The four events of one fresh world visit, in step order, and its `visit.started`. */
export function worldVisitEvents() {
  const visit = worldVisitStarted();
  const prescription = worldPrescriptionWritten(visit.visitId);
  return { visit, events: [visit, prescription, worldDrugDispensed(prescription), worldVisitFinished(visit)] };
}
