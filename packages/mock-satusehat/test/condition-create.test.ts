import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accessToken, bootMock, condition, createdId, encounter, fhir, world, type BootedMock } from './support/boot-mock.js';

const CONDITION_SYSTEM = `http://sys-ids.kemkes.go.id/condition/${world.organization.id}`;

describe('Condition create and search', () => {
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

  const createEncounter = (visitKey: string) => fhir(mock.baseUrl, token, 'Encounter', encounter(visitKey)).then(createdId);

  it('stores a valid Condition on a held Encounter and logs it under that visit and its condition identifier', async () => {
    const encounterId = await createEncounter('V-dx');
    const body = condition(encounterId, 'V-dx');

    const res = await fhir(mock.baseUrl, token, 'Condition', body);

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      ...body,
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      meta: { versionId: '1', lastUpdated: expect.any(String) },
    });
    const [entry] = await mock.client.log({ resourceType: 'Condition' });
    expect(entry).toMatchObject({ method: 'POST', visitKey: 'V-dx', businessIdentifier: `${CONDITION_SYSTEM}|V-dx`, effect: 'created' });
  });

  it('finds stored Conditions by their condition identifier, logged under their visit', async () => {
    const encounterId = await createEncounter('V-dx-search');
    await fhir(mock.baseUrl, token, 'Condition', condition(encounterId, 'V-dx-search'));

    const hit = await fhir(mock.baseUrl, token, `Condition?identifier=${CONDITION_SYSTEM}|V-dx-search`);
    const miss = await fhir(mock.baseUrl, token, `Condition?identifier=${CONDITION_SYSTEM}|V-none`);

    expect(hit.status).toBe(200);
    expect(await hit.json()).toMatchObject({ total: 1, entry: [{ resource: { resourceType: 'Condition', code: { coding: [{ code: 'J00' }] } } }] });
    expect(await miss.json()).toMatchObject({ total: 0 });
    const searches = (await mock.client.log({ resourceType: 'Condition' })).filter((e) => e.method === 'GET');
    expect(searches.map((e) => e.visitKey)).toEqual(['V-dx-search', null]);
  });

  it('reports a second Condition for one condition identifier as a duplicate submission', async () => {
    const encounterId = await createEncounter('V-dx-twice');
    await fhir(mock.baseUrl, token, 'Condition', condition(encounterId, 'V-dx-twice'));

    await fhir(mock.baseUrl, token, 'Condition', condition(encounterId, 'V-dx-twice'));

    expect((await mock.client.report()).duplicates).toMatchObject([
      { resourceType: 'Condition', effect: 'created', businessIdentifier: `${CONDITION_SYSTEM}|V-dx-twice`, visitKey: 'V-dx-twice' },
    ]);
  });

  it('rejects a Condition on an Encounter it does not hold with 400 REFERENCE_NOT_FOUND, storing nothing', async () => {
    const res = await fhir(mock.baseUrl, token, 'Condition', condition('00000000-0000-4000-8000-000000000000', 'V-dx-orphan'));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ issue: [{ details: { coding: [{ code: 'REFERENCE_NOT_FOUND' }] }, expression: ['Condition.encounter'] }] });
    const search = await fhir(mock.baseUrl, token, `Condition?identifier=${CONDITION_SYSTEM}|V-dx-orphan`);
    expect(await search.json()).toMatchObject({ total: 0 });
  });

  it.each([
    ['no ICD-10 code', { code: { coding: [{ system: 'http://snomed.info/sct', code: '82272006' }] } }, 'Condition.code'],
    ['an ICD-10 code that is not one', { code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10', code: 'common cold' }] } }, 'Condition.code'],
    ['no subject', { subject: undefined }, 'Condition.subject'],
    ['no clinicalStatus', { clinicalStatus: undefined }, 'Condition.clinicalStatus'],
    ['no encounter-diagnosis category', { category: [] }, 'Condition.category'],
    ['no condition/{org} identifier', { identifier: [] }, 'Condition.identifier'],
  ])('rejects a Condition with %s with 400 PAYLOAD_INVALID', async (_, overrides, path) => {
    const encounterId = await createEncounter('V-dx-bad');

    const res = await fhir(mock.baseUrl, token, 'Condition', condition(encounterId, 'V-dx-bad', overrides));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ issue: expect.arrayContaining([expect.objectContaining({ details: expect.objectContaining({ coding: [expect.objectContaining({ code: 'PAYLOAD_INVALID' })] }), expression: [path] })]) });
  });

  it('answers 401 to a create without a valid token', async () => {
    const encounterId = await createEncounter('V-dx-noauth');

    expect((await fhir(mock.baseUrl, null, 'Condition', condition(encounterId, 'V-dx-noauth'))).status).toBe(401);
  });
});
