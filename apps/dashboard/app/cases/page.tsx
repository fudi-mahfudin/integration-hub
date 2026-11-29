import Link from 'next/link';
import { othersMissingTheSameMapping } from '@/src/cases/mapping-fix';
import { listLine, parseQueue, QUEUES, queueQueries, type Queue } from '@/src/cases/queues';
import { STEP_NAMES, type CaseSummary, type StepName } from '@/src/hub/hub-client';
import { dashboard } from '@/src/server';
import { CaseDetail } from './case-detail';
import { StatusBadge, STEP_LABEL } from './labels';

/** Every request reads the hub afresh: the screen shows cases as they are now. */
export const dynamic = 'force-dynamic';

/** Rows per page of the list. */
const PAGE = 50;

type SearchParams = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined): string | undefined => {
  const text = Array.isArray(value) ? value[0] : value;
  return text === undefined || text.trim() === '' ? undefined : text.trim();
};
const isStep = (value: string | undefined): value is StepName => STEP_NAMES.some((s) => s === value);

/** The Cases screen's state, as its URL holds it. */
interface CasesUrl {
  queue: Queue;
  step: StepName | undefined;
  source: string | undefined;
  visitId: string | undefined;
  cursor: string | undefined;
  caseId: string | undefined;
}

/** A link to the Cases screen with `change` applied to `url`; leaving the list's filters resets paging. */
function href(url: CasesUrl, change: Partial<CasesUrl>): string {
  const next = { ...url, ...change };
  const params = new URLSearchParams();
  if (next.queue !== 'all') params.set('queue', next.queue);
  if (next.step) params.set('step', next.step);
  if (next.source) params.set('source', next.source);
  if (next.visitId) params.set('visit', next.visitId);
  if (next.cursor) params.set('cursor', next.cursor);
  if (next.caseId) params.set('case', next.caseId);
  const query = params.toString();
  return query === '' ? '/cases' : `/cases?${query}`;
}

export default async function CasesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const step = one(params.step);
  const url: CasesUrl = {
    queue: parseQueue(one(params.queue)),
    step: isStep(step) ? step : undefined,
    source: one(params.source),
    visitId: one(params.visit),
    cursor: one(params.cursor),
    caseId: one(params.case),
  };
  const { hub, config } = dashboard();

  const queries = queueQueries(url.queue).map((q) => ({ ...q, step: url.step, source: url.source, visitId: url.visitId }));
  // A queue of two reads (Needs action) shows the first page of each; paging is for one read.
  const paged = queries.length === 1;
  const pages = await Promise.all(queries.map((q) => hub.listCases({ ...q, limit: PAGE, cursor: paged ? url.cursor : undefined })));
  const cases: CaseSummary[] = [];
  for (const c of pages.flatMap((p) => p.cases)) if (!cases.some((seen) => seen.caseId === c.caseId)) cases.push(c);
  const nextCursor = paged ? (pages[0]?.nextCursor ?? null) : null;
  const truncated = !paged && pages.some((p) => p.nextCursor !== null);

  const selectedId = url.caseId ?? cases[0]?.caseId;
  const view = selectedId === undefined ? null : await hub.readCase(selectedId);
  const othersMissingIt = view?.status === 'dead_lettered' ? await othersMissingTheSameMapping(hub, view) : 0;
  const now = new Date();
  const sources = [...new Set(cases.map((c) => c.source))].sort();

  return (
    <div className="split">
      <aside className="list">
        <div className="filters">
          <nav className="queues">
            {Object.entries(QUEUES).map(([queue, label]) => (
              <Link key={queue} href={href(url, { queue: parseQueue(queue), cursor: undefined, caseId: undefined })} className={url.queue === queue ? 'on' : ''}>
                {label}
              </Link>
            ))}
          </nav>
          <form action="/cases" className="filter-form">
            {url.queue === 'all' ? null : <input type="hidden" name="queue" value={url.queue} />}
            <div className="row">
              <select name="step" defaultValue={url.step ?? ''} className="grow">
                <option value="">any step</option>
                {STEP_NAMES.map((s) => (
                  <option key={s} value={s}>
                    {STEP_LABEL[s]}
                  </option>
                ))}
              </select>
              <input name="source" list="sources" placeholder="any source" defaultValue={url.source ?? ''} className="grow" />
              <datalist id="sources">
                {sources.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div className="row">
              <input name="visit" type="search" placeholder="visit number" defaultValue={url.visitId ?? ''} className="grow" />
              <button type="submit">Filter</button>
            </div>
          </form>
        </div>
        {cases.length === 0 ? <p className="mut pad">No case matches.</p> : null}
        {cases.map((c) => (
          <Link key={c.caseId} href={href(url, { caseId: c.caseId })} className={`item ${c.caseId === view?.caseId ? 'sel' : ''}`}>
            <div className="row">
              <b className="mono grow">{c.visitId}</b>
              <StatusBadge status={c.status} />
            </div>
            <div className="small mut">
              {listLine(c, now).map((part, i) => (
                <span key={i} className={part.startsWith('stalled') ? 'amber' : ''}>
                  {i > 0 ? ' · ' : ''}
                  {part}
                </span>
              ))}
            </div>
          </Link>
        ))}
        {nextCursor ? (
          <Link className="item more" href={href(url, { cursor: nextCursor, caseId: undefined })}>
            Older cases →
          </Link>
        ) : null}
        {truncated ? <p className="small mut pad">Showing the newest {PAGE} dead-lettered and the newest {PAGE} stalled cases. Narrow by step or source, or open the Stalled queue to page through stalled cases.</p> : null}
      </aside>
      <section className="detail">
        {view ? (
          <CaseDetail view={view} othersMissingIt={othersMissingIt} jaegerUiUrl={config.jaegerUiUrl} />
        ) : (
          <p className="mut">{selectedId === undefined ? 'Select a case.' : `The hub knows no case ${selectedId}.`}</p>
        )}
      </section>
    </div>
  );
}
