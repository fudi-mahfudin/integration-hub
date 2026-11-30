// The live check's four fixed fictional cases (#18): what each sends to the
// hub, and what it must leave at the sandbox.
import type { LiveSeed } from './config.js';
import type { SourceEvent } from './hub-api.js';

/** A live case's name, as `docs/live-checks.md` records it. */
export type CaseName = 'L1' | 'L2' | 'L3' | 'L4';

/** The hub's steps, in order. */
export const STEPS = ['create_visit', 'submit_prescription', 'submit_dispense', 'record_diagnosis', 'update_visit'] as const;
/** One of the hub's steps. */
export type StepName = (typeof STEPS)[number];

/** The dummies' IHS numbers, resolved at the sandbox at start-up. */
export interface Identities {
  /** Each case's patient; L3 is L1's. */
  patients: Record<'L1' | 'L2' | 'L4', string>;
  /** The prescriber: a dummy practitioner who is not a pharmacist. */
  prescriber: string;
  /** The dispenser: the dummy pharmacist, named by IHS number (#86, #98). */
  pharmacist: string;
}

/** What a case's records at the sandbox must hold. */
export interface Expected {
  /** The case's patient's IHS number, on every record. */
  patientIhsNumber: string;
  /** How create visit must have found the patient (its lookup method). */
  patientLookup: 'nik' | 'name_birth_date_gender';
  /** On the Encounter's participant and the MedicationRequest's requester. */
  prescriberIhsNumber: string;
  /** On the MedicationDispense's performer. */
  pharmacistIhsNumber: string;
  /** KFA 92 or 93 on the MedicationRequest. */
  prescribedKfaCode: string;
  /** KFA 93 on the MedicationDispense. */
  dispensedKfaCode: string;
  /** Whether the MedicationDispense must say substitution, type `G`. */
  substitution: boolean;
}

/** One live case, as this run sends it. */
export interface LiveCase {
  name: CaseName;
  /** The milestone the case applies from (M1-M3). */
  milestone: 'M1' | 'M2';
  /** What the case is, e.g. `happy path`. */
  title: string;
  /** `LIVE-<runId>-<case>`; L3 sends L1's again, on purpose. */
  visitId: string;
  /** The steps the case delivers and checks; a hub without one of them can't run it, so it is skipped. */
  steps: readonly StepName[];
  /** In send order. */
  events: SourceEvent[];
  expected: Expected;
}

/** A mapping the run's hub needs: our sandbox Location, and the local drug codes of the cases' KFA products. */
export interface Mapping {
  kind: 'drugs' | 'locations';
  localCode: string;
  target: { kfaCode: string } | { locationId: string };
}

/** The local location code every live visit is at. */
const LOCATION_CODE = 'LIVE-POLI';
/** The local drug codes of each case's products; L4 is dispensed as L1. */
const DRUG_CODES = { L1: { prescribed: 'LIVE-L1-RX', dispensed: 'LIVE-L1-DISP' }, L2: { prescribed: 'LIVE-L2-RX', dispensed: 'LIVE-L2-DISP' } } as const;

/** The mappings the hub needs before any live case is sent. */
export function liveMappings(seed: LiveSeed): Mapping[] {
  const { l1, l2 } = seed.liveCheck;
  return [
    { kind: 'locations', localCode: LOCATION_CODE, target: { locationId: seed.locationId } },
    { kind: 'drugs', localCode: DRUG_CODES.L1.prescribed, target: { kfaCode: l1.prescribedKfaCode } },
    { kind: 'drugs', localCode: DRUG_CODES.L1.dispensed, target: { kfaCode: l1.dispensedKfaCode } },
    { kind: 'drugs', localCode: DRUG_CODES.L2.prescribed, target: { kfaCode: l2.prescribedKfaCode } },
    { kind: 'drugs', localCode: DRUG_CODES.L2.dispensed, target: { kfaCode: l2.dispensedKfaCode } },
  ];
}

const MINUTE = 60_000;

/**
 * The four cases of run `runId`, their visits starting three hours before
 * `startedAt` in WIB (+07:00):
 * - L1 happy path: a 92 prescribed, a 93 derived from it dispensed;
 * - L2 substitution: another 93 with the same active ingredients dispensed, type `G`;
 * - L3 search-then-create hit: L1's first three events again, into a fresh hub database;
 * - L4 patient fallback: no NIK, the patient found by name + birthDate + gender.
 */
