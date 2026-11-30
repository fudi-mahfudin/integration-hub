import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accessToken, bootMock, createdId, encounter, fhir, world, type BootedMock } from './support/boot-mock.js';

// A FHIR read by id (`GET {type}/{id}`), which the live check's read-back sends (#49).
describe('read by id', () => {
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

  it('answers a stored record as it is stored', async () => {
    const id = await createdId(await fhir(mock.baseUrl, token, 'Encounter', encounter()));

    const res = await fhir(mock.baseUrl, token, `Encounter/${id}`);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ resourceType: 'Encounter', id, status: 'arrived', meta: { versionId: '1' } });
    expect((await mock.client.log({ resourceType: 'Encounter' })).at(-1)).toMatchObject({ method: 'GET', response: { status: 200 }, effect: 'none' });
  });

  it('answers a world patient, practitioner and location by their ids', async () => {
    const [patient] = world.patients;
    const [practitioner] = world.practitioners;
    const [location] = world.locations;

    const answers = await Promise.all(
      [`Patient/${patient?.ihsNumber}`, `Practitioner/${practitioner?.ihsNumber}`, `Location/${location?.id}`].map(async (path) => {
        const res = await fhir(mock.baseUrl, token, path);
        return { status: res.status, body: await res.json() };
      }),
    );

    expect(answers).toMatchObject([
      { status: 200, body: { resourceType: 'Patient', id: patient?.ihsNumber } },
      { status: 200, body: { resourceType: 'Practitioner', id: practitioner?.ihsNumber } },
      { status: 200, body: { resourceType: 'Location', id: location?.id } },
    ]);
  });

  it('answers 404 for an id it does not hold, and 401 without a token', async () => {
    expect((await fhir(mock.baseUrl, token, 'MedicationDispense/00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await fhir(mock.baseUrl, null, `Patient/${world.patients[0]?.ihsNumber}`)).status).toBe(401);
  });
});
