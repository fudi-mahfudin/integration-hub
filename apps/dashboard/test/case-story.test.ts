import { describe, expect, it } from 'vitest';
import { caseTimeline, maskIhsNumber, recordsLeftAtSatusehat, whatWasSent } from '../src/cases/case-story';
import { attempt, caseView } from './support/cases';
import { parsedCase as parsed } from './support/parsed';

describe('the case timeline', () => {
  it("merges the case's whole story, newest first", async () => {
    const view = await parsed(
      caseView({
        rejections: [{ code: 'UNSUPPORTED_MULTI_ITEM', eventType: 'prescription.written', rejectedAt: '2026-03-02T01:05:00.000Z' }],
        replays: [{ step: 'submit_prescription', reason: 'MAPPING_MISSING', note: 'drug mapping added', replayedAt: '2026-03-02T02:00:00.000Z' }],
      }),
    );

    expect(caseTimeline(view).map((e) => e.kind)).toEqual([
      'replayed',
      'dead_lettered',
      'attempt',
      'event_received',
      'rejected',
      'attempt',
      'event_received',
      'case_opened',
    ]);
    expect(caseTimeline(view)).toEqual(
      expect.arrayContaining([
        { kind: 'case_opened', at: '2026-03-02T01:00:03.120Z' },
        { kind: 'event_received', at: '2026-03-02T01:00:03.120Z', eventType: 'visit.started', duplicates: 1, traceId: '4bf92f3577b34da6a3ce929d0e0e4736' },
        { kind: 'rejected', at: '2026-03-02T01:05:00.000Z', eventType: 'prescription.written', code: 'UNSUPPORTED_MULTI_ITEM' },
        {
          kind: 'attempt',
          at: '2026-03-02T01:00:03.410Z',
          step: 'create_visit',
          attempt: 1,
          outcome: 'completed',
          errorCode: null,
          httpStatus: 201,
          durationMs: 270,
          remote: { type: 'Encounter', id: '5f8d2c8e-7a51-4b0e-9a57-0d7c3f1e9b42', version: '1' },
        },
        { kind: 'dead_lettered', at: '2026-03-02T01:10:04.551Z', step: 'submit_prescription', reason: 'MAPPING_MISSING', reasonClass: 'replayable' },
        { kind: 'replayed', at: '2026-03-02T02:00:00.000Z', step: 'submit_prescription', reason: 'MAPPING_MISSING', note: 'drug mapping added' },
      ]),
    );
  });

  it('a transient last attempt is a RETRIES_EXHAUSTED dead letter, classed by its reason', async () => {
    const base = caseView();
    const view = await parsed({
      ...base,
      deadLetterReason: 'RETRIES_EXHAUSTED',
      steps: base.steps.map((s) =>
        s.step === 'submit_prescription'
          ? { ...s, attemptLog: [attempt({ outcome: 'failed', errorCode: 'RETRIES_EXHAUSTED', httpStatus: 503, endedAt: '2026-03-02T01:11:00.000Z' })] }
          : s,
      ),
    });
    expect(caseTimeline(view)[0]).toEqual({
      kind: 'dead_lettered',
      at: '2026-03-02T01:11:00.000Z',
      step: 'submit_prescription',
      reason: 'RETRIES_EXHAUSTED',
      reasonClass: 'replayable',
    });
  });

  it('collapses a run of more than 3 transient attempts into one line, and keeps a run of 3', async () => {
    const transient = (n: number) =>
      attempt({
        attempt: n,
        startedAt: `2026-03-02T01:0${n}:00.000Z`,
        endedAt: `2026-03-02T01:0${n}:01.000Z`,
        outcome: n === 3 ? 'lease_expired' : 'failed',
        errorCode: null,
        httpStatus: 503,
      });
    const withAttempts = async (count: number) => {
      const base = caseView({ status: 'active', deadLetterReason: null, reasonClass: null });
      const log = [...Array.from({ length: count }, (_, i) => transient(i + 1)), attempt({ attempt: count + 1, startedAt: '2026-03-02T01:09:00.000Z', endedAt: '2026-03-02T01:09:01.000Z' })];
      return parsed({ ...base, steps: base.steps.map((s) => (s.step === 'create_visit' ? { ...s, attemptLog: log } : s)) });
    };

    const four = caseTimeline(await withAttempts(4)).filter((e) => (e.kind === 'attempt' || e.kind === 'transient_run') && e.step === 'create_visit');
    expect(four).toEqual([
      expect.objectContaining({ kind: 'attempt', step: 'create_visit', attempt: 5, outcome: 'completed' }),
      { kind: 'transient_run', at: '2026-03-02T01:04:01.000Z', step: 'create_visit', count: 4, firstAttempt: 1, lastAttempt: 4, since: '2026-03-02T01:01:01.000Z' },
    ]);

    const three = caseTimeline(await withAttempts(3)).filter((e) => e.kind === 'attempt' && e.step === 'create_visit');
    expect(three.map((e) => (e.kind === 'attempt' ? e.attempt : null))).toEqual([4, 3, 2, 1]);
  });

  it('shows an abandonment', async () => {
    const view = await parsed(
      caseView({
        status: 'abandoned',
        abandonment: {
          note: 'the visit was registered by mistake',
          abandonedAt: '2026-03-02T03:00:00.000Z',
          previousStatus: 'dead_lettered',
          waitingFor: null,
          deadLetterReason: 'MAPPING_MISSING',
          remoteRecordsLeft: [],
        },
      }),
    );
    expect(caseTimeline(view)[0]).toEqual({ kind: 'abandoned', at: '2026-03-02T03:00:00.000Z', note: 'the visit was registered by mistake', previousStatus: 'dead_lettered' });
  });
});

