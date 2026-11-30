import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { liveCases, liveMappings, type CaseName, type LiveCase, type StepName } from './cases.js';
import type { LiveSeed, SandboxAccess } from './config.js';
import { hubApi, type CaseId, type CaseView, type HubApi, type ReconciliationRun } from './hub-api.js';
import { recreateDatabase, startHub, type RunningHub } from './hub-processes.js';
import { judgeAtHub, judgeAtSandbox, remoteIds, type Judgement } from './judge.js';
import { startRecordingProxy, type RecordingProxy } from './recording-proxy.js';
import { renderLedgerLine, renderReport } from './report.js';
import { createSandboxReads, SandboxUnavailable } from './sandbox-reads.js';
import { resolveSeed } from './startup.js';

/**
 * The run crashed after it may have sent events. Its report and its run-log
 * line were still written, the cases it could not judge `inconclusive`;
 * `main` exits 4.
 */
export class LiveCheckCrashed extends Error {
  override name = 'LiveCheckCrashed';
}

/** How one case of a live check ended. */
export type CaseOutcome = 'pass' | 'fail' | 'skipped' | 'inconclusive';

/** One case's result. `problems` and `reasons` name steps, resources and fields, never values. */
export interface CaseResult {
  name: CaseName;
  /** The milestone the case applies from. */
  milestone: LiveCase['milestone'];
  /** What the case is, e.g. `happy path`. */
  title: string;
  outcome: CaseOutcome;
  /** Why it failed. */
  problems: string[];
  /** Why it was skipped or inconclusive. */
  reasons: string[];
  visitId: string;
  /** Its case at the hub, once an event was accepted. */
  caseId: CaseId | null;
  /** The case's status at the hub when waiting ended. */
  status: string | null;
  /** Attempts per step, as the hub counted them. */
  attempts: Partial<Record<StepName, number>>;
  /** The remote id each completed step stored. */
  remoteIds: Partial<Record<StepName, string>>;
}

/** The result of a live check: `fail` if any case failed, else `inconclusive` if any was, else `pass`. */
export interface LiveCheckResult {
  runId: string;
  outcome: 'pass' | 'fail' | 'inconclusive';
  cases: CaseResult[];
  /** The run's git-ignored directory: raw traffic, hub logs and the per-case report. */
  runDir: string;
  /** The line appended to `docs/live-checks.md`. */
  ledgerLine: string;
}

/** What one live check needs. */
export interface LiveCheckDeps {
  /** The sandbox's bases and credentials; the hub and the live check reach it through a recording proxy. */
  sandbox: SandboxAccess;
  /** The live seed: our Location, the dummies and each case's KFA products. */
  seed: LiveSeed;
  portalVersion: string;
  /** The commit the run was made from. */
  gitSha: string;
  /** A Postgres URL on the server the run's hub databases are created on. */
  postgresUrl: string;
  /** The Redis the run's hub and worker use. */
  redisUrl: string;
  /** The run's hub databases: `main` for L1, L2 and L4, and a fresh one for L3. Each is dropped and created empty. */
  databaseNames: { main: string; l3: string };
  /** The git-ignored directory the run's own directory goes under. */
  recordingsDir: string;
  /** The committed run log the run's line is appended to. */
  ledgerPath: string;
  /** When the run starts: its runId and the cases' visit times derive from it. */
  clock: () => Date;
  /** How long to wait for the cases to settle before what is unsettled is inconclusive. */
  settleTimeoutMs: number;
  /**
   * How long to wait for the sandbox's call quota to let calls through again,
   * before a read it answered 429 or a reconciliation it left unchecked is tried again.
   */
  quotaWaitMs: number;
  /** Receives a line of progress now and then; awaited. */
  report: (line: string) => void | Promise<void>;
}

const SOURCE_ID = 'live-check';
const POLL_INTERVAL_MS = 1_000;
/** How many times a reconciliation run that left cases unchecked is run again. */
const RECONCILIATION_RERUNS = 2;
/** Settled: nothing more happens to the case without an operator. */
const SETTLED = new Set(['completed', 'dead_lettered', 'abandoned']);

/**
 * Runs a live check (#49): resolves the live seed at the sandbox, delivers
 * L1, L2 and L4 through a hub on an empty database, reads every record back
 * and reconciles the three; then delivers L3 through a hub on another empty
 * database and confirms it found L1's records instead of creating any. All
 * traffic to the sandbox goes through a recording proxy. Writes the per-case
 * report next to the recordings and appends one value-free line to the ledger.
 */
