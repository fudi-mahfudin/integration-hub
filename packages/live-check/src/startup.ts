import type { Identities } from './cases.js';
import { LiveCheckRefused, type LiveSeed } from './config.js';
import type { KfaProduct, SandboxReads } from './sandbox-reads.js';

/**
 * Resolves the live seed at the sandbox before anything is sent (#14: the
 * dummy list has changed before): every patient NIK finds exactly one
 * patient, L4's name + birthDate + gender finds that same one, the prescriber
 * NIK and the pharmacist's IHS number one practitioner each, our Location is
 * there, and each case's KFA products are what the case needs. Throws
 * `LiveCheckRefused` naming the seed field that doesn't resolve; a sandbox
 * that doesn't answer throws `SandboxUnavailable`.
 */
export async function resolveSeed(seed: LiveSeed, reads: SandboxReads): Promise<Identities> {
  const { l1, l2, l4 } = seed.liveCheck;
  const one = (field: string, what: string, found: string[]): string => {
    const [only] = found;
    if (found.length !== 1 || only === undefined) throw new LiveCheckRefused(`live seed ${field}: the sandbox found ${found.length} ${what}, expected exactly 1`);
    return only;
  };
  const patients = {
    L1: one('liveCheck.l1.patientNik', 'patients by NIK', await reads.patientsByNik(l1.patientNik)),
    L2: one('liveCheck.l2.patientNik', 'patients by NIK', await reads.patientsByNik(l2.patientNik)),
    L4: one('liveCheck.l4.patient.nik', 'patients by NIK', await reads.patientsByNik(l4.patient.nik)),
  };
  if (new Set(Object.values(patients)).size !== 3) throw new LiveCheckRefused('live seed liveCheck: L1, L2 and L4 must each have a patient of their own');
  const byPerson = one('liveCheck.l4.patient', 'patients by name + birthDate + gender', await reads.patientsByPerson(l4.patient));
  if (byPerson !== patients.L4) throw new LiveCheckRefused('live seed liveCheck.l4.patient: its name + birthDate + gender find another patient than its NIK');
  const prescriber = one('practitionerNik', 'practitioners by NIK', await reads.practitionersByNik(seed.practitionerNik));
  const pharmacist = one('pharmacistIhsNumber', 'practitioners by IHS number', await reads.practitionersByIhsNumber(seed.pharmacistIhsNumber));
  if (prescriber === pharmacist) throw new LiveCheckRefused('live seed practitionerNik: the prescriber must not be the dispensing pharmacist');
  if ((await reads.read('Location', seed.locationId)) === null) throw new LiveCheckRefused('live seed locationId: the sandbox has no such Location');

  const product = async (field: string, code: string, level: 92 | 93): Promise<KfaProduct> => {
    const found = await reads.kfaProduct(code);
    if (found === null) throw new LiveCheckRefused(`live seed ${field}: KFA v2 does not know the product`);
    if (found.level !== level) throw new LiveCheckRefused(`live seed ${field}: must be a KFA ${level}, KFA v2 says ${found.level}`);
    return found;
  };
  const l1Prescribed = await product('liveCheck.l1.prescribedKfaCode', l1.prescribedKfaCode, 92);
  const l1Dispensed = await product('liveCheck.l1.dispensedKfaCode', l1.dispensedKfaCode, 93);
  if (l1Dispensed.parent92 !== l1Prescribed.code) throw new LiveCheckRefused('live seed liveCheck.l1.dispensedKfaCode: must derive from liveCheck.l1.prescribedKfaCode (as prescribed, no substitution)');
  const l2Prescribed = await product('liveCheck.l2.prescribedKfaCode', l2.prescribedKfaCode, 93);
  const l2Dispensed = await product('liveCheck.l2.dispensedKfaCode', l2.dispensedKfaCode, 93);
  if (l2Dispensed.code === l2Prescribed.code || l2Dispensed.ingredients.join() !== l2Prescribed.ingredients.join() || l2Dispensed.ingredients.length === 0) {
    throw new LiveCheckRefused('live seed liveCheck.l2: the dispensed product must be another KFA 93 with exactly the prescribed one’s active ingredients (a substitution)');
  }
  return { patients, prescriber, pharmacist };
}
