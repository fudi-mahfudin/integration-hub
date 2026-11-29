import { z } from 'zod';
import type { AcceptedEvent } from '../cases/record-event.js';
import { EVENT_TYPES, type EventType, type PrescriptionId, type PrescriptionItemId, type VisitId } from '../cases/case-model.js';
import type { Brand } from '../brand.js';
import { PRACTITIONER_IHS_NUMBER_SHAPE } from '../observability/redaction.js';
import type { IhsNumber } from '../satusehat/client.js';
import { Problem, type FieldError } from '../http/problem.js';
import type { RequestBody } from './fingerprint.js';
import { DATE_FLOOR, DATE_FLOOR_DAY, isCalendarDate, parseSourceTime } from './source-time.js';

/** The per-field codes of `VALIDATION_FAILED` this schema reports (#9). */
type FieldCode = 'REQUIRED' | 'INVALID_FORMAT' | 'TIME_OFFSET_MISSING' | 'DATE_BEFORE_FLOOR' | 'BATCH_INCOMPLETE' | 'INVALID_SUBSTITUTION_REASON';

const NIK = /^\d{16}$/;

/** A practitioner's IHS number, in exactly the shapes log redaction scrubs (#98). */
const PRACTITIONER_IHS_NUMBER = new RegExp(`^(?:${PRACTITIONER_IHS_NUMBER_SHAPE})$`);

/** Builds a custom issue carrying one of our field codes in `params.code`. */
function issue(code: FieldCode, message: string): z.core.$ZodRawIssue {
  return { code: 'custom', params: { code }, message, path: [], input: undefined };
}

const text = (max: number) => z.string().min(1, 'must not be empty').max(max, `must be at most ${max} characters`);

/** A source time: explicit offset required; optionally not before the date floor. */
const sourceTime = (opts: { floor: boolean }) =>
  z.string().superRefine((value, ctx) => {
    const parsed = parseSourceTime(value);
    if (!parsed.ok) {
      ctx.addIssue(
        parsed.reason === 'offset_missing'
          ? issue('TIME_OFFSET_MISSING', 'must carry an explicit offset, e.g. 2026-03-02T08:00:00+07:00')
          : issue('INVALID_FORMAT', 'must be an ISO 8601 date-time with an offset, e.g. 2026-03-02T08:00:00+07:00'),
      );
    } else if (opts.floor && parsed.instant < DATE_FLOOR) {
      ctx.addIssue(issue('DATE_BEFORE_FLOOR', 'must not be before 2014-06-03T00:00:00+00:00 (compared in UTC)'));
    }
  });

/** A national ID number (Nomor Induk Kependudukan): 16 digits. Personal data: never logged, and never a cache key on its own (#47). */
export type Nik = Brand<string, 'Nik'>;

// Branded once its 16 digits are checked.
const nik = z.string().regex(NIK, 'must be 16 digits').transform((value) => value as Nik);
const birthDate = z.string().refine(isCalendarDate, 'must be a calendar date written YYYY-MM-DD');
// Branded once its shape is checked.
const practitionerIhsNumber = z
  .string()
  .regex(PRACTITIONER_IHS_NUMBER, 'must be 11 digits starting with 1, or N followed by 8 digits')
  .transform((value) => value as IhsNumber);
const gender = z.enum(['male', 'female'], 'must be "male" or "female"');

/** Present fields only; their own formats are checked (and reported) separately. */
const has = (value: unknown) => value !== undefined && value !== null;

/** `patient`: one of `nik` | `motherNik` + `birthDate` | `name` + `birthDate` + `gender`, plus `mrn` (#6). */
const patient = z
  .object({
    nik: nik.optional(),
    motherNik: nik.optional(),
    name: text(200).optional(),
    birthDate: birthDate.optional(),
    gender: gender.optional(),
    mrn: text(64),
  })
  .superRefine(
    (p, ctx) => {
      const identified =
        has(p.nik) || (has(p.motherNik) && has(p.birthDate)) || (has(p.name) && has(p.birthDate) && has(p.gender));
      if (!identified) {
        ctx.addIssue(issue('REQUIRED', 'needs nik, or motherNik + birthDate, or name + birthDate + gender'));
      }
    },
    // Run even when a field is malformed, so every violation is reported at once.
    { when: () => true },
  );

