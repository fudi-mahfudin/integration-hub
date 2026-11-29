// The hub's PAYLOAD_INVALID rules for a visit's diagnosis Condition (#83,
// ADR 0009). Internal to the Validation module: callers go through
// `validateStepPayload`.
import type { OrganizationId } from '../auth/source-systems.js';
import { checkBusinessIdentifier, checkTime, describe, isObject, isReferenceTo, nonEmptyString, type Fail } from './payload-checks.js';

// Written out here, not imported from the builder in satusehat/resources.ts:
// the check must not trust the code it checks.
const CONDITION_SYSTEM_PREFIX = 'http://sys-ids.kemkes.go.id/condition/';
const ICD_10_SYSTEM = 'http://hl7.org/fhir/sid/icd-10';
const CLINICAL_SYSTEM = 'http://terminology.hl7.org/CodeSystem/condition-clinical';
const CATEGORY_SYSTEM = 'http://terminology.hl7.org/CodeSystem/condition-category';

/**
 * An encounter diagnosis: exactly one `condition/{org}` identifier of the
 * case's organization, a `condition-clinical` status, the
 * `encounter-diagnosis` category, exactly one ICD-10 coding with a code and
 * display, a Patient subject, an Encounter, and a `+00:00` `recordedDate`
 * not before the floor.
 */
export function checkCondition(body: unknown, organizationId: OrganizationId, fail: Fail): void {
  if (!isObject(body)) return fail('Condition', `must be a JSON object, got ${describe(body)}`);

  if (body.resourceType !== 'Condition') fail('Condition.resourceType', `must be "Condition", got ${describe(body.resourceType)}`);
  checkBusinessIdentifier(body.identifier, 'Condition.identifier', CONDITION_SYSTEM_PREFIX, organizationId, fail);
  if (!codings(body.clinicalStatus).some((c) => c.system === CLINICAL_SYSTEM && nonEmptyString(c.code))) {
    fail('Condition.clinicalStatus', `needs a coding under ${CLINICAL_SYSTEM}, got ${describe(body.clinicalStatus)}`);
  }
  const categories = Array.isArray(body.category) ? body.category : [];
  if (!categories.some((c) => codings(c).some((cc) => cc.system === CATEGORY_SYSTEM && cc.code === 'encounter-diagnosis'))) {
    fail('Condition.category', `needs the ${CATEGORY_SYSTEM} code "encounter-diagnosis", got ${describe(body.category)}`);
  }
  const icd = codings(body.code).filter((c) => c.system === ICD_10_SYSTEM);
  const [code] = icd;
  if (icd.length !== 1 || !code) fail('Condition.code', `needs exactly one coding under ${ICD_10_SYSTEM}, got ${describe(body.code)}`);
  else if (!nonEmptyString(code.code) || !nonEmptyString(code.display)) {
    fail('Condition.code', `the ICD-10 coding needs a code and a display, got ${describe(code)}`);
  }
  if (!isReferenceTo(body.subject, 'Patient')) fail('Condition.subject', `must reference "Patient/{ihs}", got ${describe(body.subject)}`);
  if (!isReferenceTo(body.encounter, 'Encounter')) fail('Condition.encounter', `must reference "Encounter/{id}", got ${describe(body.encounter)}`);
  if (body.recordedDate !== undefined) checkTime(body.recordedDate, 'Condition.recordedDate', fail);
}

/** The codings of a CodeableConcept, or none when it is not one. */
function codings(concept: unknown): Record<string, unknown>[] {
  return isObject(concept) && Array.isArray(concept.coding) ? concept.coding.filter(isObject) : [];
}
