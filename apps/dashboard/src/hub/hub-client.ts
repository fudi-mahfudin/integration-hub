import 'server-only';
import { z } from 'zod';

/*
 * The dashboard's only way to the hub: its public HTTP API (docs/api.md),
 * called from the Next.js server with the admin API key. `server-only` makes
 * a build fail if a client component imports this module, so the key never
 * reaches the browser (#21, #50).
 */

/** Every case status, as the hub names it. */
export const CASE_STATUSES = ['waiting', 'active', 'dead_lettered', 'completed', 'abandoned'] as const;
/** A case's status: `waiting`, `active`, `dead_lettered`, `completed` or `abandoned`. */
export type CaseStatus = (typeof CASE_STATUSES)[number];

/** The names of a case's five steps, in order (ADR 0009). */
export const STEP_NAMES = ['create_visit', 'submit_prescription', 'submit_dispense', 'record_diagnosis', 'update_visit'] as const;
/** One of a case's five steps. */
export type StepName = (typeof STEP_NAMES)[number];

/** What an operator can do about a dead-letter reason: replay after fixing the cause, or abandon. */
export type ReasonClass = 'replayable' | 'source_data';

const iso = z.string();
const reasonClass = z.enum(['replayable', 'source_data'] satisfies ReasonClass[]);

/** The mapping kinds the hub administers: `PUT /v1/admin/mappings/{kind}/{localCode}`. */
export const MAPPING_KINDS = ['drugs', 'locations'] as const;
/** A mapping kind: a source system's drug codes or its location codes. */
export type MappingKind = (typeof MAPPING_KINDS)[number];
const missingMappingSchema = z.object({ kind: z.enum(MAPPING_KINDS), localCode: z.string() });

/** A case's id, as the hub gives it: only an id the hub gave can name a case. */
export const caseIdSchema = z.string().min(1).brand<'CaseId'>();
/** A case's id. */
export type CaseId = z.infer<typeof caseIdSchema>;
/** A source system's id, as the hub gives it. */
export const sourceIdSchema = z.string().min(1).brand<'SourceSystemId'>();
/** A source system's id: mappings belong to one. */
export type SourceSystemId = z.infer<typeof sourceIdSchema>;

const caseSummarySchema = z.object({
  caseId: caseIdSchema,
  source: sourceIdSchema,
  visitId: z.string(),
  status: z.enum(CASE_STATUSES),
  currentStep: z.enum(STEP_NAMES).nullable(),
  waitingFor: z.string().nullable(),
  waitingSince: iso.nullable(),
  stalled: z.boolean(),
  deadLetterReason: z.string().nullable(),
  reasonClass: reasonClass.nullable(),
  deadLetteredSince: iso.nullable(),
  attempts: z.number().int(),
  updatedAt: iso,
  missingMapping: missingMappingSchema.nullable(),
});

/** A case as one row of `GET /v1/cases`. */
export type CaseSummary = z.infer<typeof caseSummarySchema>;

const casePageSchema = z.object({ cases: z.array(caseSummarySchema), nextCursor: z.string().nullable() });

/** One page of the case list. */
export type CasePage = z.infer<typeof casePageSchema>;

const attemptSchema = z.object({
  attempt: z.number().int(),
  startedAt: iso,
  endedAt: iso,
  outcome: z.string(),
  errorCode: z.string().nullable(),
  httpStatus: z.number().int().nullable(),
  lookupMethods: z.record(z.string(), z.string()),
});

/** One entry of a step's attempt log. Values used are left out: the dashboard shows pinned values only. */
export type Attempt = z.infer<typeof attemptSchema>;

const remoteSchema = z.object({ type: z.string(), id: z.string(), version: z.string().nullable() });

const stepSchema = z.object({
  step: z.enum(STEP_NAMES),
  eventType: z.string(),
  state: z.string(),
  attempts: z.number().int(),
  deadLetterReason: z.string().nullable(),
  availableAt: iso.nullable(),
  remote: remoteSchema.nullable(),
  pins: z.record(z.string(), z.unknown()).nullable(),
  attemptLog: z.array(attemptSchema),
});

