// Publishing official runs: the results index and the README's big run
// section. Only official runs are ever listed or published, pass or fail.
import { z } from 'zod';

/** The repository, for links in the report and the README. */
export const REPO = 'https://github.com/fudi-mahfudin/integration-hub';

/**
 * What the index and the README show of one run: the `summary` of its
 * `report.json`, parsed with this schema when publishing reads it back.
 */
export const indexedRunSchema = z.object({
  /** Its directory under `results/bigrun/`, `<YYYY-MM-DD>-<shortsha>`. */
  dir: z.string(),
  kind: z.enum(['official', 'ci', 'unofficial']),
  verdict: z.enum(['PASS', 'FAIL']),
  gitSha: z.string(),
  startedAt: z.string(),
  headline: z.object({
    events: z.number(),
    completedCases: z.number(),
    totalSeconds: z.number(),
    acceptedEventsPerSecond: z.number(),
    ingestP95Ms: z.number().nullable(),
    endToEndP95Seconds: z.number().nullable(),
    realizedReadFaultRate: z.number(),
    realizedWriteFaultRate: z.number(),
  }),
  /** One line: CPU, cores, RAM, OS, Docker, Node. */
  environment: z.string(),
});

/** What the index and the README show of one run. */
export type IndexedRun = z.infer<typeof indexedRunSchema>;

/** Thrown when a run can't be published. */
export class PublishError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PublishError';
  }
}

const START = '<!-- bigrun:start -->';
const END = '<!-- bigrun:end -->';

/** A run's start (ISO 8601) as an index and the README show it: `2026-11-27 01:00`, UTC. */
export const startedAtMinute = (startedAt: string) => startedAt.slice(0, 16).replace('T', ' ');

/** Throws {@link PublishError} unless the run is official: only official runs are ever listed or published. */
export function requireOfficial(run: { dir: string; kind: string }): void {
  if (run.kind !== 'official') throw new PublishError(`only official runs are published, and ${run.dir} is a ${run.kind} run`);
}

/** The README with the text between the `start` and `end` markers replaced by `section`; nothing outside them changes. */
export function replaceSection(readme: string, markers: { start: string; end: string }, section: string): string {
  const start = readme.indexOf(markers.start);
  const end = readme.indexOf(markers.end);
  if (start === -1 || end === -1 || end < start) throw new PublishError(`the README needs a ${markers.start} … ${markers.end} section to publish into`);
  return `${readme.slice(0, start + markers.start.length)}\n${section}\n${readme.slice(end)}`;
}

/**
 * An index (`header`, then one row per run) with `row` added for the run in
 * `dir`, newest first by its Started (UTC) column, the third, then by
 * directory name; a rerun of a directory replaces its row. Not by directory
 * name alone: two runs of one day would be ordered by their commits (#52).
 */
export function indexWithRow(index: string | null, header: readonly string[], dir: string, row: string): string {
  const rows = (index ?? '').split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Run ') && !line.startsWith(`| ${dir} |`));
  const sortKey = (line: string) => {
    const cells = line.split('|');
    return `${cells[3]?.trim() ?? ''} ${cells[1]?.trim() ?? ''}`;
  };
  const sorted = [row, ...rows].toSorted((a, b) => sortKey(b).localeCompare(sortKey(a)));
  return `${[...header, ...sorted].join('\n')}\n`;
}
const INDEX_HEADER = [
  '# Big run results',
  '',
  'Every official run (`pnpm bigrun --official`), pass or fail, newest first. The commitments they are judged by: [`bigrun.commitments.json`](../../bigrun.commitments.json).',
  '',
  '| Run | Verdict | Started (UTC) | Git SHA | Events | Total |',
  '|---|---|---|---|---|---|',
];

/**
 * The README with the text between `<!-- bigrun:start -->` and
 * `<!-- bigrun:end -->` replaced by the run's summary: verdict, headline
 * numbers, environment, and links to its report, the index and the
 * commitments' history. Nothing outside the markers changes.
 */
export function publishSection(readme: string, run: IndexedRun): string {
  requireOfficial(run);
  const h = run.headline;
  const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`;
  const section = [
    `Latest official run: **${run.verdict}**, [\`${run.dir}\`](results/bigrun/${run.dir}/report.md), started ${startedAtMinute(run.startedAt)} UTC at \`${run.gitSha.slice(0, 7)}\`.`,
    '',
    '| | |',
    '|---|---|',
    `| Events sent | ${h.events.toLocaleString('en-US')} |`,
    `| Cases completed | ${h.completedCases.toLocaleString('en-US')} |`,
    `| Total duration | ${(h.totalSeconds / 60).toFixed(1)} min |`,
    `| Accepted events/s | ${h.acceptedEventsPerSecond.toFixed(1)} |`,
    `| Ingest p95 (client) | ${h.ingestP95Ms === null ? 'n/a' : `${Math.round(h.ingestP95Ms)} ms`} |`,
    `| End-to-end per case p95 | ${h.endToEndP95Seconds === null ? 'n/a' : `${h.endToEndP95Seconds.toFixed(1)} s`} |`,
    `| Realized fault rate, reads / writes | ${percent(h.realizedReadFaultRate)} / ${percent(h.realizedWriteFaultRate)} |`,
    '',
    `Environment: ${run.environment}.`,
    '',
    `Every official run: [results/bigrun/INDEX.md](results/bigrun/INDEX.md). The commitments and their history: [history of \`bigrun.commitments.json\`](${REPO}/commits/main/bigrun.commitments.json).`,
  ].join('\n');
  return replaceSection(readme, { start: START, end: END }, section);
}

/** The index (`results/bigrun/INDEX.md`, or null when there is none yet) with the run listed, newest first; a rerun of a directory replaces its row. */
export function updateIndex(index: string | null, run: IndexedRun): string {
  requireOfficial(run);
  const row = `| ${run.dir} | [${run.verdict}](${run.dir}/report.md) | ${startedAtMinute(run.startedAt)} | \`${run.gitSha.slice(0, 7)}\` | ${run.headline.events.toLocaleString('en-US')} | ${(run.headline.totalSeconds / 60).toFixed(1)} min |`;
  return indexWithRow(index, INDEX_HEADER, run.dir, row);
}
