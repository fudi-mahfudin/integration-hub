# Live checks

A **Live check** (`pnpm live:check`, #49) runs four fixed fictional cases through the whole hub against the real SATUSEHAT sandbox, and confirms that each visit actually lands there. The [Contract check](../README.md#contract-check) asks whether the sandbox's answers have the shape the mock gives. The Live check asks whether a visit gets delivered. Design: #18.

## When

- Before closing each milestone (M1-M3), and after a SATUSEHAT portal version bump.
- By hand only. It refuses to run when `CI` is set.
- **Contract check first**, in the same sitting. Fix what it finds before running this one.

## Set up once

The sandbox credential `/wizard` writes the git-ignored `.env.live` and `live-seed.json` (see `.env.live.example` and `live-seed.example.json`). The live check reads the seed's `locationId`, `practitionerNik` (the prescriber, a dummy who is not a pharmacist) and `pharmacistIhsNumber` (the dispenser, the dummy pharmacist `10001915884`, named by IHS number because it no longer resolves by NIK, see `docs/research/sandbox-dummy-pharmacist.md`), plus its `liveCheck` block:

| Field | What |
|---|---|
| `l1.patientNik`, `l2.patientNik` | A different official dummy patient for each case |
| `l4.patient` | A third dummy: its `nik`, and the `name`, `birthDate` and `gender` L4 finds it by instead |
| `l1.prescribedKfaCode`, `l1.dispensedKfaCode` | A KFA 92 and a 93 derived from it, Tablet or Kapsul (L4 uses them too) |
| `l2.prescribedKfaCode`, `l2.dispensedKfaCode` | Two different KFA 93s with exactly the same active ingredients (a substitution) |

The sandbox's Practitioner records carry no `qualification` (#86), so nothing there can show that the prescriber is not a pharmacist. The live check only checks that the prescriber is not the dispenser; choosing a non-pharmacist dummy is up to the seed.

At start-up, before it sends any event, the live check resolves all of these at the sandbox. Each NIK must find exactly one person, L4's name, birthDate and gender must find the same patient as its NIK, and the Location and the KFA products must be as the table says. If any doesn't hold, it refuses (exit 2) and names the seed field. Docker's Postgres and Redis must be running (`pnpm deps:up`).

## Run

```sh
pnpm live:check --portal-version=7.23   # the version in the portal's banner
```

It builds the hub, then:

1. Drops and creates the empty hub database `hub_live`. It starts the built hub service and one worker on it with `SATUSEHAT_PROFILE=live-sandbox` forced (5 and 2 rps), scheduled reconciliation off, and Redis database 1.
2. Maps our Location and the cases' drug codes, then sends L1, L2 and L4. Visit numbers are `LIVE-<runId>-<case>` (`runId` is the UTC `yyyymmddHHMMss`). The idempotency keys and prescription numbers derive from them.
3. Waits up to 10 minutes for the cases to settle. A dead-lettered case is never replayed.
4. Reads every record back from the sandbox: a GET by the stored remote id, and a search by our identifier that must find exactly that one. It checks the patient's and practitioners' IHS numbers, the KFA codes (92 on the MedicationRequest, 93 on the MedicationDispense), L2's substitution (type `G`), the diagnosis, and that the Encounter is `finished` after update visit.
5. Runs one reconciliation run over the three cases. It must find no divergence.
6. Drops and creates `hub_live_l3`, and sends L1's first three events into it (L3). The hub must find L1's records instead of creating any: no FHIR write reaches the sandbox, and the remote ids are L1's.

All traffic to the sandbox, the hub's and the live check's own, goes through a local recording proxy. The raw exchanges (client secret and tokens left out), the hub's and the worker's logs, and the per-case `report.md` (status, remote ids, attempts) go to the git-ignored `.recordings/live/<runId>/`. Never commit or share them (#4).

## Cases

| Case | Applies from | What |
|---|---|---|
| L1 happy path | M1 | All five steps; a KFA 92 prescribed, a 93 derived from it dispensed |
| L2 substitution | M1 | Another 93 with the same active ingredients dispensed: type `G`, reason `OS` |
| L3 search-then-create hit | M2 | L1's first three events, same visit number, into a fresh hub database: zero new creates, the same remote ids. Not `visit.finished`: update visit would apply a second PUT. Skipped when L1 was not delivered without a problem (an L1 left only unchecked still lets L3 run) |
| L4 patient fallback | M2 | No NIK: the patient found by name + birthDate + gender |

A case needing a step the hub doesn't have yet is `skipped`.

## Outcomes and what they trigger

- **pass**: every check held.
- **fail**: the case was dead-lettered (recorded with its reason, not replayed), a check found a mismatch, or reconciliation found a divergence. A mismatch is something that fails live but passes on the mock, or a read-back that differs. **Open an issue. Fix the mock first** (a template or a validation rule) so the suite goes red, then fix the hub, re-tag fixture provenance if needed, and rerun the Live check.
- **inconclusive**: the sandbox was unavailable (5xx, 429, timeouts, a cut connection, or a case still retrying when waiting ended), so something went unchecked. It is not a mismatch. Rerun later.
- **skipped**: see above.

Exit code: 0 pass, 1 fail, 3 inconclusive, 2 refused (nothing sent), 4 crashed. A run that crashes after start-up may already have sent events, so it still writes its report and its line here. The cases it judged keep their outcome; the rest are `inconclusive`.

A milestone can't close with an open mismatch unless this file records an explicit, reasoned waiver under **Waivers**.

## Waivers

None.

## Runs

Each run appends one line: date (UTC), commit, portal version, and each case's outcome. No ids, values or response content. Commit it with the run.

| Date | Commit | Portal | L1 | L2 | L3 | L4 |
|---|---|---|---|---|---|---|
| 2026-11-30 | cadf2a0 | 7.23 | fail | fail | skipped | fail |
| 2026-11-30 | 324a8a8 | 7.23 | inconclusive | inconclusive | skipped | inconclusive |
| 2026-11-30 | 1d727ba | 7.23 | inconclusive | inconclusive | skipped | inconclusive |
| 2026-11-30 | 9c64778 | 7.23 | pass | pass | pass | pass |
