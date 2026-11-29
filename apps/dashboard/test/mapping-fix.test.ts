import { afterEach, describe, expect, it } from 'vitest';
import { othersMissingTheSameMapping } from '../src/cases/mapping-fix';
import { createHubClient } from '../src/hub/hub-client';
import { caseRow, CASE_ID } from './support/cases';
import { startFakeHub, type FakeHub } from './support/fake-hub';
import { parsedRows } from './support/parsed';

describe('the inline mapping fix', () => {
  let hub: FakeHub | undefined;
  afterEach(async () => {
    await hub?.close();
    hub = undefined;
  });

  it("counts the other cases of the case's source dead-lettered for the same missing mapping", async () => {
    const drug = (localCode: string) => ({ kind: 'drugs', localCode });
    const rows = [
      caseRow(),
      caseRow({ caseId: 'c2', missingMapping: drug('PCT500') }),
      caseRow({ caseId: 'c3', missingMapping: drug('PCT500') }),
      caseRow({ caseId: 'c4', missingMapping: drug('AMX500') }),
      caseRow({ caseId: 'c5', missingMapping: { kind: 'locations', localCode: 'PCT500' } }),
    ];
    hub = await startFakeHub(() => ({ status: 200, body: { cases: rows, nextCursor: null } }));
    const client = createHubClient({ baseUrl: hub.baseUrl, adminApiKey: 'k' });
    const [thisCase] = await parsedRows([caseRow()]);
    if (!thisCase) throw new Error('no case parsed');

    expect(await othersMissingTheSameMapping(client, thisCase)).toBe(2);
    expect(hub.received.map((r) => r.url)).toEqual(['/v1/cases?source=simulator&reason=MAPPING_MISSING&limit=500']);
    expect(thisCase.caseId).toBe(CASE_ID);
  });
});
