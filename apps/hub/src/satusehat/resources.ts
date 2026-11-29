import type { OrganizationId } from '../auth/source-systems.js';
import type { PrescriptionItemId, RemoteIdentifier } from '../cases/case-model.js';
import type { Diagnosis, SubstitutionReason } from '../ingestion/event-schema.js';
import type { KfaDetails } from '../kfa/kfa-product.js';
import type { IhsNumber, LocationId, PrescriptionIdentifier, VisitIdentifier } from './client.js';
import { platformTime } from './platform-time.js';

/** A FHIR resource as the hub builds it, to be checked by the Validation module and then sent. */
export type FhirResource = Record<string, unknown>;

/** The `encounter/{org}` identifier system of an organization's visits. */
export const encounterSystem = (org: OrganizationId) => `http://sys-ids.kemkes.go.id/encounter/${org}`;

/** The `prescription/{org}` identifier system of an organization's prescriptions. */
export const prescriptionSystem = (org: OrganizationId) => `http://sys-ids.kemkes.go.id/prescription/${org}`;

/** The `condition/{org}` identifier system of an organization's visit diagnoses (ADR 0009). */
export const conditionSystem = (org: OrganizationId) => `http://sys-ids.kemkes.go.id/condition/${org}`;

/** The `prescription-item/{org}` identifier system of an organization's prescription items. */
const prescriptionItemSystem = (org: OrganizationId) => `http://sys-ids.kemkes.go.id/prescription-item/${org}`;

/** The `medication/{org}` identifier system of an organization's Medications. */
const medicationSystem = (org: OrganizationId) => `http://sys-ids.kemkes.go.id/medication/${org}`;

/** The coding system of KFA codes. */
export const KFA_SYSTEM = 'http://sys-ids.kemkes.go.id/kfa';

/** The coding system of ICD-10 codes. */
export const ICD_10_SYSTEM = 'http://hl7.org/fhir/sid/icd-10';

/** The coding system of KFA dose forms: `Medication.form` only, never a quantity (#84). */
const MEDICATION_FORM_SYSTEM = 'http://terminology.kemkes.go.id/CodeSystem/medication-form';

/** The coding system SATUSEHAT counts drug quantities in (rules 10348, 10349, 10050; #84). */
const ORDERABLE_DRUG_FORM_SYSTEM = 'http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm';

/**
 * The v3-orderableDrugForm code a product of each KFA dose form is counted in
 * (#84). SATUSEHAT publishes no mapping; these are the pairs its own examples
 * show (docs/research/satusehat-medication-quantity-and-type.md). A product of
 * any other dose form gets a quantity with no unit, which the Validation
 * module rejects before it is sent.
 */
const DRUG_FORM_OF_DOSE_FORM: Readonly<Record<string, string>> = { BS066: 'TAB', BS019: 'CAP' };

/** The contained Medication's type: non-compound, as every hub prescription item is one KFA product (rule 10031, #84). */
const NON_COMPOUND_EXTENSION = {
  url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType',
  valueCodeableConcept: {
    coding: [{ system: 'http://terminology.kemkes.go.id/CodeSystem/medication-type', code: 'NC', display: 'Non-compound' }],
  },
};

const CLASS_DISPLAY = { AMB: 'ambulatory', IMP: 'inpatient encounter', EMER: 'emergency' } as const;

/** The encounter classes a visit may have (#6). */
export type EncounterClass = 'AMB' | 'IMP' | 'EMER';

/** What a create-visit Encounter says about its visit. */
export interface VisitEncounter {
  identifier: VisitIdentifier;
  encounterClass: EncounterClass;
  patient: IhsNumber;
  practitioner: IhsNumber;
  location: LocationId;
  startedAt: Date;
}

/** The FHIR R4 Encounter of a visit that has just started. */
export function visitEncounterResource(e: VisitEncounter): FhirResource {
  const start = platformTime(e.startedAt);
  return {
    ...encounterBase(e, 'arrived'),
    period: { start },
    statusHistory: [{ status: 'arrived', period: { start } }],
  };
}

