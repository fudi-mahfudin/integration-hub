/** Case JSON as the hub answers it (docs/api.md), with fictional values, for the fake hub to serve. */

export const CASE_ID = '0b6f6c1e-8a0e-4d55-9b4b-3f1f1d7f2a10';

/** A summary row of `GET /v1/cases`; `overrides` replace its fields. */
export function caseRow(overrides: Record<string, unknown> = {}) {
  return {
    caseId: CASE_ID,
    source: 'simulator',
    visitId: 'V-2026-000123',
    status: 'dead_lettered',
    currentStep: 'submit_prescription',
    waitingFor: null,
    waitingSince: null,
    stalled: false,
    deadLetterReason: 'MAPPING_MISSING',
    reasonClass: 'replayable',
    deadLetteredSince: '2026-03-02T01:10:04.551Z',
    attempts: 2,
    updatedAt: '2026-03-02T01:10:04.551Z',
    missingMapping: { kind: 'drugs', localCode: 'PCT500' },
    ...overrides,
  };
}

/** An attempt log entry; `overrides` replace its fields. */
export function attempt(overrides: Record<string, unknown> = {}) {
  return {
    attempt: 1,
    startedAt: '2026-03-02T01:00:03.140Z',
    endedAt: '2026-03-02T01:00:03.410Z',
    outcome: 'completed',
    errorCode: null,
    httpStatus: 201,
    valuesUsed: { patientIhsNumber: 'P00000000001' },
    lookupMethods: { patient: 'nik', practitioner: 'nik' },
    lookupSources: { patient: 'remote', practitioner: 'cache' },
    violations: [],
    readRetries: [],
    ...overrides,
  };
}

const awaiting = (step: string, eventType: string) => ({
  step,
  eventType,
  state: 'awaiting_event',
  attempts: 0,
  deadLetterReason: null,
  availableAt: null,
  remote: null,
  pins: null,
  attemptLog: [],
});

/** `GET /v1/cases/{id}` for a case dead-lettered at submit prescription; `overrides` replace its fields. */
export function caseView(overrides: Record<string, unknown> = {}) {
  return {
    ...caseRow(),
    replayCount: 0,
    replays: [],
    abandonment: null,
    rejections: [],
    events: [
      { type: 'visit.started', receivedAt: '2026-03-02T01:00:03.120Z', traceId: '4bf92f3577b34da6a3ce929d0e0e4736', duplicates: 1 },
      { type: 'prescription.written', receivedAt: '2026-03-02T01:10:04.100Z', traceId: null, duplicates: 0 },
    ],
    divergences: [],
    steps: [
      {
        step: 'create_visit',
        eventType: 'visit.started',
        state: 'completed',
        attempts: 1,
        deadLetterReason: null,
        availableAt: null,
        remote: { type: 'Encounter', id: '5f8d2c8e-7a51-4b0e-9a57-0d7c3f1e9b42', version: '1' },
        pins: { patientIhsNumber: 'P00000000001', practitionerIhsNumber: '10000000001', locationId: 'b017aa54-f1df-4ec2-9d84-8823815d7228' },
        attemptLog: [attempt()],
      },
      {
        ...awaiting('submit_prescription', 'prescription.written'),
        state: 'dead_lettered',
        attempts: 1,
        deadLetterReason: 'MAPPING_MISSING',
        attemptLog: [
          attempt({
            startedAt: '2026-03-02T01:10:04.200Z',
            endedAt: '2026-03-02T01:10:04.551Z',
            outcome: 'dead_lettered',
            errorCode: 'MAPPING_MISSING',
            httpStatus: null,
            lookupMethods: {},
            lookupSources: {},
          }),
        ],
      },
      awaiting('submit_dispense', 'drug.dispensed'),
      awaiting('record_diagnosis', 'visit.finished'),
      awaiting('update_visit', 'visit.finished'),
    ],
    ...overrides,
  };
}
