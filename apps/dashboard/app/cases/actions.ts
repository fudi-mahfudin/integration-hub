'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { recordsLeftAtSatusehat, type RecordLeft } from '@/src/cases/case-story';
import { MAPPING_KIND_LABEL } from '@/src/cases/mapping-fix';
import { caseIdSchema, HubError, MAPPING_KINDS, sourceIdSchema } from '@/src/hub/hub-client';
import { describeIssues } from '@/src/zod-issues';
import { dashboard } from '@/src/server';

/** What an operator action answered: an error to show, or done. */
export interface ActionResult {
  error: string | null;
  done: boolean;
}

const noteText = z.string().trim().max(2000, 'must be at most 2000 characters');

// The form's ids are the ones the page rendered from the hub; the hub checks them again.
const replayForm = z.object({ caseId: caseIdSchema });
const abandonForm = z.object({ caseId: caseIdSchema, note: noteText.min(1, 'is required: say why the case can never complete') });
const mappingForm = z.object({
  caseId: caseIdSchema,
  kind: z.enum(MAPPING_KINDS),
  localCode: z.string().min(1),
  source: sourceIdSchema,
  target: z.string().trim().min(1, 'is required'),
  mappingNote: z.string().trim().max(500, 'must be at most 500 characters'),
});

/** The operator-facing words for a hub refusal; the hub's own message for any other. */
function explain(e: unknown): string {
  if (!(e instanceof HubError)) throw e;
  switch (e.code) {
    case 'CASE_NOT_DEAD_LETTERED':
      return 'The case is no longer dead-lettered (another replay may have got there first). Reload to see it.';
    case 'CASE_NOT_ABANDONABLE':
      return 'Only a waiting or dead-lettered case can be abandoned, and this one no longer is. Reload to see it.';
    case 'VALIDATION_FAILED':
      return `The hub refused it: ${e.errors.map((f) => `${f.path} ${f.message}`).join('; ') || e.message}`;
    default:
      return e.message;
  }
}

/** The form's fields, or the message saying which one is wrong. */
function parseForm<T>(schema: z.ZodType<T>, form: FormData): { fields: T } | { error: string } {
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (parsed.success) return { fields: parsed.data };
  return { error: describeIssues(parsed.error) };
}

/** Runs `act` against the hub; on success, every screen reads the hub again (nav counts included). */
async function actOnHub(act: () => Promise<unknown>): Promise<ActionResult> {
  try {
    await act();
  } catch (e) {
    return { error: explain(e), done: false };
  }
  revalidatePath('/', 'layout');
  return { error: null, done: true };
}

/** Replays a dead-lettered case from its failed step. */
export async function replayCase(_previous: ActionResult, form: FormData): Promise<ActionResult> {
  const input = parseForm(replayForm, form);
  if ('error' in input) return { error: input.error, done: false };
  return actOnHub(() => dashboard().hub.replay(input.fields.caseId, null));
}

/** Abandons a waiting or dead-lettered case for good, with the operator's required note (ADR 0007). */
export async function abandonCase(_previous: ActionResult, form: FormData): Promise<ActionResult> {
  const input = parseForm(abandonForm, form);
  if ('error' in input) return { error: input.error, done: false };
  return actOnHub(() => dashboard().hub.abandon(input.fields.caseId, input.fields.note));
}

/** Sets the mapping a `MAPPING_MISSING` case lacks, then replays that case (#21). */
export async function saveMappingAndReplay(_previous: ActionResult, form: FormData): Promise<ActionResult> {
  const input = parseForm(mappingForm, form);
  if ('error' in input) return { error: input.error, done: false };
  const { caseId, kind, localCode, source, target, mappingNote } = input.fields;
  const { hub } = dashboard();
  return actOnHub(async () => {
    await hub.putMapping({ kind, localCode, source, target, note: mappingNote === '' ? null : mappingNote });
    await hub.replay(caseId, `${MAPPING_KIND_LABEL[kind]} mapping ${localCode} set from the dashboard`);
  });
}

/**
 * The records a case's completed steps left at SATUSEHAT, read when the
 * Abandon… modal opens on a screen that shows the case only as a list row.
 * Null when the hub knows no such case (or the id is not one).
 */
export async function readRecordsLeft(caseId: string): Promise<RecordLeft[] | null> {
  // The id comes from the browser: one the page rendered from the hub, checked again here.
  const parsed = caseIdSchema.safeParse(caseId);
  if (!parsed.success) return null;
  const view = await dashboard().hub.readCase(parsed.data);
  return view === null ? null : recordsLeftAtSatusehat(view);
}