/** A practitioner: `{ ihsNumber }`, `{ nik }` or `{ name, birthDate, gender }` (#6, #98). */
const practitioner = z
  .object({
    ihsNumber: practitionerIhsNumber.optional(),
    nik: nik.optional(),
    name: text(200).optional(),
    birthDate: birthDate.optional(),
    gender: gender.optional(),
  })
  .superRefine(
    (p, ctx) => {
      if (!has(p.ihsNumber) && !has(p.nik) && !(has(p.name) && has(p.birthDate) && has(p.gender))) {
        ctx.addIssue(issue('REQUIRED', 'needs ihsNumber, or nik, or name + birthDate + gender'));
      }
    },
    { when: () => true },
  );

const ENCOUNTER_CLASSES = ['AMB', 'IMP', 'EMER'] as const;

const visitStartedData = z.object({
  patient,
  practitioner,
  encounterClass: z.enum(ENCOUNTER_CLASSES, 'must be one of AMB, IMP, EMER'),
  locationCode: text(64),
  startedAt: sourceTime({ floor: true }),
});

const positive = z.number('must be a number').positive('must be greater than 0');

/** One drug item of a prescription (#6). */
const prescriptionItem = z.object({
  // Checked by text(64): this is where the source's item number becomes a PrescriptionItemId.
  itemId: text(64).transform((id) => id as PrescriptionItemId),
  drugCode: text(64),
  quantity: positive,
  dosage: z.object({
    text: text(500),
    timesPerDay: z.number('must be a number').int('must be a whole number').positive('must be greater than 0'),
    doseAmount: positive,
    routeCode: text(16),
  }),
});

/** `items` takes any length here; a count other than one is judged after the schema (`UNSUPPORTED_MULTI_ITEM`). */
const prescriptionWrittenData = z.object({
  // Checked by text(64): this is where the source's prescription number becomes a PrescriptionId.
  prescriptionId: text(64).transform((id) => id as PrescriptionId),
  authoredAt: sourceTime({ floor: true }),
  requester: practitioner,
  items: z.array(prescriptionItem, 'must be an array'),
});

/** Why a dispense is a substitution, as the source declares it (#9). */
const SUBSTITUTION_REASONS = ['OS', 'FP', 'DRUG_INTERACTION', 'PATIENT_CHOICE', 'PRESCRIPTION_ERROR'] as const;

/** A declared substitution's reason code. */
export type SubstitutionReason = (typeof SUBSTITUTION_REASONS)[number];

const isSubstitutionReason = (value: unknown): value is SubstitutionReason => (SUBSTITUTION_REASONS as readonly unknown[]).includes(value);

/** `substitution.reasonCode`: missing is REQUIRED; anything other than a known code is INVALID_SUBSTITUTION_REASON. */
const substitutionReason = z.unknown().transform((value, ctx): SubstitutionReason => {
  if (isSubstitutionReason(value)) return value;
  ctx.addIssue(
    value === undefined
      ? issue('REQUIRED', 'is required')
      : issue('INVALID_SUBSTITUTION_REASON', `must be one of ${SUBSTITUTION_REASONS.join(', ')}`),
  );
  return z.NEVER;
});

/** `batch.expiry`: a plain calendar date, never converted, not before the floor's date (#9). */
const expiryDate = z.string().superRefine((value, ctx) => {
  if (!isCalendarDate(value)) ctx.addIssue(issue('INVALID_FORMAT', 'must be a calendar date written YYYY-MM-DD'));
  // Both are YYYY-MM-DD, so they compare as strings.
  else if (value < DATE_FLOOR_DAY) ctx.addIssue(issue('DATE_BEFORE_FLOOR', `must not be before ${DATE_FLOOR_DAY}`));
});

