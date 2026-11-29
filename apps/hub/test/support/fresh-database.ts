import { randomUUID } from 'node:crypto';
import { Migrator } from 'kysely/migration';
import pg from 'pg';
import { migrateDatabase } from '../../src/composition-root.js';
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/db/database.js';
import { migrations } from '../../src/db/migrations/index.js';

/** A throwaway, migrated database next to the shared test database. */
export interface FreshDatabase {
  /** `DATABASE_URL` of the new database. */
  url: string;
  /** Drops the database. Close every hub and worker using it first. */
  drop(): Promise<void>;
}

/** A throwaway database migrated only part of the way, to test a later migration on the data it holds. */
export interface PartlyMigratedDatabase extends FreshDatabase {
  /** Applies every pending migration, as the one-shot `migrate` command does. */
  migrateToLatest(): Promise<void>;
}

/**
 * Creates and migrates a throwaway database. Use one whenever a worker runs:
 * a worker claims every ready step it can see, so it must never see other
 * suites' cases. It is also how a test gets "a fresh hub database".
 */
export async function createFreshDatabase(): Promise<FreshDatabase> {
  const database = await createEmptyDatabase();
  await migrateToLatest(database.url);
  return database;
}

/**
 * Creates a throwaway database with the migrations up to and including
 * `lastMigration` applied, and no later ones. The hub refuses to boot on it
 * (#43) until `migrateToLatest` has run.
 */
export async function createDatabaseMigratedTo(lastMigration: string): Promise<PartlyMigratedDatabase> {
  const names = Object.keys(migrations);
  const last = names.indexOf(lastMigration);
  if (last === -1) throw new Error(`there is no migration "${lastMigration}"; expected one of ${names.join(', ')}`);
  const applied = Object.fromEntries(Object.entries(migrations).slice(0, last + 1));

  const database = await createEmptyDatabase();
  // Not the composition root's migrateDatabase: production only ever migrates to the latest.
  // As there, a dropped connection fails the query in progress, which fails this setup.
  const db = createDatabase(database.url, () => {});
  try {
    const { error } = await new Migrator({ db, provider: { getMigrations: async () => applied } }).migrateToLatest();
    if (error) throw new Error(`migrating a fresh database to ${lastMigration} failed`, { cause: error });
  } finally {
    await db.destroy();
  }
  return { ...database, migrateToLatest: () => migrateToLatest(database.url) };
}

/** Applies every pending migration to the database at `databaseUrl`, through the one-shot `migrate` command's path. */
async function migrateToLatest(databaseUrl: string): Promise<void> {
  await migrateDatabase({ ...loadConfig(process.env), databaseUrl });
}

/** A throwaway database with no schema yet. */
type EmptyDatabase = FreshDatabase;

async function createEmptyDatabase(): Promise<EmptyDatabase> {
  const base = loadConfig(process.env);
  const name = `hub_t_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  await admin(base.databaseUrl, `create database ${name}`);
  const url = new URL(base.databaseUrl);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    drop: () => admin(base.databaseUrl, `drop database if exists ${name} with (force)`),
  };
}

async function admin(databaseUrl: string, statement: string): Promise<void> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}
