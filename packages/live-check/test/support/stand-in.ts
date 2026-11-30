import { mkdtemp, writeFile } from 'node:fs/promises';
import pg from 'pg';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockSatusehatClient } from '@integration-hub/mock-satusehat/client';
import { createMockSatusehat } from '@integration-hub/mock-satusehat/server';
import { DEFAULT_WORLD_PATH, loadWorld, type World, type WorldKfaProduct, type WorldPatient } from '@integration-hub/mock-satusehat/world';

/** A mock SATUSEHAT standing in for the sandbox, with a live seed that fits its world. */
export interface StandIn {
  /** The `.env.live` variables that point a live check at it. */
  env: Record<string, string>;
  /** A live seed written for its world. */
  seedPath: string;
  /** The seed's contents, to edit for a test. */
  seed: LiveSeedFile;
  /** A scratch directory for the run's recordings and ledger. */
  scratchDir: string;
  client: MockSatusehatClient;
  baseUrl: URL;
  world: World;
  close(): Promise<void>;
}

/** `live-seed.json` as the wizard writes it. */
export interface LiveSeedFile {
  locationId: string;
  patientNik: string;
  practitionerNik: string;
  pharmacistIhsNumber: string;
  kfaProductCode: string;
  liveCheck: {
    l1: { patientNik: string; prescribedKfaCode: string; dispensedKfaCode: string };
    l2: { patientNik: string; prescribedKfaCode: string; dispensedKfaCode: string };
    l4: { patient: { nik: string; name: string; birthDate: string; gender: string } };
  };
}

/** Dose forms the hub can count a quantity in (Tablet, Kapsul; #84). */
const COUNTABLE = new Set(['BS066', 'BS019']);

/** Boots a mock SATUSEHAT through its composition root on a random port and writes a live seed for its world. */
export async function bootStandIn(): Promise<StandIn> {
  const mock = await createMockSatusehat(
    { host: '127.0.0.1', port: 0, worldPath: DEFAULT_WORLD_PATH, tokenExpiresInSeconds: 3599, tokenThrottleWindowSeconds: 0 },
    { clock: () => new Date() },
  );
  const baseUrl = await mock.listen();
  const world = await loadWorld(DEFAULT_WORLD_PATH);
  const scratchDir = await mkdtemp(join(tmpdir(), 'live-check-'));
  const seed = seedFor(world);
  const seedPath = join(scratchDir, 'live-seed.json');
  await writeSeed(seedPath, seed);
  return {
    env: {
      SATUSEHAT_AUTH_URL: new URL('oauth2/v1/', baseUrl).href,
      SATUSEHAT_FHIR_URL: new URL('fhir-r4/v1/', baseUrl).href,
      SATUSEHAT_KFA_URL: new URL('kfa-v2/', baseUrl).href,
      SATUSEHAT_CLIENT_ID: world.organization.clientId,
      SATUSEHAT_CLIENT_SECRET: world.organization.clientSecret,
      SATUSEHAT_ORGANIZATION_ID: world.organization.id,
    },
    seedPath,
    seed,
    scratchDir,
    client: new MockSatusehatClient(baseUrl),
    baseUrl,
    world,
    close: () => mock.close(),
  };
}

/** Writes `seed` as the live seed file at `path`. */
export async function writeSeed(path: string, seed: LiveSeedFile): Promise<void> {
  await writeFile(path, `${JSON.stringify(seed, null, 2)}\n`);
}

function seedFor(world: World): LiveSeedFile {
  const products = world.kfaProducts.filter((p) => COUNTABLE.has(p.doseForm.code));
  const actual = products.filter((p): p is Extract<WorldKfaProduct, { level: 93 }> => p.level === 93);
  const derived = actual.find((p) => products.some((v) => v.level === 92 && v.code === p.parent));
  if (!derived) throw new Error('the world must hold a countable KFA 93 derived from a 92');
  const sameIngredients = (a: WorldKfaProduct, b: WorldKfaProduct) => [...a.ingredients].sort().join() === [...b.ingredients].sort().join();
  const pair = actual.flatMap((x) => actual.filter((y) => y.code !== x.code && sameIngredients(x, y)).map((y) => [x, y] as const))[0];
  if (!pair) throw new Error('the world must hold two countable KFA 93s with the same active ingredients');
  const patients = uniquePatients(world);
  const [p1, p2, p4] = patients;
  const physician = world.practitioners.find((p) => p.role === 'physician');
  const pharmacist = world.practitioners.find((p) => p.role === 'pharmacist');
  const location = world.locations[0];
  if (!p1 || !p2 || !p4 || !physician || !pharmacist || !location) throw new Error('the world must hold three patients, a physician, a pharmacist and a location');
  return {
    locationId: location.id,
    patientNik: p1.nik,
    practitionerNik: physician.nik,
    pharmacistIhsNumber: pharmacist.ihsNumber,
    kfaProductCode: derived.code,
    liveCheck: {
      l1: { patientNik: p1.nik, prescribedKfaCode: derived.parent, dispensedKfaCode: derived.code },
      l2: { patientNik: p2.nik, prescribedKfaCode: pair[0].code, dispensedKfaCode: pair[1].code },
      l4: { patient: { nik: p4.nik, name: p4.name, birthDate: p4.birthDate, gender: p4.gender } },
    },
  };
}

/** Patients no other world patient shares a NIK or a name + birthDate + gender with, so every lookup finds exactly one. */
function uniquePatients(world: World): WorldPatient[] {
  const count = (key: (p: WorldPatient) => string, p: WorldPatient) => world.patients.filter((q) => key(q) === key(p)).length;
  const person = (p: WorldPatient) => `${p.name.toLowerCase()}|${p.birthDate}|${p.gender}`;
  return world.patients.filter((p) => count((q) => q.nik, p) === 1 && count(person, p) === 1);
}

/** Drops the hub databases a test's runs created, on the server `postgresUrl` is on. */
export async function dropDatabases(postgresUrl: string, names: readonly string[]): Promise<void> {
  const client = new pg.Client({ connectionString: postgresUrl });
  await client.connect();
  try {
    for (const name of names) await client.query(`drop database if exists ${name} with (force)`);
  } finally {
    await client.end();
  }
}
