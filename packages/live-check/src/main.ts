// `pnpm live:check --portal-version=<v>` (#49): the composition root of the
// live check. Reads the sandbox's settings (`.env.live`) and the live seed,
// builds the hub, runs the four live cases through it against the sandbox,
// and prints the per-case outcomes. Run the contract check first.
// Exits 0 on pass, 1 on fail, 3 when inconclusive, 2 when it refused to run, 4 when it crashed.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { LiveCheckCrashed, runLiveCheck } from './check.js';
import { LiveCheckRefused, loadLiveCheckConfig, loadLiveSeed } from './config.js';
import { buildHub } from './hub-processes.js';

const SETTLE_TIMEOUT_MS = 10 * 60_000;
/** The sandbox's call quota has let calls through again within a minute or so (#49). */
const QUOTA_WAIT_MS = 75_000;

async function main(): Promise<number> {
  const config = loadLiveCheckConfig(process.env, process.argv.slice(2));
  const seed = await loadLiveSeed(config.liveSeedPath);
  const { stdout } = await promisify(execFile)('git', ['rev-parse', 'HEAD']);
  const report = (line: string) => {
    process.stdout.write(`${new Date().toISOString()} ${line}\n`);
  };
  report('building the hub');
  await buildHub();
  const result = await runLiveCheck({
    ...config,
    seed,
    gitSha: stdout.trim(),
    databaseNames: { main: 'hub_live', l3: 'hub_live_l3' },
    clock: () => new Date(),
    settleTimeoutMs: SETTLE_TIMEOUT_MS,
    quotaWaitMs: QUOTA_WAIT_MS,
    report,
  });
  process.stdout.write(`\nLive check ${result.runId}: ${result.outcome}\n`);
  for (const c of result.cases) {
    process.stdout.write(`  ${c.name} ${c.title} (${c.milestone}): ${c.outcome}\n`);
    for (const problem of c.problems) process.stdout.write(`    fail: ${problem}\n`);
    for (const reason of c.reasons) process.stdout.write(`    ${c.outcome === 'skipped' ? 'skipped' : 'unchecked'}: ${reason}\n`);
  }
  process.stdout.write(
    `\nAppended to docs/live-checks.md: ${result.ledgerLine}\nCommit it. Raw traffic and the per-case report (never commit or share): ${result.runDir}\n` +
      (result.outcome === 'fail' ? 'A mismatch: open an issue, fix the mock first, then the hub (docs/live-checks.md).\n' : ''),
  );
  return { pass: 0, fail: 1, inconclusive: 3 }[result.outcome];
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    if (err instanceof LiveCheckRefused) {
      process.stderr.write(`live check refused: ${err.message}\n`);
      process.exit(2);
    }
    if (err instanceof LiveCheckCrashed) {
      const cause = err.cause instanceof Error ? (err.cause.stack ?? err.cause.message) : String(err.cause);
      process.stderr.write(`live check crashed: ${err.message}\nCommit the run-log line; the cases it could not judge are inconclusive.\n${cause}\n`);
      process.exit(4);
    }
    process.stderr.write(`live check crashed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(4);
  },
);