export function liveCases(runId: string, seed: LiveSeed, identities: Identities, startedAt: Date): LiveCase[] {
  const { l1, l2, l4 } = seed.liveCheck;
  const visitStart = new Date(startedAt.getTime() - 3 * 60 * MINUTE);
  const visitId = (name: CaseName) => `LIVE-${runId}-${name}`;
  const people = { prescriberIhsNumber: identities.prescriber, pharmacistIhsNumber: identities.pharmacist };
  const l1Events = visitEvents({ visitId: visitId('L1'), patient: { nik: l1.patientNik }, seed, drugs: DRUG_CODES.L1, substitution: false, start: visitStart });

  return [
    {
      name: 'L1',
      milestone: 'M1',
      title: 'happy path',
      visitId: visitId('L1'),
      steps: STEPS,
      events: l1Events,
      expected: { ...people, patientIhsNumber: identities.patients.L1, patientLookup: 'nik', prescribedKfaCode: l1.prescribedKfaCode, dispensedKfaCode: l1.dispensedKfaCode, substitution: false },
    },
    {
      name: 'L2',
      milestone: 'M1',
      title: 'substitution',
      visitId: visitId('L2'),
      steps: STEPS,
      events: visitEvents({ visitId: visitId('L2'), patient: { nik: l2.patientNik }, seed, drugs: DRUG_CODES.L2, substitution: true, start: visitStart }),
      expected: { ...people, patientIhsNumber: identities.patients.L2, patientLookup: 'nik', prescribedKfaCode: l2.prescribedKfaCode, dispensedKfaCode: l2.dispensedKfaCode, substitution: true },
    },
    {
      name: 'L3',
      milestone: 'M2',
      title: 'search-then-create hit',
      visitId: visitId('L1'),
      // Not visit.finished: update visit would apply a second PUT to L1's Encounter (#18).
      steps: ['create_visit', 'submit_prescription', 'submit_dispense'],
      events: l1Events.slice(0, 3),
      expected: { ...people, patientIhsNumber: identities.patients.L1, patientLookup: 'nik', prescribedKfaCode: l1.prescribedKfaCode, dispensedKfaCode: l1.dispensedKfaCode, substitution: false },
    },
    {
      name: 'L4',
      milestone: 'M2',
      title: 'patient by name + birthDate + gender',
      visitId: visitId('L4'),
      steps: STEPS,
      events: visitEvents({
        visitId: visitId('L4'),
        patient: { name: l4.patient.name, birthDate: l4.patient.birthDate, gender: l4.patient.gender },
        seed,
        drugs: DRUG_CODES.L1,
        substitution: false,
        start: visitStart,
      }),
      expected: {
        ...people,
        patientIhsNumber: identities.patients.L4,
        patientLookup: 'name_birth_date_gender',
        prescribedKfaCode: l1.prescribedKfaCode,
        dispensedKfaCode: l1.dispensedKfaCode,
        substitution: false,
      },
    },
  ];
}

interface VisitPlan {
  visitId: string;
  patient: Record<string, string>;
  seed: LiveSeed;
  drugs: { prescribed: string; dispensed: string };
  substitution: boolean;
  start: Date;
}

/** A visit's four source events; the idempotency keys and the prescription number derive from the visit number. */
function visitEvents(v: VisitPlan): SourceEvent[] {
  const at = (minutes: number) => wib(new Date(v.start.getTime() + minutes * MINUTE));
  const prescriptionId = `${v.visitId}-RX`;
  const itemId = `${v.visitId}-RX-1`;
  const event = (type: string, minutes: number, data: Record<string, unknown>): SourceEvent => ({
    idempotencyKey: `${v.visitId}-${type}`,
    body: { type, visitId: v.visitId, occurredAt: at(minutes), data },
  });
  const expiry = `${v.start.getUTCFullYear() + 2}-01-31`;
  return [
    event('visit.started', 0, {
      patient: { ...v.patient, mrn: `MRN-${v.visitId}` },
      practitioner: { nik: v.seed.practitionerNik },
      encounterClass: 'AMB',
      locationCode: LOCATION_CODE,
      startedAt: at(0),
    }),
    event('prescription.written', 10, {
      prescriptionId,
      authoredAt: at(10),
      requester: { nik: v.seed.practitionerNik },
      items: [{ itemId, drugCode: v.drugs.prescribed, quantity: 10, dosage: { text: '3 x 1 tablet sesudah makan', timesPerDay: 3, doseAmount: 1, routeCode: 'O' } }],
    }),
    event('drug.dispensed', 30, {
      prescriptionId,
      itemId,
      drugCode: v.drugs.dispensed,
      quantity: 10,
      preparedAt: at(20),
      handedOverAt: at(30),
      pharmacist: { ihsNumber: v.seed.pharmacistIhsNumber },
      batch: { lot: 'LOT-LIVE', expiry },
      ...(v.substitution ? { substitution: { reasonCode: 'OS' } } : {}),
    }),
    event('visit.finished', 60, { finishedAt: at(60), diagnosis: { code: 'J00', display: 'Acute nasopharyngitis [common cold]' } }),
  ];
}

/** `date` in WIB, as a hospital in Jakarta writes it: `2026-11-30T08:04:05+07:00`. */
function wib(date: Date): string {
  return `${new Date(date.getTime() + 7 * 60 * MINUTE).toISOString().slice(0, 19)}+07:00`;
}