/** What a finished visit's Encounter says: the started visit, its record at SATUSEHAT, its end and its diagnosis. */
export interface FinishedVisitEncounter extends VisitEncounter {
  /** The Encounter create visit stored, which this one replaces. */
  encounter: RemoteIdentifier;
  finishedAt: Date;
  /** The Condition record diagnosis stored, and the diagnosis it records. */
  condition: RemoteIdentifier;
  diagnosis: Diagnosis;
}

/**
 * The FHIR R4 Encounter of a visit that has finished (#9): the same record
 * create visit sent, by its `id`, now `finished` with a `period.end`; its
 * history goes `arrived` until the end, then `finished`. Its one `diagnosis`
 * is the Condition record diagnosis stored, as the discharge diagnosis
 * (`DD`), rank 1: SATUSEHAT rejects a finished Encounter without one (rule
 * 10457, #83).
 */
export function finishedEncounterResource(e: FinishedVisitEncounter): FhirResource {
  const start = platformTime(e.startedAt);
  const end = platformTime(e.finishedAt);
  const { resourceType, ...rest } = encounterBase(e, 'finished');
  return {
    resourceType,
    id: e.encounter.id,
    ...rest,
    period: { start, end },
    statusHistory: [
      { status: 'arrived', period: { start, end } },
      { status: 'finished', period: { start: end, end } },
    ],
    diagnosis: [
      {
        condition: { reference: `Condition/${e.condition.id}`, display: e.diagnosis.display },
        use: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/diagnosis-role', code: 'DD', display: 'Discharge diagnosis' }] },
        rank: 1,
      },
    ],
  };
}

/** What a visit's diagnosis Condition says (ADR 0009). */
export interface VisitCondition {
  identifier: VisitIdentifier;
  /** The Encounter create visit stored. */
  encounter: RemoteIdentifier;
  /** The patient create visit pinned. */
  patient: IhsNumber;
  diagnosis: Diagnosis;
  /** The visit's `finishedAt`: when the diagnosis was recorded. */
  finishedAt: Date;
}

/**
 * The FHIR R4 Condition of a visit's principal diagnosis (#83): `active`, an
 * `encounter-diagnosis`, the ICD-10 code and display the source system sent,
 * on the visit's Encounter and patient, under the `condition/{org}`
 * identifier with the visit's number, so search-then-create finds it.
 */
export function visitConditionResource(c: VisitCondition): FhirResource {
  return {
    resourceType: 'Condition',
    identifier: [{ system: conditionSystem(c.identifier.organizationId), value: c.identifier.visitId }],
    clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active', display: 'Active' }] },
    category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'encounter-diagnosis', display: 'Encounter Diagnosis' }] }],
    code: { coding: [{ system: ICD_10_SYSTEM, code: c.diagnosis.code, display: c.diagnosis.display }] },
    subject: { reference: `Patient/${c.patient}` },
    encounter: { reference: `Encounter/${c.encounter.id}` },
    recordedDate: platformTime(c.finishedAt),
  };
}

/** The fields an Encounter of a visit has whatever its status, in the order they are sent. */
function encounterBase(e: VisitEncounter, status: 'arrived' | 'finished') {
  return {
    resourceType: 'Encounter',
    identifier: [{ system: encounterSystem(e.identifier.organizationId), value: e.identifier.visitId }],
    status,
    class: {
      system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
      code: e.encounterClass,
      display: CLASS_DISPLAY[e.encounterClass],
    },
    subject: { reference: `Patient/${e.patient}` },
    participant: [
      {
        type: [
          {
            coding: [
              { system: 'http://terminology.hl7.org/CodeSystem/v3-ParticipationType', code: 'ATND', display: 'attender' },
            ],
          },
        ],
        individual: { reference: `Practitioner/${e.practitioner}` },
      },
    ],
    location: [{ location: { reference: `Location/${e.location}` } }],
    serviceProvider: { reference: `Organization/${e.identifier.organizationId}` },
  };
}

