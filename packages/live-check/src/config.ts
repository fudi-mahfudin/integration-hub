import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** Thrown when the live check must not run here, or is set up wrongly; `main` exits 2. */
export class LiveCheckRefused extends Error {
  override name = 'LiveCheckRefused';
}

/** Where and as whom the sandbox is reached: the values the sandbox credential wizard writes to `.env.live`. */
export interface SandboxAccess {
  /** OAuth base, ending in `/`. */
  authUrl: URL;
  /** FHIR base, ending in `/`. */
  fhirUrl: URL;
  /** KFA v2 base, ending in `/`; configured apart from FHIR (#14). */
  kfaUrl: URL;
  /** The client_credentials pair from the portal (Sandbox > Kode Akses API). */
  clientId: string;
  clientSecret: string;
  /** The Organization the credentials are bound to: the `{org}` of our identifier systems. */
  organizationId: string;
}

/** Everything a live check reads from its environment and arguments, once. */
export interface LiveCheckConfig {
  sandbox: SandboxAccess;
  /** The SATUSEHAT portal version the run is recorded under (`--portal-version=7.23`); nothing reads it automatically. */
  portalVersion: string;
  /**
   * A Postgres URL on the server the run's own hub databases are created on
   * (`LIVE_DATABASE_URL`, default the compose Postgres). Its own database is never touched.
   */
  postgresUrl: string;
  /** The Redis the run's hub and worker use (`LIVE_REDIS_URL`, default logical database 1 of the compose Redis, apart from the mock stack's). */
  redisUrl: string;
  /** The git-ignored live seed (`LIVE_SEED_PATH`, default `live-seed.json`). */
  liveSeedPath: string;
  /** The git-ignored directory each run's recordings go to (`LIVE_RECORDINGS_DIR`, default `.recordings/live`). */
  recordingsDir: string;
  /** The committed run log, `docs/live-checks.md`. */
  ledgerPath: string;
}

type Env = Record<string, string | undefined>;

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * Reads the live check's settings. Refuses when `CI` is set: the live check
 * writes records to the shared sandbox with the owner's credentials and is
 * run by hand only (#18). The sandbox URLs and credentials have no defaults:
 * pointing at the sandbox must be deliberate (`.env.live`, from the wizard).
 * Throws naming the bad variable or argument.
 */
export function loadLiveCheckConfig(env: Env, args: readonly string[]): LiveCheckConfig {
  if (env.CI !== undefined) throw new LiveCheckRefused('the live check is local-only and refuses to run when CI is set');
  return {
    sandbox: {
      authUrl: baseUrl(env, 'SATUSEHAT_AUTH_URL'),
      fhirUrl: baseUrl(env, 'SATUSEHAT_FHIR_URL'),
      kfaUrl: baseUrl(env, 'SATUSEHAT_KFA_URL'),
      clientId: required(env, 'SATUSEHAT_CLIENT_ID'),
      clientSecret: required(env, 'SATUSEHAT_CLIENT_SECRET'),
      organizationId: required(env, 'SATUSEHAT_ORGANIZATION_ID'),
    },
    portalVersion: portalVersion(args),
    postgresUrl: env.LIVE_DATABASE_URL ?? 'postgres://hub:hub@localhost:5432/hub',
    redisUrl: env.LIVE_REDIS_URL ?? 'redis://localhost:6379/1',
    liveSeedPath: env.LIVE_SEED_PATH ?? `${REPO_ROOT}live-seed.json`,
    recordingsDir: env.LIVE_RECORDINGS_DIR ?? `${REPO_ROOT}.recordings/live`,
    ledgerPath: `${REPO_ROOT}docs/live-checks.md`,
  };
}

function portalVersion(args: readonly string[]): string {
  const flag = '--portal-version=';
  const arg = args.find((a) => a.startsWith(flag));
  const version = arg?.slice(flag.length) ?? '';
  if (!/^\d+(\.\d+)*$/.test(version)) {
    throw new LiveCheckRefused(`${flag}<version> must name the SATUSEHAT portal version shown in its banner (e.g. ${flag}7.23), got "${arg ?? ''}"`);
  }
  return version;
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === '') {
    throw new LiveCheckRefused(`${name} must be set (run the sandbox credential wizard to write .env.live), got nothing`);
  }
  return value;
}

function baseUrl(env: Env, name: string): URL {
  const raw = required(env, name);
  let url: URL;
  try {
    url = new URL(raw);
  } catch (err) {
    throw new LiveCheckRefused(`${name} must be an absolute http(s) URL, got "${raw}"`, { cause: err });
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new LiveCheckRefused(`${name} must be an http(s) URL, got "${raw}"`);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

const nik = z.string().regex(/^\d{16}$/, 'a 16-digit NIK');
const kfa92 = z.string().regex(/^92\d+$/, 'a KFA 92 (virtual product) code');
const kfa93 = z.string().regex(/^93\d+$/, 'a KFA 93 (actual product) code');

/** The parts of `live-seed.json` the live check reads; the contract check reads others. Holds no credentials. */
const liveSeedSchema = z.object({
  locationId: z.string().min(1),
  practitionerNik: nik,
  pharmacistIhsNumber: z.string().regex(/^\d{11}$/, "an 11-digit practitioner IHS number (the dummy pharmacist's no longer resolves by NIK, #86)"),
  liveCheck: z.object({
    l1: z.object({ patientNik: nik, prescribedKfaCode: kfa92, dispensedKfaCode: kfa93 }),
    l2: z.object({ patientNik: nik, prescribedKfaCode: kfa93, dispensedKfaCode: kfa93 }),
    l4: z.object({
      patient: z.object({
        nik,
        name: z.string().min(1).max(200),
        birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a YYYY-MM-DD date'),
        gender: z.enum(['male', 'female']),
      }),
    }),
  }),
});

/** What the live seed says about the sandbox: our Location, the dummies and the KFA products each case uses. */
export type LiveSeed = z.infer<typeof liveSeedSchema>;

/** Reads and validates the live seed; throws naming the file and the bad fields. */
export async function loadLiveSeed(path: string): Promise<LiveSeed> {
  let json: unknown;
  try {
    json = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    throw new LiveCheckRefused(`the live seed at "${path}" must be a readable JSON file (the wizard writes it; see live-seed.example.json)`, { cause: err });
  }
  const parsed = liveSeedSchema.safeParse(json);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new LiveCheckRefused(`the live seed at "${path}" is invalid; ${problems.join('; ')}`);
  }
  return parsed.data;
}
