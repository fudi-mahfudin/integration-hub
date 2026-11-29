import { createHubClient, type CaseSummary, type CaseView } from '../../src/hub/hub-client';
import { startFakeHub } from './fake-hub';

/** Serves `body` from a fake hub and reads it with the real hub client, so fixtures parse exactly as the dashboard parses the hub. */
async function throughClient<T>(body: unknown, read: (client: ReturnType<typeof createHubClient>) => Promise<T>): Promise<T> {
  const hub = await startFakeHub(() => ({ status: 200, body }));
  try {
    return await read(createHubClient({ baseUrl: hub.baseUrl, adminApiKey: 'k' }));
  } finally {
    await hub.close();
  }
}

/** Fixture JSON of `GET /v1/cases/{id}`, as the dashboard reads it. */
export async function parsedCase(json: unknown): Promise<CaseView> {
  const view = await throughClient(json, (client) => client.readCase('any'));
  if (!view) throw new Error('the fake hub served no case');
  return view;
}

/** Fixture rows of `GET /v1/cases`, as the dashboard reads them. */
export function parsedRows(rows: unknown[]): Promise<CaseSummary[]> {
  return throughClient({ cases: rows, nextCursor: null }, async (client) => (await client.listCases({ limit: 50 })).cases);
}
