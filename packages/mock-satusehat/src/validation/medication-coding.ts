// What the mock's MedicationRequest and MedicationDispense validators both
// check about how a drug is coded (#84, docs/research/satusehat-medication-quantity-and-type.md).
// Shared by the mock's two validators only; the hub has its own (ADR 0006).

const MEDICATION_TYPE_URL = 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType';
const MEDICATION_TYPE_SYSTEM = 'http://terminology.kemkes.go.id/CodeSystem/medication-type';

/** The coding system SATUSEHAT counts drug quantities in (rules 10348, 10349, 10050). */
export const ORDERABLE_DRUG_FORM_SYSTEM = 'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm';
/** UCUM, which rule 10349 also takes for a dose quantity. */
export const UCUM_SYSTEM = 'http://unitsofmeasure.org';

/**
 * The v3-orderableDrugForm code a product of each KFA dose form is counted
 * in. No SATUSEHAT source maps one onto the other; these are the pairs the
 * official examples show (Tablet BS066 → TAB, Kapsul BS019 → CAP), which
 * cover every dose form in the world.
 */
const DRUG_FORM_OF_DOSE_FORM: Readonly<Record<string, string>> = { BS066: 'TAB', BS019: 'CAP' };

/**
 * What is wrong with how a drug quantity is counted, or undefined when
 * nothing is: it must be under v3-orderableDrugForm, in the drug form of the
 * product's KFA dose form when the product is known.
 */
export function drugFormQuantityProblem(quantity: Record<string, unknown>, doseFormCode: string | undefined): string | undefined {
  if (quantity.system !== ORDERABLE_DRUG_FORM_SYSTEM) return `must be counted under ${ORDERABLE_DRUG_FORM_SYSTEM}, got system ${describe(quantity.system)}`;
  if (doseFormCode === undefined) return undefined;
  const drugForm = DRUG_FORM_OF_DOSE_FORM[doseFormCode];
  if (drugForm === undefined) return `can't be counted: the product's dose form "${doseFormCode}" has no drug form the mock knows`;
  if (quantity.code !== drugForm) return `must be counted in the drug form "${drugForm}" of the product's dose form "${doseFormCode}", got ${describe(quantity.code)}`;
  return undefined;
}

/** What is wrong with a contained Medication's type, or undefined when it says it is non-compound (rule 10031). */
export function medicationTypeProblem(medication: Record<string, unknown>): string | undefined {
  return isNonCompound(medication) ? undefined : `needs the MedicationType extension with code "NC" (non-compound), got ${describe(medication.extension)}`;
}

/*
 * Whether a contained Medication says it is non-compound (`NC`) by the
 * MedicationType extension, the only type the mock takes: every product in
 * its catalogue is a single KFA product (rule 10031).
 */
function isNonCompound(medication: Record<string, unknown>): boolean {
  const extensions = Array.isArray(medication.extension) ? medication.extension : [];
  return extensions.some((e: unknown) => {
    if (!isObject(e) || e.url !== MEDICATION_TYPE_URL || !isObject(e.valueCodeableConcept)) return false;
    const codings = Array.isArray(e.valueCodeableConcept.coding) ? e.valueCodeableConcept.coding : [];
    return codings.some((c: unknown) => isObject(c) && c.system === MEDICATION_TYPE_SYSTEM && c.code === 'NC');
  });
}

function describe(value: unknown): string {
  return value === undefined ? 'nothing' : JSON.stringify(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
