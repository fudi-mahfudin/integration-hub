import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accessToken, bootMock, encounter, fhir, world, type BootedMock } from './support/boot-mock.js';

const NIK = 'https://fhir.kemkes.go.id/id/nik';

/**
 * The sandbox answers every FHIR call as `application/json`, not
 * `application/fhir+json`, success and error alike (contract check run
 * 20261128120120, #82). The mock matches it.
 */
describe('FHIR media type', () => {
  let mock: BootedMock;
  let token: string;

  beforeAll(async () => {
    mock = await bootMock();
  });
  afterAll(async () => mock?.close());
  beforeEach(async () => {
    await mock.client.reset();
    token = await accessToken(mock.baseUrl);
  });

  function mediaTypeOf(res: Response): string | undefined {
    return res.headers.get('content-type')?.split(';')[0]?.trim();
  }

  it('answers a search as application/json', async () => {
    const res = await fhir(mock.baseUrl, token, `Patient?identifier=${NIK}|${world.patients[0]?.nik}`);

    expect(res.status).toBe(200);
    expect(mediaTypeOf(res)).toBe('application/json');
  });

  it('answers a create as application/json', async () => {
    const res = await fhir(mock.baseUrl, token, 'Encounter', encounter());

    expect(res.status).toBe(201);
    expect(mediaTypeOf(res)).toBe('application/json');
  });

  it('answers a rejected payload (400) as application/json', async () => {
    const res = await fhir(mock.baseUrl, token, 'Encounter', encounter(undefined, { period: { start: '2026-03-02T08:00:00+07:00' } }));

    expect(res.status).toBe(400);
    expect(mediaTypeOf(res)).toBe('application/json');
  });

  it('answers a call without a valid token (401) as application/json', async () => {
    const res = await fhir(mock.baseUrl, null, `Patient?identifier=${NIK}|${world.patients[0]?.nik}`);

    expect(res.status).toBe(401);
    expect(mediaTypeOf(res)).toBe('application/json');
  });

  it('answers an unknown path (404) as application/json', async () => {
    const res = await fhir(mock.baseUrl, token, 'Encounter/some-id/_history');

    expect(res.status).toBe(404);
    expect(mediaTypeOf(res)).toBe('application/json');
  });
});