/** One step of a case. */
export type CaseStep = z.infer<typeof stepSchema>;

const caseViewSchema = caseSummarySchema.extend({
  replayCount: z.number().int(),
  replays: z.array(z.object({ step: z.enum(STEP_NAMES), reason: z.string(), note: z.string().nullable(), replayedAt: iso })),
  abandonment: z
    .object({
      note: z.string(),
      abandonedAt: iso,
      previousStatus: z.string(),
      waitingFor: z.string().nullable(),
      deadLetterReason: z.string().nullable(),
      remoteRecordsLeft: z.array(z.object({ step: z.string(), type: z.string(), id: z.string(), version: z.string().nullable() })),
    })
    .nullable(),
  rejections: z.array(z.object({ code: z.string(), eventType: z.string(), rejectedAt: iso })),
  events: z.array(z.object({ type: z.string(), receivedAt: iso, traceId: z.string().nullable(), duplicates: z.number().int() })),
  divergences: z.array(
    z.object({
      runId: z.string(),
      checkedAt: iso,
      class: z.string(),
      step: z.string().nullable(),
      resourceType: z.string().nullable(),
      field: z.string().nullable(),
      snapshot: z.unknown(),
    }),
  ),
  steps: z.array(stepSchema),
});

/** A case as `GET /v1/cases/{id}` shows it. */
export type CaseView = z.infer<typeof caseViewSchema>;

const deadLetterGroupsSchema = z.array(z.object({ reason: z.string(), class: reasonClass, count: z.number().int(), oldestSince: iso }));

/** One group of `GET /v1/dead-letters/summary`. */
export type DeadLetterGroup = z.infer<typeof deadLetterGroupsSchema>[number];

/** The divergence classes a reconciliation run reports (docs/api.md), in its order. */
export const DIVERGENCE_CLASSES = ['REMOTE_MISSING', 'REMOTE_UNEXPECTED', 'REMOTE_DUPLICATE', 'REMOTE_ID_MISMATCH', 'FIELD_MISMATCH'] as const;
/** What a reconciliation run found different at SATUSEHAT for a case's step. */
export type DivergenceClass = (typeof DIVERGENCE_CLASSES)[number];

const reconciliationRunSchema = z.object({
  runId: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'completed_with_errors', 'failed', 'interrupted']),
  trigger: z.enum(['operator', 'schedule']),
  requestedAt: iso,
  startedAt: iso.nullable(),
  endedAt: iso.nullable(),
  error: z.string().nullable(),
  counts: z.object({ cases: z.number().int(), clean: z.number().int(), divergent: z.number().int(), skipped: z.number().int(), unchecked: z.number().int() }),
});

/** A reconciliation run without its findings, as `GET /v1/admin/reconciliation/runs` lists it. */
export type ReconciliationRun = z.infer<typeof reconciliationRunSchema>;

const reconciliationRunsSchema = z.object({ runs: z.array(reconciliationRunSchema) });

const problemSchema = z.object({
  code: z.string(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});

/** The hub refused a request: its HTTP status and problem `code` (docs/api.md#errors). */
export class HubError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly errors: { path: string; message: string }[],
    request: string,
  ) {
    super(`the hub answered ${request} with ${status} ${code}${errors.map((e) => `; ${e.path} ${e.message}`).join('')}`);
    this.name = 'HubError';
  }
}

/** The `GET /v1/cases` filters; each one given narrows the list. */
export interface CaseQuery {
  status?: CaseStatus;
  stalled?: boolean;
  step?: StepName;
  source?: string;
  visitId?: string;
  reason?: string;
}

/** A mapping to create or replace: the drug's KFA code or the location's SATUSEHAT id is the `target`. */
export interface MappingWrite {
  kind: MappingKind;
  localCode: string;
  source: SourceSystemId;
  target: string;
  note: string | null;
}

