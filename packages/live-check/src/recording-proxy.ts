import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SandboxAccess } from './config.js';

/** Which part of a run sent a request, as its recording is named. */
export type Phase = 'startup' | 'cases' | 'reconciliation' | 'l3' | 'readback';

/** One request that went through the proxy, without its content. */
export interface ExchangeSummary {
  phase: Phase;
  /** Which platform API it went to. */
  api: 'auth' | 'fhir' | 'kfa';
  method: string;
  /** The path under the API's base, without the query, e.g. `Encounter` or `Encounter/…`. */
  path: string;
  /** The sandbox's status, or null when it gave none (network, timeout). */
  status: number | null;
}

/**
 * A local HTTP server in front of the sandbox's three platform APIs. The
 * hub, the worker and the live check's own reads all send through it, so
 * every raw exchange of a run is recorded to its git-ignored directory
 * (credentials and issued tokens left out), and what was sent in each phase
 * can be counted.
 */
export interface RecordingProxy {
  /** The sandbox's bases as seen through the proxy, each ending in `/`. */
  urls: Pick<SandboxAccess, 'authUrl' | 'fhirUrl' | 'kfaUrl'>;
  /** Names the phase the requests from now on belong to. */
  phase(name: Phase): void;
  /** Every request so far, in arrival order. */
  exchanges(): readonly ExchangeSummary[];
  /** Stops the proxy, cutting connections still open. */
  close(): Promise<void>;
}

const REDACTED = '(redacted)';
/** How long the proxy waits for the sandbox; the hub's own call timeout is shorter and ends the call first. */
const SANDBOX_TIMEOUT_MS = 60_000;
/** Headers that belong to one connection or that the proxy sets itself. */
const HOP_HEADERS = new Set(['host', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'accept-encoding', 'content-encoding', 'upgrade']);

/** Starts a recording proxy to `sandbox` on a random local port, recording into `dir`. */
export async function startRecordingProxy(sandbox: Pick<SandboxAccess, 'authUrl' | 'fhirUrl' | 'kfaUrl'>, dir: string): Promise<RecordingProxy> {
  await mkdir(dir, { recursive: true });
  const bases = { auth: sandbox.authUrl, fhir: sandbox.fhirUrl, kfa: sandbox.kfaUrl } as const;
  const summaries: ExchangeSummary[] = [];
  let phase: Phase = 'startup';
  let seq = 0;

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const incoming = new URL(req.url ?? '/', 'http://proxy');
    const [, apiName, ...rest] = incoming.pathname.split('/');
    if (apiName !== 'auth' && apiName !== 'fhir' && apiName !== 'kfa') {
      res.writeHead(404).end();
      return;
    }
    const path = rest.join('/');
    const target = new URL(`${path}${incoming.search}`, bases[apiName]);
    const method = req.method ?? 'GET';
    const summary: ExchangeSummary = { phase, api: apiName, method, path, status: null };
    summaries.push(summary);
    const name = `${String(++seq).padStart(4, '0')}-${phase}-${method}-${(rest[0] ?? '').replace(/[^\w.-]/g, '_')}.json`;

    const chunks: Buffer[] = [];
    // A request stream without an encoding set yields Buffers.
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (!HOP_HEADERS.has(key) && typeof value === 'string') headers[key] = value;
    }
    const request = { method, url: target.href, headers: redactHeaders(headers), body: redactRequestBody(headers['content-type'], body.toString('utf8')) };

    let answer: Response;
    let text: string;
    try {
      answer = await fetch(target, { method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : body, signal: AbortSignal.timeout(SANDBOX_TIMEOUT_MS) });
      text = await answer.text();
    } catch (err) {
      // No answer from the sandbox: the caller sees a cut connection, as it would without the proxy.
      await writeFile(join(dir, name), `${JSON.stringify({ request, error: err instanceof Error ? err.name : 'unknown error' }, null, 2)}\n`);
      req.socket.destroy();
      return;
    }
    summary.status = answer.status;
    const responseHeaders: Record<string, string> = {};
    answer.headers.forEach((value, key) => {
      if (!HOP_HEADERS.has(key)) responseHeaders[key] = value;
    });
    await writeFile(join(dir, name), `${JSON.stringify({ request, response: { status: answer.status, headers: responseHeaders, body: redactResponseBody(text) } }, null, 2)}\n`);
    res.writeHead(answer.status, responseHeaders).end(text);
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      // A recording that can't be written must not pass silently: the run's traffic would be incomplete.
      process.stderr.write(`recording proxy failed on ${req.method} ${req.url}: ${err instanceof Error ? err.message : String(err)}\n`);
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // A TCP server listening on a port has an AddressInfo address.
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}/`;
  return {
    urls: { authUrl: new URL('auth/', base), fhirUrl: new URL('fhir/', base), kfaUrl: new URL('kfa/', base) },
    phase: (name) => {
      phase = name;
    },
    exchanges: () => summaries,
    close: () =>
      new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

function redactHeaders(headers: Record<string, string>): Record<string, string> {
  return headers.authorization === undefined ? headers : { ...headers, authorization: REDACTED };
}

function redactRequestBody(contentType: string | undefined, text: string): unknown {
  if (text === '') return null;
  if (contentType?.includes('application/x-www-form-urlencoded')) {
    const form = Object.fromEntries(new URLSearchParams(text));
    return 'client_secret' in form ? { ...form, client_secret: REDACTED } : form;
  }
  return parseOr(text);
}

function redactResponseBody(text: string): unknown {
  const body = parseOr(text);
  return typeof body === 'object' && body !== null && !Array.isArray(body) && 'access_token' in body ? { ...body, access_token: REDACTED } : body;
}

function parseOr(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON: kept as the text it was.
    return text;
  }
}
