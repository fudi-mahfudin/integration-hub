'use client';

import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import { age } from '@/src/cases/queues';
import { deadLetteredAt, type ClassGroup, type ReasonGroup } from '@/src/dead-letters/dead-letter-groups';
import type { CaseSummary, ReasonClass } from '@/src/hub/hub-client';
import { MAPPING_KIND_LABEL } from '@/src/cases/mapping-fix';
import { AbandonButton, ReplayButton } from '../cases/case-actions';
import { ReasonClassBadge, STEP_LABEL } from '../cases/labels';
import { replayDeadLetters, type BulkReplayResult } from './actions';

/** Each reason class's heading: what the operator does about it (#21). */
const CLASS_HEADING: Record<ReasonClass, string> = {
  replayable: 'Replayable: fix the cause outside the case, then replay',
  source_data: 'Source data: abandon is suggested',
};

/** How long a second click may confirm a bulk replay before the button reverts (#21). */
const CONFIRM_FOR_MS = 5_000;

/**
 * A button that acts only on a second click: the first arms it and shows
 * `confirmLabel`; it reverts on its own after 5s, or when `label` changes.
 */
function ConfirmButton({ label, confirmLabel, onConfirm, disabled }: { label: string; confirmLabel: string; onConfirm: () => void; disabled: boolean }) {
  const [armed, setArmed] = useState(false);
  // A changed label (the selection grew or shrank) asks for a fresh first click, so the confirm never shows a stale count.
  const [armedFor, setArmedFor] = useState(label);
  if (armedFor !== label) {
    setArmedFor(label);
    setArmed(false);
  }
  useEffect(() => {
    if (!armed) return;
    const revert = setTimeout(() => setArmed(false), CONFIRM_FOR_MS);
    return () => clearTimeout(revert);
  }, [armed]);
  return (
    <button
      type="button"
      className={armed ? 'danger-strong' : 'primary'}
      disabled={disabled}
      onClick={() => {
        if (!armed) return setArmed(true);
        setArmed(false);
        onConfirm();
      }}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

/** What a bulk replay did, in a sentence or two. */
function BulkOutcome({ result }: { result: BulkReplayResult }) {
  if ('error' in result) return <div className="err small">Nothing was replayed: {result.error}</div>;
  const { replayed, noLongerDeadLettered, failed } = result.outcome;
  return (
    <div className={`card small ${failed.length > 0 ? 'warn' : ''}`}>
      Replayed {replayed} {replayed === 1 ? 'case' : 'cases'}.
      {noLongerDeadLettered > 0 ? ` ${noLongerDeadLettered} no longer dead-lettered (replayed or abandoned meanwhile), left as they are.` : ''}
      {failed.length > 0 ? (
        <>
          {` ${failed.length} failed:`}
          <ul>
            {failed.map((f) => (
              <li key={f.caseId} className="mono">
                <Link href={`/cases?case=${encodeURIComponent(f.caseId)}`}>{f.caseId}</Link>: {f.error}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** A dead-lettered case's missing mapping, if any, as an operator reads it. */
function missingMappingText(c: CaseSummary): string | null {
  if (c.missingMapping === null) return null;
  return `missing ${MAPPING_KIND_LABEL[c.missingMapping.kind]} mapping ${c.missingMapping.localCode}`;
}

/**
 * The Dead-letter screen's groups with their actions (#21): per-case Replay
 * and Abandon…, "Replay all N" on replayable groups, and selection replay
 * from a sticky bar. Bulk replays go one case after another from the
 * dashboard's server.
 */
export function DeadLetterBoard({ classes, now }: { classes: ClassGroup[]; now: string }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<BulkReplayResult | null>(null);
  const [replaying, startReplay] = useTransition();

  const shown = classes.flatMap((cls) => cls.groups.flatMap((g) => g.cases.map((c) => ({ caseId: c.caseId, reasonClass: cls.reasonClass }))));
  // A case replayed or abandoned since it was picked is no longer shown, so no longer selected.
  const selected = shown.filter((c) => picked.has(c.caseId));
  const sourceDataSelected = selected.filter((c) => c.reasonClass === 'source_data').length;
  const since = (iso: string) => age(Date.parse(now) - Date.parse(iso));

  const toggle = (caseIds: string[], on: boolean) =>
    setPicked((before) => {
      const after = new Set(before);
      for (const id of caseIds) {
        if (on) after.add(id);
        else after.delete(id);
      }
      return after;
    });

  const replay = (caseIds: string[], groupReason: string | null) =>
    startReplay(async () => {
      const answer = await replayDeadLetters({ caseIds, groupReason });
      setResult(answer);
      if ('outcome' in answer) toggle(caseIds, false);
    });

  const groupHeader = (g: ReasonGroup) => {
    const ids = g.cases.map((c) => c.caseId);
    const allPicked = ids.every((id) => picked.has(id));
    return (
      <div className="row group-head">
        <input type="checkbox" aria-label={`select every ${g.reason} case`} checked={allPicked} onChange={(e) => toggle(ids, e.target.checked)} />
        <code className="grow">
          <b>{g.reason}</b>
        </code>
        <span>
          {g.count} {g.count === 1 ? 'case' : 'cases'}
        </span>
        <span className="mut small">oldest {since(g.oldestSince)}</span>
        {g.reasonClass === 'replayable' ? (
          <ConfirmButton label={`Replay all ${g.count}`} confirmLabel={`Confirm: replay ${g.count}?`} disabled={replaying} onConfirm={() => replay(ids, g.reason)} />
        ) : null}
      </div>
    );
  };

  return (
    <>
      {result ? <BulkOutcome result={result} /> : null}
      {classes.map((cls) => (
        <section key={cls.reasonClass} className="dl-class">
          <h3>
            <ReasonClassBadge reasonClass={cls.reasonClass} /> {CLASS_HEADING[cls.reasonClass]}
          </h3>
          {cls.groups.map((g) => (
            <div key={g.reason} className="card dl-group">
              {groupHeader(g)}
              <table>
                <tbody>
                  {g.cases.map((c) => (
                    <tr key={c.caseId}>
                      <td className="check">
                        <input type="checkbox" aria-label={`select ${c.visitId}`} checked={picked.has(c.caseId)} onChange={(e) => toggle([c.caseId], e.target.checked)} />
                      </td>
                      <td>
                        <Link href={`/cases?case=${encodeURIComponent(c.caseId)}`} className="mono">
                          {c.visitId}
                        </Link>
                      </td>
                      <td>{c.source}</td>
                      <td>{c.currentStep === null ? '—' : STEP_LABEL[c.currentStep]}</td>
                      <td className="mut">{since(deadLetteredAt(c))}</td>
                      <td className="amber small">{missingMappingText(c)}</td>
                      <td className="actions">
                        <ReplayButton caseId={c.caseId} />
                        <AbandonButton caseId={c.caseId} suggested={cls.reasonClass === 'source_data'} recordsLeft={null} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      ))}
      {selected.length > 0 ? (
        <div className="selection-bar">
          <b>{selected.length} selected</b>
          <ConfirmButton
            label={`Replay selected (${selected.length})`}
            confirmLabel={`Confirm: replay ${selected.length}?`}
            disabled={replaying}
            onConfirm={() =>
              replay(
                selected.map((c) => c.caseId),
                null,
              )
            }
          />
          <button type="button" onClick={() => setPicked(new Set())}>
            Clear
          </button>
          {replaying ? <span className="mut">Replaying one case after another…</span> : null}
          {sourceDataSelected > 0 ? (
            <span className="amber small">
              {sourceDataSelected} selected {sourceDataSelected === 1 ? 'case has' : 'cases have'} a source data reason: replayed unchanged,{' '}
              {sourceDataSelected === 1 ? 'it is' : 'they are'} likely to dead-letter again.
            </span>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
