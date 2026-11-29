import { defineTemplate } from './provenance.js';

/** The coding system the mock puts its rejection codes under in `issue.details.coding`. */
export const MOCK_RULE_SYSTEM = 'urn:integration-hub:mock-satusehat:rule';

/**
 * A rejection code the mock reports: the same strings as the hub's step codes
 * 2-5 (#9), plus `REFERENCE_NOT_FOUND` for a reference to a record the mock
 * does not hold (#12).
 */
export type RejectionCode =
  | 'KFA_LEVEL_INVALID'
  | 'UNSUPPORTED_THERAPEUTIC_SUBSTITUTION'
  | 'SUBSTITUTION_MISMATCH'
  | 'PAYLOAD_INVALID'
  | 'REFERENCE_NOT_FOUND';

/**
 * An OperationOutcome as the sandbox sends it, which R4 does not allow in two
 * ways (#85): its 400 narrative has a `status` but no `div`, and its 401
 * issue code `invalid-access-token` is not an R4 issue type.
 */
type SandboxOperationOutcome = Omit<fhir4.OperationOutcome, 'text' | 'issue'> & {
  text?: { status: 'generated' };
  issue: (Omit<fhir4.OperationOutcomeIssue, 'code'> & { code: fhir4.OperationOutcomeIssue['code'] | 'invalid-access-token' })[];
};

/** One rule a payload broke. */
export interface Violation {
  code: RejectionCode;
  /** FHIRPath-ish location of the bad element, e.g. `Encounter.period.start`. */
  path: string;
  /** What was wrong, naming the bad value and what was expected. */
  message: string;
}

/**
 * 400 for a payload the mock's validator rejects: one issue per violation,
 * shaped like the sandbox's (#85). The rejection code in
 * `issue.details.coding` is a mock-only addition: the sandbox has none, and
 * gives only a rule number inside `details.text`.
 */
export const payloadRejected = defineTemplate(
  'payloadRejected',
  {
    tag: 'assumed',
    note: 'shaped like the sandbox 400 in contract check run 20261128120120: error/value, expression, text.status (#85)',
    fields: {
      'issue.details.coding': { tag: 'assumed', note: 'mock-only addition carrying our rejection code (#9); the sandbox sends none (#85)' },
      'issue.details.text': { tag: 'assumed', note: "the mock's own message; the sandbox's ends with (RuleNumber: N)" },
    },
  },
  (violations: readonly Violation[]): SandboxOperationOutcome => ({
    resourceType: 'OperationOutcome',
    text: { status: 'generated' },
    issue: violations.map((v) => ({
      severity: 'error',
      code: 'value',
      details: { coding: [{ system: MOCK_RULE_SYSTEM, code: v.code }], text: v.message },
      expression: [v.path],
    })),
  }),
);

/** 400 for a search parameter the mock doesn't implement: reaching the mock with one is a hub bug. */
export const unsupportedSearch = defineTemplate(
  'unsupportedSearch',
  { tag: 'assumed', note: 'FHIR R4 OperationOutcome; the real platform may ignore unknown parameters instead' },
  (resourceType: string, parameters: readonly string[]): fhir4.OperationOutcome => ({
    resourceType: 'OperationOutcome',
    issue: [
      {
        severity: 'error',
        code: 'not-supported',
        details: {
          text: `${resourceType} search supports only the parameters the hub uses, got "${parameters.join('&') || '(none)'}"`,
        },
      },
    ],
  }),
);

/** 401 for a FHIR call without a valid (unexpired, unrevoked) access token. */
export const unauthorized = defineTemplate(
  'unauthorized',
  {
    tag: 'assumed',
    note: 'shaped like the sandbox 401 for a made-up token in contract check run 20261128120120 (#85); not an R4 issue-type code',
  },
  (): SandboxOperationOutcome => ({
    resourceType: 'OperationOutcome',
    issue: [{ severity: 'error', code: 'invalid-access-token', details: { text: 'Invalid Access Token.' } }],
  }),
);

/**
 * 404 for a resource or path the mock does not serve, shaped like the
 * sandbox's 404 for an Encounter id it does not hold (#85). `target` is the
 * resource (`Encounter/{id}`), or the path for a request outside FHIR.
 */
export const notFound = defineTemplate(
  'notFound',
  { tag: 'assumed', note: 'shaped like the sandbox 404 for GET Encounter/{unknown id} in contract check run 20261128120120: no-store, diagnostics (#85)' },
  (target: string): fhir4.OperationOutcome => ({
    resourceType: 'OperationOutcome',
    issue: [{ severity: 'error', code: 'no-store', details: { text: 'storage_error' }, diagnostics: `resource not found: ${target}` }],
  }),
);

/** 500, 503 or 429 that a fault rule injects in place of the platform's answer. */
export const injectedFailure = defineTemplate(
  'injectedFailure',
  { tag: 'assumed', note: 'FHIR R4 OperationOutcome; the real 5xx and 429 bodies are unverified and may come from a gateway' },
  (status: 500 | 503 | 429, ruleId: string): fhir4.OperationOutcome => ({
    resourceType: 'OperationOutcome',
    issue: [
      {
        severity: 'error',
        code: status === 429 ? 'throttled' : status === 503 ? 'transient' : 'exception',
        details: { text: `injected by mock fault rule "${ruleId}"` },
      },
    ],
  }),
);

/**
 * 400 that a fault rule with `echoRequest` injects: the OperationOutcome
 * quotes the request's URL and body, as a platform error may echo a NIK. It
 * is what the hub's canary test proves never reaches a log line (#40).
 */
export const echoingRejection = defineTemplate(
  'echoingRejection',
  { tag: 'assumed', note: 'FHIR R4 OperationOutcome; whether the real platform echoes requests in diagnostics is unverified' },
  (ruleId: string, url: string, body: string): fhir4.OperationOutcome => ({
    resourceType: 'OperationOutcome',
    issue: [
      {
        severity: 'error',
        code: 'value',
        details: { coding: [{ system: MOCK_RULE_SYSTEM, code: 'PAYLOAD_INVALID' }], text: `rejected by mock fault rule "${ruleId}": ${url}` },
        diagnostics: body,
      },
    ],
  }),
);