/** `batch { lot, expiry }`: both or neither (#6); "neither" means no batch at all, so an empty one is incomplete too. */
const batch = z
  .object({ lot: text(64).optional(), expiry: expiryDate.optional() })
  .superRefine(
    (b, ctx) => {
      if (!has(b.lot) || !has(b.expiry)) ctx.addIssue(issue('BATCH_INCOMPLETE', 'needs both lot and expiry; send no batch when neither is known'));
    },
    { when: () => true },
  );

/** A dispense of the case's one prescription item (#6, #9). */
const drugDispensedData = z.object({
  // Checked by text(64), as for prescription.written.
  prescriptionId: text(64).transform((id) => id as PrescriptionId),
  itemId: text(64).transform((id) => id as PrescriptionItemId),
  drugCode: text(64),
  quantity: positive,
  preparedAt: sourceTime({ floor: true }),
  handedOverAt: sourceTime({ floor: true }),
  pharmacist: practitioner,
  batch: batch.optional(),
  substitution: z.object({ reasonCode: substitutionReason }).optional(),
});

/** An ICD-10 code as written: a capital letter, two digits, then optionally a dot and up to four more characters. */
const ICD_10_CODE = /^[A-Z]\d{2}(\.[0-9A-Z]{1,4})?$/;

/** An ICD-10 code, checked for shape only: whether it exists is SATUSEHAT's to say (ADR 0009). */
export type Icd10Code = Brand<string, 'Icd10Code'>;

/** The visit's principal diagnosis (#83, ADR 0009), recorded at SATUSEHAT as a Condition. */
const diagnosis = z.object({
  // Branded once its shape is checked.
  code: z.string().regex(ICD_10_CODE, 'must be an ICD-10 code such as J00 or A09.0').transform((code) => code as Icd10Code),
  display: text(250),
});

/** The end of a visit (#6) and its diagnosis (#83); `finishedAt` is checked against its start once both are recorded. */
const visitFinishedData = z.object({
  finishedAt: sourceTime({ floor: true }),
  diagnosis,
});

/** The event types ingest accepts, each with its `data` schema. */
const DATA_SCHEMAS = {
  'visit.started': visitStartedData,
  'prescription.written': prescriptionWrittenData,
  'drug.dispensed': drugDispensedData,
  'visit.finished': visitFinishedData,
} as const;

const ACCEPTED_TYPES = Object.keys(DATA_SCHEMAS) as (keyof typeof DATA_SCHEMAS)[]; // the keys of the object just above
const eventType = z.enum(ACCEPTED_TYPES, `must be one of ${ACCEPTED_TYPES.join(', ')}`);

/** The envelope `{ type, visitId, occurredAt, data }` (#6); `data` is checked against its type's schema separately. */
const envelope = z.object({
  type: eventType,
  visitId: text(64),
  occurredAt: sourceTime({ floor: false }),
  data: z.looseObject({}),
});

const visitStartedEnvelope = envelope.extend({ type: z.literal('visit.started'), data: visitStartedData });
const prescriptionWrittenEnvelope = envelope.extend({ type: z.literal('prescription.written'), data: prescriptionWrittenData });
const drugDispensedEnvelope = envelope.extend({ type: z.literal('drug.dispensed'), data: drugDispensedData });
/** As stored: a `visit.finished` recorded before #83 (migration 0014) has no diagnosis. */
const storedVisitFinishedEnvelope = envelope.extend({
  type: z.literal('visit.finished'),
  data: visitFinishedData.extend({ diagnosis: diagnosis.optional() }),
});

