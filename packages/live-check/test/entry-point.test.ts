import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bootStandIn, type StandIn } from './support/stand-in.js';

const run = promisify(execFile);
const main = new URL('../src/main.ts', import.meta.url).pathname;

let sandbox: StandIn;
beforeEach(async () => {
  sandbox = await bootStandIn();
});
afterEach(async () => {
  await sandbox.close();
});

/** Runs the entry point with `env` only (no inherited `CI`), and resolves to how it failed. */
async function failure(args: string[], extra: Record<string, string>, drop: string[] = []): Promise<unknown> {
  const env: Record<string, string> = { PATH: process.env.PATH ?? '', ...sandbox.env, LIVE_SEED_PATH: sandbox.seedPath, LIVE_RECORDINGS_DIR: sandbox.scratchDir, ...extra };
  for (const name of drop) delete env[name];
  return run(process.execPath, ['--import', 'tsx', main, ...args], { env }).then(
    () => undefined,
    (err: unknown) => err,
  );
}

it('refuses to run when CI is set, before sending anything', async () => {
  expect(await failure(['--portal-version=7.23'], { CI: 'true' })).toMatchObject({ code: 2, stderr: expect.stringContaining('CI is set') });
  expect(await sandbox.client.log()).toEqual([]);
});

it('names the missing credential instead of falling back to a default', async () => {
  expect(await failure(['--portal-version=7.23'], {}, ['SATUSEHAT_CLIENT_SECRET'])).toMatchObject({
    code: 2,
    stderr: expect.stringContaining('SATUSEHAT_CLIENT_SECRET'),
  });
  expect(await sandbox.client.log()).toEqual([]);
});

it('refuses to run without the portal version the run is recorded under', async () => {
  expect(await failure([], {})).toMatchObject({ code: 2, stderr: expect.stringContaining('--portal-version') });
  expect(await sandbox.client.log()).toEqual([]);
});
