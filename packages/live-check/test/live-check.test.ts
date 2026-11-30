import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveCheckCrashed, runLiveCheck, type LiveCheckDeps } from '../src/check.js';
import { loadLiveSeed } from '../src/config.js';
import { bootStandIn, dropDatabases, writeSeed, type StandIn } from './support/stand-in.js';

// A mock SATUSEHAT stands in for the sandbox: the built hub and worker deliver
// to it, and fault rules on it play a sandbox that rejects or is unavailable.
let sandbox: StandIn;
beforeEach(async () => {
  sandbox = await bootStandIn();
});
const databases: string[] = [];
afterEach(async () => {
  await sandbox.close();
  await dropDatabases(postgresUrl, databases.splice(0));
});

const postgresUrl = process.env.LIVE_DATABASE_URL ?? 'postgres://hub:hub@localhost:5432/hub';

// In the past, so no visit time the run sends is in the future.
const startedAt = new Date('2026-11-29T03:04:05Z');
const LEDGER_HEAD = '# Live checks\n\nProcedure text.\n\n## Runs\n\n| Date | Commit | Portal | L1 | L2 | L3 | L4 |\n|---|---|---|---|---|---|---|\n';

async function depsFor(overrides: Partial<LiveCheckDeps> = {}): Promise<LiveCheckDeps> {
  const ledgerPath = join(sandbox.scratchDir, 'live-checks.md');
  await writeFile(ledgerPath, LEDGER_HEAD);
  const suffix = Math.random().toString(36).slice(2, 10);
  const databaseNames = { main: `hub_live_t_${suffix}`, l3: `hub_live_t_${suffix}_l3` };
  databases.push(databaseNames.main, databaseNames.l3);
  return {
    sandbox: {
      authUrl: new URL(sandbox.env.SATUSEHAT_AUTH_URL ?? ''),
      fhirUrl: new URL(sandbox.env.SATUSEHAT_FHIR_URL ?? ''),
      kfaUrl: new URL(sandbox.env.SATUSEHAT_KFA_URL ?? ''),
      clientId: sandbox.world.organization.clientId,
      clientSecret: sandbox.world.organization.clientSecret,
      organizationId: sandbox.world.organization.id,
    },
    seed: await loadLiveSeed(sandbox.seedPath),
    portalVersion: '7.23',
    gitSha: '0123456789abcdef0123456789abcdef01234567',
    postgresUrl,
    redisUrl: process.env.LIVE_REDIS_URL ?? 'redis://localhost:6379/1',
    databaseNames,
    recordingsDir: join(sandbox.scratchDir, 'recordings'),
    ledgerPath,
    clock: () => startedAt,
    settleTimeoutMs: 60_000,
    report: () => {},
    ...overrides,
  };
}