/** The hub's case reads and operator actions, as the dashboard uses them. */
export interface HubClient {
  /** One page of the case list. */
  listCases(query: CaseQuery & { limit: number; cursor?: string }): Promise<CasePage>;
  /** How many cases match `query`, read by paging through the whole list. */
  countCases(query: CaseQuery): Promise<number>;
  /** Every case matching `query`, read by paging through the whole list. */
  allCases(query: CaseQuery): Promise<CaseSummary[]>;
  /** One case, or null when the hub knows no such case; any text is accepted, as from a URL. */
  readCase(caseId: string): Promise<CaseView | null>;
  /** The dead-lettered cases grouped by reason, `replayable` groups first. */
  deadLetterSummary(): Promise<DeadLetterGroup[]>;
  /** The latest reconciliation run, whatever its status; null before any was requested. */
  latestReconciliationRun(): Promise<ReconciliationRun | null>;
  /** Resumes a dead-lettered case from its failed step; a HubError `CASE_NOT_DEAD_LETTERED` if it no longer is. */
  replay(caseId: CaseId, note: string | null): Promise<CaseView>;
  /** Ends a waiting or dead-lettered case for good, with the operator's required note (ADR 0007). */
  abandon(caseId: CaseId, note: string): Promise<CaseView>;
  /** Creates or replaces a source system's mapping of a local code; it takes effect at a step's next attempt. */
  putMapping(mapping: MappingWrite): Promise<void>;
}

/** The largest page the hub serves. */
const MAX_PAGE = 500;

/** A hub client calling the hub at `baseUrl` with the operator's admin API key. */
export function createHubClient(deps: { baseUrl: URL; adminApiKey: string }): HubClient {
  async function call<T>(method: string, path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    const request = `${method} /${path}`;
    const res = await fetch(new URL(path, deps.baseUrl), {
      method,
      headers: { authorization: `Bearer ${deps.adminApiKey}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    const text = await res.text();
    const json: unknown = text === '' ? undefined : JSON.parse(text);
    if (!res.ok) {
      const problem = problemSchema.safeParse(json);
      throw new HubError(res.status, problem.success ? problem.data.code : 'UNKNOWN', problem.success ? (problem.data.errors ?? []) : [], request);
    }
    return schema.parse(json);
  }

  const listCases: HubClient['listCases'] = (query) => {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) if (value !== undefined) params.set(name, String(value));
    return call('GET', `v1/cases?${params}`, casePageSchema);
  };

  async function allCases(query: CaseQuery): Promise<CaseSummary[]> {
    const cases: CaseSummary[] = [];
    let cursor: string | undefined;
    do {
      const page = await listCases({ ...query, limit: MAX_PAGE, cursor });
      cases.push(...page.cases);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    return cases;
  }

  const casePath = (caseId: string) => `v1/cases/${encodeURIComponent(caseId)}`;

  return {
    listCases,
    allCases,
    countCases: async (query) => (await allCases(query)).length,
    readCase: async (caseId) => {
      try {
        return await call('GET', casePath(caseId), caseViewSchema);
      } catch (e) {
        if (e instanceof HubError && e.status === 404) return null;
        throw e;
      }
    },
    deadLetterSummary: () => call('GET', 'v1/dead-letters/summary', deadLetterGroupsSchema),
    latestReconciliationRun: async () => (await call('GET', 'v1/admin/reconciliation/runs?limit=1', reconciliationRunsSchema)).runs[0] ?? null,
    replay: (caseId, note) => call('POST', `${casePath(caseId)}/replay`, caseViewSchema, { note }),
    abandon: (caseId, note) => call('POST', `${casePath(caseId)}/abandon`, caseViewSchema, { note }),
    putMapping: async ({ kind, localCode, source, target, note }) => {
      const body = { source, ...(kind === 'drugs' ? { kfaCode: target } : { locationId: target }), ...(note === null ? {} : { note }) };
      await call('PUT', `v1/admin/mappings/${kind}/${encodeURIComponent(localCode)}`, z.unknown(), body);
    },
  };
}
