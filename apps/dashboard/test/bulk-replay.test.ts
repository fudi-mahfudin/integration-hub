import { afterEach, describe, expect, it } from 'vitest';
import { replayInSequence } from '../src/dead-letters/bulk-replay';
import { caseIdSchema, createHubClient } from '../src/hub/hub-client';
import { caseView } from './support/cases';
import { startFakeHub, type FakeHub } from './support/fake-hub';

const ids = (...values: string[]) => values.map((v) => caseIdSchema.parse(v));
const notDeadLettered = { status: 409, body: { code: 'CASE_NOT_DEAD_LETTERED', title: 'Case is not dead-lettered', status: 409 } };

describe('bulk replay from the Dead-letter screen', () => {
  let hub: FakeHub | undefined;
  afterEach(async () => {
    await hub?.close();
    hub = undefined;
  });

  it('replays each case once, one after another, in the order given', async () => {
    hub = await startFakeHub(() => ({ status: 200, body: caseView() }));
    const client = createHubClient({ baseUrl: hub.baseUrl, adminApiKey: 'k' });

    const outcome = await replayInSequence(client, ids('c1', 'c2', 'c3'), 'replayed in bulk from the Dead-letter screen');

    expect(outcome).toEqual({ replayed: 3, noLongerDeadLettered: 0, failed: [] });
    expect(hub.received.map(({ method, url, body }) => ({ method, url, body }))).toEqual(
      ['c1', 'c2', 'c3'].map((id) => ({ method: 'POST', url: `/v1/cases/${id}/replay`, body: { note: 'replayed in bulk from the Dead-letter screen' } })),
    );
  });

  it('a case no longer dead-lettered (409) is harmless: it is counted apart and the rest are still replayed', async () => {
    hub = await startFakeHub((req) => (req.url.includes('/c2/') ? notDeadLettered : { status: 200, body: caseView() }));
    const client = createHubClient({ baseUrl: hub.baseUrl, adminApiKey: 'k' });

    expect(await replayInSequence(client, ids('c1', 'c2', 'c3'), 'group replay')).toEqual({ replayed: 2, noLongerDeadLettered: 1, failed: [] });
  });

  it('any other refusal is reported with its case and does not stop the rest', async () => {
    hub = await startFakeHub((req) =>
      req.url.includes('/c1/') ? { status: 404, body: { code: 'NOT_FOUND', title: 'Not found', status: 404 } } : { status: 200, body: caseView() },
    );
    const client = createHubClient({ baseUrl: hub.baseUrl, adminApiKey: 'k' });

    const outcome = await replayInSequence(client, ids('c1', 'c2'), 'group replay');

    expect(outcome.replayed).toBe(1);
    expect(outcome.failed).toEqual([{ caseId: 'c1', error: 'the hub answered POST /v1/cases/c1/replay with 404 NOT_FOUND' }]);
  });
});
