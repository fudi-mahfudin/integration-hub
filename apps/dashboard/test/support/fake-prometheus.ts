import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One series of an instant query's answer: its labels and its value, as Prometheus writes it (`"NaN"` included). */
export interface FakeSeries {
  labels?: Record<string, string>;
  value: string;
}

/** A local HTTP server standing in for Prometheus's `GET /api/v1/query`: a system boundary of the dashboard. */
export interface FakePrometheus {
  baseUrl: URL;
  /** Every PromQL query received, in order. */
  queries: string[];
  close(): Promise<void>;
}

/**
 * Starts a fake Prometheus on a random port. `answer` gives the series of each
 * instant query (none: an empty vector), or an HTTP status to fail with.
 */
export async function startFakePrometheus(answer: (query: string) => FakeSeries[] | number): Promise<FakePrometheus> {
  const queries: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://fake');
    const query = url.searchParams.get('query') ?? '';
    queries.push(query);
    const series = url.pathname === '/api/v1/query' ? answer(query) : 404;
    if (typeof series === 'number') {
      res.writeHead(series, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'error', errorType: 'internal', error: 'fake failure' }));
      return;
    }
    const result = series.map((s) => ({ metric: s.labels ?? {}, value: [1772413200, s.value] }));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'success', data: { resultType: 'vector', result } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // listen() on a TCP port yields an AddressInfo.
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: new URL(`http://127.0.0.1:${port}/`),
    queries,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((e) => (e ? reject(e) : resolve()));
        // A failed query leaves the others' keep-alive sockets open; close() would wait for them.
        server.closeAllConnections();
      }),
  };
}

/** One unlabelled series with `value`. */
export const scalar = (value: number | string): FakeSeries[] => [{ value: String(value) }];