export async function runLiveCheck(deps: LiveCheckDeps): Promise<LiveCheckResult> {
  const startedAt = deps.clock();
  const runId = startedAt.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const runDir = join(deps.recordingsDir, runId);
  await mkdir(runDir, { recursive: true });
  const proxy = await startRecordingProxy(deps.sandbox, join(runDir, 'traffic'));
  let results: CaseResult[] = [];
  let reconciliation: ReconciliationRun | null = null;
  let crash: unknown = null;
  let allCases: LiveCase[] = [];
  try {
    const reads = createSandboxReads({ ...deps.sandbox, ...proxy.urls }, deps.quotaWaitMs);
    await deps.report('resolving the live seed at the sandbox');
    let identities;
    try {
      identities = await resolveSeed(deps.seed, reads);
    } catch (err) {
      if (!(err instanceof SandboxUnavailable)) throw err;
      identities = null;
      results = unresolved(deps, runId, `the sandbox did not answer at start-up: ${err.message}`);
    }
    if (identities) {
      const cases = liveCases(runId, deps.seed, identities, startedAt);
      allCases = cases;
      // From here on events may be sent, so the run is recorded however it ends.
      try {
        const run = { deps, runDir, proxy, reads };
        const mainCases = cases.filter((c) => c.name !== 'L3');
        const delivered = await deliver(run, 'cases', deps.databaseNames.main, mainCases, async (api, views) => {
          proxy.phase('reconciliation');
          await deps.report('reconciling the cases');
          const caseIds = views.flatMap(({ view }) => (view ? [view.caseId as CaseId] : [])); // ids the hub gave
          reconciliation = await api.reconcile(caseIds);
          for (let rerun = 1; rerun <= RECONCILIATION_RERUNS && reconciliation.findings.some((f) => f.kind === 'unchecked'); rerun++) {
            // Most likely the sandbox's call quota (#49): wait it out and check again.
            await deps.report(`reconciliation left cases unchecked; running it again in ${Math.round(deps.quotaWaitMs / 1000)}s`);
            await sleep(deps.quotaWaitMs);
            reconciliation = await api.reconcile(caseIds);
          }
        });
        results = delivered.map(({ liveCase, view, judgement }) => resultOf(liveCase, view, judgement));
        applyReconciliation(results, reconciliation);

        const l3 = cases.find((c) => c.name === 'L3');
        const l1 = results.find((r) => r.name === 'L1');
        if (!l3 || !l1) throw new Error('the live cases must include L1 and L3');
        // L3 needs L1's records at the sandbox, not L1 fully checked: an L1 the hub completed without a problem will do.
        if (l1.problems.length > 0 || l1.status !== 'completed') {
          results.push(skippedResult(l3, 'L1 was not delivered without a problem, so its records are not there for L3 to find'));
        } else {
          const l3From = proxy.exchanges().length;
          const [l3Run] = await deliver(run, 'l3', deps.databaseNames.l3, [l3], async () => {});
          if (!l3Run) throw new Error('L3 must have been delivered');
          // Everything since L3's hub started, until it stopped; the live check's own reads are GETs.
          const sent = proxy.exchanges().slice(l3From).filter((e) => e.api === 'fhir' && e.method !== 'GET');
          if (sent.length > 0) l3Run.judgement.problems.push(`sent ${sent.length} FHIR write(s) to the sandbox, expected none (search-then-create should find L1’s records)`);
          const result = resultOf(l3, l3Run.view, l3Run.judgement);
          for (const step of l3.steps) {
            if (result.remoteIds[step] !== undefined && result.remoteIds[step] !== l1.remoteIds[step]) result.problems.push(`${step} stored another remote id than L1’s`);
          }
          results.push(finish(result));
        }
      } catch (err) {
        crash = err;
      }
    }
  } finally {
    await proxy.close();
  }

  if (crash !== null) {
    const reason = `the run crashed before this case was judged: ${crash instanceof Error ? crash.message : String(crash)}`;
    for (const liveCase of allCases.filter((c) => !results.some((r) => r.name === c.name))) results.push({ ...skippedResult(liveCase, reason), outcome: 'inconclusive' });
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  const outcome = results.some((r) => r.outcome === 'fail') ? 'fail' : results.some((r) => r.outcome === 'inconclusive') ? 'inconclusive' : 'pass';
  const ledgerLine = renderLedgerLine({ date: startedAt.toISOString().slice(0, 10), gitSha: deps.gitSha, portalVersion: deps.portalVersion, cases: results });
  await writeFile(join(runDir, 'report.md'), renderReport({ runId, outcome, portalVersion: deps.portalVersion, gitSha: deps.gitSha, cases: results, reconciliation }));
  await appendLedgerLine(deps.ledgerPath, ledgerLine);
  if (crash !== null) throw new LiveCheckCrashed(`the live check crashed after it may have sent events; its report and run-log line were written (${runDir})`, { cause: crash });
  return { runId, outcome, cases: results, runDir, ledgerLine };
}

interface Run {
  deps: LiveCheckDeps;
  runDir: string;
  proxy: RecordingProxy;
  reads: ReturnType<typeof createSandboxReads>;
}

interface Delivered {
  liveCase: LiveCase;
  view: CaseView | null;
  judgement: Judgement;
}

/**
 * Boots a hub on the empty database `databaseName`, maps the codes, sends
 * `cases`' events, waits for their steps to settle, judges each at the hub
 * and at the sandbox, runs `then` while the hub is still up, and stops it.
 */
async function deliver(run: Run, phase: 'cases' | 'l3', databaseName: string, cases: LiveCase[], then: (api: HubApi, delivered: Delivered[]) => Promise<void>): Promise<Delivered[]> {
  const { deps, proxy } = run;
  proxy.phase(phase);
  const keys = { source: SOURCE_ID, sourceApiKey: secret(), adminApiKey: secret() };
  const databaseUrl = await recreateDatabase(deps.postgresUrl, databaseName);
  deps.report(`starting the hub on ${databaseName}`);
  const hub: RunningHub = await startHub(hubEnv(deps, proxy, databaseUrl, keys), join(run.runDir, phase));
  try {
    const api = hubApi(hub.baseUrl, keys);
    for (const mapping of liveMappings(deps.seed)) await api.putMapping(mapping.kind, mapping.localCode, mapping.target);
    const caseIds = new Map<CaseName, CaseId>();
    for (const liveCase of cases) {
      for (const event of liveCase.events) caseIds.set(liveCase.name, await api.postEvent(event));
    }
    await deps.report(`sent ${cases.map((c) => c.name).join(', ')}; waiting for them to settle`);
    const views = await waitToSettle(api, cases, caseIds, deps.settleTimeoutMs);
    const delivered: Delivered[] = cases.map((liveCase) => {
      const view = views.get(liveCase.name) ?? null;
      const judgement = view ? judgeAtHub(liveCase, view) : { problems: [], unavailable: ['its case could not be read'], missingSteps: [] };
      return { liveCase, view, judgement };
    });
    proxy.phase('readback');
    await deps.report('reading the records back from the sandbox');
    for (const { liveCase, view, judgement } of delivered) {
      if (view && judgement.missingSteps.length === 0) await judgeAtSandbox(liveCase, view, deps.sandbox.organizationId, run.reads, judgement);
    }
    await then(api, delivered);
    return delivered;
  } finally {
    await hub.stop();
  }
}

/** Reads each case until all its steps the case needs have settled, or the timeout passes; resolves to the last views. */
async function waitToSettle(api: HubApi, cases: LiveCase[], caseIds: Map<CaseName, CaseId>, timeoutMs: number): Promise<Map<CaseName, CaseView>> {
  const deadline = Date.now() + timeoutMs;
  const views = new Map<CaseName, CaseView>();
  const settled = (liveCase: LiveCase, view: CaseView) =>
    SETTLED.has(view.status) || liveCase.steps.every((name) => {
      const step = view.steps.find((s) => s.step === name);
      return step === undefined || step.state === 'completed' || step.state === 'dead_lettered';
    }) || view.steps.some((s) => s.state === 'dead_lettered');
  for (;;) {
    for (const liveCase of cases) {
      const caseId = caseIds.get(liveCase.name);
      if (caseId) views.set(liveCase.name, await api.readCase(caseId));
    }
    const all = cases.every((c) => {
      const view = views.get(c.name);
      return view !== undefined && settled(c, view);
    });
    if (all || Date.now() > deadline) return views;
    await sleep(POLL_INTERVAL_MS);
  }
}

/** The hub's and worker's environment: the live-sandbox profile, the proxy's URLs, the run's database, and scheduled reconciliation off. */
function hubEnv(deps: LiveCheckDeps, proxy: RecordingProxy, databaseUrl: string, keys: { source: string; sourceApiKey: string; adminApiKey: string }): Record<string, string> {
  return {
    HOST: '127.0.0.1',
    PORT: '0',
    WORKER_PORT: '0',
    DATABASE_URL: databaseUrl,
    REDIS_URL: deps.redisUrl,
    HUB_SOURCES: JSON.stringify([{ id: keys.source, organizationId: deps.sandbox.organizationId, apiKey: keys.sourceApiKey }]),
    HUB_ADMIN_API_KEY: keys.adminApiKey,
    // Forced: the sandbox is a shared platform, so the hub keeps to 5 and 2 rps (#13, #18).
    SATUSEHAT_PROFILE: 'live-sandbox',
    SATUSEHAT_AUTH_URL: proxy.urls.authUrl.href,
    SATUSEHAT_FHIR_URL: proxy.urls.fhirUrl.href,
    SATUSEHAT_KFA_URL: proxy.urls.kfaUrl.href,
    SATUSEHAT_CLIENT_ID: deps.sandbox.clientId,
    SATUSEHAT_CLIENT_SECRET: deps.sandbox.clientSecret,
    WORKER_PROCESSES: '1',
    WORKER_POLL_INTERVAL_MS: '250',
    RECONCILIATION_INTERVAL_MS: '0',
    IDEMPOTENCY_PURGE_INTERVAL_MS: '0',
    IHS_CACHE_PEPPER: secret(),
    TRACE_SAMPLE_RATIO: '0',
  };
}

function secret(): string {
  return randomBytes(24).toString('base64url');
}

function resultOf(liveCase: LiveCase, view: CaseView | null, judgement: Judgement): CaseResult {
  const result: CaseResult = {
    name: liveCase.name,
    milestone: liveCase.milestone,
    title: liveCase.title,
    outcome: 'pass',
    problems: [...judgement.problems],
    reasons: judgement.missingSteps.length > 0 ? [`the hub has no ${judgement.missingSteps.join(', ')} step yet`] : [...judgement.unavailable],
    visitId: liveCase.visitId,
    caseId: view ? (view.caseId as CaseId) : null, // the id the hub gave
    status: view?.status ?? null,
    attempts: Object.fromEntries(liveCase.steps.flatMap((name) => view?.steps.filter((s) => s.step === name).map((s) => [name, s.attempts]) ?? [])),
    remoteIds: view ? remoteIds(liveCase, view) : {},
  };
  return judgement.missingSteps.length > 0 ? { ...result, outcome: 'skipped' } : finish(result);
}

/** Sets the outcome from what was found: a problem fails it, else an unchecked part makes it inconclusive. */
function finish(result: CaseResult): CaseResult {
  if (result.outcome === 'skipped') return result;
  result.outcome = result.problems.length > 0 ? 'fail' : result.reasons.length > 0 ? 'inconclusive' : 'pass';
  return result;
}

function skippedResult(liveCase: LiveCase, reason: string): CaseResult {
  return { name: liveCase.name, milestone: liveCase.milestone, title: liveCase.title, outcome: 'skipped', problems: [], reasons: [reason], visitId: liveCase.visitId, caseId: null, status: null, attempts: {}, remoteIds: {} };
}

/** Every case inconclusive, when the run could not get as far as sending. */
function unresolved(deps: LiveCheckDeps, runId: string, reason: string): CaseResult[] {
  const placeholder = { patients: { L1: '', L2: '', L4: '' }, prescriber: '', pharmacist: '' };
  return liveCases(runId, deps.seed, placeholder, deps.clock()).map((c) => ({ ...skippedResult(c, reason), outcome: 'inconclusive' }));
}

/** Folds the reconciliation run's findings into the cases it covered: a divergence fails a case, an unchecked or skipped check makes it inconclusive. */
function applyReconciliation(results: CaseResult[], run: ReconciliationRun | null): void {
  for (const result of results) {
    if (result.caseId === null || result.outcome === 'skipped') continue;
    if (run === null || run.status === 'failed' || run.status === 'interrupted') {
      result.reasons.push(`reconciliation run ${run ? `ended ${run.status}` : 'did not run'}`);
    } else {
      for (const finding of run.findings.filter((f) => f.caseId === result.caseId)) {
        if (finding.kind === 'divergence') result.problems.push(`reconciliation: ${finding.class} on ${finding.step} ${finding.resourceType}${finding.field ? `.${finding.field}` : ''}`);
        else result.reasons.push(`reconciliation: ${finding.kind}`);
      }
    }
    finish(result);
  }
}

/** Appends `line` to the run log, which must exist: it holds the procedure, and the runs table its lines go under. */
async function appendLedgerLine(path: string, line: string): Promise<void> {
  const current = await readFile(path, 'utf8');
  await appendFile(path, `${current.endsWith('\n') ? '' : '\n'}${line}\n`);
}
