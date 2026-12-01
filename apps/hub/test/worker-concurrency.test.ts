import { afterEach, describe, expect, it } from 'vitest';
import { bootHub, type BootedHub } from './support/boot-hub.js';
import { postEvent, waitForCase } from './support/events.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';
import { expectAtMostOneStepInMotion } from './support/invariants.js';
import {
  bootMock,
  WORLD_SOURCE_API_KEY,
  worldDrugDispensed,
  worldEnv,
  worldPrescriptionWritten,
  worldVisitFinished,
  worldVisitStarted,
  type BootedMock,
} from './support/satusehat.js';
import { spawnWorker, type SpawnedWorker } from './support/spawn-worker.js';

/** How late the mock answers every read: long enough that attempts run one at a time would not overlap. */
const READ_LATENCY_MS = 500;
const slowReads = { id: 'slow-reads', match: { method: 'GET' as const }, kind: 'latency' as const, params: { ms: READ_LATENCY_MS }, rate: 1 };

describe('a worker process carries out WORKER_CONCURRENCY attempts at once, each on its own case (#52)', () => {
  let mock: BootedMock | undefined;
  let database: FreshDatabase | undefined;
  let hub: BootedHub | undefined;
  let worker: SpawnedWorker | undefined;

  afterEach(async () => {
    await worker?.stop();
    await hub?.close();
    await database?.drop();
    await mock?.close();
    worker = hub = database = mock = undefined;
  });

  it('four visits accepted together have their create visit attempts in flight at the same time in one worker', async () => {
    mock = await bootMock();
    database = await createFreshDatabase();
    const env = { ...worldEnv(mock.baseUrl, database.url), WORKER_CONCURRENCY: '4' };
    const booted = await bootHub(env);
    hub = booted;
    await mock.client.setFaults({ seed: 52, rules: [slowReads] });

    const locations = await Promise.all(
      [1, 2, 3, 4].map(async () => (await postEvent(booted.baseUrl, { apiKey: WORLD_SOURCE_API_KEY, body: worldVisitStarted() })).headers.get('location')),
    );
    worker = await spawnWorker(env);
    const views = await Promise.all(
      locations.map((location) =>
        waitForCase(booted.baseUrl, location, (v) => v.steps[0]?.state === 'completed', { apiKey: WORLD_SOURCE_API_KEY, timeoutMs: 20_000 }),
      ),
    );

    // Each case's create visit took one attempt; all four were running at the moment the last of them started.
    const attempts = views.map((v) => {
      expect(v.steps[0]?.attemptLog).toHaveLength(1);
      const [attempt] = v.steps[0]?.attemptLog ?? [];
      return { start: Date.parse(attempt?.startedAt ?? ''), end: Date.parse(attempt?.endedAt ?? '') };
    });
    const lastStart = Math.max(...attempts.map((a) => a.start));
    expect(attempts.filter((a) => a.end > lastStart)).toHaveLength(4);
  }, 40_000);

  it('with loops free to claim, a case whose every event has arrived still has one step in flight at a time (ADR 0004)', async () => {
    mock = await bootMock();
    database = await createFreshDatabase();
    const env = { ...worldEnv(mock.baseUrl, database.url), WORKER_CONCURRENCY: '4' };
    const booted = await bootHub(env);
    hub = booted;
    await mock.client.setFaults({ seed: 52, rules: [slowReads] });

    // Two whole visits, every step releasable in order, for four loops: two loops idle at any moment, free to take a case's next step early if the claim let them.
    const locations = await Promise.all(
      [1, 2].map(async () => {
        const started = worldVisitStarted();
        const prescription = worldPrescriptionWritten(started.visitId);
        const accepted = await postEvent(booted.baseUrl, { apiKey: WORLD_SOURCE_API_KEY, body: started });
        for (const body of [prescription, worldDrugDispensed(prescription), worldVisitFinished(started)]) {
          await postEvent(booted.baseUrl, { apiKey: WORLD_SOURCE_API_KEY, body });
        }
        return accepted.headers.get('location');
      }),
    );
    worker = await spawnWorker(env);
    const views = await Promise.all(
      locations.map((location) =>
        waitForCase(booted.baseUrl, location, (v) => v.status === 'completed', { apiKey: WORLD_SOURCE_API_KEY, timeoutMs: 30_000 }),
      ),
    );

    for (const view of views) {
      expectAtMostOneStepInMotion(view);
      // Each attempt of the case began after the one before it had ended.
      const attempts = view.steps
        .flatMap((s) => s.attemptLog)
        .map((a) => ({ start: Date.parse(a.startedAt), end: Date.parse(a.endedAt) }))
        .toSorted((a, b) => a.start - b.start);
      expect(attempts).toHaveLength(5);
      for (const [i, a] of attempts.entries()) if (i > 0) expect(a.start).toBeGreaterThanOrEqual(attempts[i - 1]?.end ?? Infinity);
    }
    expect((await mock.client.report()).overlap).toEqual([]);
  }, 60_000);
});
