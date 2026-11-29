import { describe, expect, it } from 'vitest';
import { groupDeadLetters } from '../src/dead-letters/dead-letter-groups';
import { createHubClient } from '../src/hub/hub-client';
import { caseRow } from './support/cases';
import { startFakeHub } from './support/fake-hub';
import { parsedRows } from './support/parsed';

async function parsedSummary(groups: unknown[]) {
  const hub = await startFakeHub(() => ({ status: 200, body: groups }));
  try {
    return await createHubClient({ baseUrl: hub.baseUrl, adminApiKey: 'k' }).deadLetterSummary();
  } finally {
    await hub.close();
  }
}

describe('the Dead-letter screen groups', () => {
  it('groups dead-lettered cases by reason class, replayable first, then by reason code in the summary order, oldest case first', async () => {
    const summary = await parsedSummary([
      { reason: 'MAPPING_MISSING', class: 'replayable', count: 2, oldestSince: '2026-03-01T00:00:00.000Z' },
      { reason: 'RETRIES_EXHAUSTED', class: 'replayable', count: 1, oldestSince: '2026-03-02T00:00:00.000Z' },
      { reason: 'SUBSTITUTION_MISMATCH', class: 'source_data', count: 1, oldestSince: '2026-03-03T00:00:00.000Z' },
    ]);
    const cases = await parsedRows([
      caseRow({ caseId: 'sub', deadLetterReason: 'SUBSTITUTION_MISMATCH', reasonClass: 'source_data', deadLetteredSince: '2026-03-03T00:00:00.000Z', missingMapping: null }),
      caseRow({ caseId: 'map-new', deadLetteredSince: '2026-03-01T12:00:00.000Z' }),
      caseRow({ caseId: 'retry', deadLetterReason: 'RETRIES_EXHAUSTED', deadLetteredSince: '2026-03-02T00:00:00.000Z', missingMapping: null }),
      caseRow({ caseId: 'map-old', deadLetteredSince: '2026-03-01T00:00:00.000Z' }),
    ]);

    const classes = groupDeadLetters(summary, cases);

    expect(classes.map((c) => ({ class: c.reasonClass, groups: c.groups.map((g) => [g.reason, g.count, g.oldestSince, g.cases.map((x) => x.caseId)]) }))).toEqual([
      {
        class: 'replayable',
        groups: [
          ['MAPPING_MISSING', 2, '2026-03-01T00:00:00.000Z', ['map-old', 'map-new']],
          ['RETRIES_EXHAUSTED', 1, '2026-03-02T00:00:00.000Z', ['retry']],
        ],
      },
      { class: 'source_data', groups: [['SUBSTITUTION_MISMATCH', 1, '2026-03-03T00:00:00.000Z', ['sub']]] },
    ]);
  });

  it('a class with no dead-lettered case is left out', async () => {
    const summary = await parsedSummary([{ reason: 'SUBSTITUTION_MISMATCH', class: 'source_data', count: 1, oldestSince: '2026-03-03T00:00:00.000Z' }]);
    const cases = await parsedRows([caseRow({ deadLetterReason: 'SUBSTITUTION_MISMATCH', reasonClass: 'source_data', missingMapping: null })]);

    expect(groupDeadLetters(summary, cases).map((c) => c.reasonClass)).toEqual(['source_data']);
  });

  it('a case dead-lettered after the summary was read is shown in a group of its own reason, so no dead-lettered case is hidden', async () => {
    const summary = await parsedSummary([]);
    const cases = await parsedRows([caseRow({ caseId: 'late', deadLetterReason: 'PLATFORM_FORBIDDEN', deadLetteredSince: '2026-03-04T00:00:00.000Z', missingMapping: null })]);

    const [replayable] = groupDeadLetters(summary, cases);

    expect(replayable?.groups).toMatchObject([{ reason: 'PLATFORM_FORBIDDEN', count: 1, oldestSince: '2026-03-04T00:00:00.000Z' }]);
  });
});
