// The hub a live check delivers through: the built hub service and worker,
// each its own process, on a database of the run's own. The live check drives
// them only through the environment and the hub's HTTP API.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { z } from 'zod';

const structuredLine = z.record(z.string(), z.unknown());

const HUB_DIR = fileURLToPath(new URL('../../../apps/hub/', import.meta.url));
const START_TIMEOUT_MS = 60_000;

/** A hub service and one worker, running. */
export interface RunningHub {
  /** The hub service, e.g. `http://127.0.0.1:41234/`. */
  baseUrl: URL;
  /** Stops the worker, then the hub service, each with SIGTERM, and resolves once both have exited. */
  stop(): Promise<void>;
}

/** Builds the hub (`apps/hub/dist`), so the run boots what production boots. */
export async function buildHub(): Promise<void> {
  await promisify(execFile)('pnpm', ['run', 'build'], { cwd: HUB_DIR });
}

/**
 * Drops database `name` on the server `postgresUrl` is on, if it is there,
 * and creates it empty: every run starts from an empty hub database (#18).
 * Resolves to its URL. Earlier runs' databases are kept until then, for a look after a run.
 */
export async function recreateDatabase(postgresUrl: string, name: string): Promise<string> {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`a live-check database name must be a plain lower-case identifier, got "${name}"`);
  const client = new pg.Client({ connectionString: postgresUrl });
  await client.connect();
  try {
    await client.query(`drop database if exists ${name} with (force)`);
    await client.query(`create database ${name}`);
  } finally {
    await client.end();
  }
  const url = new URL(postgresUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

/**
 * Migrates the database in `env`, then starts the hub service and a worker
 * with `env` alone (nothing inherited but `PATH`), and resolves once the hub
 * listens and the worker claims. Their log lines go to `logPrefix-hub.log`
 * and `logPrefix-worker.log`.
 */
export async function startHub(env: Record<string, string>, logPrefix: string): Promise<RunningHub> {
  const processEnv = { PATH: process.env.PATH ?? '', ...env };
  const migrate = spawnLogged(['dist/db/migrate-cli.js'], processEnv, `${logPrefix}-migrate.log`);
  // A child process's `exit` event passes its exit code first.
  const [code] = (await once(migrate.child, 'exit')) as [number | null];
  if (code !== 0) throw new Error(`the hub's migrate command exited ${code}; see ${logPrefix}-migrate.log`);

  const hub = spawnLogged(['--import', './dist/instrumentation.js', 'dist/main.js'], processEnv, `${logPrefix}-hub.log`);
  let worker: Logged | undefined;
  try {
    const listening = await hub.waitFor('hub service listening');
    const baseUrl = new URL(String(listening.url));
    worker = spawnLogged(['--import', './dist/instrumentation.js', 'dist/worker-main.js'], processEnv, `${logPrefix}-worker.log`);
    await worker.waitFor('worker claiming steps');
    const started = worker;
    return {
      baseUrl,
      stop: async () => {
        await stopProcess(started.child);
        await stopProcess(hub.child);
      },
    };
  } catch (err) {
    if (worker) await stopProcess(worker.child);
    await stopProcess(hub.child);
    throw err;
  }
}

interface Logged {
  child: ChildProcess;
  /** Resolves to the first structured line whose `msg` is `msg`; rejects if the process exits first or takes too long. */
  waitFor(msg: string): Promise<Record<string, unknown>>;
}

function spawnLogged(args: string[], env: Record<string, string>, logPath: string): Logged {
  const child = spawn(process.execPath, args, { cwd: HUB_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = createWriteStream(logPath);
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  let buffered = '';
  const lines: Record<string, unknown>[] = [];
  const waiters: { msg: string; resolve: (line: Record<string, unknown>) => void }[] = [];
  child.stdout?.on('data', (chunk: Buffer) => {
    buffered += chunk.toString();
    const parts = buffered.split('\n');
    buffered = parts.pop() ?? '';
    for (const part of parts) {
      let line: unknown;
      try {
        line = JSON.parse(part);
      } catch {
        // Not a structured line (a stack trace): it is in the log file, and no waiter looks for it.
        continue;
      }
      const parsed = structuredLine.safeParse(line);
      if (!parsed.success) continue;
      const record = parsed.data;
      lines.push(record);
      for (const waiter of waiters.filter((w) => record.msg === w.msg)) waiter.resolve(record);
    }
  });
  return {
    child,
    waitFor: (msg) =>
      new Promise((resolve, reject) => {
        const seen = lines.find((l) => l.msg === msg);
        if (seen) return resolve(seen);
        const timer = setTimeout(() => reject(new Error(`${args.at(-1)} did not log "${msg}" within ${START_TIMEOUT_MS / 1000}s; see ${logPath}`)), START_TIMEOUT_MS);
        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`${args.at(-1)} exited ${code} before logging "${msg}"; see ${logPath}`));
        });
        waiters.push({
          msg,
          resolve: (line) => {
            clearTimeout(timer);
            resolve(line);
          },
        });
      }),
  };
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
}