describe('a live check', () => {
  it('passes every case when each visit lands at the sandbox, and logs the run without ids or values', async () => {
    const deps = await depsFor();
    const result = await runLiveCheck(deps);

    expect(result.cases.map((c) => [c.name, c.milestone, c.outcome, c.problems])).toEqual([
      ['L1', 'M1', 'pass', []],
      ['L2', 'M1', 'pass', []],
      ['L3', 'M2', 'pass', []],
      ['L4', 'M2', 'pass', []],
    ]);
    expect(result.outcome).toBe('pass');

    const ledger = await readFile(deps.ledgerPath, 'utf8');
    expect(ledger).toBe(`${LEDGER_HEAD}| 2026-11-29 | 0123456 | 7.23 | pass | pass | pass | pass |\n`);
  });

  it('creates each record once: L3 finds L1’s records instead of creating new ones', async () => {
    const result = await runLiveCheck(await depsFor());

    const created = (await sandbox.client.log()).filter((e) => e.effect === 'created');
    // L1, L2 and L4 each create an Encounter, a MedicationRequest, a MedicationDispense and a Condition; L3 none.
    expect(created.map((e) => e.resourceType).sort()).toEqual(
      ['Condition', 'Encounter', 'MedicationDispense', 'MedicationRequest'].flatMap((type) => [type, type, type]).sort(),
    );
    expect((await sandbox.client.report()).duplicates).toEqual([]);
    const [l1, l3] = [result.cases[0], result.cases[2]];
    expect(l3?.remoteIds).toEqual({
      create_visit: l1?.remoteIds.create_visit,
      submit_prescription: l1?.remoteIds.submit_prescription,
      submit_dispense: l1?.remoteIds.submit_dispense,
    });
  });

  it('records the raw traffic and a per-case report, with the client secret and access tokens left out', async () => {
    const deps = await depsFor();
    const result = await runLiveCheck(deps);

    expect(result.runDir).toBe(join(deps.recordingsDir, '20261129030405'));
    const traffic = await readdir(join(result.runDir, 'traffic'));
    expect(traffic.some((name) => name.includes('POST-Encounter'))).toBe(true);
    expect(traffic.some((name) => name.includes('POST-accesstoken'))).toBe(true);
    const report = await readFile(join(result.runDir, 'report.md'), 'utf8');
    expect(report).toContain(`LIVE-${result.runId}-L1`);
    const all = (await Promise.all(traffic.map((n) => readFile(join(result.runDir, 'traffic', n), 'utf8')))).join('\n');
    expect(all).not.toContain(deps.sandbox.clientSecret);
    expect(all).not.toMatch(/Bearer (?!\(redacted\))/);
    expect(all).not.toMatch(/"access_token": "(?!\(redacted\))/);
  });

  it('fails a case the sandbox rejects, recording its dead-letter reason without replaying it', async () => {
    await sandbox.client.setFaults({ seed: 1, rules: [{ id: 'reject-dispense', match: { method: 'POST', resourceType: 'MedicationDispense' }, kind: 'http_400', firstN: 1000, params: {} }] });

    const result = await runLiveCheck(await depsFor());

    const outcomes = Object.fromEntries(result.cases.map((c) => [c.name, c.outcome]));
    expect(outcomes).toEqual({ L1: 'fail', L2: 'fail', L3: 'skipped', L4: 'fail' });
    expect(result.cases[0]?.problems).toContain('dead-lettered at submit_dispense: PAYLOAD_INVALID');
    expect(result.outcome).toBe('fail');
    const dispenses = (await sandbox.client.log({ resourceType: 'MedicationDispense' })).filter((e) => e.method === 'POST');
    expect(dispenses).toHaveLength(3);
  });

  it('is inconclusive while the sandbox is unavailable', async () => {
    await sandbox.client.setFaults({ seed: 1, rules: [{ id: 'dispense-down', match: { method: 'POST', resourceType: 'MedicationDispense' }, kind: 'http_503', firstN: 1000, params: {} }] });

    const result = await runLiveCheck(await depsFor({ settleTimeoutMs: 8_000 }));

    expect(result.cases.map((c) => [c.outcome, c.problems])).toEqual([['inconclusive', []], ['inconclusive', []], ['skipped', []], ['inconclusive', []]]);
    expect(result.outcome).toBe('inconclusive');
  });

  it('still records a run that crashed after sending, the cases it could not judge inconclusive', async () => {
    const deps = await depsFor();
    // L1, L2 and L4 are delivered; L3's hub can't get a database, so the run crashes there.
    const crashing = { ...deps, databaseNames: { ...deps.databaseNames, l3: 'Not-A-Database-Name' } };

    await expect(runLiveCheck(crashing)).rejects.toThrow(LiveCheckCrashed);

    expect(await readFile(deps.ledgerPath, 'utf8')).toBe(`${LEDGER_HEAD}| 2026-11-29 | 0123456 | 7.23 | pass | pass | inconclusive | pass |\n`);
    const report = await readFile(join(deps.recordingsDir, '20261129030405', 'report.md'), 'utf8');
    expect(report).toContain('the run crashed before this case was judged');
  });

  it('refuses before sending any event when a dummy in the seed does not resolve at the sandbox', async () => {
    await writeSeed(sandbox.seedPath, { ...sandbox.seed, liveCheck: { ...sandbox.seed.liveCheck, l2: { ...sandbox.seed.liveCheck.l2, patientNik: '9999999999999999' } } });
    const deps = await depsFor();

    await expect(runLiveCheck(deps)).rejects.toThrow(/liveCheck\.l2\.patientNik.*found 0 patients/);
    expect((await sandbox.client.log()).filter((e) => e.method !== 'GET' && e.resourceType !== null)).toEqual([]);
  });
});
