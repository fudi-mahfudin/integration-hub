import type { WorldKfaIngredient, WorldKfaProduct } from '../world/world.js';
import { defineTemplate } from './provenance.js';

/** One KFA record as KFA v2 describes it, in a lookup by code and in a template listing. */
export interface KfaProductResult {
  kfa_code: string;
  name: string;
  active: boolean;
  dosage_form: { code: string; name: string } | null;
  product_template: { kfa_code: string; name: string } | null;
  active_ingredients: { kfa_code: string; zat_aktif: string }[];
}

/** An actual product (93) from the world's catalogue, with its virtual product (92) and its active ingredients. */
export interface KfaActualProduct {
  product: WorldKfaProduct;
  template: WorldKfaProduct | undefined;
  ingredients: readonly WorldKfaIngredient[];
}

function resultOf({ product, template, ingredients }: KfaActualProduct): KfaProductResult {
  return {
    kfa_code: product.code,
    name: product.display,
    active: true,
    dosage_form: { code: product.doseForm.code, name: product.doseForm.display },
    product_template: template ? { kfa_code: template.code, name: template.display } : null,
    active_ingredients: ingredients.map((i) => ({ kfa_code: i.code, zat_aktif: i.display })),
  };
}

/** The body of a KFA v2 product lookup by code: one result, or none. */
export interface KfaLookupBody {
  total: number;
  result: KfaProductResult | null;
}

/** A KFA v2 product lookup by code, answered from the world's catalogue. */
export const kfaLookup = defineTemplate(
  'kfaLookup',
  {
    tag: 'assumed',
    note: 'KFA v2 product by code; product_template.kfa_code and active_ingredients[].kfa_code are named by the research (#2, #10), the envelope is unverified',
    fields: {
      'result.dosage_form': { tag: 'assumed', note: 'field name and code/name shape are unverified' },
      result: { tag: 'assumed', note: 'null for an unknown code and for a virtual product (92), as the sandbox answered on 2026-11-30 (#100)' },
    },
  },
  (found: KfaActualProduct | { ingredient: WorldKfaIngredient } | undefined): KfaLookupBody => {
    if (found === undefined) return { total: 0, result: null };
    if ('ingredient' in found) {
      const { ingredient } = found;
      return {
        total: 1,
        result: { kfa_code: ingredient.code, name: ingredient.display, active: true, dosage_form: null, product_template: null, active_ingredients: [] },
      };
    }
    return { total: 1, result: resultOf(found) };
  },
);

/** The body of a KFA v2 template listing: one page of the actual products (93) derived from a virtual product (92). */
export interface KfaTemplateProductsBody {
  total: number;
  page: number;
  size: number;
  /** `data` is null, not empty, when nothing derives from the code. */
  items: { data: KfaProductResult[] | null };
}

/**
 * `GET /kfa-v2/products/all?page=&size=&product_type=farmasi&template_code=`:
 * the one way KFA v2 describes a virtual product (92), which the lookup by
 * code does not answer (#100).
 */
export const kfaTemplateProducts = defineTemplate(
  'kfaTemplateProducts',
  {
    tag: 'assumed',
    note: 'KFA v2 template listing; the envelope and the fields the hub reads were read from the sandbox on 2026-11-30 (#100), not yet by a contract check',
  },
  (listing: { total: number; page: number; size: number; products: readonly KfaActualProduct[] }): KfaTemplateProductsBody => ({
    total: listing.total,
    page: listing.page,
    size: listing.size,
    items: { data: listing.products.length === 0 ? null : listing.products.map(resultOf) },
  }),
);
