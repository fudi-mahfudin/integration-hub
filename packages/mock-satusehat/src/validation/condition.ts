// The mock's own Condition validator (ADR 0006): written separately from the
// hub's Validation module and sharing no code with it, so a wrong rule on one
// side shows up as a disagreement instead of passing on both.
import type { RejectionCode, Violation } from '../templates/operation-outcome.js';

/** `YYYY-MM-DDThh:mm:ss+00:00`, the only time format the rule dictionary allows. */
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/;
/** No submitted date may be earlier than 03 June 2014. */
const DATE_FLOOR_MS = Date.parse('2014-06-03T00:00:00+00:00');
const CONDITION_SYSTEM = /^http:\/\/sys-ids\.kemkes\.go\.id\/condition\/([^/]+)$/;
const ICD_10_SYSTEM = 'http://hl7.org/fhir/sid/icd-10';
/** An ICD-10 code as written: a letter, two digits, then optionally a dot and up to four more characters. */
const ICD_10_CODE = /^[A-Z]\d{2}(\.[0-9A-Z]{1,4})?$/;
const CATEGORY_SYSTEM = 'http://terminology.hl7.org/CodeSystem/condition-category';
const CLINICAL_SYSTEM = 'http://terminology.hl7.org/CodeSystem/condition-clinical';

type Json = Record<string, unknown>;

/** What the validator judges a Condition against. */
export interface ConditionContext {
  /** The submitting client's organization (one client maps to one organization). */
  organizationId: string;
  /** Whether the mock holds an Encounter with this id. */
  encounterExists(id: string): boolean;
}

/**
 * Checks a submitted encounter diagnosis Condition (#83): a `clinicalStatus`
 * under condition-clinical, an `encounter-diagnosis` category, an ICD-10 code
 * with its display, a Patient subject, an Encounter the mock holds
 * (`REFERENCE_NOT_FOUND`), a `+00:00` `recordedDate` (if sent) on or after
 * the floor, and exactly one `condition/{org}` identifier of the client's
 * organization. Returns every violation; empty means valid.
 */
export function validateCondition(body: unknown, context: ConditionContext): Violation[] {
  if (!isObject(body)) return [violation('PAYLOAD_INVALID', 'Condition', `expected a JSON object, got ${describe(body)}`)];
  const violations: Violation[] = [];
  const fail = (path: string, message: string, code: RejectionCode = 'PAYLOAD_INVALID'): void =>
    void violations.push(violation(code, `Condition.${path}`, message));

  if (body.resourceType !== 'Condition') fail('resourceType', `expected "Condition", got ${describe(body.resourceType)}`);
  checkIdentifier(body.identifier, context.organizationId, fail);
  if (!codings(body.clinicalStatus).some((c) => c.system === CLINICAL_SYSTEM && nonEmptyString(c.code))) {
    fail('clinicalStatus', `needs a coding under ${CLINICAL_SYSTEM}, got ${describe(body.clinicalStatus)}`);
  }
  const categories = Array.isArray(body.category) ? body.category : [];
  if (!categories.some((c) => codings(c).some((cc) => cc.system === CATEGORY_SYSTEM && cc.code === 'encounter-diagnosis'))) {
    fail('category', `needs the ${CATEGORY_SYSTEM} code "encounter-diagnosis", got ${describe(body.category)}`);
  }
  const icd = codings(body.code).filter((c) => c.system === ICD_10_SYSTEM);
  const [code] = icd;
  if (icd.length !== 1 || !code) fail('code', `needs exactly one coding under ${ICD_10_SYSTEM}, got ${describe(body.code)}`);
  else if (typeof code.code !== 'string' || !ICD_10_CODE.test(code.code)) fail('code', `must be an ICD-10 code such as "J00" or "A09.0", got ${describe(code.code)}`);
  else if (!nonEmptyString(code.display)) fail('code', `ICD-10 code "${code.code}" needs a display`);

  if (!isReferenceTo(body.subject, 'Patient')) fail('subject', `must reference "Patient/{ihs}", got ${describe(body.subject)}`);
  if (!isReferenceTo(body.encounter, 'Encounter')) {
    fail('encounter', `must reference "Encounter/{id}", got ${describe(body.encounter)}`);
  } else {
    const encounterId = body.encounter.reference.slice('Encounter/'.length);
    if (!context.encounterExists(encounterId)) fail('encounter', `references Encounter "${encounterId}", which the platform does not hold`, 'REFERENCE_NOT_FOUND');
  }
  if (body.recordedDate !== undefined) {
    if (typeof body.recordedDate !== 'string' || !UTC_TIME.test(body.recordedDate) || Number.isNaN(Date.parse(body.recordedDate))) {
      fail('recordedDate', `must be YYYY-MM-DDThh:mm:ss+00:00, got ${describe(body.recordedDate)}`);
    } else if (Date.parse(body.recordedDate) < DATE_FLOOR_MS) {
      fail('recordedDate', `must not be earlier than 2014-06-03T00:00:00+00:00, got "${body.recordedDate}"`);
    }
  }
  return violations;
}

function checkIdentifier(identifier: unknown, organizationId: string, fail: (path: string, message: string) => void): void {
  const matching = (Array.isArray(identifier) ? identifier.filter(isObject) : []).filter(
    (i) => typeof i.system === 'string' && CONDITION_SYSTEM.test(i.system),
  );
  const [only] = matching;
  if (matching.length !== 1 || !only) {
    return fail('identifier', `needs exactly one identifier under http://sys-ids.kemkes.go.id/condition/{org}, got ${matching.length}`);
  }
  const systemOrg = CONDITION_SYSTEM.exec(String(only.system))?.[1];
  if (systemOrg !== organizationId) fail('identifier', `system "${String(only.system)}" must be condition/${organizationId}, the client's organization`);
  if (!nonEmptyString(only.value)) fail('identifier', 'the condition/{org} identifier needs a non-empty value');
}

/** The codings of a CodeableConcept, or none when it is not one. */
function codings(concept: unknown): Json[] {
  return isObject(concept) && Array.isArray(concept.coding) ? concept.coding.filter(isObject) : [];
}

function violation(code: RejectionCode, path: string, message: string): Violation {
  return { code, path, message: `${path} ${message}` };
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isReferenceTo(value: unknown, type: string): value is { reference: string } {
  if (!isObject(value) || typeof value.reference !== 'string') return false;
  return value.reference.startsWith(`${type}/`) && value.reference.length > type.length + 1;
}

function describe(value: unknown): string {
  return value === undefined ? 'nothing' : JSON.stringify(value);
}
