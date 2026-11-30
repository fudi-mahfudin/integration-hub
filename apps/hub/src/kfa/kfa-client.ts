import { z } from 'zod';
import type { SatusehatConfig } from '../config.js';
import { SatusehatRequestError, SatusehatResponseError } from '../satusehat/errors.js';
import type { AttemptCalls, SatusehatTransport } from '../satusehat/transport.js';
import { parseKfaProduct, type KfaCode, type KfaDetails } from './kfa-product.js';

/** What a KFA v2 lookup answered: the status read, and the details, or `undefined` when KFA has no such code. */
export interface KfaLookup {
  /** The status of the last call: for a virtual product (92) the lookup by code doesn't answer, the template listing's. */
  httpStatus: 200 | 404;
  details: KfaDetails | undefined;
}

/** The KFA v2 calls the hub makes. They take the same access token as FHIR (#14). */
export interface KfaClient {
  /**
   * Looks `code` up. KFA has no such code when it answers 200 with no result
   * or 404 (which of the two the real KFA v2 sends is unverified). The lookup
   * by code doesn't answer a virtual product (92) on the sandbox (#100), so
   * a 92 it doesn't answer is described from the first actual product (93)
   * KFA lists under it: its template's code and name, dose form and active
   * ingredients, which a virtual product fixes for every 93 under it. A 92
   * with no 93 under it is unknown. Any other status throws
   * `SatusehatRequestError`; a body of the wrong shape throws
   * `SatusehatResponseError`; no full answer within the time limit throws
   * `SatusehatTimeoutError` (see `SatusehatTransport`).
   */
  findProduct(code: KfaCode): Promise<KfaLookup>;
}

const kfaRef = z.object({ kfa_code: z.string().min(1) });
const doseFormSchema = z.object({ code: z.string().min(1), name: z.string().min(1) });

/** The fields of `GET products?identifier=kfa&code=` the hub reads (#10); everything else is ignored. */
const lookupSchema = z.object({
  result: z
    .object({
      kfa_code: z.string().min(1),
      name: z.string().min(1),
      dosage_form: doseFormSchema.nullish(),
      product_template: kfaRef.nullish(),
      active_ingredients: z.array(kfaRef).nullish(),
    })
    .nullable(),
});

/** The fields of `GET products/all?template_code=` the hub reads (#100): a 93's template, dose form and ingredients. */
const templateProductsSchema = z.object({
  items: z.object({
    data: z
      .array(
        z.object({
          dosage_form: doseFormSchema.nullish(),
          product_template: z.object({ kfa_code: z.string().min(1), name: z.string().min(1) }),
          active_ingredients: z.array(kfaRef).nullish(),
        }),
      )
      .nullable(),
  }),
});

/**
 * Builds the KFA v2 client for one attempt, over the process's transport (the
 * same token as FHIR, timeouts, read retries) and the attempt's `calls`.
 * Only the composition root calls this.
 */
export function createKfaClient(deps: { config: Pick<SatusehatConfig, 'kfaUrl'>; transport: SatusehatTransport; calls: AttemptCalls }): KfaClient {
  const { config, transport, calls } = deps;
  const get = (url: URL) => transport.send(calls, { api: 'kfa', method: 'GET', url, accept: 'application/json' });

  /** GETs `url` and parses its JSON body with `schema`; undefined on 404. */
  async function getJson<T>(url: URL, schema: z.ZodType<T>, what: string): Promise<T | undefined> {
    const res = await get(url);
    const { text } = res;
    if (res.status === 404) return undefined;
    if (res.status !== 200) throw new SatusehatRequestError('GET', url, res.status, text, res.retryAfter);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      // No cause: the SyntaxError's message quotes the body, which is never logged (#40).
      throw new SatusehatResponseError('GET', url, 'a body that is not JSON');
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const problems = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
      throw new SatusehatResponseError('GET', url, `an unexpected ${what}; ${problems.join('; ')}`);
    }
    return parsed.data;
  }

  /** The details of the virtual product `code`, from the first actual product KFA lists under it (#100); undefined when none is. */
  async function describeVirtualProduct(code: KfaCode): Promise<KfaLookup> {
    const query = new URLSearchParams({ page: '1', size: '1', product_type: 'farmasi', template_code: code });
    const url = new URL(`products/all?${query}`, config.kfaUrl);
    const body = await getJson(url, templateProductsSchema, 'KFA template listing');
    const [derived] = body?.items.data ?? [];
    if (!derived) return { httpStatus: body ? 200 : 404, details: undefined };
    const template = derived.product_template;
    if (template.kfa_code !== code) throw new SatusehatResponseError('GET', url, `a product of KFA ${template.kfa_code} in the listing of ${code}`);
    return { httpStatus: 200, details: detailsOf({ code, name: template.name, parent92: null, dosageForm: derived.dosage_form, activeIngredients: derived.active_ingredients }) };
  }

  return {
    async findProduct(code) {
      const url = new URL(`products?${new URLSearchParams({ identifier: 'kfa', code })}`, config.kfaUrl);
      const body = await getJson(url, lookupSchema, 'KFA body');
      const result = body?.result ?? null;
      if (result === null) return levelOf(code) === 92 ? describeVirtualProduct(code) : { httpStatus: body ? 200 : 404, details: undefined };
      if (result.kfa_code !== code) throw new SatusehatResponseError('GET', url, `KFA ${result.kfa_code} for the lookup of ${code}`);
      const details = detailsOf({
        code,
        name: result.name,
        parent92: result.product_template?.kfa_code ?? null,
        dosageForm: result.dosage_form,
        activeIngredients: result.active_ingredients,
      });
      return { httpStatus: 200, details };
    },
  };
}

/** KFA v2 carries no level field: a code's level is its two-digit prefix (91 ingredient, 92 virtual, 93 actual product). */
function levelOf(code: KfaCode): number {
  return Number(code.slice(0, 2));
}

function detailsOf(answer: {
  code: KfaCode;
  name: string;
  parent92: string | null;
  dosageForm: z.infer<typeof doseFormSchema> | null | undefined;
  activeIngredients: readonly { kfa_code: string }[] | null | undefined;
}): KfaDetails {
  const { code, name, parent92, dosageForm, activeIngredients } = answer;
  return {
    product: parseKfaProduct({ code, level: levelOf(code), parent92, activeIngredients: (activeIngredients ?? []).map((i) => i.kfa_code) }),
    display: name,
    doseForm: dosageForm ? { code: dosageForm.code, display: dosageForm.name } : null,
  };
}
