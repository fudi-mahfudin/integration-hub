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

/** The orderableDrugForm code a product of this KFA dose form is counted in; undefined when the mock knows none. */
export function drugFormOf(doseFormCode: string): string | undefined {
  return DRUG_FORM_OF_DOSE_FORM[doseFormCode];
}

/**
 * Whether a contained Medication says it is non-compound (`NC`) by the
 * MedicationType extension, the only type the mock takes: every product in
 * its catalogue is a single KFA product (rule 10031).
 */
export function isNonCompound(medication: Record<string, unknown>): boolean {
  const extensions = Array.isArray(medication.extension) ? medication.extension : [];
  return extensions.some((e: unknown) => {
    if (!isObject(e) || e.url !== MEDICATION_TYPE_URL || !isObject(e.valueCodeableConcept)) return false;
    const codings = Array.isArray(e.valueCodeableConcept.coding) ? e.valueCodeableConcept.coding : [];
    return codings.some((c: unknown) => isObject(c) && c.system === MEDICATION_TYPE_SYSTEM && c.code === 'NC');
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
