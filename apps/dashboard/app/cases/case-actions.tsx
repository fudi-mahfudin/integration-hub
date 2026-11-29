'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import type { RecordLeft } from '@/src/cases/case-story';
import { abandonCase, readRecordsLeft, replayCase, saveMappingAndReplay, type ActionResult } from './actions';

const NOT_RUN: ActionResult = { error: null, done: false };

function Outcome({ result }: { result: ActionResult }) {
  return result.error ? <div className="err small">{result.error}</div> : null;
}

/** Replay: shown only for a dead-lettered case. */
export function ReplayButton({ caseId }: { caseId: string }) {
  const [result, action, pending] = useActionState(replayCase, NOT_RUN);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="caseId" value={caseId} />
      <button type="submit" className="primary" disabled={pending}>
        {pending ? 'Replaying…' : 'Replay'}
      </button>
      <Outcome result={result} />
    </form>
  );
}

/** The records the modal lists: known, being read from the hub, or unreadable. */
type RecordsShown = { known: RecordLeft[] } | { reading: true } | { error: string };

/**
 * Abandon…: a modal that requires the note and lists the records left at
 * SATUSEHAT. `suggested` (a `source_data` reason) makes it the highlighted
 * action. `recordsLeft` null: the screen has only the case's list row, so the
 * records are read from the hub when the modal opens.
 */
export function AbandonButton({ caseId, suggested, recordsLeft }: { caseId: string; suggested: boolean; recordsLeft: RecordLeft[] | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, action, pending] = useActionState(abandonCase, NOT_RUN);
  const [read, setRead] = useState<RecordsShown>({ reading: true });
  const shown: RecordsShown = recordsLeft === null ? read : { known: recordsLeft };
  useEffect(() => {
    if (result.done) dialog.current?.close();
  }, [result]);
  const open = () => {
    dialog.current?.showModal();
    if (recordsLeft !== null) return;
    setRead({ reading: true });
    readRecordsLeft(caseId).then(
      (records) => setRead(records === null ? { error: 'The hub no longer knows this case. Reload to see it.' } : { known: records }),
      (e: unknown) => setRead({ error: `Could not read the case's records at SATUSEHAT: ${e instanceof Error ? e.message : String(e)}` }),
    );
  };
  return (
    <>
      <button type="button" className={suggested ? 'danger-strong' : 'danger'} onClick={open}>
        Abandon…
      </button>
      <dialog ref={dialog} className="modal">
        <form action={action}>
          <h2>Abandon this case?</h2>
          <p>
            Abandoning ends the case for good: nothing more is sent to SATUSEHAT for it, and further events for the visit are rejected with{' '}
            <code>CASE_ABANDONED</code>.
          </p>
          {'reading' in shown ? (
            <p className="mut">Reading which records the case left at SATUSEHAT…</p>
          ) : 'error' in shown ? (
            <div className="err small">{shown.error}</div>
          ) : shown.known.length > 0 ? (
            <>
              <p>These records stay at SATUSEHAT; cleaning them up is a hospital operations task:</p>
              <ul>
                {shown.known.map((r) => (
                  <li key={`${r.step}-${r.id}`} className="mono small">
                    {r.step}: {r.type}/{r.id}
                    {r.version === null ? '' : ` (version ${r.version})`}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mut">No step completed, so it leaves no record at SATUSEHAT.</p>
          )}
          <input type="hidden" name="caseId" value={caseId} />
          <label className="block">
            Note (required): why can this case never complete?
            <textarea name="note" required maxLength={2000} rows={3} />
          </label>
          <Outcome result={result} />
          <div className="row end">
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="danger-strong" disabled={pending || !('known' in shown)}>
              {pending ? 'Abandoning…' : 'Abandon case'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** The inline fix for `MAPPING_MISSING`: save the mapping, then replay this case. */
export function MappingFix(props: { caseId: string; source: string; kind: 'drugs' | 'locations'; localCode: string; othersMissingIt: number }) {
  const [result, action, pending] = useActionState(saveMappingAndReplay, NOT_RUN);
  const drug = props.kind === 'drugs';
  return (
    <form action={action} className="card warn">
      <b>Missing {drug ? 'drug' : 'location'} mapping</b> for <code>{props.localCode}</code> of source <code>{props.source}</code>
      <input type="hidden" name="caseId" value={props.caseId} />
      <input type="hidden" name="kind" value={props.kind} />
      <input type="hidden" name="localCode" value={props.localCode} />
      <input type="hidden" name="source" value={props.source} />
      <div className="row">
        <input
          name="target"
          required
          placeholder={drug ? 'KFA code (digits), e.g. 92000001' : 'SATUSEHAT Location id'}
          pattern={drug ? '\\d+' : undefined}
          className="grow"
        />
        <input name="mappingNote" placeholder="note (optional)" maxLength={500} className="grow" />
        <button type="submit" className="primary" disabled={pending}>
          {pending ? 'Saving…' : 'Save & replay'}
        </button>
      </div>
      {props.othersMissingIt > 0 ? (
        <p className="small">
          {props.othersMissingIt === 1 ? '1 other dead-lettered case of this source misses' : `${props.othersMissingIt} other dead-lettered cases of this source miss`} the
          same mapping. Saving it fixes them
          too; replay them from the <a href="/dead-letters">Dead-letter</a> screen.
        </p>
      ) : null}
      <Outcome result={result} />
    </form>
  );
}
