# The sandbox's dummy pharmacist (#86)

Why `pharmacist-by-nik` found nobody on the sandbox, and which practitioner
dispenses there. Read and probed on **2026-11-29**. Following
the ruling on branch `research/sandbox-recording-terms` (#4, not yet merged),
this note gives no recorded identifiers or names. It uses only IHS numbers and
NIKs that the docs publish, plus counts, shapes, record dates and whether a
masked name fits the published one. The raw answers are in the git-ignored
`.recordings/research-86/`, and the contract-check runs are in
`.recordings/contract/`.

## Sources

| Tag | Source |
|---|---|
| **[PRAC]** | Katalog ReST API > Prerequisites > Practitioner: https://satusehat.kemkes.go.id/platform/docs/id/api-catalogue/onboardings/apis/practitioner/ (portal banner "Versi 7.23") |
| **[NEW]** | Changelog: https://satusehat.kemkes.go.id/platform/docs/id/whats-new/7/. The navigation lists Versi 1 to 7 only, and the latest entry is 7.23 (02 Apr 2026) |
| **[MD]** | FHIR > MedicationDispense: https://satusehat.kemkes.go.id/platform/docs/id/fhir/resources/medication-dispense/ |
| **[PM-FARM]** | Postman "04. Pelayanan - Farmasi", variables as recorded in #14's note on branch `research/satusehat-sandbox-test-data` (not yet merged) |
| **[LIVE]** | 20 read-only GETs against the sandbox Practitioner endpoint with our sandbox credential, plus the six contract-check runs 20261128120120 to 20261129043638 |

## Findings

**1. The published list has not changed since v7.23.** [PRAC] still shows the
same 10 rows that #14 copied, in two identical tables. Row 10, "apt. Aditya
Pradhana, S.Farm." (NIK `3578083008700010`, IHS `10001915884`), is still the
only pharmacist. [NEW] has no entry after 7.23. The only change to the list
is still 7.14 (18 Nov 2024). 7.20 (27 Sep 2025) adds that a facility "dapat
beremail ke helpdesk" (can email the helpdesk) when a health worker's NIK is
not found.

**2. The sandbox's Practitioner records no longer match the list.** [LIVE],
one NIK search per dummy (`identifier=https://fhir.kemkes.go.id/id/nik|…`):

| Row | Hits | What the hits are |
|---|---|---|
| 1 | 27 | Records with UUID ids (and two with mistyped numeric ids), created by other clients from Nov 2025. Their masked names don't fit "dr. Alexander". None is the platform record `10009880728` |
| 2, 3, 4, 7, **10** | 0 | — |
| 5 | 26 | All other clients' UUID records |
| 6 | 2 | Both other clients' UUID records |
| 8 | 2 | One other client's UUID record, plus the **platform record** `10018452434`. Its masked name fits "dr. Nathalie Tan, Sp.PK.", and it was last updated Nov 2024 |
| 9 | 1 | Another client's UUID record. Its masked name doesn't fit "Sheila Annisa S.Kep". Our `practitionerNik` has been resolving to this foreign record. The platform record `10014058550` is not returned |

The platform's own records look like this: `id` is the IHS number, with
identifiers `https://fhir.kemkes.go.id/id/nakes-his-number|{ihs}` and
`https://fhir.kemkes.go.id/id/nik|{nik}` (`use: official`). Other clients'
records have a UUID `id`. Their IHS number sits under
`http://sys-ids.kemkes.go.id/practitioner`, or they carry a UUID there.
[PRAC] and #14's matrix say that no client may write Practitioner. The
sandbox evidently let them.

**3. The pharmacist's record exists, but its NIK and name were overwritten.**
`GET Practitioner/10001915884` returns 200 with a platform-shaped record.
It was last updated **29 Jan 2026**. Its NIK now ends in `…002`, not `…010`,
and its masked name doesn't fit "apt. Aditya Pradhana". That is why the NIK
search returns `total: 0`. The record has no `qualification`, so nothing on the
sandbox says it is a pharmacist any more. Only the IHS number ties it to row 10.

**4. Lookups by name and by IHS number:**

| Request | Answer |
|---|---|
| `name=apt. Aditya Pradhana, S.Farm.&birthdate=1980-10-10&gender=female` | 200, 0 hits |
| `name=Aditya Pradhana&birthdate=1980-10-10&gender=female` (and `male`) | 200, 0 hits |
| `name=Aditya&birthdate=1980&gender=female` | 400 `Invalid query`, although [PRAC] documents `YYYY` |
| `name=Sheila Annisa&birthdate=1980-09-09&gender=female` (row 9) | 200, 0 hits |
| `identifier=http://sys-ids.kemkes.go.id/practitioner\|10001915884` (and row 9's `10014058550`) | 400 `Invalid identifier value` |
| `identifier=https://fhir.kemkes.go.id/id/nakes-his-number\|10001915884` | **200, exactly 1 hit: `10001915884`** |
| `identifier=https://fhir.kemkes.go.id/id/nakes-his-number\|10018452434` | 200, exactly 1 hit (seen in the terminal; the raw answer was not saved) |
| `GET Practitioner/10001915884` | 200 |

[PRAC] doesn't document the `nakes-his-number` search. It works because that
is the identifier system on the platform's own records.

**5. No other pharmacist is published.** [PM-FARM]'s pharmacist is row 10
(`PractitionerApoteker_id = 10001915884`), and its assistant pharmacist is row
9 (`10014058550`). Both are in the list above. There is no third source.

**6. The docs don't require the performer to be a pharmacist.** [MD]:
`performer.actor` is required, in the format
`Practitioner/{practitioner-ihs-number}`. No rule or error code about the
performer's role appears. The page cut off partway, so the rest was not read
verbatim.

## Decision

- **On the sandbox, the dispenser is the documented pharmacist by IHS number,
  `10001915884`.** It is still the record that row 10 and [PM-FARM] name, and
  its id is the IHS number. The contract check finds it with
  `Practitioner?identifier=https://fhir.kemkes.go.id/id/nakes-his-number|10001915884`.
  That search keeps the search-Bundle shape and returns exactly one hit.
  `live-seed.json` records `pharmacistIhsNumber` instead of `pharmacistNik`,
  and the probe is `pharmacist-by-ihs-number`.
- The mock answers the same search, and its practitioner hits carry the
  `nakes-his-number` identifier as the platform records do.
- **The sandbox accepts it as the performer.** Contract check 20261129052045
  passed all 17 requests, `medication-dispense-create` included (201 with
  `performer[0].actor` = `Practitioner/10001915884`). It ran on this branch
  merged with #84's unmerged MedicationRequest fix (PR #94), because without
  that fix the sandbox rejects the MedicationRequest (rules 10031,
  10348/10349) and the dispense is skipped. That was runs 20261129051943 and
  20261129051950, on this branch alone. The second was an accidental repeat.
  Only #94 carries the ledger re-tags of `storedMedicationDispense` and the
  others, once both are merged and the check is run again.

## Still open

- **The hub can't resolve this pharmacist.** An event names a practitioner by
  NIK or by name + birthDate + gender (#6), and the hub needs exactly one hit.
  Neither lookup finds row 10 on the sandbox, so #49's "dispenser the dummy
  pharmacist, resolved by NIK" can't run as written. See the PR / #49 for the
  options.
- **The prescriber seed is another client's record.** Row 9's only NIK hit is
  not the platform's record. It works because SATUSEHAT accepted it as an
  Encounter participant, but it can change under us. Only row 8's search
  returns a platform record, and that search is ambiguous (2 hits).
- Whether helpdesk (per [NEW] 7.20) would restore the dummies was not tried.
