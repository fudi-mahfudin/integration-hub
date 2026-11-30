// The hub's public HTTP API (docs/api.md), as the live check uses it: as the
// source system it sends events, and as the operator it maps codes, reads
// cases and requests a reconciliation run.
import { z } from 'zod';

/** The hub's id of a case, from the `Location` of a `202`. */
export type CaseId = string & { readonly __brand: 'CaseId' };

/** A source event as sent, with the idempotency key the live source system attaches to it. */
export interface SourceEvent {
  idempotencyKey: string;
  body: { type: string; visitId: string; occurredAt: string; data: Record<string, unknown> };
}

/** The hub answered a call otherwise than the API contract says it does. */
export class HubAnswerError extends Error {
  override name = 'HubAnswerError';
}

const remoteSchema = z.object({ type: z.string(), id: z.string(), version: z.string().nullable() });
const attemptSchema = z.object({
  attempt: z.number(),
  outcome: z.string(),
  errorCode: z.string().nullable(),
  lookupMethods: z.record(z.string(), z.string()),
});
const stepSchema = z.object({
  step: z.string(),
  state: z.string(),
  attempts: z.number(),
  deadLetterReason: z.string().nullable(),
  remote: remoteSchema.nullable(),
  attemptLog: z.array(attemptSchema),
});
const caseViewSchema = z.object({
  caseId: z.string(),
  visitId: z.string(),
  status: z.string(),
  currentStep: z.string().nullable(),
  deadLetterReason: z.string().nullable(),
  steps: z.array(stepSchema),
});

/** `GET /v1/cases/{id}`, as far as the live check reads it. */
export type CaseView = z.infer<typeof caseViewSchema>;
/** One step of a case view. */
export type StepView = CaseView['steps'][number];

const runSchema = z.object({
  runId: z.string(),
  status: z.string(),
  counts: z.object({ cases: z.number(), clean: z.number(), divergent: z.number(), skipped: z.number(), unchecked: z.number() }),
  findings: z.array(
    z.object({
      caseId: z.string(),
      kind: z.string(),
      class: z.string().nullable(),
      step: z.string().nullable(),
      resourceType: z.string().nullable(),
      field: z.string().nullable(),
    }),
  ),
  nextCursor: z.string().nullable(),
});

/** A reconciliation run once it ended, with all its findings. */
export type ReconciliationRun = z.infer<typeof runSchema>;

/** The hub's API with the live source system's key and the operator's. */
export interface HubApi {
  /** Sends one event; resolves to its case. Anything but `202` throws, naming the status and problem code. */
  postEvent(event: SourceEvent): Promise<CaseId>;
  /** Maps a local drug code to a KFA code, or a local location code to a Location id. */
  putMapping(kind: 'drugs' | 'locations', localCode: string, target: { kfaCode: string } | { locationId: string }): Promise<void>;
  /** `GET /v1/cases/{id}` with the operator's key. */
  readCase(caseId: CaseId): Promise<CaseView>;
  /** Requests a reconciliation run over `caseIds` and resolves once it has ended, findings and all. */
  reconcile(caseIds: readonly CaseId[]): Promise<ReconciliationRun>;
}

const RUN_WAIT_MS = 60_000;
const RUN_DEADLINE_MS = 10 * 60_000;

/** The hub at `baseUrl`, as the source system `source` with `sourceApiKey` and as the operator with `adminApiKey`. */
export function hubApi(baseUrl: URL, keys: { source: string; sourceApiKey: string; adminApiKey: string }): HubApi {
  const call = async (path: string, init: { method?: string; key: string; body?: unknown; headers?: Record<string, string> }) => {
    const res = await fetch(new URL(path, baseUrl), {
      method: init.method ?? 'GET',
      headers: { authorization: `Bearer ${init.key}`, ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const text = await res.text();
    let body: unknown;
    try {
      body = text === '' ? undefined : JSON.parse(text);
    } catch (err) {
      throw new HubAnswerError(`${init.method ?? 'GET'} /${path.split('?')[0]} answered ${res.status} with a body that is not JSON`, { cause: err });
    }
    return { res, body };
  };
  const expectStatus = (what: string, status: number, expected: number, body: unknown) => {
    if (status === expected) return;
    const code = typeof body === 'object' && body !== null && 'code' in body ? ` ${String(body.code)}` : '';
    throw new HubAnswerError(`${what} answered ${status}${code}, expected ${expected}`);
  };

  return {
    async postEvent(event) {
      const { res, body } = await call('v1/events', { method: 'POST', key: keys.sourceApiKey, body: event.body, headers: { 'idempotency-key': event.idempotencyKey } });
      expectStatus(`POST /v1/events (${event.body.type})`, res.status, 202, body);
      const location = res.headers.get('location');
      const id = location?.split('/').at(-1);
      if (!id) throw new Error(`POST /v1/events (${event.body.type}) answered 202 without a case Location`);
      return id as CaseId; // the hub's Location names the case by its id
    },
    async putMapping(kind, localCode, target) {
      const { res, body } = await call(`v1/admin/mappings/${kind}/${encodeURIComponent(localCode)}`, {
        method: 'PUT',
        key: keys.adminApiKey,
        body: { source: keys.source, ...target, note: 'live check' },
      });
      expectStatus(`PUT /v1/admin/mappings/${kind}`, res.status, 200, body);
    },
    async readCase(caseId) {
      const { res, body } = await call(`v1/cases/${encodeURIComponent(caseId)}`, { key: keys.adminApiKey });
      expectStatus('GET /v1/cases/{id}', res.status, 200, body);
      return caseViewSchema.parse(body);
    },
    async reconcile(caseIds) {
      const requested = await call('v1/admin/reconciliation/runs', { method: 'POST', key: keys.adminApiKey, body: { caseIds } });
      expectStatus('POST /v1/admin/reconciliation/runs', requested.res.status, 202, requested.body);
      const { runId } = z.object({ runId: z.string() }).parse(requested.body);
      const deadline = Date.now() + RUN_DEADLINE_MS;
      let run: ReconciliationRun;
      do {
        if (Date.now() > deadline) throw new Error(`reconciliation run ${runId} did not end within ${RUN_DEADLINE_MS / 60_000} min`);
        const { res, body } = await call(`v1/admin/reconciliation/runs/${runId}?wait=${RUN_WAIT_MS}&limit=500`, { key: keys.adminApiKey });
        expectStatus('GET /v1/admin/reconciliation/runs/{id}', res.status, 200, body);
        run = runSchema.parse(body);
      } while (run.status === 'queued' || run.status === 'running');
      const findings = [...run.findings];
      for (let cursor = run.nextCursor; cursor !== null; ) {
        const { res, body } = await call(`v1/admin/reconciliation/runs/${runId}?limit=500&cursor=${encodeURIComponent(cursor)}`, { key: keys.adminApiKey });
        expectStatus('GET /v1/admin/reconciliation/runs/{id}', res.status, 200, body);
        const page = runSchema.parse(body);
        findings.push(...page.findings);
        cursor = page.nextCursor;
      }
      return { ...run, findings, nextCursor: null };
    },
  };
}
