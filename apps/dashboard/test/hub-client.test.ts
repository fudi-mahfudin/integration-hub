import { afterEach, describe, expect, it } from 'vitest';
import { caseIdSchema, createHubClient, HubError, sourceIdSchema } from '../src/hub/hub-client';
import { caseRow, caseView, CASE_ID } from './support/cases';
import { startFakeHub, type FakeAnswer, type FakeHub, type ReceivedRequest } from './support/fake-hub';

const caseId = caseIdSchema.parse(CASE_ID);
const source = sourceIdSchema.parse('simulator');

describe('the hub client: the dashboard server talking to the hub with the admin API key', () => {
  let hub: FakeHub | undefined;
  afterEach(async () => {
    await hub?.close();
    hub = undefined;
  });

  const clientFor = async (answer: (req: ReceivedRequest) => FakeAnswer) => {
    hub = await startFakeHub(answer);
    return { client: createHubClient({ baseUrl: hub.baseUrl, adminApiKey: 'test-admin-key' }), received: hub.received };
  };

  it('reads a case with the admin API key', async () => {
    const { client, received } = await clientFor(() => ({ status: 200, body: caseView() }));

    const view = await client.readCase(CASE_ID);

    expect(view?.visitId).toBe('V-2026-000123');
    expect(view?.missingMapping).toEqual({ kind: 'drugs', localCode: 'PCT500' });
    expect(received).toEqual([{ method: 'GET', url: `/v1/cases/${CASE_ID}`, authorization: 'Bearer test-admin-key', body: undefined }]);
  });

  it('an unknown case is null, not an error', async () => {
    const { client } = await clientFor(() => ({ status: 404, body: { code: 'NOT_FOUND', title: 'Not found', status: 404 } }));
    expect(await client.readCase(CASE_ID)).toBeNull();
  });

  it('lists a page of cases with only the filters given', async () => {
    const { client, received } = await clientFor(() => ({ status: 200, body: { cases: [caseRow()], nextCursor: 'YzE6MTI' } }));

    const page = await client.listCases({ status: 'dead_lettered', source: 'simulator', limit: 50 });

    expect(page).toMatchObject({ nextCursor: 'YzE6MTI', cases: [{ caseId: CASE_ID, reasonClass: 'replayable' }] });
    expect(received[0]?.url).toBe('/v1/cases?status=dead_lettered&source=simulator&limit=50');
  });

  it('counts cases by paging through every page', async () => {
    const { client, received } = await clientFor((req) =>
      req.url.includes('cursor=p2')
        ? { status: 200, body: { cases: [caseRow()], nextCursor: null } }
        : { status: 200, body: { cases: [caseRow(), caseRow()], nextCursor: 'p2' } },
    );

    expect(await client.countCases({ stalled: true })).toBe(3);
    expect(received.map((r) => r.url)).toEqual(['/v1/cases?stalled=true&limit=500', '/v1/cases?stalled=true&limit=500&cursor=p2']);
  });

  it('replays, abandons and sets a mapping through the operator endpoints', async () => {
    const { client, received } = await clientFor((req) => ({ status: 200, body: req.url.startsWith('/v1/admin') ? {} : caseView() }));

    await client.replay(caseId, 'drug mapping added');
    await client.abandon(caseId, 'registered by mistake');
    await client.putMapping({ kind: 'drugs', localCode: 'PCT 500', source, target: '92000001', note: null });
    await client.putMapping({ kind: 'locations', localCode: 'POLI', source, target: 'b017aa54-f1df-4ec2-9d84-8823815d7228', note: 'Poli umum' });

    expect(received.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
      { method: 'POST', url: `/v1/cases/${CASE_ID}/replay`, body: { note: 'drug mapping added' } },
      { method: 'POST', url: `/v1/cases/${CASE_ID}/abandon`, body: { note: 'registered by mistake' } },
      { method: 'PUT', url: '/v1/admin/mappings/drugs/PCT%20500', body: { source: 'simulator', kfaCode: '92000001' } },
      {
        method: 'PUT',
        url: '/v1/admin/mappings/locations/POLI',
        body: { source: 'simulator', locationId: 'b017aa54-f1df-4ec2-9d84-8823815d7228', note: 'Poli umum' },
      },
    ]);
  });

  it("a refused action is a HubError carrying the hub's problem code and field errors", async () => {
    const { client } = await clientFor(() => ({
      status: 422,
      body: { code: 'VALIDATION_FAILED', title: 'The request failed validation', status: 422, errors: [{ path: '/kfaCode', code: 'invalid', message: 'must be digits' }] },
    }));

    const refused = await client.putMapping({ kind: 'drugs', localCode: 'PCT500', source, target: 'abc', note: null }).catch((e: unknown) => e);

    expect(refused).toBeInstanceOf(HubError);
    expect(refused).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', errors: [{ path: '/kfaCode', message: 'must be digits' }] });
  });

  it('reads the dead-letter summary', async () => {
    const groups = [{ reason: 'MAPPING_MISSING', class: 'replayable', count: 2, oldestSince: '2026-03-02T01:10:04.551Z' }];
    const { client } = await clientFor(() => ({ status: 200, body: groups }));
    expect(await client.deadLetterSummary()).toEqual(groups);
  });

  it('reads the latest reconciliation run, or null before any', async () => {
    const run = {
      runId: '3c1d0e4f-0000-4000-8000-000000000001',
      status: 'completed',
      trigger: 'schedule',
      scope: { caseIds: null, since: null },
      requestedAt: '2026-03-02T02:00:00.000Z',
      startedAt: '2026-03-02T02:00:00.410Z',
      endedAt: '2026-03-02T02:00:03.120Z',
      error: null,
      counts: { cases: 12, clean: 10, divergent: 1, skipped: 1, unchecked: 0 },
    };
    const { client, received } = await clientFor((req) => ({ status: 200, body: { runs: received.length === 1 ? [run] : [] } }));

    expect(await client.latestReconciliationRun()).toMatchObject({ status: 'completed', endedAt: '2026-03-02T02:00:03.120Z', counts: run.counts });
    expect(await client.latestReconciliationRun()).toBeNull();
    expect(received[0]?.url).toBe('/v1/admin/reconciliation/runs?limit=1');
  });
});
