import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import type { SandboxAccess } from './config.js';

/** The sandbox gave no usable answer (5xx, 429, a timeout, a cut connection): nothing was learned, which makes a check inconclusive. */
export class SandboxUnavailable extends Error {
  override name = 'SandboxUnavailable';
}

/** The sandbox answered, but not as a read is answered (an unexpected 4xx or body): a mismatch. */
export class SandboxAnswerError extends Error {
  override name = 'SandboxAnswerError';
}

/** The sandbox answered 429: over its call quota, for now. */
class OverQuota extends SandboxUnavailable {
  override name = 'OverQuota';
}

/** A FHIR resource as read back: its id and the rest unparsed until a check looks at it. */
export type FhirRecord = { resourceType: string; id: string } & Record<string, unknown>;

/** What KFA v2 says about a product, as far as the live check's seed checks need it. */
export interface KfaProduct {
  /** Its KFA code. */
  code: string;
  /** 92 or 93, from the code. */
  level: number;
  /** The virtual product (92) an actual product derives from, or null. */
  parent92: string | null;
  /** Its active ingredients' KFA 91 codes, sorted. */
  ingredients: string[];
}

/** A person's search criteria without a NIK. */
export interface PersonCriteria {
  name: string;
  birthDate: string;
  gender: 'male' | 'female';
}

/**
 * The live check's own reads of the sandbox: resolving the dummies and
 * products at start-up, and reading back what the hub delivered. Paced to
 * stay under the live-sandbox rate profile, apart from the hub's limiter.
 */
export interface SandboxReads {
  /** IHS numbers of the patients a NIK finds. */
  patientsByNik(nik: string): Promise<string[]>;
  /** IHS numbers of the patients a name + birthDate + gender finds. */
  patientsByPerson(person: PersonCriteria): Promise<string[]>;
  /** IHS numbers of the practitioners a NIK finds. */
  practitionersByNik(nik: string): Promise<string[]>;
  /** IHS numbers of the practitioners an IHS number finds under `nakes-his-number` (#86). */
  practitionersByIhsNumber(ihsNumber: string): Promise<string[]>;
  /**
   * A KFA product, or null when KFA v2 doesn't know it. A virtual product (92)
   * the lookup by code doesn't answer, as on the sandbox (#100), is described
   * by the first actual product (93) listed under it; null when none is.
   */
  kfaProduct(code: string): Promise<KfaProduct | null>;
  /** `GET {type}/{id}`: the record, or null on 404. */
  read(type: string, id: string): Promise<FhirRecord | null>;
  /** The records `identifier={system}|{value}` finds. */
  searchIdentifier(type: string, system: string, value: string): Promise<FhirRecord[]>;
}

const NIK_SYSTEM = 'https://fhir.kemkes.go.id/id/nik';
const PRACTITIONER_IHS_SYSTEM = 'https://fhir.kemkes.go.id/id/nakes-his-number';
const CALL_TIMEOUT_MS = 15_000;
/** How many times a read the sandbox answered 429 (its call quota, #49) is sent again, each after waiting the quota out. */
const QUOTA_RETRIES = 3;
/** The least time between two reads of one platform API: within the live-sandbox profile's 5 rps for FHIR and 2 rps for KFA (#13). */
const MIN_INTERVAL_MS = { fhir: 250, kfa: 500, auth: 0 } as const;

const tokenSchema = z.object({ access_token: z.string().min(1) });
const recordSchema = z.looseObject({ resourceType: z.string(), id: z.string() });
const bundleSchema = z.object({ entry: z.array(z.object({ resource: recordSchema })).nullish() });
const kfaRef = z.object({ kfa_code: z.string().min(1) });
const kfaSchema = z.object({
  result: z.object({ kfa_code: z.string().min(1), product_template: kfaRef.nullish(), active_ingredients: z.array(kfaRef).nullish() }).nullable(),
});

const templateProductsSchema = z.object({
  items: z.object({ data: z.array(z.object({ product_template: kfaRef, active_ingredients: z.array(kfaRef).nullish() })).nullable() }),
});

/**
 * The live check's reads, sent to `access`'s bases (the recording proxy) with
 * its credentials. A read the sandbox answers 429 is sent again after
 * `quotaWaitMs`, a few times: the sandbox's call quota counts calls over a
 * window it doesn't name and sends no `Retry-After` (#49).
 */
