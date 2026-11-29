import { DEFAULT_WORLD_PATH, loadWorld } from '@integration-hub/mock-satusehat/world';
import pg from 'pg';
import { migrateDatabase } from '../../src/composition-root.js';
import { loadConfig } from '../../src/config.js';
import { readRedis } from './redis-contents.js';
import { TEST_DATABASE_NAME, testDatabaseUrl } from './test-database.js';

/**
 * Vitest global setup. The hub never migrates itself, so the suite runs the
 * same step the one-shot `migrate` command runs, once, before any hub boots.
 * Redis reachability is proven by the hub itself, which fails to boot without it.
 *
 * Its teardown, after the whole suite, is the canary check of Redis (#47):
 * no world NIK may be in any key or value any test left there, so the
 * suite fails if one is.
 */
export default async function setup(): Promise<() => Promise<void>> {
  // `vitest.config.ts` points the tests at the same `hub_test` database (see `testDatabaseUrl`).
  await ensureDatabase(loadConfig(process.env).databaseUrl, TEST_DATABASE_NAME);
  const config = loadConfig({ ...process.env, DATABASE_URL: testDatabaseUrl(process.env.DATABASE_URL) });
  await migrateDatabase(config);
  return async () => {
    const world = await loadWorld(DEFAULT_WORLD_PATH);
    const niks = [...world.patients, ...world.practitioners].flatMap((person) => [person.nik, ...('motherNik' in person ? [person.motherNik] : [])]);
    const { keys, values } = await readRedis(config.redisUrl);
    const leaked = niks.filter((nik) => [...keys, ...values].some((entry) => entry.includes(nik)));
    if (leaked.length > 0) throw new Error(`after the suite, Redis holds ${leaked.length} world NIK(s) in a key or value; it must hold none (#47)`);
  };
}

/** Creates database `name` on the server `serverUrl` names, unless it is already there. */
async function ensureDatabase(serverUrl: string, name: string): Promise<void> {
  const client = new pg.Client({ connectionString: serverUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (rowCount === 0) await client.query(`create database ${name}`);
  } finally {
    await client.end();
  }
}
