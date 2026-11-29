import { describe, expect, it } from 'vitest';
import { listLine, parseQueue, queueQueries } from '../src/cases/queues';
import { caseRow } from './support/cases';
import { parsedRows } from './support/parsed';

describe('the case queues', () => {
  it('each queue reads the cases it names from the case list; Needs action is dead-lettered then stalled', () => {
    expect(queueQueries('all')).toEqual([{}]);
    expect(queueQueries('needs_action')).toEqual([{ status: 'dead_lettered' }, { stalled: true }]);
    expect(queueQueries('stalled')).toEqual([{ stalled: true }]);
    expect(queueQueries('waiting')).toEqual([{ status: 'waiting' }]);
    expect(queueQueries('abandoned')).toEqual([{ status: 'abandoned' }]);
  });

  it('an unknown queue in the URL is All', () => {
    expect(parseQueue('needs_action')).toBe('needs_action');
    expect(parseQueue('nonsense')).toBe('all');
    expect(parseQueue(undefined)).toBe('all');
  });
});

const rows = (...overrides: Record<string, unknown>[]) => parsedRows(overrides.map((o) => caseRow(o)));

describe("a list item's second line: source, what's next, stalled age, last change", () => {
  const now = new Date('2026-03-03T03:10:00.000Z');

  it("says what a case waits for, how long a stalled case has waited, and when it last changed", async () => {
    const [stalled] = await rows({
      status: 'waiting',
      waitingFor: 'prescription.written',
      waitingSince: '2026-03-02T01:10:00.000Z',
      stalled: true,
      deadLetterReason: null,
      reasonClass: null,
      updatedAt: '2026-03-03T03:00:00.000Z',
    });
    expect(stalled && listLine(stalled, now)).toEqual(['simulator', 'waiting for prescription.written', 'stalled 1d 2h', 'changed 10m ago']);
  });

  it("names a dead-lettered case's reason, and an active case's step", async () => {
    const [dead, active] = await rows({}, { status: 'active', deadLetterReason: null, reasonClass: null, currentStep: 'submit_dispense' });
    expect(dead && listLine(dead, now)).toEqual(['simulator', 'MAPPING_MISSING', 'changed 1d 1h ago']);
    expect(active && listLine(active, now)).toEqual(['simulator', 'submit_dispense', 'changed 1d 1h ago']);
  });
});