describe('what was sent', () => {
  it('masks an IHS number but for its first and last two characters', () => {
    expect(maskIhsNumber('P00000000001')).toBe('P0••••••••01');
    expect(maskIhsNumber('1234')).toBe('••••');
  });

  it('lists each step with its attempts, remote record, pinned values with IHS numbers masked, and how each person was found', async () => {
    const view = await parsed(caseView());
    const [createVisit, submitPrescription] = whatWasSent(view);

    expect(createVisit).toEqual({
      step: 'create_visit',
      state: 'completed',
      attempts: 1,
      remote: { type: 'Encounter', id: '5f8d2c8e-7a51-4b0e-9a57-0d7c3f1e9b42', version: '1' },
      pins: [
        { name: 'patientIhsNumber', value: 'P0••••••••01' },
        { name: 'practitionerIhsNumber', value: '10•••••••01' },
        { name: 'locationId', value: 'b017aa54-f1df-4ec2-9d84-8823815d7228' },
      ],
      lookupMethods: { patient: 'nik', practitioner: 'nik' },
    });
    expect(submitPrescription).toMatchObject({ step: 'submit_prescription', state: 'dead_lettered', attempts: 1, remote: null, pins: [], lookupMethods: {} });
  });

  it('shows a pinned value that is not text as JSON', async () => {
    const base = caseView();
    const view = await parsed({
      ...base,
      steps: base.steps.map((s) => (s.step === 'create_visit' ? { ...s, pins: { kfaLevel: 93, activeIngredients: ['91000330'] } } : s)),
    });
    expect(whatWasSent(view)[0]?.pins).toEqual([
      { name: 'kfaLevel', value: '93' },
      { name: 'activeIngredients', value: '["91000330"]' },
    ]);
  });
});

describe('the records an abandoned case leaves at SATUSEHAT', () => {
  it("are its completed steps' remote records; a dead-lettered or awaiting step left none", async () => {
    const view = await parsed(caseView());
    expect(recordsLeftAtSatusehat(view)).toEqual([{ step: 'create_visit', type: 'Encounter', id: '5f8d2c8e-7a51-4b0e-9a57-0d7c3f1e9b42', version: '1' }]);
  });
});