/** What a prescription's MedicationRequest says: the one drug item, on the visit's Encounter. */
export interface PrescriptionRequest {
  identifier: PrescriptionIdentifier;
  itemId: PrescriptionItemId;
  /** The Encounter create visit stored. */
  encounter: RemoteIdentifier;
  /** The patient create visit pinned. */
  patient: IhsNumber;
  requester: IhsNumber;
  authoredAt: Date;
  /** The KFA details of the mapped drug code. */
  medication: KfaDetails;
  quantity: number;
  dosage: { text: string; timesPerDay: number; doseAmount: number; routeCode: string };
}

/**
 * The FHIR R4 MedicationRequest of a single-item prescription (#9): `completed`,
 * an `order` in the `community` category, substitution allowed, the drug as a
 * non-compound contained Medication coded by KFA, and quantities counted in
 * the drug form of its KFA dose form.
 */
export function prescriptionMedicationRequestResource(p: PrescriptionRequest): FhirResource {
  const org = p.identifier.organizationId;
  const { display } = p.medication;
  const unit = drugFormUnit(p.medication);
  return {
    resourceType: 'MedicationRequest',
    contained: [containedMedication(p.identifier, p.itemId, p.medication, null)],
    identifier: prescriptionIdentifiers(p.identifier, p.itemId),
    status: 'completed',
    intent: 'order',
    category: [
      {
        coding: [{ system: 'http://terminology.hl7.org/CodeSystem/medicationrequest-category', code: 'community', display: 'Community' }],
      },
    ],
    medicationReference: { reference: '#medication', display },
    subject: { reference: `Patient/${p.patient}` },
    encounter: { reference: `Encounter/${p.encounter.id}` },
    authoredOn: platformTime(p.authoredAt),
    requester: { reference: `Practitioner/${p.requester}` },
    dosageInstruction: [
      {
        sequence: 1,
        text: p.dosage.text,
        timing: { repeat: { frequency: p.dosage.timesPerDay, period: 1, periodUnit: 'd' } },
        route: { coding: [{ system: 'http://www.whocc.no/atc', code: p.dosage.routeCode }] },
        doseAndRate: [{ doseQuantity: { value: p.dosage.doseAmount, ...unit } }],
      },
    ],
    dispenseRequest: {
      quantity: { value: p.quantity, ...unit },
      performer: { reference: `Organization/${org}` },
    },
    substitution: { allowedBoolean: true },
  };
}

/** The quantity unit of a KFA product: the drug form of its dose form, when the hub knows one (#84). */
function drugFormUnit({ doseForm }: KfaDetails): { unit: string; system: string; code: string } | Record<string, never> {
  const drugForm = doseForm ? DRUG_FORM_OF_DOSE_FORM[doseForm.code] : undefined;
  return drugForm ? { unit: drugForm, system: ORDERABLE_DRUG_FORM_SYSTEM, code: drugForm } : {};
}

/** The `prescription/{org}` and `prescription-item/{org}` identifiers a prescription and its dispense both carry (#9). */
function prescriptionIdentifiers(identifier: PrescriptionIdentifier, itemId: PrescriptionItemId) {
  const org = identifier.organizationId;
  return [
    { system: prescriptionSystem(org), use: 'official', value: identifier.prescriptionId },
    { system: prescriptionItemSystem(org), use: 'official', value: itemId },
  ];
}

/** The contained Medication `#medication`: non-compound, coded by KFA, its form the KFA dose form, with its batch when one is known. */
function containedMedication(identifier: PrescriptionIdentifier, itemId: PrescriptionItemId, medication: KfaDetails, batch: Batch | null): FhirResource {
  const { product, display, doseForm } = medication;
  return {
    resourceType: 'Medication',
    id: 'medication',
    extension: [NON_COMPOUND_EXTENSION],
    identifier: [{ system: medicationSystem(identifier.organizationId), use: 'official', value: `${identifier.prescriptionId}-${itemId}` }],
    code: { coding: [{ system: KFA_SYSTEM, code: product.code, display }] },
    status: 'active',
    ...(doseForm ? { form: { coding: [{ system: MEDICATION_FORM_SYSTEM, code: doseForm.code, display: doseForm.display }] } } : {}),
    ...(batch ? { batch: { lotNumber: batch.lot, expirationDate: batch.expiry } } : {}),
  };
}

