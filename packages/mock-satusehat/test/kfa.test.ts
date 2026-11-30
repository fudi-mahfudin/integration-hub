import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessToken, bootMock, type BootedMock } from './support/boot-mock.js';

/** `GET /kfa-v2/products?…` with a bearer token. */
function kfa(baseUrl: URL, token: string | null, query: string): Promise<Response> {
  return kfaGet(baseUrl, token, `products?${query}`);
}

/** `GET /kfa-v2/products/all?…` (the template listing) with a bearer token. */
function listing(baseUrl: URL, token: string | null, query: string): Promise<Response> {
  return kfaGet(baseUrl, token, `products/all?${query}`);
}

function kfaGet(baseUrl: URL, token: string | null, path: string): Promise<Response> {
  return fetch(new URL(`kfa-v2/${path}`, baseUrl), {
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
  });
}

describe('KFA v2 product lookup', () => {
  let mock: BootedMock;
  let token: string;

  beforeAll(async () => {
    mock = await bootMock();
    token = await accessToken(mock.baseUrl);
  });
  afterAll(async () => mock?.close());

  it('answers an actual product (93) with its dose form, its virtual product and its active ingredients', async () => {
    const res = await kfa(mock.baseUrl, token, 'identifier=kfa&code=93000004');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      total: 1,
      result: {
        kfa_code: '93000004',
        name: 'Amoksisilin 500 mg Kapsul (Fiktif Farma C)',
        active: true,
        dosage_form: { code: 'BS019', name: 'Kapsul' },
        product_template: { kfa_code: '92000003', name: 'Amoksisilin 500 mg Kapsul' },
        active_ingredients: [{ kfa_code: '91000002', zat_aktif: 'Amoksisilin' }],
      },
    });
  });

  it('answers a virtual product (92) with no result, as the sandbox does (#100)', async () => {
    const res = await kfa(mock.baseUrl, token, 'identifier=kfa&code=92000004');

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ result: null });
  });

  it('lists the actual products (93) derived from a virtual product (92), each with its template, dose form and ingredients', async () => {
    const res = await listing(mock.baseUrl, token, 'page=1&size=10&product_type=farmasi&template_code=92000003');

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      total: 2,
      page: 1,
      size: 10,
      items: {
        data: [
          {
            kfa_code: '93000004',
            name: 'Amoksisilin 500 mg Kapsul (Fiktif Farma C)',
            dosage_form: { code: 'BS019', name: 'Kapsul' },
            product_template: { kfa_code: '92000003', name: 'Amoksisilin 500 mg Kapsul' },
            active_ingredients: [{ kfa_code: '91000002', zat_aktif: 'Amoksisilin' }],
          },
          { kfa_code: '93000005', product_template: { kfa_code: '92000003' } },
        ],
      },
    });
  });

  it('pages a template listing, and lists nothing for a code with no derived products, as the sandbox does', async () => {
    const page2 = await listing(mock.baseUrl, token, 'page=2&size=1&product_type=farmasi&template_code=92000003');
    expect(await page2.json()).toMatchObject({ total: 2, page: 2, size: 1, items: { data: [{ kfa_code: '93000005' }] } });

    const none = await listing(mock.baseUrl, token, 'page=1&size=10&product_type=farmasi&template_code=93000004');
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual({ total: 0, page: 1, size: 10, items: { data: null } });
  });

  it('answers 400 to a template listing missing its paging, product type or template code', async () => {
    expect((await listing(mock.baseUrl, token, 'product_type=farmasi&template_code=92000003')).status).toBe(400);
    expect((await listing(mock.baseUrl, token, 'page=1&size=10&template_code=92000003')).status).toBe(400);
    expect((await listing(mock.baseUrl, token, 'page=0&size=10&product_type=farmasi&template_code=92000003')).status).toBe(400);
    expect((await listing(mock.baseUrl, null, 'page=1&size=10&product_type=farmasi&template_code=92000003')).status).toBe(401);
  });

  it('answers an ingredient (91) with no dose form, so a level check can reject it', async () => {
    const res = await kfa(mock.baseUrl, token, 'identifier=kfa&code=91000001');

    expect(await res.json()).toMatchObject({
      total: 1,
      result: { kfa_code: '91000001', name: 'Parasetamol', dosage_form: null, product_template: null, active_ingredients: [] },
    });
  });

  it('answers an unknown code with no result', async () => {
    const res = await kfa(mock.baseUrl, token, 'identifier=kfa&code=93999999');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ total: 0, result: null });
  });

  it('answers 400 to any other query and 401 without a valid token', async () => {
    expect((await kfa(mock.baseUrl, token, 'code=93000004')).status).toBe(400);
    expect((await kfa(mock.baseUrl, null, 'identifier=kfa&code=93000004')).status).toBe(401);
  });

  it('logs each lookup with no visit and no effect', async () => {
    await kfa(mock.baseUrl, token, 'identifier=kfa&code=93000001');

    const [entry] = (await mock.client.log({ resourceType: 'KfaProduct' })).slice(-1);
    expect(entry).toMatchObject({ method: 'GET', visitKey: null, effect: 'none', response: { status: 200 } });
  });
});