export function createSandboxReads(access: SandboxAccess, quotaWaitMs: number): SandboxReads {
  let token: Promise<string> | undefined;
  const nextAt = { fhir: 0, kfa: 0, auth: 0 };

  const pace = async (api: keyof typeof nextAt) => {
    const wait = nextAt[api] - Date.now();
    nextAt[api] = Math.max(Date.now(), nextAt[api]) + MIN_INTERVAL_MS[api];
    if (wait > 0) await sleep(wait);
  };

  /** `what` names the call by method and resource type, never by its path, which may hold an id. */
  const send = async (what: string, url: URL, init: RequestInit): Promise<{ status: number; body: unknown }> => {
    for (let retry = 0; ; retry++) {
      try {
        return await sendOnce(what, url, init);
      } catch (err) {
        if (!(err instanceof OverQuota) || retry === QUOTA_RETRIES) throw err;
        await sleep(quotaWaitMs);
      }
    }
  };

  const sendOnce = async (what: string, url: URL, init: RequestInit): Promise<{ status: number; body: unknown }> => {
    await pace(url.href.startsWith(access.kfaUrl.href) ? 'kfa' : url.href.startsWith(access.authUrl.href) ? 'auth' : 'fhir');
    let res: Response;
    let text: string;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
      text = await res.text();
    } catch (err) {
      throw new SandboxUnavailable(`${what} got no answer (${err instanceof Error ? err.name : 'unknown error'})`, { cause: err });
    }
    if (res.status === 429) throw new OverQuota(`${what} answered 429`);
    if (res.status >= 500) throw new SandboxUnavailable(`${what} answered ${res.status}`);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: a parse below names the path.
      body = undefined;
    }
    return { status: res.status, body };
  };

  const fetchToken = async (): Promise<string> => {
    const url = new URL('accesstoken?grant_type=client_credentials', access.authUrl);
    const form = new URLSearchParams({ client_id: access.clientId, client_secret: access.clientSecret });
    const { status, body } = await send('the token request', url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
    const parsed = tokenSchema.safeParse(body);
    if (status !== 200 || !parsed.success) throw new SandboxAnswerError(`the token request answered ${status} without an access token`);
    return parsed.data.access_token;
  };

  const get = async (what: string, url: URL): Promise<{ status: number; body: unknown }> => {
    token ??= fetchToken().catch((err: unknown) => {
      token = undefined;
      throw err;
    });
    return send(what, url, { method: 'GET', headers: { authorization: `Bearer ${await token}`, accept: 'application/json' } });
  };

  const search = async (type: string, query: Record<string, string>): Promise<FhirRecord[]> => {
    const url = new URL(`${type}?${new URLSearchParams(query)}`, access.fhirUrl);
    const { status, body } = await get(`a ${type} search`, url);
    const parsed = bundleSchema.safeParse(body);
    if (status !== 200 || !parsed.success) throw new SandboxAnswerError(`a ${type} search answered ${status}${parsed.success ? '' : ', not a Bundle'}`);
    return parsed.data.entry?.map((e) => e.resource) ?? [];
  };
  const ids = (records: FhirRecord[]) => records.map((r) => r.id);

  const virtualProduct = async (code: string): Promise<KfaProduct | null> => {
    const query = new URLSearchParams({ page: '1', size: '1', product_type: 'farmasi', template_code: code });
    const { status, body } = await get('the KFA template listing', new URL(`products/all?${query}`, access.kfaUrl));
    if (status === 404) return null;
    const parsed = templateProductsSchema.safeParse(body);
    if (status !== 200 || !parsed.success) throw new SandboxAnswerError(`the KFA template listing answered ${status}${parsed.success ? '' : ', not a product listing'}`);
    const [derived] = parsed.data.items.data ?? [];
    if (!derived) return null;
    if (derived.product_template.kfa_code !== code) throw new SandboxAnswerError(`the KFA template listing of ${code} listed a product of KFA ${derived.product_template.kfa_code}`);
    return { code, level: 92, parent92: null, ingredients: (derived.active_ingredients ?? []).map((i) => i.kfa_code).sort() };
  };

  return {
    patientsByNik: async (nik) => ids(await search('Patient', { identifier: `${NIK_SYSTEM}|${nik}` })),
    patientsByPerson: async (p) => ids(await search('Patient', { name: p.name, birthdate: p.birthDate, gender: p.gender })),
    practitionersByNik: async (nik) => ids(await search('Practitioner', { identifier: `${NIK_SYSTEM}|${nik}` })),
    practitionersByIhsNumber: async (ihs) => ids(await search('Practitioner', { identifier: `${PRACTITIONER_IHS_SYSTEM}|${ihs}` })),
    searchIdentifier: (type, system, value) => search(type, { identifier: `${system}|${value}` }),
    async kfaProduct(code) {
      const { status, body } = await get('the KFA lookup', new URL(`products?${new URLSearchParams({ identifier: 'kfa', code })}`, access.kfaUrl));
      const parsed = status === 404 ? undefined : kfaSchema.safeParse(body);
      if (parsed && (status !== 200 || !parsed.success)) throw new SandboxAnswerError(`the KFA lookup answered ${status}${parsed.success ? '' : ', not a KFA product'}`);
      const result = parsed?.data?.result ?? null;
      if (result === null) return levelOf(code) === 92 ? virtualProduct(code) : null;
      return {
        code: result.kfa_code,
        level: levelOf(result.kfa_code),
        parent92: result.product_template?.kfa_code ?? null,
        ingredients: (result.active_ingredients ?? []).map((i) => i.kfa_code).sort(),
      };
    },
    async read(type, id) {
      const { status, body } = await get(`GET ${type}/{id}`, new URL(`${type}/${encodeURIComponent(id)}`, access.fhirUrl));
      if (status === 404) return null;
      const parsed = recordSchema.safeParse(body);
      if (status !== 200 || !parsed.success) throw new SandboxAnswerError(`GET ${type}/{id} answered ${status}${parsed.success ? '' : ', not a resource'}`);
      return parsed.data;
    },
  };
}

/** KFA v2 carries no level field: a code's level is its two-digit prefix. */
function levelOf(code: string): number {
  return Number(code.slice(0, 2));
}