/** A batch handed over: its lot and its expiry, a plain `YYYY-MM-DD` date that is never converted (#9). */
export interface Batch {
  lot: string;
  expiry: string;
}

/** Where each source substitution reason goes in `substitution.reason` (#9). */
const SUBSTITUTION_REASON_CODING: Record<SubstitutionReason, { system: string; code: string }> = {
  OS: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActReason', code: 'OS' },
  FP: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActReason', code: 'FP' },
  DRUG_INTERACTION: { system: 'http://terminology.kemkes.go.id', code: 'TK000017' },
  PATIENT_CHOICE: { system: 'http://terminology.kemkes.go.id', code: 'TK000018' },
  PRESCRIPTION_ERROR: { system: 'http://snomed.info/sct', code: '661000124108' },
};

/** What a dispense's MedicationDispense says: the drug handed over for the case's one prescription item. */
export interface DispenseRecord {
  /** The prescription it fills: its MedicationDispense reuses the prescription's identifiers (#9). */
  identifier: PrescriptionIdentifier;
  /** The prescription item it fills: the `prescription-item/{org}` identifier's value. */
  itemId: PrescriptionItemId;
  /** The Encounter create visit stored. */
  encounter: RemoteIdentifier;
  /** The MedicationRequest submit prescription stored. */
  medicationRequest: RemoteIdentifier;
  /** The patient create visit pinned. */
  patient: IhsNumber;
  /** The pharmacist who dispensed: the performer, and responsible for a substitution. */
  pharmacist: IhsNumber;
  /** The KFA details of the dispensed drug code. */
  medication: KfaDetails;
  /** How much was handed over, counted in the dispensed product's dose form. */
  quantity: number;
  /** `whenPrepared`. */
  preparedAt: Date;
  /** `whenHandedOver`. */
  handedOverAt: Date;
  /** The batch handed over, on the contained Medication; null when the source sent none. */
  batch: Batch | null;
  /**
   * Null when the hub judged the dispense no substitution; otherwise the
   * source's reason and the requester submit prescription pinned. The reason
   * is null when the source declared none: that payload is built only so the
   * attempt log shows what the hub decided, and SUBSTITUTION_MISMATCH keeps
   * it from being sent.
   */
  substitution: { reasonCode: SubstitutionReason | null; requester: IhsNumber } | null;
}

/**
 * The FHIR R4 MedicationDispense of a single-item dispense (#9): `completed`,
 * authorized by the case's MedicationRequest, the drug as a contained
 * Medication coded by KFA with its batch, the quantity in the drug form of its dose form, and
 * the substitution: `{ wasSubstituted: false }` alone, or type `G` with the
 * mapped reason and the requester and pharmacist responsible.
 */
export function dispenseMedicationDispenseResource(d: DispenseRecord): FhirResource {
  const pharmacist = { reference: `Practitioner/${d.pharmacist}` };
  const substitution = d.substitution
    ? {
        wasSubstituted: true,
        type: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v3-substanceAdminSubstitution', code: 'G' }] },
        ...(d.substitution.reasonCode ? { reason: [{ coding: [SUBSTITUTION_REASON_CODING[d.substitution.reasonCode]] }] } : {}),
        responsibleParty: [{ reference: `Practitioner/${d.substitution.requester}` }, pharmacist],
      }
    : { wasSubstituted: false };
  return {
    resourceType: 'MedicationDispense',
    contained: [containedMedication(d.identifier, d.itemId, d.medication, d.batch)],
    identifier: prescriptionIdentifiers(d.identifier, d.itemId),
    status: 'completed',
    medicationReference: { reference: '#medication', display: d.medication.display },
    subject: { reference: `Patient/${d.patient}` },
    context: { reference: `Encounter/${d.encounter.id}` },
    performer: [{ actor: pharmacist }],
    authorizingPrescription: [{ reference: `MedicationRequest/${d.medicationRequest.id}` }],
    quantity: { value: d.quantity, ...drugFormUnit(d.medication) },
    whenPrepared: platformTime(d.preparedAt),
    whenHandedOver: platformTime(d.handedOverAt),
    substitution,
  };
}
