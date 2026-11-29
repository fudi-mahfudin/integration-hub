import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One request the fake hub received. */
export interface ReceivedRequest {
  method: string;
  /** Path and query, as sent. */
  url: string;
  authorization: string | undefined;
  body: unknown;
}

/** What the fake hub answers a request with. */
export interface FakeAnswer {
  status: number;
  body?: unknown;
}

/** A local HTTP server standing in for the hub: the dashboard's system boundary. */
export interface FakeHub {
  baseUrl: URL;
  received: ReceivedRequest[];
  close(): Promise<void>;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? undefined : JSON.parse(text);
}

/** Starts a fake hub on a random port; `answer` decides each response. */
export async function startFakeHub(answer: (req: ReceivedRequest) => FakeAnswer): Promise<FakeHub> {
  const received: ReceivedRequest[] = [];
  const server = createServer((req, res) => {
    void readBody(req).then((body) => {
      const request = { method: req.method ?? '', url: req.url ?? '', authorization: req.headers.authorization, body };
      received.push(request);
      const { status, body: answerBody } = answer(request);
      const problem = status >= 400;
      res.writeHead(status, { 'content-type': problem ? 'application/problem+json' : 'application/json' });
      res.end(answerBody === undefined ? '' : JSON.stringify(answerBody));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // listen() on a TCP port yields an AddressInfo.
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: new URL(`http://127.0.0.1:${port}/`),
    received,
    close: () => new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
