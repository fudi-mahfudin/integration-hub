import { loadConfig } from '../../src/config.js';

/** The database the hub's test suite shares between its suites. */
export const TEST_DATABASE_NAME = 'hub_test';

/**
 * `DATABASE_URL` for the test suite: the server `databaseUrl` names (or the
 * default one), but the `hub_test` database instead of its own. A hub or
 * worker run by hand against the default database (`pnpm start:worker`)
 * would otherwise claim every `ready` step the suites that run no worker
 * leave there, and dead-letter it under them.
 */
export function testDatabaseUrl(databaseUrl: string | undefined): string {
  const url = new URL(databaseUrl ?? loadConfig({}).databaseUrl);
  url.pathname = `/${TEST_DATABASE_NAME}`;
  return url.toString();
}