/**
 * Checks a request body against the source event schema and returns the event
 * to record. Reports every violation at once: the envelope's and, when its
 * `type` is known, its `data`'s.
 * @throws Problem `VALIDATION_FAILED` (422) with one `errors[]` entry per violation.
 * @throws Problem `UNSUPPORTED_MULTI_ITEM` (422) when a valid prescription does not have exactly one item (ADR 0004).
 */
export function parseEvent(body: RequestBody): AcceptedEvent {
  if (!body.json) {
    throw new Problem('VALIDATION_FAILED', [{ path: '', code: 'INVALID_FORMAT', message: 'the body must be JSON' }]);
  }
  const parsedEnvelope = envelope.safeParse(body.value);
  const issues = parsedEnvelope.success ? [] : [...parsedEnvelope.error.issues];
  const type = eventType.safeParse(valueAt(body.value, ['type']));
  const data = valueAt(body.value, ['data']);
  if (type.success && typeof data === 'object' && data !== null && !Array.isArray(data)) {
    const parsedData = DATA_SCHEMAS[type.data].safeParse(data);
    if (!parsedData.success) issues.push(...parsedData.error.issues.map((i) => ({ ...i, path: ['data', ...i.path] })));
  }
  if (!parsedEnvelope.success || issues.length > 0 || !type.success) {
    throw new Problem(
      'VALIDATION_FAILED',
      issues.map((i) => fieldError(i, body.value)),
    );
  }

  const occurredAt = parseSourceTime(parsedEnvelope.data.occurredAt);
  if (!occurredAt.ok) throw new Error(`occurredAt passed the schema but does not parse: ${occurredAt.reason}`);
  const accepted = {
    // The schema checked it: a non-empty visit number of at most 64 characters.
    visitId: parsedEnvelope.data.visitId as VisitId,
    occurredAt: occurredAt.instant,
    envelope: body.value,
  };
  if (type.data === 'visit.started') {
    return { ...accepted, type: 'visit.started', visitTime: sourceInstant(visitStartedData.parse(data).startedAt, 'startedAt'), prescriptionItem: null };
  }
  if (type.data === 'visit.finished') {
    return { ...accepted, type: 'visit.finished', visitTime: sourceInstant(visitFinishedData.parse(data).finishedAt, 'finishedAt'), prescriptionItem: null };
  }
  if (type.data === 'drug.dispensed') {
    const { prescriptionId, itemId } = drugDispensedData.parse(data);
    return { ...accepted, type: 'drug.dispensed', visitTime: null, prescriptionItem: { prescriptionId, itemId } };
  }

  const { prescriptionId, items } = prescriptionWrittenData.parse(data);
  const [item] = items;
  if (items.length !== 1 || !item) {
    throw new Problem('UNSUPPORTED_MULTI_ITEM', [
      { path: '/data/items', code: 'UNSUPPORTED_MULTI_ITEM', message: `must hold exactly one drug item, got ${items.length}` },
    ]);
  }
  return { ...accepted, type: 'prescription.written', visitTime: null, prescriptionItem: { prescriptionId, itemId: item.itemId } };
}

/** The instant of a source time the schema already accepted. */
function sourceInstant(value: string, field: string): Date {
  const parsed = parseSourceTime(value);
  if (!parsed.ok) throw new Error(`${field} passed the schema but does not parse: ${parsed.reason}`);
  return parsed.instant;
}

/** The event type a raw body names, when it is JSON whose `type` is one of the four: the ingest metrics' `event_type` label (#41). */
export function eventTypeOf(rawBody: string): EventType | undefined {
  let value: unknown;
  try {
    value = JSON.parse(rawBody);
  } catch {
    // Not JSON: it names no event type, and the schema rejects it.
    return undefined;
  }
  return z.enum(EVENT_TYPES).safeParse(valueAt(value, ['type'])).data;
}

/**
 * The visit and event type a body names, when both are readable as the
 * envelope defines them: the rejection log (#8) and an event's duplicate
 * count (#38) are keyed by them.
 */
