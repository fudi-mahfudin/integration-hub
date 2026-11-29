import type { CaseStatus, ReasonClass, StepName } from '@/src/hub/hub-client';

/** Each step's name as an operator reads it (GLOSSARY.md). */
export const STEP_LABEL: Record<StepName, string> = {
  create_visit: 'Create visit',
  submit_prescription: 'Submit prescription',
  submit_dispense: 'Submit dispense',
  record_diagnosis: 'Record diagnosis',
  update_visit: 'Update visit',
};

/** An instant as `YYYY-MM-DD HH:mm:ss UTC`: the server renders it, so no browser time zone is guessed. */
export function time(iso: string): string {
  return `${iso.replace('T', ' ').slice(0, 19)} UTC`;
}

/** A case status as a coloured badge. */
export function StatusBadge({ status }: { status: CaseStatus }) {
  return <span className={`badge s-${status}`}>{status.replace('_', ' ')}</span>;
}

/** A dead-letter reason's class as a badge. */
export function ReasonClassBadge({ reasonClass }: { reasonClass: ReasonClass }) {
  return <span className={`badge cls-${reasonClass}`}>{reasonClass === 'replayable' ? 'replayable' : 'source data'}</span>;
}
