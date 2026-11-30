import type { CaseResult } from './check.js';
import type { ReconciliationRun } from './hub-api.js';

/**
 * The run's line in `docs/live-checks.md`: date, commit, portal version and
 * each case's outcome, in case order. No ids, values or response content (#4).
 */
export function renderLedgerLine(run: { date: string; gitSha: string; portalVersion: string; cases: readonly Pick<CaseResult, 'name' | 'outcome'>[] }): string {
  const outcomes = [...run.cases].sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.outcome);
  return `| ${run.date} | ${run.gitSha.slice(0, 7)} | ${run.portalVersion} | ${outcomes.join(' | ')} |`;
}

/**
 * The per-case report, written next to the raw traffic in the run's
 * git-ignored directory: it holds visit numbers, case ids and remote ids,
 * so it is never committed or shared.
 */
export function renderReport(run: { runId: string; outcome: string; portalVersion: string; gitSha: string; cases: readonly CaseResult[]; reconciliation: ReconciliationRun | null }): string {
  const lines = [
    `# Live check ${run.runId}`,
    '',
    `**${run.outcome}** at commit ${run.gitSha}, SATUSEHAT portal ${run.portalVersion}. Local only: never commit or share this file.`,
    '',
    '| Case | Applies from | Outcome | Hub status |',
    '|---|---|---|---|',
    ...run.cases.map((c) => `| ${c.name} ${c.title} | ${c.milestone} | ${c.outcome} | ${c.status ?? '-'} |`),
    '',
  ];
  for (const c of run.cases) {
    lines.push(`## ${c.name} ${c.title}: ${c.outcome}`, '', `- visit: ${c.visitId}`, `- case: ${c.caseId ?? '-'}`);
    for (const [step, attempts] of Object.entries(c.attempts)) {
      lines.push(`- ${step}: ${attempts} attempt(s), remote ${c.remoteIds[step as keyof CaseResult['remoteIds']] ?? '-'}`); // keys of `attempts` are step names
    }
    for (const problem of c.problems) lines.push(`- fail: ${problem}`);
    for (const reason of c.reasons) lines.push(`- ${c.outcome === 'skipped' ? 'skipped' : 'unchecked'}: ${reason}`);
    lines.push('');
  }
  const r = run.reconciliation;
  lines.push('## Reconciliation', '', r ? `Run ${r.runId}: ${r.status}; ${r.counts.cases} cases, ${r.counts.clean} clean, ${r.counts.divergent} divergent, ${r.counts.skipped} skipped, ${r.counts.unchecked} unchecked.` : 'Not run.', '');
  return lines.join('\n');
}