export function visitEventOf(body: RequestBody): { visitId: VisitId; eventType: EventType } | undefined {
  if (!body.json) return undefined;
  const visitId = text(64).safeParse(valueAt(body.value, ['visitId']));
  const type = z.enum(EVENT_TYPES).safeParse(valueAt(body.value, ['type']));
  // Checked just above against the envelope's own visitId rule.
  return visitId.success && type.success ? { visitId: visitId.data as VisitId, eventType: type.data } : undefined;
}

function fieldError(i: z.core.$ZodIssue, input: unknown): FieldError {
  const path = pointer(i.path);
  if (i.code === 'custom') {
    const code: unknown = i.params?.code;
    return { path, code: typeof code === 'string' ? code : 'INVALID_FORMAT', message: i.message };
  }
  if (valueAt(input, i.path) === undefined) {
    return { path, code: 'REQUIRED', message: 'is required' };
  }
  return { path, code: 'INVALID_FORMAT', message: i.message };
}

/** RFC 6901 JSON Pointer of a zod path. */
function pointer(path: readonly PropertyKey[]): string {
  return path.map((p) => `/${String(p).replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');
}

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  let value = input;
  for (const key of path) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = Reflect.get(value, key);
  }
  return value;
}

/** How the source identifies a person: by NIK, or by name + birthDate + gender (#6). */
interface PersonFacts {
  nik?: Nik | undefined;
  name?: string | undefined;
  /** A calendar date `YYYY-MM-DD`. */
  birthDate?: string | undefined;
  gender?: 'male' | 'female' | undefined;
}

/**
 * How the source identifies a practitioner, requester or pharmacist: by IHS
 * number (#98), by NIK, or by name + birthDate + gender (#6).
 */
export interface PractitionerFacts extends PersonFacts {
  ihsNumber?: IhsNumber | undefined;
}

/** How the source identifies a patient: by NIK, mother's NIK + birthDate, or name + birthDate + gender (#6). */
export interface PatientFacts extends PersonFacts {
  motherNik?: Nik | undefined;
}

/** The fields of a recorded `visit.started` that the create visit step sends. */
export interface VisitStartedFacts {
  patient: PatientFacts;
  practitioner: PractitionerFacts;
  encounterClass: (typeof ENCOUNTER_CLASSES)[number];
  locationCode: string;
  startedAt: Date;
}

/**
 * Reads a recorded `visit.started` envelope back from storage. It passed this
 * schema at ingest, so a failure here means the stored row was changed.
 */
export function readVisitStarted(storedEnvelope: unknown): VisitStartedFacts {
  const parsed = visitStartedEnvelope.safeParse(storedEnvelope);
  if (!parsed.success) {
    throw new Error(`a stored visit.started no longer matches its schema: ${parsed.error.issues.map((i) => pointer(i.path)).join(', ')}`);
  }
  const { patient, practitioner, encounterClass, locationCode, startedAt } = parsed.data.data;
  const started = parseSourceTime(startedAt);
  if (!started.ok) throw new Error(`a stored startedAt passed the schema but does not parse: ${started.reason}`);
  return { patient, practitioner, encounterClass, locationCode, startedAt: started.instant };
}

/** The fields of a recorded `prescription.written` that the submit prescription step sends. */
export interface PrescriptionWrittenFacts {
  prescriptionId: PrescriptionId;
  authoredAt: Date;
  requester: PractitionerFacts;
  item: z.infer<typeof prescriptionItem>;
}

/**
 * Reads a recorded `prescription.written` envelope back from storage. It
 * passed this schema and the one-item rule at ingest, so a failure here means
 * the stored row was changed.
 */
export function readPrescriptionWritten(storedEnvelope: unknown): PrescriptionWrittenFacts {
  const parsed = prescriptionWrittenEnvelope.safeParse(storedEnvelope);
  if (!parsed.success) {
    throw new Error(`a stored prescription.written no longer matches its schema: ${parsed.error.issues.map((i) => pointer(i.path)).join(', ')}`);
  }
  const { prescriptionId, authoredAt, requester, items } = parsed.data.data;
  const [item] = items;
  if (items.length !== 1 || !item) throw new Error(`a stored prescription.written has ${items.length} items, not the one ingest accepted`);
  const authored = parseSourceTime(authoredAt);
  if (!authored.ok) throw new Error(`a stored authoredAt passed the schema but does not parse: ${authored.reason}`);
  return { prescriptionId, authoredAt: authored.instant, requester, item };
}

/** The fields of a recorded `drug.dispensed` that the submit dispense step sends. */
export interface DrugDispensedFacts {
  /** The prescription this dispense fills; ingest checked it against the case's prescription. */
  prescriptionId: PrescriptionId;
  /** The prescription item it fills. */
  itemId: PrescriptionItemId;
  /** The local code of the product handed over. */
  drugCode: string;
  /** How much was handed over, in the dispensed product's dose form. */
  quantity: number;
  preparedAt: Date;
  handedOverAt: Date;
  /** How to find the pharmacist's IHS number. */
  pharmacist: PractitionerFacts;
  /** The batch handed over; null when the source sent none. `expiry` stays a plain date. */
  batch: { lot: string; expiry: string } | null;
  /** The source's substitution declaration; null when it declared none. */
  substitution: { reasonCode: SubstitutionReason } | null;
}

/**
 * Reads a recorded `drug.dispensed` envelope back from storage. It passed this
 * schema at ingest, so a failure here means the stored row was changed.
 */
export function readDrugDispensed(storedEnvelope: unknown): DrugDispensedFacts {
  const parsed = drugDispensedEnvelope.safeParse(storedEnvelope);
  if (!parsed.success) {
    throw new Error(`a stored drug.dispensed no longer matches its schema: ${parsed.error.issues.map((i) => pointer(i.path)).join(', ')}`);
  }
  const { prescriptionId, itemId, drugCode, quantity, preparedAt, handedOverAt, pharmacist, batch, substitution } = parsed.data.data;
  const prepared = parseSourceTime(preparedAt);
  if (!prepared.ok) throw new Error(`a stored preparedAt passed the schema but does not parse: ${prepared.reason}`);
  const handedOver = parseSourceTime(handedOverAt);
  if (!handedOver.ok) throw new Error(`a stored handedOverAt passed the schema but does not parse: ${handedOver.reason}`);
  const { lot, expiry } = batch ?? {};
  return {
    prescriptionId,
    itemId,
    drugCode,
    quantity,
    preparedAt: prepared.instant,
    handedOverAt: handedOver.instant,
    pharmacist,
    // The schema takes lot and expiry both or neither.
    batch: lot !== undefined && expiry !== undefined ? { lot, expiry } : null,
    substitution: substitution ?? null,
  };
}

/** A visit's principal diagnosis, as the source system sent it (#83). */
export interface Diagnosis {
  code: Icd10Code;
  display: string;
}

/** The fields of a recorded `visit.finished` that record diagnosis and update visit send. */
export interface VisitFinishedFacts {
  finishedAt: Date;
  /** Null only for a `visit.finished` recorded before diagnoses were required (migration 0014, ADR 0009). */
  diagnosis: Diagnosis | null;
}

/**
 * Reads a recorded `visit.finished` envelope back from storage. It passed this
 * schema at ingest, so a failure here means the stored row was changed.
 */
export function readVisitFinished(storedEnvelope: unknown): VisitFinishedFacts {
  const parsed = storedVisitFinishedEnvelope.safeParse(storedEnvelope);
  if (!parsed.success) {
    throw new Error(`a stored visit.finished no longer matches its schema: ${parsed.error.issues.map((i) => pointer(i.path)).join(', ')}`);
  }
  const { finishedAt, diagnosis: sent } = parsed.data.data;
  return { finishedAt: sourceInstant(finishedAt, 'a stored finishedAt'), diagnosis: sent ?? null };
}
